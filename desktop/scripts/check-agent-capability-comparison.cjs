const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");

async function checkAgentCapabilityComparison(browser, url, screenshot) {
  const origin = new URL(url).origin;
  const page = await browser.newPage({ viewport: { width: 390, height: 850 }, serviceWorkers: "block" });
  const machine = (id, name) => ({ machineId: id, name, kind: "windows", platform: "win32", online: true });
  const a = machine("compare-a", "能力记录机器 A");
  const b = machine("compare-b", "能力记录机器 B");
  const c = { ...machine("compare-c", "已移除机器 C"), removed: true };
  const n = (m, id, name, adapter, extra = {}) => ({
    machineId: m.machineId, nodeId: id, name, adapter, status: "connected", online: true,
    connected: true, executionSupported: true, healthy: true, available: true, busy: false, ...extra,
  });
  const nodes = [
    n(a, "same", "调用不支持", "codex", {
      connectionCapabilities: { execution: true, bridgeMcp: false, mcpClient: true, delegation: true, resume: null },
    }),
    n(b, "same", "使用旧字段调用", "dsh", {
      connectionCapabilities: { execution: true, mcpClient: true, delegation: false, resume: true },
    }),
    n(b, "no-projection", "旧版只有执行字段", "codex"),
    n(a, "old", "替代的旧 Agent", "codex", { supersededBy: "missing-replacement" }),
    n(c, "removed", "移除的 Agent", "dsh"),
    n(a, "foreign", "来源不吻合", "codex", {
      capabilitySource: { kind: "static-adapter", adapterId: "dsh" },
      connectionCapabilities: { execution: true, bridgeMcp: true, delegation: true, resume: true },
    }),
    n(b, "browser", "来源未经确认的超长名称" + "BrowserAgent".repeat(11), "chatgpt-web", {
      connectionCapabilities: { execution: true, bridgeMcp: true, delegation: true, resume: true },
    }),
    n(a, "conflict", "两份不同的记录", "codex", {
      connectionCapabilities: { execution: true, bridgeMcp: true, delegation: true },
    }),
    n(a, "conflict", "两份不同的记录", "codex", {
      connectionCapabilities: { execution: true, bridgeMcp: false, delegation: true, resume: true },
    }),
  ];
  const unexpected = [], errors = [];
  let stale = false;
  try {
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      const clipboard = {
        writes: [],
        writeText(text) {
          this.writes.push(text);
          return new Promise((resolve, reject) => {
            this.finish = ok => ok ? resolve() : reject(new Error("fixture clipboard rejected"));
          });
        },
      };
      Object.defineProperty(navigator, "clipboard", { value: clipboard });
    });
    await page.route("**/*", async route => {
      const req = route.request(), u = new URL(req.url());
      if (u.origin !== origin) { unexpected.push(u.origin); return route.abort(); }
      if (u.pathname !== "/rpc") return route.continue();
      const { method } = req.postDataJSON();
      let result;
      if (method === "preview.preferences") result = { directory: "", platform: "win32", theme: "dark", distribution: "" };
      if (method === "snapshot") {
        if (stale) return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"fixture"}}});
        result = { directory: "", configured: true, machines: [a, b, c], nodes, agents: { revision: 1, connected: true, items: [] }, tasks: [], conversations: [] };
      }
      if (method === "graphPending") result = [];
      if (method === "graphLayout") result = { version: 1, layoutRevision: 1, groups: {}, nodes: {}, viewport: { x: 0, y: 0, zoom: 1 } };
      if (result) return route.fulfill({ json: { ok: true, result } });
      unexpected.push(method); return route.abort();
    });
    await page.goto(url);
    const comparison = page.locator(".agent-capability-comparison");
    const toggle = comparison.locator(":scope > summary");
    await expect(toggle).toBeVisible();
    await expect(comparison.locator("li")).toHaveCount(0);
    await toggle.focus();
    await toggle.press("Enter");
    await expect(toggle).toBeFocused();
    const groupA = comparison.getByRole("region", { name: a.name, exact: true });
    const groupB = comparison.getByRole("region", { name: b.name, exact: true });
    await expect(groupA.getByRole("listitem").filter({ hasText: "调用不支持" }).locator("dd"))
      .toHaveText(["已记录不支持", "已记录支持", "未确认"]);
    await expect(groupB.getByRole("listitem").filter({ hasText: "使用旧字段调用" }).locator("dd"))
      .toHaveText(["已记录支持", "已记录不支持", "已记录支持"]);
    for (const name of ["旧版只有执行字段", "来源不吻合", "来源未经确认的超长名称"]) {
      await expect(comparison.getByRole("listitem").filter({ hasText: name }).locator("dd"))
        .toHaveText(["未确认", "未确认", "未确认"]);
    }
    await expect(comparison.getByText(/替代的旧 Agent|移除的 Agent|已移除机器 C/)).toHaveCount(0);
    await page.getByRole("searchbox", { name: "搜索机器与 Agent" }).fill("没有任何结果");
    await expect(page.locator(".inventory-node")).toHaveCount(0);
    await expect(comparison.getByRole("listitem")).toHaveCount(6);
    const pair = comparison.getByRole("group", { name: "对比两个 Agent" });
    const first = pair.getByRole("combobox", { name: "Agent 1" });
    const second = pair.getByRole("combobox", { name: "Agent 2" });
    const result = pair.locator("dl");
    const copy = pair.getByRole("button", { name: "复制能力摘要" });
    const status = pair.getByRole("status");
    const fallback = pair.getByRole("textbox", { name: "手动复制能力摘要" });
    const evidenceToggle = pair.getByText("查看能力证据", { exact: true });
    const evidence = pair.locator("details > p");
    await expect(evidenceToggle).toHaveCount(0);
    const firstOption = `${a.name} · 调用不支持`;
    const secondOption = `${b.name} · 使用旧字段调用`;
    const emptyFirst = await first.inputValue();
    await first.selectOption({ label: firstOption });
    await expect(result).toHaveCount(0);
    await expect(copy).toHaveCount(0);
    await expect(second.locator("option:disabled").filter({ hasText: firstOption })).toHaveCount(1);
    await second.selectOption({ label: secondOption });
    await expect(result.locator("dt")).toHaveText(["调用 Bridge MCP", "接收 Bridge 委派", "支持会话恢复"]);
    const recordedComparison = [
      "不同 · Agent 1：已记录不支持 · Agent 2：已记录支持",
      "不同 · Agent 1：已记录支持 · Agent 2：已记录不支持",
      "证据不足 · Agent 1：未确认 · Agent 2：已记录支持",
    ];
    await expect(result.locator("dd")).toHaveText(recordedComparison);
    await expect(evidenceToggle).toBeVisible();
    await expect(evidence.first()).toBeHidden();
    await second.focus();
    await page.keyboard.press("Tab");
    await expect(evidenceToggle).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(evidence).toHaveText([
      "Agent 1 · 声明未给出明确结论：支持会话恢复",
      "Agent 1 · 已记录不支持：调用 Bridge MCP",
      "Agent 2 · 已记录不支持：接收 Bridge 委派",
    ]);
    await expect(evidence.first()).toBeVisible();
    await page.keyboard.press("Space");
    await expect(evidence.first()).toBeHidden();
    const summary = [
      "调用 Bridge MCP · Agent 1：已记录不支持 · Agent 2：已记录支持",
      "接收 Bridge 委派 · Agent 1：已记录支持 · Agent 2：已记录不支持",
      "支持会话恢复 · Agent 1：未确认 · Agent 2：已记录支持",
      "仅反映已记录的能力，不代表在线、授权或可运行。",
    ].join("\n");
    assert.deepEqual(await page.evaluate(() => navigator.clipboard.writes), []);
    await copy.press("Enter");
    assert.deepEqual(await page.evaluate(() => navigator.clipboard.writes), [summary]);
    await page.evaluate(() => navigator.clipboard.finish(true));
    await expect(status).toHaveText("已复制能力摘要。");
    await copy.press("Space");
    await expect(copy).toBeDisabled();
    await second.selectOption({ label: `${b.name} · 旧版只有执行字段` });
    await expect(result.locator("dd")).toHaveText([
      "证据不足 · Agent 1：已记录不支持 · Agent 2：未确认",
      "证据不足 · Agent 1：已记录支持 · Agent 2：未确认",
      "证据不足 · Agent 1：未确认 · Agent 2：未确认",
    ]);
    await evidenceToggle.press("Enter");
    await expect(evidence).toHaveText([
      "Agent 1 · 声明未给出明确结论：支持会话恢复",
      "Agent 1 · 已记录不支持：调用 Bridge MCP",
      "Agent 2 · 缺少能力声明：调用 Bridge MCP、接收 Bridge 委派、支持会话恢复",
    ]);
    await expect(copy).toBeEnabled();
    await page.evaluate(async () => {
      navigator.clipboard.finish(true);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expect(status).toBeEmpty();
    await copy.press("Enter");
    await page.evaluate(() => navigator.clipboard.finish(false));
    await expect(status).toHaveText("无法自动复制，请选中摘要并手动复制。");
    await page.keyboard.press("Tab");
    await expect(fallback).toBeFocused();
    const fallbackSummary = [
      "调用 Bridge MCP · Agent 1：已记录不支持 · Agent 2：未确认",
      "接收 Bridge 委派 · Agent 1：已记录支持 · Agent 2：未确认",
      "支持会话恢复 · Agent 1：未确认 · Agent 2：未确认",
      "仅反映已记录的能力，不代表在线、授权或可运行。",
    ].join("\n");
    await expect(fallback).toHaveValue(fallbackSummary);
    assert.equal(await fallback.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), fallbackSummary);
    assert.deepEqual(await page.evaluate(() => navigator.clipboard.writes), [summary, summary, fallbackSummary]);
    assert.ok(await comparison.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (screenshot) await comparison.screenshot({ path: screenshot });
    await page.getByRole("searchbox", { name: "搜索机器与 Agent" }).fill("");
    await first.selectOption({ label: `${a.name} · 两份不同的记录` });
    await second.selectOption({ label: `${a.name} · 来源不吻合` });
    await evidenceToggle.press("Enter");
    await expect(result.locator("dd")).toHaveText([
      "证据不足 · Agent 1：未确认 · Agent 2：未确认",
      "证据不足 · Agent 1：已记录支持 · Agent 2：未确认",
      "证据不足 · Agent 1：未确认 · Agent 2：未确认",
    ]);
    const conflictEvidence = [
      "Agent 1 · 记录相互矛盾：调用 Bridge MCP",
      "Agent 1 · 缺少能力声明：支持会话恢复",
    ];
    await expect(evidence).toHaveText([
      ...conflictEvidence,
      "Agent 2 · 适配器来源不匹配：调用 Bridge MCP、接收 Bridge 委派、支持会话恢复",
    ]);
    await second.selectOption({ label: `${b.name} · 来源未经确认的超长名称${"BrowserAgent".repeat(11)}` });
    await expect(evidence.first()).toBeHidden();
    await evidenceToggle.press("Enter");
    await expect(evidence).toHaveText([
      ...conflictEvidence,
      "Agent 2 · 适配器来源未确认：调用 Bridge MCP、接收 Bridge 委派、支持会话恢复",
    ]);
    await first.selectOption({ label: firstOption });
    await second.selectOption({ label: secondOption });
    const firstValue = await first.inputValue();
    const secondValue = await second.inputValue();
    assert.notEqual(firstValue, secondValue);

    const inventoryStatus = page.getByRole("group", { name: "Agent 状态筛选" });
    await inventoryStatus.getByRole("button", { name: "待设置或异常" }).click();
    await expect(page.locator(".inventory-node")).toHaveCount(0);
    await expect(first).toHaveValue(firstValue);
    await expect(second).toHaveValue(secondValue);
    await expect(result.locator("dd")).toHaveText(recordedComparison);
    assert.ok(await comparison.evaluate(el => el.scrollWidth <= el.clientWidth + 1));

    await first.focus();
    await expect(first).toBeFocused();
    await first.selectOption(emptyFirst);
    await expect(first).toHaveValue(emptyFirst);
    await expect(second).toHaveValue(secondValue);
    await expect(result).toHaveCount(0);
    await first.selectOption({ label: firstOption });
    await expect(result.locator("dd")).toHaveText(recordedComparison);
    await evidenceToggle.press("Enter");

    await page.locator(".machine-tabs").getByRole("button", { name: b.name, exact: true }).click();
    if (!(await toggle.evaluate(el => el.closest("details").open))) await toggle.press("Enter");
    await expect(groupA).toHaveCount(0);
    await expect(groupB.getByRole("listitem")).toHaveCount(3);
    await expect(first).toHaveValue("");
    await expect(second).toHaveValue("");
    await expect(first.locator("option").filter({hasText:firstOption})).toHaveCount(0);
    await expect(result).toHaveCount(0);
    await expect(copy).toHaveCount(0);
    await expect(fallback).toHaveCount(0);
    await expect(evidenceToggle).toHaveCount(0);

    await first.selectOption({ label: secondOption });
    await second.selectOption({ label: `${b.name} · 旧版只有执行字段` });
    await evidenceToggle.press("Enter");
    await expect(evidence.first()).toBeVisible();
    const goal = comparison.getByRole("combobox", { name: "能力目标", exact: true });
    const filter = comparison.getByRole("combobox", { name: "能力证据状态" });
    const clear = comparison.getByRole("button", { name: /^清除证据状态筛选/ });
    const missing = groupB.getByRole("listitem").filter({ hasText: "旧版只有执行字段" });
    const missingValue = await second.inputValue();
    await goal.selectOption("0");
    await expect(clear).toHaveCount(0);
    await filter.selectOption("supported");
    await expect(groupB.getByRole("listitem")).toHaveCount(1);
    await expect(missing).toHaveCount(0);
    await expect(clear).toHaveText("清除证据状态筛选（已隐藏 2 个 Agent）");
    await filter.focus();
    await page.keyboard.press("Tab");
    await expect(clear).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(filter).toBeFocused();
    await expect(filter).toHaveValue("all");
    await expect(clear).toHaveCount(0);
    await expect(goal).toHaveValue("0");
    await expect(first).toHaveValue(secondValue);
    await expect(second).toHaveValue(missingValue);
    await expect(evidence.first()).toBeVisible();
    await expect(groupA).toHaveCount(0);
    await expect(missing.locator("dd").first()).toHaveText("未确认（缺少能力声明）");
    await filter.selectOption("unsupported");
    await expect(comparison.getByRole("listitem")).toHaveCount(0);
    await expect(clear).toBeVisible();
    stale = true;
    await page.getByRole("button", { name: "刷新数据", exact: true }).press("Enter");
    await expect(comparison.getByText("依据上次读取的清单，能力记录可能已变化。")).toBeVisible();
    await expect(clear).toHaveCount(0);
    await expect(groupB.getByRole("listitem")).toHaveCount(3);
    await expect(pair).toHaveCount(0);
    await expect(evidenceToggle).toHaveCount(0);
    await toggle.press("Space");
    await expect(comparison.getByRole("listitem")).toHaveCount(0);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  } finally {
    await page.unrouteAll({ behavior: "wait" });
    await page.close();
  }
}

module.exports = { checkAgentCapabilityComparison };
