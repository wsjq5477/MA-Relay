const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");

async function checkHiddenGraphLayout(browser, url) {
  const origin = new URL(url).origin;
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname));
  const machine = {
    machineId: "layout-machine", name: "Layout fixture machine",
    kind: "windows", platform: "win32", online: true,
  };
  const base = { leaderId: "fixture-original-leader", memberIds: [], revision: 1 };
  const originalLayout = "fixture-original-layout";
  const originalRelation = "fixture-original-relation";
  const baseline = process.argv.includes("--baseline");
  for (const scenario of baseline ? ["fresh"] : ["fresh", "cached", "pending", "stale-read"]) {
    const staleRead = scenario === "stale-read";
    const recovering = staleRead || scenario === "pending";
    const directory = "E:/AgentBridge/SyntheticLayout/" + scenario;
    const restored = { x: 96, y: 48, zoom: 0.75 };
    let layout = {
      version: 1, layoutRevision: scenario === "fresh" ? 0 : 7,
      groups: staleRead || scenario === "cached" ? { [machine.machineId]: { x: 24, y: 36 } } : {},
      nodes: {}, viewport: { x: 0, y: 0, zoom: 1 },
    };
    const pending = [
      { lane: "layout", operationId: originalLayout, params: {
        operationId: originalLayout, expectedLayoutRevision: 7, layout,
      } },
      { lane: "relation", operationId: originalRelation, params: {
        operationId: originalRelation, expectedRevision: base.revision, leaderId: null, memberIds: [],
      } },
    ];
    const calls = [], unexpected = [], pageErrors = [];
    const generatedReceipts = new Map();
    const requests = method => calls.filter(call => call.method === method).map(call => call.params);
    let confirmLayout = false;
    let releaseLayoutRead;
    const layoutReadGate = staleRead ? new Promise(resolve => { releaseLayoutRead = resolve; }) : null;
    const page = await browser.newPage({
      viewport: { width: 1440, height: 960 }, reducedMotion: "reduce", serviceWorkers: "block",
    });
    try {
      if (staleRead || scenario === "cached") {
        const time = Date.now();
        await page.clock.install({ time });
        await page.clock.pauseAt(time + 60_000);
        await page.addInitScript(({ directory, base, layout, layoutDirty }) => {
          const key = "agentbridge.graph." + directory;
          if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
            base, draft: base, layout, layoutDirty, relationPending: null, layoutPending: null,
          }));
        }, { directory, base, layout, layoutDirty: !staleRead });
      }
      page.on("pageerror", error => pageErrors.push(error.message));
      await page.route("**/*", async route => {
        const req = route.request(), target = new URL(req.url());
        if (target.origin === origin && target.pathname !== "/rpc" && req.method() === "GET") {
          return route.continue();
        }
        if (target.origin === origin && target.pathname === "/rpc" && req.method() === "POST") {
          const { method, params = {} } = req.postDataJSON();
          calls.push({ method, params });
          let result;
          if (method === "preview.preferences") result = { directory, theme: "dark", distribution: "", platform: "win32" };
          if (method === "snapshot") result = {
            configured: true, directory, machines: [machine], nodes: [], collaboration: base,
            agents: { items: [], revision: 1, connected: true }, tasks: [], conversations: [],
          };
          if (method === "graphLayout") {
            result = layout;
            if (layoutReadGate) await layoutReadGate;
          }
          if (method === "graphPending") result = !recovering ? [] :
            confirmLayout ? pending.filter(row => row.lane === "relation") : pending;
          if (recovering && method === "graphLayoutOperation" && params.operationId === originalLayout) {
            if (confirmLayout) layout = { ...layout, layoutRevision: 8, viewport: restored };
            result = confirmLayout ? { operationId: originalLayout, state: "confirmed", data: layout } :
              { operationId: originalLayout, state: "unknown" };
          }
          if (recovering && method === "collaborationOperation" && params.operationId === originalRelation) {
            result = { operationId: originalRelation, state: "unknown" };
          }
          if (method === "graphLayoutOperation" && generatedReceipts.has(params.operationId)) {
            result = generatedReceipts.get(params.operationId);
          }
          if (method === "saveGraphLayout") {
            layout = { ...params.layout, layoutRevision: params.expectedLayoutRevision + 1 };
            result = { operationId: params.operationId, state: "confirmed", data: layout };
            generatedReceipts.set(params.operationId, result);
          }
          if (result !== undefined) return route.fulfill({ json: { ok: true, result } });
          unexpected.push({ method, params });
        } else {
          unexpected.push({ method: req.method(), url: req.url() });
        }
        return route.abort();
      });

      await page.goto(url);
      const sidebar = page.locator(".sidebar");
      const graph = page.locator(".agent-graph-panel");
      const arrange = graph.getByRole("button", { name: "自动整理", includeHidden: true });
      const reveal = () => sidebar.getByRole("button", { name: /关系|授权/ }).evaluate(button => button.click());
      const stored = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), "agentbridge.graph." + directory);
      await expect(graph).toHaveClass(/graph-hidden/);
      await expect(graph).toBeHidden();
      if (!baseline) await expect(graph.locator(".react-flow")).toHaveCount(0);
      await expect.poll(() => requests("graphLayout").length).toBeGreaterThan(0);
      await expect.poll(() => requests("graphPending").length).toBeGreaterThan(0);
      if (recovering) {
        await expect.poll(() => requests("graphLayoutOperation")).toContainEqual({ operationId: originalLayout });
        await expect.poll(() => requests("collaborationOperation")).toContainEqual({ operationId: originalRelation });
        await expect(arrange).toBeDisabled();
      } else {
        await expect(arrange).toBeEnabled();
      }
      if (staleRead || scenario === "cached") await page.clock.runFor(850);
      else await page.waitForTimeout(850);
      assert.equal(requests("saveGraphLayout").length, baseline ? 1 : 0, scenario + " hidden");

      if (scenario === "fresh") {
        if (!baseline) {
          assert.deepEqual((await stored()).layout.groups, {});
          assert.equal((await stored()).layoutDirty, false);
          await reveal();
          await expect(graph).toBeVisible();
          await expect.poll(() => requests("saveGraphLayout").length).toBeGreaterThan(0);
        }
        const [write] = requests("saveGraphLayout");
        assert.equal(write.expectedLayoutRevision, 0);
        assert.deepEqual(write.layout.groups, { [machine.machineId]: { x: 0, y: 0 } });
      }
      if (scenario === "cached") {
        const retry = graph.getByRole("button", { name: "重试保存布局", includeHidden: true });
        const cachedLayout = (await stored()).layout;
        await reveal();
        await expect(retry).toBeVisible();
        await page.clock.runFor(649);
        await sidebar.getByRole("button", { name: "会话审计", exact: true }).evaluate(button => button.click());
        await expect(graph).toBeHidden();
        await retry.evaluate(button => button.click());
        await page.clock.runFor(850);
        assert.deepEqual(requests("saveGraphLayout"), []);
        await page.reload();
        await expect(graph).toHaveClass(/graph-hidden/);
        await expect(retry).toBeAttached();
        await page.clock.runFor(850);
        assert.equal((await stored()).layoutDirty, true);
        assert.deepEqual(requests("saveGraphLayout"), []);
        await reveal();
        await expect(retry).toBeVisible();
        await page.clock.runFor(850);
        await expect.poll(() => requests("saveGraphLayout")).toHaveLength(1);
        assert.deepEqual(requests("saveGraphLayout")[0].layout, cachedLayout);
      }
      if (recovering) {
        confirmLayout = true;
        if (staleRead) await page.clock.runFor(5_000);
        await expect.poll(async () => (await stored())?.layout.layoutRevision, { timeout: 10_000 }).toBe(8);
        const settled = await stored();
        assert.deepEqual(settled.layout.viewport, restored);
        assert.equal(settled.layoutPending, null);
        assert.equal(settled.relationPending.operationId, originalRelation);
        if (staleRead) {
          await reveal();
          await expect(graph).toBeVisible();
          await expect(arrange).toBeDisabled();
          releaseLayoutRead();
        }
        await expect(arrange).toBeEnabled();
        if (staleRead) {
          await expect.poll(() => graph.locator(".react-flow__viewport").evaluate(viewport => {
            const { m41: x, m42: y, m11: zoom } = new DOMMatrixReadOnly(getComputedStyle(viewport).transform);
            return { x, y, zoom };
          })).toEqual(restored);
          await page.clock.runFor(850);
          const final = await stored();
          assert.deepEqual(final.layout, settled.layout);
          assert.equal(final.layoutDirty, false);
          assert.equal(final.layoutPending, null);
          assert.equal(final.relationPending.operationId, originalRelation);
        } else {
          await page.waitForTimeout(850);
        }
        assert.deepEqual(requests("saveGraphLayout"), []);
      }
      assert.deepEqual(unexpected, []);
      assert.deepEqual(pageErrors, []);
    } finally {
      releaseLayoutRead?.();
      await page.close();
    }
  }
}

module.exports = { checkHiddenGraphLayout };
