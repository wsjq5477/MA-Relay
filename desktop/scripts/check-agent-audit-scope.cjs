const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");

async function checkAgentAuditScope(browser, url) {
  const origin = new URL(url).origin;
  const page = await browser.newPage({ viewport: { width: 390, height: 850 }, serviceWorkers: "block" });
  const machine = (id, name) => ({ machineId: id, name, kind: "windows", platform: "win32", online: true });
  const a = machine("agent-audit-a", "Agent 审计机器甲"), b = machine("agent-audit-b", "Agent 审计机器乙");
  const agent = (m, id, name) => ({ name, adapter: "codex", machineId: m.machineId, nodeId: id,
    online: false, status: "offline", connected: false, executionSupported: true, healthy: false, busy: false, available: false });
  const nodes = [agent(a,"shared-node","机器甲代理"), agent(b,"shared-node","机器乙代理"), agent(a,"different","机器甲代理")];
  const row = (m, n, id, req, message, extra) => ({ taskId: id, requestId: req, message, machineId: m.machineId,
    nodeId: n, status: "succeeded", createdAt: "2031-01-10T18:00:00.000Z", updatedAt: "2031-01-10T18:00:00.000Z", ...extra });
  const tasks = [
    row(a, "shared-node", "same-task-id", "agent-from-a", "甲源原执行"),
    row(b, "shared-node", "same-task-id", "agent-from-b", "乙源同 ID"),
    row(a, "different", "other-node", "agent-other", "甲机不同安装"),
    row(a, undefined, "legacy-node", "agent-legacy", "缺失安装来源"),
    row(a, "shared-node", "hidden-check", "agent-verification", "连接验证行", { verification: true }),
  ];
  const unexpected = [], errors = [], reads = [];
  try {
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const req = route.request(), u = new URL(req.url());
      if (u.origin !== origin) { unexpected.push(u.origin); return route.abort(); }
      if (u.pathname !== "/rpc") return route.continue();
      const { method, params = {} } = req.postDataJSON();
      let result;
      if (method === "preview.preferences") result = { directory: "", platform: "win32", theme: "dark", distribution: "" };
      if (method === "snapshot") result = { directory: "", configured: true, machines: [a,b], nodes, tasks,
        agents: { revision: 1, connected: true, items: [] }, conversations: [] };
      if (method === "ipc" && params.op === "task") {
        reads.push(params.machineId);
        result = tasks.find(t => t.taskId === params.taskId && t.machineId === params.machineId);
      }
      if (result) return route.fulfill({ json: { ok: true, result } });
      unexpected.push(method + ":" + (params.op || ""));
      return route.abort();
    });
    await page.goto(url);
    const card = page.locator(".inventory-list [data-inventory-node-id]").filter({ hasText: "机器乙代理" });
    const toggle = card.getByLabel(b.name + " / 机器乙代理 的更多操作", { exact: true });
    await toggle.press("Enter");
    await card.getByRole("button", { name: "查看该 Agent 的执行审计", exact: true }).press("Enter");
    const audit = page.locator(".execution-audit");
    const rows = audit.getByRole("list", { name: "原任务列表", exact: true }).getByRole("button");
    const heading = audit.getByRole("heading", { name: "执行审计", exact: true });
    await expect(heading).toBeFocused();
    await expect(audit.getByText(/仅查看此 Agent/)).toContainText("机器乙代理");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("乙源同 ID");
    await expect(rows.first()).not.toContainText("机器甲代理");
    assert.deepEqual(reads, []);
    await rows.first().press("Enter");
    await expect.poll(() => reads.at(-1)).toBe(b.machineId);
    const detail = page.getByRole("dialog", { name: "任务详情" });
    await expect(detail).toContainText("agent-from-b");
    await expect(detail).toContainText("机器乙代理");
    await expect(detail).not.toContainText("机器甲代理");
    await page.keyboard.press("Escape");
    await expect(detail).toHaveCount(0);
    await page.locator(".machine-tabs").getByRole("button", { name: a.name, exact: true }).click();
    await expect(rows).toHaveCount(0);
    const clear = audit.getByRole("button", { name: "移除 Agent 筛选", exact: true });
    await clear.press("Enter");
    await expect(heading).toBeFocused();
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: "连接验证行" })).toHaveCount(0);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  } finally {
    await page.unrouteAll({ behavior: "wait" });
    await page.close();
  }
}
module.exports = { checkAgentAuditScope };
