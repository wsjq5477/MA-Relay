// desktop/scripts/check-dsh-refresh.cjs
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
const { expect } = require("../node_modules/@playwright/test");

const serviceOrigin = "http://127.0.0.1:3080";
const nodeIdentity = {
  nodeId: "synthetic-dsh-refresh-web",
  name: "Synthetic DSH Web",
  adapter: "dsh-web",
  executable: `${serviceOrigin}/`,
};

function makeDshRefreshNode(seed) {
  assert.ok(seed?.machineId, "Use a preview node owned by an online mock machine");
  return {
    ...seed,
    ...nodeIdentity,
    machineId: seed.machineId,
    online: true,
    removed: false,
  };
}

async function checkDshRefresh(browser, previewOrigin) {
  const preview = new URL(previewOrigin);
  assert.ok(["http:", "https:"].includes(preview.protocol));
  assert.ok(["127.0.0.1", "[::1]", "localhost"].includes(preview.hostname));
  assert.ok(!preview.username && !preview.password);
  const allowedReads = new Set(["preview.preferences", "graphPending", "graphLayout", "mcp.status"]);

  const page = await browser.newPage({
    viewport: { width: 800, height: 600 },
    serviceWorkers: "block",
  });
  let expectedParams;
  const seen = [];
  const unexpected = [];
  let armedReads = 0;
  let releaseRefresh;
  const refreshGate = new Promise(resolve => { releaseRefresh = resolve; });

  const failure = {
    status: 503,
    json: { ok: false, error: { code: "FIXTURE_UNAVAILABLE", message: "Synthetic status read failure" } },
  };
  const success = enabled => ({
    json: {
      ok: true,
      result: {
        items: [{
          connectionId: "synthetic-dsh-refresh-connection",
          adapter: nodeIdentity.adapter,
          executable: nodeIdentity.executable,
          origin: serviceOrigin,
          enabled,
        }],
      },
    },
  });
  const replies = [failure, success(true), failure, success(false)];

  async function reject(route, reason) {
    unexpected.push(reason);
    await route.abort();
  }

  try {
    await page.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== preview.origin) {
        return reject(route, `Unexpected origin: ${url.origin}`);
      }

      if (url.pathname !== "/rpc") {
        if (request.method() === "GET" || request.method() === "HEAD") return route.continue();
        return reject(route, `Unexpected request: ${request.method()} ${url.pathname}`);
      }
      if (request.method() !== "POST") {
        return reject(route, `Unexpected /rpc verb: ${request.method()}`);
      }

      let rpc;
      try {
        rpc = request.postDataJSON();
      } catch {
        return reject(route, "Invalid /rpc JSON");
      }

      const method = rpc?.method;
      if (method === "snapshot") {
        const response = await route.fetch({maxRedirects: 0});
        const json = await response.json();
        const seed = json.result.nodes.find(node => node.online && json.result.machines.some(
          machine => machine.machineId === node.machineId && machine.online,
        ));
        assert.ok(seed, "Mock snapshot needs one online Agent and its online machine");
        const dsh = makeDshRefreshNode(seed);
        expectedParams = { machineId: dsh.machineId, nodeId: dsh.nodeId };
        json.result.nodes = [dsh];
        return route.fulfill({response, json});
      }
      if (method !== "dsh.status") {
        if (!allowedReads.has(method)) return reject(route, `Unexpected RPC: ${String(method)}`);
        return route.continue();
      }

      if (!isDeepStrictEqual(rpc.params, expectedParams)) {
        return reject(route, "dsh.status used unexpected target parameters");
      }
      if (seen.length >= armedReads) {
        return reject(route, "Unexpected extra or automatic dsh.status read");
      }

      const index = seen.length;
      seen.push({ method, params: rpc.params });
      if (index === 2) await refreshGate;
      return route.fulfill(replies[index]);
    });

    await page.goto(preview.origin);
    const configure = page.locator(".inventory-configure");
    await expect(configure).toHaveCount(1);
    armedReads = 1;
    await configure.click();

    const dialog = page.getByRole("dialog", { name: `${nodeIdentity.name} 配置`, exact: true });
    const section = dialog.locator(".settings-dsh");
    await expect(section).toBeAttached();

    for (const disclosure of await dialog.locator("details")
      .filter({ has: page.locator(".settings-dsh") }).all()) {
      if (await disclosure.getAttribute("open") === null) {
        await disclosure.locator(":scope > summary").click();
      }
    }
    await expect(section).toBeVisible();

    const address = section.getByRole("textbox", { name: "DSH 服务地址", exact: true });
    const token = section.getByLabel("DSH 连接 token", { exact: true });
    const button = name => section.getByRole("button", { name, exact: true });
    const save = button("保存 DSH 连接");
    const refresh = button("刷新连接状态");
    const enable = button("启用连接");
    const disable = button("停用连接");
    const toggles = section.locator("button").filter({ hasText: /^(启用连接|停用连接)$/ });
    const liveStatus = section.getByRole("status");
    const history = section.getByText("上次确认的连接状态（历史记录，当前状态未核实）", { exact: true });
    const historicalSelection = section.getByText("节点已加载这条连接。", { exact: true });
    const enabledRow = section.getByText(`${serviceOrigin} · 已启用`, { exact: true });
    const disabledRow = section.getByText(`${serviceOrigin} · 已停用`, { exact: true });

    async function refreshTo(count) {
      assert.equal(seen.length, count - 1);
      await expect(refresh).toBeEnabled();
      armedReads = count;
      await refresh.click();
      await expect.poll(() => seen.length).toBe(count);
    }

    async function expectReadOnly() {
      for (const input of [address, token]) {
        await expect(input).toBeDisabled();
        await expect(input).toHaveValue("");
      }
      await expect(save).toBeDisabled();
      await expect(toggles).toHaveCount(0);
      await expect(refresh).toBeEnabled();
      await save.evaluate(element => element.click());
    }

    const readbackFields = [
      "本次读回记录", "原会话标识", "机器", "DSH 类型", "服务地址", "DSH 安装", "DSH 配置档",
    ];
    const readbackRecord = section.getByRole("textbox", { name: "本地读回记录", exact: true });
    const readbackChoice = field => section.getByRole("combobox", { name: field, exact: true });
    const recordText = (statuses = []) => [
      "DSH 原会话读回记录",
      ...readbackFields.map((field, index) => `${field}：${statuses[index] ?? "未选择"}`),
    ].join("\n");

    async function expectReadbackReset(editable) {
      for (const field of readbackFields) {
        const choice = readbackChoice(field);
        if (editable) await expect(choice).toBeEnabled();
        else await expect(choice).toBeDisabled();
        await expect(choice).toHaveValue("");
      }
      await expect(readbackRecord).toHaveValue(recordText());
    }

    async function openReadbackChecklist() {
      await expect(section.getByText("这里显示 DSH 连接配置的读取状态。原会话读回需要实际观察记录。", { exact: true })).toBeVisible();
      const summary = section.getByText("核对原会话读回", { exact: true });
      const items = section.getByRole("listitem");
      await summary.click();
      await expect(items).toHaveText([
        "只有历史配置或本次读取失败时，将当前配置记为待核实。",
        "用已有的原会话标识核对读回记录，再比对当前配置与读回中都明确记录的机器、DSH 类型和服务地址。",
        "比对原记录与本次读回中的非敏感 DSH 安装和配置档标识。即使机器、类型、地址和会话标识相同，安装或配置档标识不同也记为不匹配；两项均一致才确认此项，缺少可比标识则记为待核实。只记录核对结果和差异字段。",
        "读回缺失、过期或无法确认会话标识时，记为待核实。有明确差异时，记录不匹配的字段。",
      ]);
      await expect(readbackRecord).toBeVisible();
      await expect(readbackRecord).toHaveJSProperty("readOnly", true);
    }

    async function expectHistory() {
      await expect(history).toBeVisible();
      await expect(historicalSelection).toBeVisible();
      await expect(enabledRow).toBeVisible();
      await expectReadOnly();
      await expectReadbackReset(false);
    }

    async function expectConfirmed(row, toggle) {
      await expect(liveStatus).toHaveText(/^当前节点已加载这条连接/);
      await expect(history).toHaveCount(0);
      await expect(row).toBeVisible();
      await expect(address).toBeEnabled();
      await expect(address).toHaveValue(`${serviceOrigin}/`);
      await expect(token).toBeEnabled();
      await expect(token).toHaveValue("");
      await expect(save).toBeEnabled();
      await expect(toggles).toHaveCount(1);
      await expect(toggle).toBeEnabled();
      await expectReadbackReset(true);
    }

    await expect(liveStatus).toHaveText("初次读取连接状态失败，请刷新核对。");
    await expect(history).toHaveCount(0);
    await expect(enabledRow).toHaveCount(0);
    await expectReadOnly();
    await openReadbackChecklist();
    await expectReadbackReset(false);

    await refreshTo(2);
    await expectConfirmed(enabledRow, disable);
    for (const field of readbackFields) await readbackChoice(field).selectOption("checked");
    await expect(readbackRecord).toHaveValue(recordText(readbackFields.map(() => "已核对")));
    await readbackChoice("DSH 安装").selectOption("mismatch");
    await readbackChoice("DSH 配置档").selectOption("unknown");
    const reviewedRecord = recordText([
      "已核对", "已核对", "已核对", "已核对", "已核对", "不匹配", "待核实",
    ]);
    await expect(readbackRecord).toHaveValue(reviewedRecord);
    await readbackRecord.selectText();
    await expect(readbackRecord).toHaveJSProperty("selectionStart", 0);
    await expect(readbackRecord).toHaveJSProperty("selectionEnd", reviewedRecord.length);

    await refreshTo(3);
    await expect(liveStatus).toHaveText("正在读取连接状态…");
    await expectHistory();

    releaseRefresh();
    await expect(liveStatus).toHaveText("连接状态刷新失败，当前状态未核实。");
    await expectHistory();

    await refreshTo(4);
    await expectConfirmed(disabledRow, enable);
    await expect(enabledRow).toHaveCount(0);
    assert.deepEqual(seen, Array.from({ length: 4 }, () => ({
      method: "dsh.status",
      params: expectedParams,
    })));
  } finally {
    releaseRefresh();
    await page.close();
    assert.deepEqual(unexpected, [], "Unexpected preview traffic");
  }
}

module.exports = { checkDshRefresh };
