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
  ];
  const unexpected = [], errors = [];
  try {
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const req = route.request(), u = new URL(req.url());
      if (u.origin !== origin) { unexpected.push(u.origin); return route.abort(); }
      if (u.pathname !== "/rpc") return route.continue();
      const { method } = req.postDataJSON();
      let result;
      if (method === "preview.preferences") result = { directory: "", platform: "win32", theme: "dark", distribution: "" };
      if (method === "snapshot") result = { directory: "", configured: true, machines: [a, b, c], nodes,
        agents: { revision: 1, connected: true, items: [] }, tasks: [], conversations: [] };
      if (result) return route.fulfill({ json: { ok: true, result } });
      unexpected.push(method); return route.abort();
    });
    await page.goto(url);
    const comparison = page.locator(".agent-capability-comparison");
    const toggle = comparison.locator("summary");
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
    await expect(comparison.getByRole("listitem")).toHaveCount(5);
    const pair = comparison.getByRole("group", { name: "对比两个 Agent" });
    const first = pair.getByRole("combobox", { name: "Agent 1" });
    const second = pair.getByRole("combobox", { name: "Agent 2" });
    const result = pair.locator("dl");
    const firstOption = `${a.name} · 调用不支持`;
    const secondOption = `${b.name} · 使用旧字段调用`;
    const emptyFirst = await first.inputValue();
    await first.selectOption({ label: firstOption });
    await expect(result).toHaveCount(0);
    await expect(second.locator("option:disabled").filter({ hasText: firstOption })).toHaveCount(1);
    await second.selectOption({ label: secondOption });
    await expect(result.locator("dt")).toHaveText(["调用 Bridge MCP", "接收 Bridge 委派", "支持会话恢复"]);
    const recordedComparison = [
      "不同 · Agent 1：已记录不支持 · Agent 2：已记录支持",
      "不同 · Agent 1：已记录支持 · Agent 2：已记录不支持",
      "证据不足 · Agent 1：未确认 · Agent 2：已记录支持",
    ];
    await expect(result.locator("dd")).toHaveText(recordedComparison);
    await second.selectOption({ label: `${b.name} · 旧版只有执行字段` });
    await expect(result.locator("dd")).toHaveText([
      "证据不足 · Agent 1：已记录不支持 · Agent 2：未确认（缺少能力声明）",
      "证据不足 · Agent 1：已记录支持 · Agent 2：未确认（缺少能力声明）",
      "证据不足 · Agent 1：未确认 · Agent 2：未确认（缺少能力声明）",
    ]);
    assert.ok(await comparison.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (screenshot) await comparison.screenshot({ path: screenshot });
    await page.getByRole("searchbox", { name: "搜索机器与 Agent" }).fill("");
    await second.selectOption({ label: secondOption });
    const firstValue = await first.inputValue();
    const secondValue = await second.inputValue();
    assert.notEqual(firstValue, secondValue);

    const status = page.getByRole("group", { name: "Agent 状态筛选" });
    await status.getByRole("button", { name: "待设置或异常" }).click();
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

    await page.locator(".machine-tabs").getByRole("button", { name: b.name, exact: true }).click();
    if (!(await toggle.evaluate(el => el.closest("details").open))) await toggle.press("Enter");
    await expect(groupA).toHaveCount(0);
    await expect(groupB.getByRole("listitem")).toHaveCount(3);
    await expect(first).toHaveValue("");
    await expect(second).toHaveValue("");
    await expect(first.locator("option").filter({hasText:firstOption})).toHaveCount(0);
    await expect(result).toHaveCount(0);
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
