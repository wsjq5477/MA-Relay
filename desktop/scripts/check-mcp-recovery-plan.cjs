const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");

async function checkMcpRecoveryPlan(browser, url) {
  const origin = new URL(url).origin;
  const page = await browser.newPage({ viewport: { width: 390, height: 850 }, serviceWorkers: "block" });
  const calls = [], unexpected = [], errors = [];
  let mode = "healthy";
  try {
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const req = route.request(), u = new URL(req.url());
      if (u.origin !== origin) { unexpected.push(u.origin); return route.abort(); }
      if (u.pathname !== "/rpc") return route.continue();
      const { method, params = {} } = req.postDataJSON();
      if (!method.startsWith("mcp.")) return route.continue();
      calls.push(method);
      if (method !== "mcp.status") return route.abort();
      const facts = { config: "present", nativeLoad: "loaded", connection: "connected",
        tools: "available", authorization: "valid", ownership: "bridge" };
      if (mode === "missing") {
        facts.config = "absent"; facts.nativeLoad = "unknown"; facts.connection = "unknown";
        facts.tools = "unknown"; facts.authorization = "unknown";
      }
      if (mode === "revoked") { facts.authorization = "revoked"; facts.nativeLoad = "not_loaded"; facts.connection = "disconnected"; }
      if (mode === "blocked") { facts.nativeLoad = "not_loaded"; facts.connection = "disconnected"; facts.tools = "unavailable"; }
      const status = {
        nodeId: params.nodeId, adapter: params.adapter, configPath: "E:/Private-fixture/token.toml",
        installed: mode !== "missing", enabled: mode !== "missing", conflict: false,
        state: mode === "missing" ? "absent" : "installed", facts,
        nativeTargetChanged: mode === "changed",
        evidence: { observation: { freshness: mode === "stale" ? "stale" : "current",
          observedAt: new Date(Date.now() - (mode === "stale" ? 120000 : 1000)).toISOString(),
          reason: "fixture private raw evidence" } },
      };
      return route.fulfill({ json: { ok: true, result: status } });
    });
    await page.goto(url);
    await page.locator(".inventory-configure").first().press("Enter");
    const dialog = page.getByRole("dialog");
    const plan = dialog.getByRole("region", { name: "MCP 排查顺序", exact: true });
    const change = async next => {
      const count = calls.length;
      mode = next;
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect.poll(() => calls.length).toBeGreaterThan(count);
    };
    await expect(dialog.getByText("Bridge MCP 接入正常", {exact:true})).toBeVisible();
    await expect(plan).toHaveCount(0);
    await change("blocked");
    await dialog.getByText("查看排查顺序", {exact:true}).press("Enter");
    await expect(plan.getByRole("listitem").first()).toContainText(/加载/);
    await expect(plan).not.toContainText("fixture private");
    await expect(plan).not.toContainText("E:/Private");
    assert.ok(await plan.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await change("revoked");
    await expect(plan.getByRole("listitem")).toHaveCount(1);
    await expect(plan.getByRole("listitem").first()).toContainText("核对该连接的授权");
    await change("stale");
    await expect(plan).toContainText(/过期|没有当前|未验证/);
    await expect(plan).not.toContainText(/已断开|未加载/);
    await change("changed");
    await expect(plan.getByRole("listitem").first()).toContainText(/目标/);
    await change("missing");
    await expect(plan.getByRole("listitem").first()).toContainText(/配置/);
    await change("healthy");
    await expect(plan).toHaveCount(0);
    assert.ok(calls.length >= 5 && calls.every(method => method === "mcp.status"));
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
  } finally {
    await page.unrouteAll({ behavior: "wait" }); await page.close();
  }
}
module.exports = { checkMcpRecoveryPlan };
