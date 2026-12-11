const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");

async function checkMcpRecoveryPlan(browser, url) {
  const origin = new URL(url).origin;
  const page = await browser.newPage({ viewport: { width: 390, height: 850 }, serviceWorkers: "block" });
  const calls = [], unexpected = [], errors = [];
  const priorObservedAt = "2000-01-01T00:00:00.000Z";
  let mode = "healthy", selectedAdapter = null;
  let recentObservedAt;
  const clipboardWrites = [];
  let clipboardDenied = false;
  try {
    await page.exposeFunction("writeFixtureClipboard", text => {
      if (clipboardDenied) throw new Error("Clipboard unavailable");
      clipboardWrites.push(text);
    });
    await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
      value: { writeText: text => window.writeFixtureClipboard(text) },
    }));
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const req = route.request(), u = new URL(req.url());
      if (u.origin !== origin) { unexpected.push(u.origin); return route.abort(); }
      if (u.pathname !== "/rpc") return route.continue();
      const { method, params = {} } = req.postDataJSON();
      if (method === "snapshot" && selectedAdapter) {
        const response = await route.fetch({maxRedirects:0});
        const json = await response.json();
        const seed = json.result.nodes.find(node => node.online && json.result.machines.some(item => item.online && item.machineId === node.machineId));
        assert.ok(seed, "Need an online synthetic Agent");
        json.result.nodes = [{...seed, adapter:selectedAdapter, name:"DSH readback fixture", nodeId:"dsh-readback-fixture"}];
        return route.fulfill({response,json});
      }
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
      const observations = {
        stale: { freshness: "stale", observedAt: priorObservedAt },
        "stale-recent": { freshness: "stale", observedAt: recentObservedAt },
        expired: { freshness: "current", observedAt: priorObservedAt },
        "stale-no-time": { freshness: "stale" },
      };
      const status = {
        nodeId: params.nodeId, adapter: params.adapter, profile: mode === "wrong-profile" ? "other" : params.profile, configPath: "E:/Private-fixture/token.toml",
        installed: mode !== "missing", enabled: mode !== "missing", conflict: false,
        state: mode === "missing" ? "absent" : "installed", facts,
        nativeTargetChanged: mode === "changed",
        evidence: mode === "unobserved" ? undefined : {
          observation: {
            ...(observations[mode] ?? { freshness: "current", observedAt: new Date(Date.now() - 1000).toISOString() }),
            reason: "fixture private raw evidence",
          },
        },
      };
      return route.fulfill({ json: { ok: true, result: status } });
    });
    await page.goto(url);
    await page.locator(".inventory-configure").first().press("Enter");
    const dialog = page.getByRole("dialog");
    const plan = dialog.getByRole("region", { name: "MCP 排查顺序", exact: true });
    const copyButton = plan.getByRole("button", { name: "复制本地排查清单", exact: true });
    const expectCopy = async body => {
      const count = clipboardWrites.length;
      await copyButton.click();
      await expect.poll(() => clipboardWrites.slice(count)).toEqual([
        `MCP 本地排查清单\n仅供人工核对。验收以实际结果为准。\n${body}`,
      ]);
      await expect(plan.getByRole("status")).toHaveText("已复制到本机剪贴板。");
    };
    const change = async next => {
      const count = calls.length;
      mode = next;
      // A focus read can be ignored while the previous profile read is still in flight.
      // Retry the same local read trigger until this fixture has served the new scenario.
      await expect.poll(async () => {
        if (calls.length > count) return true;
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        return calls.length > count;
      }).toBe(true);
    };
    await expect(dialog.getByText("Bridge MCP 接入正常", {exact:true})).toBeVisible();
    await expect(plan).toHaveCount(0);
    await change("blocked");
    await dialog.getByText("查看排查顺序", {exact:true}).press("Enter");
    await expect(plan.getByRole("listitem").first()).toHaveText("在原生客户端重新加载配置，并核对是否列出 Bridge MCP。");
    const observationTime = plan.locator("time");
    await expect(observationTime).toHaveCount(0);
    await expect(plan).not.toContainText("fixture private");
    await expect(plan).not.toContainText("E:/Private");
    assert.ok(await plan.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await expectCopy("1. 在原生客户端重新加载配置，并核对是否列出 Bridge MCP。\n2. 确认加载后，在原生客户端核对 Bridge MCP 的握手状态。");
    await change("revoked");
    await expect(plan.getByRole("listitem")).toHaveCount(1);
    await expect(plan.getByRole("listitem").first()).toContainText("核对该连接的授权");
    recentObservedAt = new Date(Date.now() - 1000).toISOString();
    const staleStep = "上次原生观测已失效；请在原生客户端重新核对当前目标的加载和握手。";
    const expiredStep = "原生观测已过期；请在原生客户端重新核对加载和握手，不能把旧结果当成当前状态。";
    for (const [next, step, observedAt] of [
      ["stale-recent", staleStep, recentObservedAt],
      ["stale", staleStep, priorObservedAt],
      ["expired", expiredStep, priorObservedAt],
    ]) {
      await change(next);
      await expect(plan.getByRole("listitem")).toHaveText([`${step} 上次观测时间 ${observedAt}。`]);
      await expect(observationTime).toHaveText(observedAt);
      await expect(observationTime).toHaveAttribute("datetime", observedAt);
      await expectCopy(`1. ${step}`);
    }
    await change("stale-no-time");
    await expect(plan.getByRole("listitem")).toHaveText([staleStep]);
    await expect(observationTime).toHaveCount(0);
    await change("unobserved");
    await expect(plan.getByRole("listitem")).toHaveText(["没有当前原生观测；请在原生客户端核对加载和握手，Bridge 尚未验证结果。"]);
    await expect(observationTime).toHaveCount(0);
    clipboardDenied = true;
    await copyButton.click();
    await expect(plan.getByRole("status")).toHaveText("请手动复制下方清单。");
    await expect(plan.getByRole("textbox", { name: "本地排查清单", exact: true })).toHaveValue(
      "MCP 本地排查清单\n仅供人工核对。验收以实际结果为准。\n1. 没有当前原生观测；请在原生客户端核对加载和握手，Bridge 尚未验证结果。",
    );
    await change("changed");
    await expect(plan.getByRole("listitem").first()).toContainText(/目标/);
    await change("missing");
    await expect(plan.getByRole("listitem").first()).toContainText(/配置/);
    await change("healthy");
    await expect(plan).toHaveCount(0);
    selectedAdapter = "dsh";
    await page.goto(url);
    await expect(page.locator(".inventory-configure")).toHaveCount(1);
    await page.locator(".inventory-configure").press("Enter");
    const dsh = page.getByRole("dialog", {name:"DSH readback fixture 配置"});
    const checklist = dsh.getByRole("region", {name:"DSH 原会话回读验收",exact:true,includeHidden:true});
    const ready = dsh.getByText("核对 DSH 原会话回读",{exact:true});
    await expect(ready).toBeVisible();
    await expect(checklist).toBeHidden();
    await ready.press("Enter");
    await expect(dsh.getByRole("button", { name: "复制本地排查清单", exact: true, includeHidden: true })).toHaveCount(0);
    await expect(checklist).toContainText("原会话回读：未验证");
    await expect(checklist.locator("a,button,input")).toHaveCount(0);
    await expect(checklist).not.toContainText(/Private-fixture|fixture private/);
    assert.ok(await checklist.evaluate(el=>el.scrollWidth <= el.clientWidth + 1));
    await change("stale");
    await expect(checklist).toContainText("原会话回读：未验证");
    await change("changed");
    await expect(checklist).toHaveCount(0);
    await change("wrong-profile");
    await expect(checklist).toHaveCount(0);
    await change("healthy");
    await expect(checklist).toHaveCount(1);
    assert.ok(calls.length >= 9 && calls.every(method => method === "mcp.status"));
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
  } finally {
    await page.unrouteAll({ behavior: "wait" }); await page.close();
  }
}
module.exports = { checkMcpRecoveryPlan };
