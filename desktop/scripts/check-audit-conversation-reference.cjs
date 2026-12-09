const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");

async function checkAuditConversationReference(browser, url) {
  const origin = new URL(url).origin;
  const page = await browser.newPage({ viewport: { width: 390, height: 860 }, serviceWorkers: "block" });
  const makeMachine = (id, name) => ({ machineId: id, name, kind: "windows", platform: "win32", online: true });
  const a = makeMachine("ref-a", "原会话机器 A");
  const b = makeMachine("ref-b", "原会话机器 B");
  const id = "Orig-Session-" + "Ab28".repeat(16);
  const makeConversation = (machine, conversationId, title) => ({
    machineId: machine.machineId, conversationId, title, updatedAt: "2031-01-01T00:00:00.000Z",
    canContinue: false, items: [], turns: 0,
  });
  const aExact = makeConversation(a, id, "A 的同 ID 原会话");
  const bExact = makeConversation(b, id, "B 的同 ID 原会话");
  const partial = Array.from({ length: 52 }, (_, i) => makeConversation(a, id + "-" + i, "相似会话 " + i));
  const conversations = [...partial, aExact, bExact];
  const reads = [], unexpected = [], errors = [];
  try {
    await page.addInitScript(() => {
      window.copyOriginalAudit = { texts: [], fail: false };
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async value => {
            if (window.copyOriginalAudit.fail) throw new Error("Clipboard blocked in fixture");
            window.copyOriginalAudit.texts.push(value);
          },
        },
      });
    });
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const req = route.request(), u = new URL(req.url());
      if (u.origin !== origin) { unexpected.push(u.origin); return route.abort(); }
      if (u.pathname !== "/rpc") return route.continue();
      const { method, params = {} } = req.postDataJSON();
      let result;
      if (method === "preview.preferences") result = { directory: "", platform: "win32", theme: "dark", distribution: "" };
      if (method === "snapshot") result = { directory: "", configured: true, machines: [a, b], nodes: [],
        agents: { revision: 1, connected: true, items: [] }, tasks: [], conversations };
      if (method === "ipc" && params.op === "conversation") {
        reads.push(params.machineId);
        result = conversations.find(c => c.machineId === params.machineId && c.conversationId === params.conversationId);
      }
      if (result) return route.fulfill({ json: { ok: true, result } });
      unexpected.push(method + ":" + (params.op || "")); return route.abort();
    });
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button", { name: "会话审计", exact: true }).press("Enter");
    const audit = page.locator(".workspace-conversations");
    const search = audit.getByRole("searchbox", { name: "搜索会话", exact: true });
    const rows = audit.locator(".workspace-conversation-choice");
    const copy = audit.getByRole("button", { name: "复制原会话 ID", exact: true });
    const rawId = audit.locator(".audit-conversation-id code");
    await search.fill("  " + id + "  ");
    await expect(rows).toHaveCount(50);
    await expect(rows.nth(0)).toContainText(aExact.title);
    await expect(rows.nth(1)).toContainText(bExact.title);
    await expect(audit.getByText(/有多个机器来源匹配该 ID/)).toBeVisible();
    assert.deepEqual(reads, []);
    await rows.nth(1).press("Enter");
    await expect(rawId).toHaveText(id);
    await expect.poll(() => reads.at(-1)).toBe(b.machineId);
    await copy.press("Enter");
    await expect(audit.getByText("已复制原会话 ID。", { exact: true })).toBeVisible();
    assert.deepEqual(await page.evaluate(() => window.copyOriginalAudit.texts), [id]);
    assert.ok(await rawId.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await rows.nth(0).press("Enter");
    await expect(audit.getByText("已复制原会话 ID。", { exact: true })).toHaveCount(0);
    await expect.poll(() => reads.at(-1)).toBe(a.machineId);
    await page.evaluate(() => { window.copyOriginalAudit.fail = true; });
    await copy.press("Enter");
    await expect(audit.getByText("复制失败，请选中原会话 ID 手动复制。", { exact: true })).toBeVisible();
    await expect(rawId).toBeFocused();
    assert.equal(await page.evaluate(() => window.getSelection()?.toString()), id);
    await page.locator(".machine-tabs").getByRole("button", { name: a.name, exact: true }).click();
    await expect(audit.getByText(/有多个机器来源匹配该 ID/)).toHaveCount(0);
    await expect(rows.filter({ hasText: bExact.title })).toHaveCount(0);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  } finally {
    await page.unrouteAll({ behavior: "wait" });
    await page.close();
  }
}
module.exports = { checkAuditConversationReference };
