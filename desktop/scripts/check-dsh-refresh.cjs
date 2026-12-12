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
const alternateIdentity = {
  ...nodeIdentity,
  nodeId: "synthetic-dsh-refresh-alternate",
  name: "Synthetic DSH Desktop",
  adapter: "dsh-desktop",
  executable: `${serviceOrigin}/alternate`,
};

function makeDshRefreshNode(seed, identity = nodeIdentity) {
  assert.ok(seed?.machineId, "Use a preview node owned by an online mock machine");
  return {
    ...seed,
    ...identity,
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
  let targets;
  let expectedParams;
  const seen = [];
  const unexpected = [];
  let armedReads = 0;
  let armedConfigure = false;
  let releaseRefresh;
  let staleRequest;
  const refreshGate = new Promise(resolve => { releaseRefresh = resolve; });

  const failure = {
    status: 503,
    json: { ok: false, error: { code: "FIXTURE_UNAVAILABLE", message: "Synthetic status read failure" } },
  };
  const success = (target, enabled) => ({
    json: {
      ok: true,
      result: {
        items: [{
          connectionId: "synthetic-dsh-refresh-connection",
          adapter: target.adapter,
          executable: target.executable,
          origin: serviceOrigin,
          enabled,
        }],
      },
    },
  });
  const replies = [failure, true, true, failure, false, true];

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
        targets = [makeDshRefreshNode(seed), makeDshRefreshNode(seed, alternateIdentity)];
        json.result.nodes = targets;
        return route.fulfill({response, json});
      }
      if (method === "dsh.configure" && armedConfigure) {
        armedConfigure = false;
        const target = targets.find(({ nodeId }) => nodeId === expectedParams.nodeId);
        if (!target || !isDeepStrictEqual(rpc.params, { ...expectedParams, adapter: target.adapter, url: serviceOrigin, enabled: false })) {
          return reject(route, "dsh.configure used unexpected target parameters");
        }
        return route.fulfill(success(target, false));
      }
      if (method !== "dsh.status") {
        if (!allowedReads.has(method)) return reject(route, `Unexpected RPC: ${String(method)}`);
        return route.continue();
      }

      const target = targets?.find(({ machineId, nodeId }) => isDeepStrictEqual(rpc.params, { machineId, nodeId }));
      if (!target || (expectedParams && !isDeepStrictEqual(rpc.params, expectedParams))) {
        return reject(route, "dsh.status used unexpected target parameters");
      }
      if (seen.length >= armedReads) {
        return reject(route, "Unexpected extra or automatic dsh.status read");
      }

      expectedParams ??= rpc.params;
      const index = seen.length;
      seen.push({ method, params: rpc.params });
      if (index === 2) {
        staleRequest = request;
        await refreshGate;
      }
      const reply = replies[index];
      return route.fulfill(typeof reply === "boolean" ? success(target, reply) : reply);
    });

    await page.goto(preview.origin);
    const configure = page.locator(".inventory-configure");
    await expect(configure).toHaveCount(2);

    const dialog = page.getByRole("dialog", { name: /^Synthetic DSH (?:Web|Desktop) 配置$/ });
    const section = dialog.locator(".settings-dsh");

    async function openSettings(button) {
      await button.click();
      await expect(section).toBeAttached();
      for (const disclosure of await dialog.locator("details")
        .filter({ has: page.locator(".settings-dsh") }).all()) {
        if (await disclosure.getAttribute("open") === null) {
          await disclosure.locator(":scope > summary").click();
        }
      }
      await expect(section).toBeVisible();
    }

    armedReads = 1;
    await openSettings(configure.first());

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
    const basisFields = ["NEXT 观察依据（操作员标记）", "ACP 观察依据（操作员标记）"];
    const [nextBasis, acpBasis] = basisFields.map(readbackChoice);
    const recordText = (statuses = [], basis = []) => [
      "DSH 原会话读回记录",
      ...readbackFields.map((field, index) => `${field}：${statuses[index] ?? "未选择"}`),
      ...basisFields.map((field, index) => `${field}：${basis[index] ?? "未记录"}`),
    ].join("\n");

    const reconnectFields = [
      "进程分离独立核对", "重连前后的请求", "重连前后的原任务", "是否观察到重复派发", "最终结果返回位置",
    ];

    const reviewToggle = section.getByText("审阅交接清单", { exact: true });
    const review = section.getByRole("region", { name: "原会话交接审阅", exact: true });
    const checklist = review.getByRole("textbox", { name: "交接清单文本", exact: true });
    const scope = review.getByRole("combobox", { name: "核对范围", exact: true });
    const readiness = review.getByRole("region", { name: "操作员核对状态", exact: true });
    const readinessStatus = readiness.locator("[aria-live=polite]");
    const blockers = readiness.getByRole("listitem");
    const comparison = review.getByRole("region", { name: "清单基线比较", exact: true });
    const pinBaseline = comparison.getByRole("button", { name: "固定当前清单为基线", exact: true });
    const replaceBaseline = comparison.getByRole("button", { name: "用当前清单替换基线", exact: true });
    const changes = comparison.locator(":scope > [aria-live=polite]").getByRole("listitem");
    const noChanges = comparison.getByText("操作员标记与基线相同。", { exact: true });
    const agreement = "操作员标记一致";
    const mismatch = "操作员标记不匹配";
    const unresolved = "待核实";
    const unsupplied = "未提供";
    const checklistEvidence = "独立机器验收、结果送达和实际读回需另行取证。";
    const checklistText = (readback = [], reconnect = [], repeat) => [
      "DSH 原会话交接清单（操作员陈述）",
      checklistEvidence,
      "原会话读回",
      ...readbackFields.map((field, index) => `${field}：${readback[index] ?? unsupplied}`),
      "重连观察（可选）",
      ...(reconnect.length ? [
        ...reconnectFields.filter(field => field !== "是否观察到重复派发").map(
          (field, index) => `${field}：${reconnect[index] ?? unsupplied}`,
        ),
        `是否观察到重复派发：${repeat}`,
      ] : ["未提供重连观察"]),
    ].join("\n");

    async function openReview() {
      await reviewToggle.focus();
      await page.keyboard.press("Enter");
      await expect(review).toBeVisible();
      await expect(review.getByRole("heading")).toHaveText(["原会话读回", "重连观察（可选）"]);
      await expect(scope).toHaveValue("");
      await expect(checklist).toHaveJSProperty("readOnly", true);
    }

    async function selectReconnect(choices, labels, baseRecord = recordText()) {
      for (const [index, field] of reconnectFields.entries()) {
        await readbackChoice(field).selectOption(choices[index]);
      }
      await expect(readbackRecord).toHaveValue([
        baseRecord,
        "重连观察",
        ...reconnectFields.map((field, index) => `${field}：${labels[index]}`),
      ].join("\n"));
    }

    async function expectReadbackReset(editable) {
      for (const field of [...readbackFields, ...reconnectFields, ...basisFields]) {
        const choice = readbackChoice(field);
        if (editable) await expect(choice).toBeEnabled();
        else await expect(choice).toBeDisabled();
        await expect(choice).toHaveValue("");
      }
      await expect(readbackRecord).toHaveValue(recordText());
      if (editable) await expect(reviewToggle).toBeVisible();
      else await expect(reviewToggle).toHaveCount(0);
      await expect(review).toBeHidden();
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
      await expect(liveStatus.filter({hasText:/^当前节点已加载这条连接/})).toHaveText(/^当前节点已加载这条连接/);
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
    const disconnected = "曾验证读回，现已断开";
    for (const choice of [nextBasis, acpBasis]) {
      await expect(choice).toBeVisible();
      await expect(choice.locator("option")).toHaveText([
        "未记录", "仅确认安装", "已实际观察原会话读回", disconnected, "能力待核实",
      ]);
    }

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

    const mixedReadback = [...Array(5).fill(agreement), mismatch, unresolved];
    await openReview();
    await expect(checklist).toHaveValue(checklistText(mixedReadback));
    await expect(review.getByText("未提供重连观察", { exact: true })).toBeVisible();
    await expect(review.getByText("未提供 0 项 · 操作员标记不匹配 1 项 · 待核实 1 项 · 操作员标记一致 5 项", { exact: true })).toBeVisible();

    await review.getByRole("button", { name: "前往「DSH 配置档」", exact: true }).press("Enter");
    await expect(readbackChoice("DSH 配置档")).toBeFocused();

    const fullReconnect = ["yes", "yes", "yes", "no", "yes"];
    const fullLabels = ["已独立确认", "同一请求", "同一任务", "未观察到", "仅原会话"];
    await selectReconnect(fullReconnect, fullLabels, reviewedRecord);
    await expect(checklist).toHaveValue(checklistText(mixedReadback, Array(4).fill(agreement), "未观察到"));
    await expect(review.getByText("未提供 0 项 · 操作员标记不匹配 0 项 · 待核实 0 项 · 操作员标记一致 4 项", { exact: true })).toBeVisible();
    await readbackChoice("DSH 安装").selectOption("checked");
    await readbackChoice("DSH 配置档").selectOption("checked");
    await expect(checklist).toHaveValue(checklistText(Array(7).fill(agreement), Array(4).fill(agreement), "未观察到"));
    await expect(review.getByText(`这里记录操作员的核对和观察。${checklistEvidence}`, { exact: true })).toBeVisible();
    await readbackChoice("DSH 安装").selectOption("mismatch");
    await readbackChoice("DSH 配置档").selectOption("unknown");
    await selectReconnect(["no", "no", "no", "yes", "no"], [
      "确认未分离", "不同请求", "不同任务", "已观察到", "其他会话有返回",
    ], reviewedRecord);
    await expect(checklist).toHaveValue(checklistText(mixedReadback, Array(4).fill(mismatch), "已观察到"));
    await selectReconnect(["", "unknown", "no", "unknown", "no"], [
      "未选择", "待核实", "不同任务", "待核实", "其他会话有返回",
    ], reviewedRecord);
    await expect(checklist).toHaveValue(checklistText(mixedReadback, [unsupplied, unresolved, mismatch, mismatch], unresolved));
    await expect(pinBaseline).toBeVisible();
    await expect(noChanges).toHaveCount(0);
    await pinBaseline.click();
    await expect(noChanges).toBeVisible();
    await readbackChoice("DSH 配置档").selectOption("checked");
    await readbackChoice("DSH 安装").selectOption("checked");
    await readbackChoice("进程分离独立核对").selectOption("no");
    await readbackChoice("是否观察到重复派发").selectOption("no");
    await expect(changes).toHaveText([
      "DSH 安装：操作员标记不匹配 → 操作员标记一致",
      "DSH 配置档：待核实 → 操作员标记一致",
      "进程分离独立核对：未提供 → 操作员标记不匹配",
      "是否观察到重复派发：待核实 → 未观察到",
    ]);
    await replaceBaseline.click();
    await expect(noChanges).toBeVisible();
    await expect(changes).toHaveCount(0);

    for (const field of reconnectFields) await readbackChoice(field).selectOption("");
    await token.fill("synthetic-copy-exclusion-marker");
    await expect(readinessStatus).toHaveText("请选择核对范围");
    await expect(blockers).toHaveCount(0);
    await scope.selectOption("readback-reconnect");
    await expect(readinessStatus).toHaveText("有未提供项");
    await expect(blockers).toHaveText(reconnectFields.map(field => `前往「${field}」：未提供`));

    const requestField = "重连前后的请求";
    const repeatField = "是否观察到重复派发";
    await readbackChoice(requestField).selectOption("unknown");
    await expect(readinessStatus).toHaveText("有待核实项");
    await readbackChoice(repeatField).selectOption("yes");
    await expect(readinessStatus).toHaveText("有差异");
    await expect(blockers).toHaveText([
      `前往「${repeatField}」：已观察到`,
      `前往「${requestField}」：待核实`,
      ...reconnectFields.filter(field => field !== requestField && field !== repeatField).map(field => `前往「${field}」：未提供`),
    ]);
    await blockers.first().getByRole("button").focus();
    await page.keyboard.press("Enter");
    await expect(readbackChoice(repeatField)).toBeFocused();

    await scope.selectOption("readback");
    await expect(readinessStatus).toHaveText("操作员标记的核对清单已完成");
    await expect(blockers).toHaveCount(0);
    await expect(checklist).toHaveValue([
      "DSH 原会话交接清单（操作员陈述）",
      checklistEvidence,
      "核对范围：原会话读回",
      "核对状态：操作员标记的核对清单已完成",
      "原会话读回",
      ...readbackFields.map(field => `${field}：${agreement}`),
    ].join("\n"));
    await readbackChoice("DSH 安装").selectOption("mismatch");
    await expect(readinessStatus).toHaveText("有差异");
    await expect(blockers).toHaveText(["前往「DSH 安装」：操作员标记不匹配"]);
    await readbackChoice("DSH 安装").selectOption("checked");
    await scope.selectOption("readback-reconnect");
    await selectReconnect(fullReconnect, fullLabels, recordText(readbackFields.map(() => "已核对")));
    await expect(readinessStatus).toHaveText("操作员标记的核对清单已完成");
    await expect(blockers).toHaveCount(0);

    const peerToggle = comparison.getByText("对比同事清单", { exact: true });
    const peerInput = comparison.getByRole("textbox", { name: "粘贴同事清单 JSON", exact: true });
    const previewPeer = button("预览清单");
    const peerPreview = comparison.getByRole("region", { name: "同事清单预览", exact: true });
    const adoptPeer = button("设为比较基线");
    const cancelPeer = comparison.getByRole("button", { name: "取消", exact: true });
    const peerSource = comparison.getByText("同事清单", { exact: true });
    const clearPeer = button("清除同事基线");
    const exportJson = comparison.getByRole("textbox", { name: "复制用清单 JSON", exact: true });

    async function pastePeer(text) {
      await peerInput.fill(text);
      await previewPeer.press("Enter");
      await expect(peerInput).toHaveValue("");
    }

    await page.setViewportSize({ width: 390, height: 640 });
    await peerToggle.press("Enter");
    await page.evaluate(() => {
      window.dshFixtureStorageWrites = 0;
      for (const method of ["setItem", "removeItem", "clear"]) {
        const original = Storage.prototype[method];
        Storage.prototype[method] = function (...args) {
          window.dshFixtureStorageWrites++;
          return Reflect.apply(original, this, args);
        };
      }
    });
    const currentChecklist = await checklist.inputValue();
    const currentChanges = await changes.allTextContents();
    const fullItems = Object.fromEntries([...readbackFields, ...reconnectFields].map(field => [field, field === repeatField ? "notObserved" : "agreement"]));
    const fullJson = JSON.stringify({ version: 1, scope: "readback-reconnect", items: fullItems });
    await expect(exportJson).toHaveJSProperty("readOnly", true);
    await expect(exportJson).toHaveValue(fullJson);
    const observed = "已实际观察原会话读回";
    const recordWithBasis = (next, acp) => [
      recordText(readbackFields.map(() => "已核对"), [next, acp]),
      "重连观察",
      ...reconnectFields.map((field, index) => `${field}：${fullLabels[index]}`),
    ].join("\n");
    await nextBasis.selectOption("installed");
    await expect(acpBasis).toHaveValue("");
    await acpBasis.selectOption("readback-disconnected");
    await expect(readbackRecord).toHaveValue(recordWithBasis("仅确认安装（读回能力未知）", disconnected));
    await acpBasis.selectOption("readback");
    await expect(nextBasis).toHaveValue("installed");
    await expect(readbackRecord).toHaveValue(recordWithBasis("仅确认安装（读回能力未知）", observed));
    await nextBasis.selectOption("unknown");
    await expect(acpBasis).toHaveValue("readback");
    await expect(readbackRecord).toHaveValue(recordWithBasis("能力待核实", observed));
    await acpBasis.selectOption("unknown");
    await nextBasis.selectOption("readback-disconnected");
    const currentRecord = recordWithBasis(disconnected, "能力待核实");
    await expect(readbackRecord).toHaveValue(currentRecord);
    await readbackRecord.selectText();
    await expect(readbackRecord).toHaveJSProperty("selectionStart", 0);
    await expect(readbackRecord).toHaveJSProperty("selectionEnd", currentRecord.length);
    await expect(checklist).toHaveValue(currentChecklist);
    await expect(exportJson).toHaveValue(fullJson);
    await expect(readinessStatus).toHaveText("操作员标记的核对清单已完成");
    await expect(blockers).toHaveCount(0);
    const items = { ...fullItems, [readbackFields[0]]: "mismatch", [readbackFields[1]]: "unsupplied", [readbackFields[2]]: "unresolved", [repeatField]: "observed" };
    const reordered = JSON.stringify({ items: Object.fromEntries(Object.entries(items).reverse()), scope: "readback-reconnect", version: 1 });
    const invalidPeer = comparison.getByText("清单 JSON 无效或超过 4096 字节。", { exact: true });
    const maxSize = 4096 - Buffer.byteLength(fullJson) + fullJson.length;
    const envelope = (items, version = 1, scope = "readback-reconnect") => JSON.stringify({ version, scope, items });
    for (const invalid of [
      "", "{", "null", "[]", envelope(items, 2), envelope(items, "1"), envelope(items, 1, "other"),
      envelope(null), envelope(Object.values(items)), envelope({ ...items, 机器: {} }),
      envelope({ ...items, 机器: true }), envelope({ ...items, 机器: "checked" }),
      envelope({ ...items, 机器: "observed" }), envelope({ ...items, [repeatField]: "agreement" }),
      envelope({ ...items, [repeatField]: "yes" }), envelope({ ...items, 机器: "synthetic-copy-exclusion-marker" }),
      envelope({ ...items, token: "synthetic-copy-exclusion-marker" }), envelope({ ...items, ["__proto__"]: "agreement" }),
      envelope({ ...items, 机器: undefined }), envelope({ ...items, 机器: undefined, 节点: "agreement" }),
      envelope(items, 1, "readback"), fullJson.replace('"version":1', '"vers\\u0069on":1,"version":1'),
      fullJson.replace('"机器":', '"\\u673a器":"agreement","机器":'), fullJson.padEnd(maxSize + 1),
      JSON.stringify({ version: 1, scope: "readback-reconnect", items, connectionId: nodeIdentity.nodeId }),
    ]) {
      await pastePeer(invalid);
      await expect(invalidPeer).toBeVisible();
      await expect(peerPreview).toHaveCount(0);
      await expect(adoptPeer).toBeDisabled();
    }
    await expect(changes).toHaveText(currentChanges);

    await pastePeer(fullJson.padEnd(maxSize));
    await expect(peerPreview.getByText("操作员标记与同事清单相同。", { exact: true })).toBeVisible();
    await pastePeer(reordered);
    await expect(peerPreview).toContainText("未提供 1 项 · 操作员标记不匹配 1 项 · 待核实 1 项 · 操作员标记一致 8 项 · 已观察到 1 项 · 未观察到 0 项");
    await expect(peerPreview.getByRole("listitem")).toHaveText([
      `本次读回记录：${mismatch} → ${agreement}`,
      `原会话标识：${unsupplied} → ${agreement}`,
      `机器：${unresolved} → ${agreement}`,
      "是否观察到重复派发：已观察到 → 未观察到",
    ]);
    await expect(peerPreview).not.toContainText(/synthetic-|127\.0\.0\.1/);
    await expect(readbackRecord).toHaveValue(currentRecord);
    await expect(checklist).toHaveValue(currentChecklist);
    await expect(readinessStatus).toHaveText("操作员标记的核对清单已完成");
    await expect(blockers).toHaveCount(0);
    await expect(changes).toHaveText(currentChanges);
    await peerInput.fill(fullJson);
    await expect(peerPreview).toHaveCount(0);
    await expect(adoptPeer).toBeDisabled();
    await pastePeer(reordered);
    await cancelPeer.press("Enter");
    await expect(peerPreview).toHaveCount(0);
    await expect(changes).toHaveText(currentChanges);
    await pastePeer(reordered);
    await adoptPeer.press("Enter");
    await expect(peerSource).toBeVisible();
    await expect(changes.last()).toHaveText("是否观察到重复派发：已观察到 → 未观察到");
    await expect(readbackRecord).toHaveValue(currentRecord);
    await expect(checklist).toHaveValue(currentChecklist);
    await replaceBaseline.click();
    await expect(peerSource).toHaveCount(0);
    await expect(noChanges).toBeVisible();
    await pastePeer(reordered);
    await adoptPeer.press("Enter");
    await clearPeer.press("Enter");
    await expect(pinBaseline).toBeVisible();
    await pastePeer(reordered);
    await adoptPeer.press("Enter");
    await pastePeer(reordered);
    await scope.selectOption("readback");
    await expect(peerSource).toHaveCount(0);
    await expect(peerPreview).toHaveCount(0);
    const shortJson = envelope(Object.fromEntries(readbackFields.map(field => [field, "agreement"])), 1, "readback");
    await expect(exportJson).toHaveValue(shortJson);
    await pastePeer(reordered);
    await expect(adoptPeer).toBeDisabled();
    await pastePeer(shortJson);
    await expect(adoptPeer).toBeEnabled();
    await cancelPeer.press("Enter");
    await expect(peerPreview).toHaveCount(0);
    await scope.selectOption("readback-reconnect");
    await pastePeer(reordered);
    await adoptPeer.press("Enter");
    await pastePeer(reordered);
    await expect(review.getByText(`这里记录操作员的核对和观察。${checklistEvidence}`, { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.dshFixtureStorageWrites)).toBe(0);
    await page.setViewportSize({ width: 800, height: 600 });

    await refreshTo(3);
    await expect(liveStatus).toHaveText("正在读取连接状态…");
    await expectHistory();

    await refreshTo(4);
    await expect(liveStatus).toHaveText("连接状态刷新失败，当前状态未核实。");
    await expectHistory();

    await refreshTo(5);
    await expectConfirmed(disabledRow, enable);
    await expect(enabledRow).toHaveCount(0);
    assert.deepEqual(seen, Array.from({ length: 5 }, () => ({
      method: "dsh.status",
      params: expectedParams,
    })));

    await openReview();
    await expect(checklist).toHaveValue(checklistText());
    await expect(pinBaseline).toBeVisible();
    await expect(noChanges).toHaveCount(0);

    await scope.selectOption("readback");
    await expect(readinessStatus).toHaveText("有未提供项");
    await peerToggle.press("Enter");
    await expect(peerInput).toHaveValue("");
    await expect(adoptPeer).toBeDisabled();
    await nextBasis.selectOption("readback");
    await acpBasis.selectOption("installed");
    const freshRecord = recordText([], [observed, "仅确认安装（读回能力未知）"]);
    await expect(readbackRecord).toHaveValue(freshRecord);
    const staleResponse = page.waitForResponse(response => response.request() === staleRequest);
    releaseRefresh();
    await (await staleResponse).finished();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(disabledRow).toBeVisible();
    await expect(enabledRow).toHaveCount(0);
    await expect(scope).toHaveValue("readback");
    await expect(readinessStatus).toHaveText("有未提供项");
    await expect(peerPreview).toHaveCount(0);
    await expect(peerSource).toHaveCount(0);
    await expect(nextBasis).toHaveValue("readback");
    await expect(acpBasis).toHaveValue("installed");
    await expect(readbackRecord).toHaveValue(freshRecord);

    await acpBasis.selectOption("readback");
    await expect(readinessStatus).toHaveText("有未提供项");
    const emptyReadbackJson = envelope(Object.fromEntries(readbackFields.map(field => [field, "unsupplied"])), 1, "readback");
    await expect(exportJson).toHaveValue(emptyReadbackJson);
    await selectReconnect(fullReconnect, fullLabels, recordText([], [observed, observed]));
    await pinBaseline.click();
    await pastePeer(shortJson);
    await adoptPeer.press("Enter");
    await pastePeer(shortJson);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    const alternate = targets.find(target => target.nodeId !== expectedParams.nodeId);
    assert.ok(alternate);
    expectedParams = { machineId: alternate.machineId, nodeId: alternate.nodeId };
    armedReads = 6;
    await openSettings(configure.last());
    await openReadbackChecklist();
    await expectConfirmed(enabledRow, disable);
    await openReview();
    await expect(checklist).toHaveValue(checklistText());
    await expect(pinBaseline).toBeVisible();
    await expect(noChanges).toHaveCount(0);
    await peerToggle.press("Enter");
    await expect(peerInput).toHaveValue("");
    await expect(adoptPeer).toBeDisabled();
    await scope.selectOption("readback");
    await pastePeer(shortJson);
    await adoptPeer.press("Enter");
    await pastePeer(shortJson);
    await nextBasis.selectOption("readback-disconnected");
    await expect(nextBasis).toHaveValue("readback-disconnected");
    await expect(acpBasis).toHaveValue("");
    await expect(readbackRecord).toHaveValue(recordText([], [disconnected]));
    await acpBasis.selectOption("readback");
    await expect(readbackRecord).toHaveValue(recordText([], [disconnected, observed]));
    await acpBasis.selectOption("readback-disconnected");
    await expect(readbackRecord).toHaveValue(recordText([], [disconnected, disconnected]));
    await expect(readinessStatus).toHaveText("有未提供项");
    await expect(exportJson).toHaveValue(emptyReadbackJson);
    await nextBasis.selectOption("installed");
    await expect(acpBasis).toHaveValue("readback-disconnected");
    await expect(readbackRecord).toHaveValue(recordText([], ["仅确认安装（读回能力未知）", disconnected]));
    await acpBasis.selectOption("unknown");
    await expect(readbackRecord).toHaveValue(recordText([], ["仅确认安装（读回能力未知）", "能力待核实"]));
    armedConfigure = true;
    await disable.click();
    await expectConfirmed(disabledRow, enable);
    await openReview();
    await expect(pinBaseline).toBeVisible();
    await peerToggle.press("Enter");
    await expect(peerSource).toHaveCount(0);
    await expect(adoptPeer).toBeDisabled();
    assert.deepEqual(seen.slice(5), [{ method: "dsh.status", params: expectedParams }]);
  } finally {
    releaseRefresh();
    await page.close();
    assert.deepEqual(unexpected, [], "Unexpected preview traffic");
  }
}

module.exports = { checkDshRefresh };
