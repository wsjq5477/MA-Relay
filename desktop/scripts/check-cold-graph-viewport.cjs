const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");

async function checkColdGraphViewport(browser, url) {
  const { origin, hostname, protocol } = new URL(url);
  assert.ok(["http:", "https:"].includes(protocol));
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(hostname));

  const directory = "E:/AgentBridge/SyntheticLayout/ColdViewport";
  const key = "agentbridge.graph." + directory;
  const identity = { x: 0, y: 0, zoom: 1 };
  const collaboration = { revision: 1, leaderId: null, memberIds: [] };
  const machines = Array.from({ length: 3 }, (_, i) => ({
    machineId: `cold-machine-${i}`, name: `Fixture machine ${i}`,
    kind: "windows", platform: "win32", online: true,
  }));
  const nodes = machines.flatMap(machine => [0, 1].map(i => ({
    nodeId: `${machine.machineId}-node-${i}`, machineId: machine.machineId,
    name: `Fixture node ${i}`, adapter: "acp", status: "connected",
    online: true, connected: true, healthy: true, available: true,
    busy: false, activeTasks: 0, executionSupported: true,
  })));
  const count = machines.length + nodes.length;
  let layout = { version: 1, layoutRevision: 0, groups: {}, nodes: {}, viewport: identity };
  let discovered = false;
  const extra = { ...machines[0], machineId: "mid-pan-discovered", name: "Discovered during pan" };
  const receipts = new Map();
  const report = { writes: [], queries: [], unexpected: [], pageErrors: [] };
  const page = await browser.newPage({
    viewport: { width: 1100, height: 720 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });

  try {
    page.on("pageerror", error => report.pageErrors.push(error.message));
    await page.routeWebSocket("**/*", socket => {
      report.unexpected.push({ socket: socket.url() });
      return socket.close();
    });
    await page.route("**/*", async route => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.origin === origin && target.pathname !== "/rpc" && request.method() === "GET") {
        return route.continue();
      }
      if (target.origin === origin && target.pathname === "/rpc" && request.method() === "POST") {
        const { method, params = {} } = request.postDataJSON();
        let result;
        if (method === "preview.preferences") {
          result = { directory, theme: "dark", distribution: "", platform: "win32" };
        }
        if (method === "snapshot") result = {
          configured: true, directory, machines: discovered ? [...machines, extra] : machines, nodes, collaboration,
          agents: { items: [], revision: 1, connected: true }, tasks: [], conversations: [],
        };
        if (method === "graphLayout") result = layout;
        if (method === "graphPending") result = [];
        if (method === "saveGraphLayout") {
          const { operationId, expectedLayoutRevision } = params;
          const write = { at: Date.now(), params };
          report.writes.push(write);
          if (typeof operationId === "string" && operationId && !receipts.has(operationId)
              && expectedLayoutRevision === layout.layoutRevision) {
            layout = { ...params.layout, layoutRevision: expectedLayoutRevision + 1 };
            result = { operationId, state: "confirmed", data: layout };
            receipts.set(operationId, result);
            write.receipt = result;
          }
        }
        if (method === "graphLayoutOperation") {
          report.queries.push({ at: Date.now(), operationId: params.operationId });
          result = receipts.get(params.operationId);
        }
        if (result !== undefined) return route.fulfill({ json: { ok: true, result } });
        report.unexpected.push({ method, params });
      } else {
        report.unexpected.push({ method: request.method(), url: request.url() });
      }
      return route.abort();
    });

    await page.addInitScript(({ count }) => {
      const trace = { frames: [] };
      function sample() {
        const flow = document.querySelector(".agent-graph-panel .react-flow");
        const viewport = flow?.querySelector(".react-flow__viewport");
        if (!viewport || !flow.getClientRects().length || getComputedStyle(flow).visibility !== "visible") return null;
        const area = flow.getBoundingClientRect();
        if (!area.width || !area.height) return null;
        const css = getComputedStyle(viewport).transform;
        const { m41: x, m42: y, m11: zoom } = new DOMMatrixReadOnly(css === "none" ? undefined : css);
        const cards = [...flow.querySelectorAll(".react-flow__node")]
          .filter(card => getComputedStyle(card).visibility === "visible")
          .map(card => card.getBoundingClientRect())
          .filter(rect => rect.width && rect.height);
        const fits = cards.length === count && cards.every(rect =>
          rect.left >= area.left - 2 && rect.top >= area.top - 2 &&
          rect.right <= area.right + 2 && rect.bottom <= area.bottom + 2);
        return { viewport: { x, y, zoom }, width: area.width, height: area.height, cards: cards.length, fits };
      }
      let previous;
      function frame() {
        const sampleNow = sample();
        const signature = JSON.stringify(sampleNow);
        if (sampleNow && signature !== previous) trace.frames.push({ at: Date.now(), ...sampleNow });
        previous = signature;
        requestAnimationFrame(frame);
      }
      window.__coldGraphViewport = { trace, sample };
      requestAnimationFrame(frame);
    }, { count });

    await page.goto(url);
    const graph = page.locator(".agent-graph-panel");
    const canvas = graph.locator(".graph-canvas");
    const reveal = page.locator(".sidebar").getByRole("button", { name: /关系与授权/ });
    const stored = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
    const sample = () => page.evaluate(() => window.__coldGraphViewport.sample());
    await expect(graph).toBeHidden();
    await expect(graph.getByRole("button", { name: "自动整理", includeHidden: true })).toBeEnabled();
    await expect.poll(async () => (await stored())?.layout.layoutRevision).toBe(0);
    assert.equal(layout.layoutRevision, 0);
    assert.equal(report.writes.length, 0, "hidden graph must not save layout");
    await reveal.evaluate(button => button.addEventListener("click", () => {
      window.__coldGraphViewport.trace.revealAt = Date.now();
    }, { once: true }));
    await reveal.click();
    const first = await page.waitForFunction(() => window.__coldGraphViewport.trace.frames[0]);
    const firstAt = (await first.jsonValue()).at;
    await page.waitForTimeout(Math.max(0, firstAt + 2_000 - Date.now()));
    const end = Date.now();
    const trace = await page.evaluate(() => window.__coldGraphViewport.trace);
    const passiveFrames = trace.frames.filter(frame => frame.at >= trace.revealAt && frame.at <= end);
    const firstWithCards = passiveFrames.find(frame => frame.cards === count);
    const passiveWrites = report.writes.filter(write => write.at >= trace.revealAt && write.at <= end);
    report.passive = {
      end, firstFrame: passiveFrames[0], firstWithCards,
      firstFit: passiveFrames.find(frame => frame.fits) ?? null,
      lastFrame: passiveFrames.at(-1),
      identityWriteIds: passiveWrites.filter(({ params: { layout: { viewport: v } } }) =>
        v.x === 0 && v.y === 0 && v.zoom === 1).map(write => write.params.operationId),
      stored: await stored(),
    };
    assert.ok(firstWithCards, "all fixture cards must be measurable during passive viewing");
    assert.ok(firstWithCards.width < 798 || firstWithCards.height < 983,
      "identity must clip the fixture's 800 × 985 bounds");
    assert.ok(report.passive.firstFit && report.passive.lastFrame?.fits, "first reveal must show all nine cards");
    assert.equal(passiveWrites.length, 1, "seed positions and fitted viewport in one first write");
    assert.equal(passiveWrites[0].params.expectedLayoutRevision, 0);
    assert.equal(Object.keys(passiveWrites[0].params.layout.groups).length, 3);
    assert.equal(Object.keys(passiveWrites[0].params.layout.nodes).length, 6);
    assert.deepEqual(report.passive.identityWriteIds, []);
    assert.ok(Math.abs(report.passive.firstFit.viewport.zoom - passiveWrites[0].params.layout.viewport.zoom) < .001);

    await expect.poll(async () => {
      const state = await stored();
      return !!state && !state.layoutDirty && !state.layoutPending;
    }).toBe(true);
    const before = (await sample()).viewport;
    const revision = layout.layoutRevision;
    const writeCount = report.writes.length;
    const { x, y } = await canvas.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return {
        x: Math.round((Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2),
        y: Math.round((Math.max(0, rect.top) + Math.min(innerHeight, rect.bottom)) / 2),
      };
    });
    const expected = { x: before.x + 64, y: before.y + 32, zoom: before.zoom };
    const matches = viewport => ["x", "y", "zoom"].every(name =>
      Math.abs(viewport[name] - expected[name]) < 0.02);
    report.pan = { at: Date.now(), before, expected, revisionBefore: revision };
    await page.mouse.move(x, y);
    await page.mouse.down({ button: "middle" });
    try {
      await expect(canvas).toHaveClass(/is-panning/);
      await page.mouse.move(x + 64, y + 32, { steps: 4 });
      await expect.poll(async () => matches((await sample()).viewport)).toBe(true);
      discovered = true;
      await expect(graph.getByRole("button", { name: "移动机器组 " + extra.name, exact: true })).toBeVisible({ timeout: 10_000 });
      await expect.poll(async () => Boolean((await stored())?.layout.groups[extra.machineId])).toBe(true);
      await page.waitForTimeout(850);
      assert.equal(report.writes.length, writeCount, "machine discovery must not save before a held pan ends");
      await expect(canvas).toHaveClass(/is-panning/);
      await expect.poll(async () => matches((await sample()).viewport)).toBe(true);
    } finally {
      await page.mouse.up({ button: "middle" });
    }
    await expect.poll(async () => matches((await sample()).viewport)).toBe(true);
    await expect.poll(async () => {
      const state = await stored();
      return state && !state.layoutDirty && !state.layoutPending ? state.layout.layoutRevision : null;
    }).toBe(revision + 1);
    await page.waitForTimeout(750);

    const panWrites = report.writes.slice(writeCount);
    assert.equal(panWrites.length, 1);
    const [panWrite] = panWrites;
    assert.equal(panWrite.params.expectedLayoutRevision, revision);
    assert.equal(panWrite.receipt?.operationId, panWrite.params.operationId);
    assert.ok(matches(panWrite.params.layout.viewport));
    assert.ok(panWrite.params.layout.groups[extra.machineId], "pan and discovered position must save together");
    report.pan.stored = await stored();
    assert.deepEqual(report.pan.stored.layout, panWrite.receipt.data);
    assert.equal(report.pan.stored.layout.layoutRevision, revision + 1);
    assert.deepEqual(report.unexpected, []);
    assert.deepEqual(report.pageErrors, []);
  } finally {
    report.browser = await page.evaluate(() => window.__coldGraphViewport?.trace).catch(() => null);
    try {
      if (process.env.AGENTBRIDGE_DEBUG_VIEWPORT) console.log(JSON.stringify(report, null, 2));
    } finally {
      await page.close();
    }
  }
}

module.exports = { checkColdGraphViewport };