
const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");
async function checkConversationMachineScope(browser, url, { baseline = false } = {}) {
  const a = { machineId: "audit-fixture-a", name: "Fixture machine Alpha", kind: "windows", platform: "win32", online: true };
  const b = { ...a, machineId: "audit-fixture-b", name: "Fixture machine Beta" };
  const id = "shared-fixture-conversation";
  const makeTask = (machine, label) => ({
    machineId: machine.machineId, taskId: "fixture-task-" + label, requestId: "fixture-origin-" + label,
    conversationId: id, message: "Fixture task " + label, status: "succeeded", updatedAt: "2031-01-01T00:00:00.000Z",
  });
  const tasks = [makeTask(a, "Alpha"), makeTask(b, "Beta")];
  const conversations = tasks.map((task, i) => ({
    machineId: task.machineId, conversationId: id, title: i ? "Fixture conversation Beta" : "Fixture conversation Alpha",
    turns: 1, updatedAt: task.updatedAt, items: [task], canContinue: false,
  }));
  const local = new URL(url);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(local.hostname));
  const page = await browser.newPage({ viewport: { width: 1150, height: 780 }, serviceWorkers: "block" });
  const reads = [], unexpected = [], errors = [];
  let removeBetaConversation = false;
  let missingBetaReceipt = false;
  let addLegacy = false;
  const legacy = { ...conversations[0], machineId: undefined, title: "Fixture conversation without source" };
  const legacyTask = { ...tasks[0], taskId: "fixture-task-legacy", requestId: "fixture-origin-legacy",
    machineId: undefined, message: "Fixture task unknown source" };
  try {
    page.on("pageerror", err => errors.push(err.message));
    await page.route("**/*", async route => {
      const req = route.request(), u = new URL(req.url());
      if (u.origin !== local.origin) { unexpected.push(u.origin); return route.abort(); }
      if (u.pathname !== "/rpc") return route.continue();
      const { method, params = {} } = req.postDataJSON();
      let result;
      if (method === "preview.preferences") result = { directory: "", platform: "win32", distribution: "", theme: "dark" };
      if (method === "snapshot") result = { configured: true, directory: "", machines: [a,b],
        tasks: addLegacy ? [...tasks, legacyTask] : tasks,
        conversations: addLegacy ? [...conversations, legacy] : removeBetaConversation ? [conversations[0]] : conversations,
        nodes: [], agents: { revision: 1, connected: true, items: [] } };
      if (method === "ipc" && params.op === "task") result = [...tasks, legacyTask].find(t => t.taskId === params.taskId && t.machineId === params.machineId);
      if (method === "ipc" && params.op === "conversation") {
        reads.push(params.machineId);
        result = conversations.find(c => c.conversationId === params.conversationId && c.machineId === params.machineId);
        if (missingBetaReceipt && result?.machineId === b.machineId) result = { ...result, machineId: undefined, title: "Wrong unknown-origin response" };
      }
      if (result !== undefined) return route.fulfill({ json: { ok: true, result } });
      unexpected.push(method + (params.op ? ":" + params.op : ""));
      return route.abort();
    });
    const nav = name => page.locator(".sidebar").getByRole("button", { name, exact: true });
    const scope = name => page.locator(".machine-tabs").getByRole("button", { name, exact: true });
    const audit = page.locator(".workspace-conversations"), current = audit.locator('.workspace-conversation-choice[aria-current="true"]');
    const detail = audit.locator(".audit-conversation-id code");
    await page.goto(url);
    await nav("会话审计").click();
    await audit.getByRole("button", { name: /Fixture conversation Alpha/ }).click();
    await expect.poll(() => reads.includes(a.machineId)).toBe(true);
    await expect(detail).toHaveText(id);
    if (!baseline) { await expect(current).toHaveCount(1); await expect(current).toContainText("Fixture conversation Alpha"); }
    console.log("all-active", await current.count());
    await scope(b.name).click();
    await expect(scope(b.name)).toHaveAttribute("aria-pressed","true");
    if (!baseline) { await expect(current).toHaveCount(0); await expect(detail).toHaveCount(0); }
    if (!baseline) {
      const before = reads.filter(source => source === a.machineId).length;
      const refreshed = page.waitForResponse(response => {
        try { return response.request().postDataJSON()?.method === "snapshot"; } catch { return false; }
      });
      await page.getByRole("button", { name: "刷新数据", exact: true }).click();
      await refreshed;
      await expect(current).toHaveCount(0);
      assert.equal(reads.filter(source => source === a.machineId).length, before, "out-of-scope conversation must not refresh");
    }
    console.log("other-active", await current.count(), "other-detail", await detail.count());
    await nav("执行审计").click();
    await page.locator(".execution-audit").getByRole("button", { name: /Fixture task Beta/ }).click();
    const taskDetail = page.getByRole("dialog", { name: "任务详情" });
    await expect(taskDetail.locator(".task-audit-origin code").filter({ hasText: "fixture-origin-Beta" })).toBeVisible();
    reads.length = 0;
    await taskDetail.getByRole("button", { name: "查看原会话审计" }).click();
    await expect(audit).toBeVisible();
    await expect.poll(() => reads.length).toBeGreaterThan(0);
    if (!baseline) {
      assert.ok(reads.every(source => source === b.machineId), "task must use its original machine");
      await expect(current).toHaveCount(1);
      await expect(current).toContainText("Fixture conversation Beta");
      await expect(scope(b.name)).toHaveAttribute("aria-pressed","true");
      await expect(detail).toHaveText(id);
    }
    console.log("task-view-original", reads.join(","));
    if (!baseline) {
      missingBetaReceipt = true;
      await page.getByRole("button", { name: "刷新数据" }).click();
      await expect(audit.getByText("会话详情暂不可用", { exact: true })).toBeVisible();
      await expect(audit.getByRole("heading", { name: "Fixture conversation Beta", exact: true })).toBeVisible();
      await expect(audit.getByText("Wrong unknown-origin response", { exact: true })).toHaveCount(0);
      missingBetaReceipt = false;
      removeBetaConversation = true;
      await page.getByRole("button", { name: "刷新数据" }).click();
      await expect(detail).toHaveCount(0);
      await nav("执行审计").click();
      await page.locator(".execution-audit").getByRole("button", { name: /Fixture task Beta/ }).click();
      await expect(taskDetail.getByText("当前快照中没有可确认归属的原会话。", { exact: true })).toBeVisible();
      await expect(taskDetail.getByRole("button", { name: "查看原会话审计" })).toHaveCount(0);
      assert.ok(reads.every(source => source === b.machineId), "missing source must not query the same ID on Alpha");
      await page.keyboard.press("Escape");
      addLegacy = true;
      await scope("全部机器").click();
      await page.getByRole("button", { name: "刷新数据" }).click();
      await page.locator(".execution-audit").getByRole("button", { name: /Fixture task unknown source/ }).click();
      await expect(taskDetail.getByText("当前快照中没有可确认归属的原会话。", { exact: true })).toBeVisible();
      await expect(taskDetail.getByRole("button", { name: "查看原会话审计" })).toHaveCount(0);
      await page.keyboard.press("Escape");
      await nav("会话审计").click();
      await audit.getByRole("button", { name: /Fixture conversation without source/ }).click();
      await expect(audit.getByText("原会话未记录来源机器，只显示已保留的记录。", { exact: true })).toBeVisible();
      await expect(current).toHaveCount(1);
      await expect(current).toContainText("Fixture conversation without source");
      assert.ok(reads.every(source => source === b.machineId), "legacy snapshot must not fall back to the default machine");
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
  } finally { await page.close(); }
}
module.exports = { checkConversationMachineScope };
