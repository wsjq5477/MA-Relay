const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

async function checkDetailFreshness(browser, url) {
  for (const reopen of [false, true]) {
    const page = await browser.newPage({ serviceWorkers: "block" });
    const id = "stale-detail-fixture";
    const marker = "Fixture switched Agent";
    const oldPath = "E:/Fixture/Old-Workspace", newPath = "E:/Fixture/New-Workspace";
    const reply = deferred(), delivered = deferred(), cleanup = deferred();
    let old, newer, switched = false, held = false, newDetails = 0;
    const calls = [], unexpected = [], pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    try {
      await page.route("**/rpc", async route => {
        const { method, params } = route.request().postDataJSON();
        calls.push(method);
        if (method === "preview.preferences") return route.continue();
        if (method === "ipc" && params?.op === "conversation" && params?.conversationId === id) {
          if (!held) {
            held = true;
            await reply.promise;
            await route.fulfill({ json: { ok: true, result: old } });
            delivered.resolve();
            return;
          }
          newDetails++;
          if (!reopen || newDetails > 1) {
            await cleanup.promise;
            return route.abort().catch(() => {});
          }
          return route.fulfill({ json: { ok: true, result: newer } });
        }
        if (method !== "snapshot") {
          unexpected.push(method);
          return route.abort();
        }
        const response = await route.fetch();
        const payload = await response.json();
        const snapshot = payload.result;
        const template = snapshot.conversations.find(c => c.kind !== "verification");
        assert.ok(template);
        snapshot.directory = "";
        old = { ...template, conversationId: id, workspace: oldPath };
        newer = { ...old, workspace: newPath };
        snapshot.conversations = [switched ? newer : old];
        if (switched) snapshot.nodes = snapshot.nodes.map(n =>
          n.nodeId === template.nodeId ? { ...n, name: marker } : n);
        return route.fulfill({ response, json: payload });
      });
      await page.goto(url);
      const nav = name => page.locator(".sidebar").getByRole("button", { name, exact: true }).click();
      await nav("会话审计");
      const panel = page.locator(".workspace-conversations");
      const row = panel.locator(".workspace-conversation-choice");
      const detail = panel.locator(".workspace-conversation-directory");
      const reading = panel.getByText("正在读取原会话", { exact: true });
      await row.click();
      await expect(detail).toHaveText(oldPath);
      await expect(reading).toBeVisible();
      await expect.poll(() => held).toBe(true);
      switched = true;
      const before = calls.filter(method => method === "snapshot").length;
      await page.getByRole("button", { name: "刷新数据" }).click();
      await expect.poll(() => calls.filter(method => method === "snapshot").length).toBeGreaterThan(before);
      await expect(row).toContainText(marker);
      if (reopen) {
        await nav("执行审计");
        await nav("会话审计");
        await row.click();
        await expect.poll(() => newDetails).toBeGreaterThan(0);
        await expect(reading).toHaveCount(0);
        await expect(detail).toHaveText(newPath);
      }
      reply.resolve();
      await delivered.promise;
      await expect(reading).toHaveCount(0);
      await expect(detail).toHaveText(newPath);
      assert.deepEqual(unexpected, []);
      assert.deepEqual(pageErrors, []);
    } finally {
      reply.resolve();
      cleanup.resolve();
      await page.unrouteAll({ behavior: "wait" });
      await page.close();
    }
  }
}

module.exports = { checkDetailFreshness };
