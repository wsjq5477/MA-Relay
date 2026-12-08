const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");

function focusPaint(input) {
  return [input, input.closest("label")].filter(Boolean).flatMap(element => {
    const style = getComputedStyle(element);
    const hasOutline = !["none", "hidden"].includes(style.outlineStyle) &&
      parseFloat(style.outlineWidth) > 0 &&
      !["transparent", "rgba(0, 0, 0, 0)"].includes(style.outlineColor);
    return [hasOutline ? style.outline : "", style.boxShadow === "none" ? "" : style.boxShadow];
  });
}

async function checkVerificationAudit(browser, url, checkContrast) {
  const conversationId = "fixture-verification-original";
  const stamp = "2026-12-08T00:00:00.000Z";
  // This audit-only fixture does not mount the separate graph layout subsystem.
  const directory = "";
  const machineName = "Verification fixture machine";
  const answer = "Synthetic reply from the original verification turn.";
  /** @type {import("../src/types").Machine} */
  const machine = {
    machineId: "fixture-machine", name: machineName, kind: "windows",
    platform: "win32", online: true,
  };
  /** @type {import("../src/types").Machine} */
  const otherMachine = {
    machineId: "fixture-other-machine", name: "Other fixture machine",
    kind: "linux", platform: "linux", online: true,
  };
  /** @type {import("../src/types").AgentNode} */
  const node = {
    nodeId: "fixture-node", machineId: machine.machineId, adapter: "acp",
    name: "Fixture ACP", connected: true, online: true, healthy: true,
    busy: false, available: true, executionSupported: true, activeTasks: 0,
    status: "connected",
  };
  /** @type {import("../src/types").Task} */
  const turn = {
    taskId: "fixture-verification-task", executionId: "fixture-verification-execution",
    requestId: "fixture-verification-request", conversationId,
    machineId: machine.machineId, nodeId: node.nodeId, targetAgent: "fixture-agent",
    message: "检查真实回复。", status: "succeeded", verification: true,
    createdAt: stamp, updatedAt: stamp, turn: 1, lastSeq: 1, lastSummary: "",
    result: { message: answer },
  };
  /** @type {import("../src/types").Conversation} */
  const original = {
    conversationId, kind: "verification", canContinue: false,
    machineId: machine.machineId, nodeId: node.nodeId, targetAgent: turn.targetAgent,
    title: "Fixture connection verification", turns: 1, updatedAt: stamp,
    lastTaskId: turn.taskId, items: [turn],
  };
  /** @type {import("../src/types").Snapshot} */
  const snapshot = {
    configured: true, directory, status: { connected: true, connectionState: "connected" },
    machines: [machine, otherMachine], nodes: [node],
    agents: { items: [], revision: 1, connected: true },
    tasks: [],
    conversations: [
      { ...original, items: [{ ...turn, result: undefined }] },
      {
        conversationId: conversationId + "-other-machine", title: "Other machine verification",
        kind: "verification", machineId: otherMachine.machineId,
        targetAgent: "fixture-other-agent", turns: 1, updatedAt: stamp,
      },
    ],
  };
  /** @type {import("../src/types").Preferences} */
  const preferences = { theme: "dark", distribution: "", directory, platform: "win32" };
  const origin = new URL(url).origin;
  const unexpected = [];
  const pageErrors = [];
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  try {
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.route("**/*", async route => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.origin === origin && target.pathname !== "/rpc" && request.method() === "GET") {
        return route.continue();
      }
      if (target.origin === origin && target.pathname === "/rpc" && request.method() === "POST") {
        const { method, params = {} } = request.postDataJSON();
        let result;
        if (method === "preview.preferences") result = preferences;
        if (method === "snapshot") result = snapshot;
        if (method === "ipc" && params.op === "conversation" && params.conversationId === conversationId) {
          result = original;
        }
        if (result) return route.fulfill({ json: { ok: true, result } });
        unexpected.push({ method, op: params.op });
      } else {
        unexpected.push({ method: request.method(), origin: target.origin, path: target.pathname });
      }
      return route.abort();
    });

    await page.goto(url);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.locator(".sidebar").getByRole("button", { name: "会话审计", exact: true }).click();
    const audit = page.locator(".workspace-conversations");
    const scope = audit.locator(".machine-tabs").getByRole("button", { name: machineName, exact: true });
    await scope.click();
    await expect(scope).toHaveAttribute("aria-pressed", "true");
    const search = audit.getByRole("searchbox", { name: "搜索会话" });
    const summary = audit.locator(".workspace-audit-summary");
    const status = summary.getByRole("status");
    const checks = summary.getByRole("checkbox", { name: "显示连接验证记录" });
    const recover = summary.getByRole("button", { name: "显示匹配的连接验证记录" });
    const rows = audit.getByRole("complementary", { name: "会话列表" }).getByRole("button");

    await expect(checks).not.toBeChecked();
    await search.fill(conversationId);
    await expect(rows).toHaveCount(0);
    await expect(status).toContainText("显示 0 个会话，共 1 个。");
    await expect(status).toContainText("连接验证筛选隐藏了 ID 完全匹配的会话。");
    await checks.focus();
    await page.keyboard.press("Tab");
    await expect(recover).toBeFocused();
    await expect(recover).toBeInViewport();
    await checkContrast(page);
    await page.keyboard.press("Enter");

    await expect(checks).toBeFocused();
    await expect(checks).toBeInViewport();
    await expect(summary.locator("input:focus-visible")).toBeChecked();
    const focusedPaint = await checks.evaluate(focusPaint);
    await expect(recover).toHaveCount(0);
    await expect(scope).toHaveAttribute("aria-pressed", "true");
    await expect(search).toHaveValue(conversationId);
    await expect(status).toHaveText("当前机器范围内显示 1 个会话，共 1 个。");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(machineName);
    await page.keyboard.press("Tab");
    await expect(rows).toBeFocused();
    const unfocusedPaint = await checks.evaluate(focusPaint);
    assert.ok(
      focusedPaint.some((value, index) => value && value !== unfocusedPaint[index]),
      "The verification checkbox or its label paints a keyboard focus indicator",
    );
    await page.keyboard.press("Enter");
    await expect(rows).toHaveAttribute("aria-current", "true");
    await expect(audit.locator(".audit-conversation-id code")).toHaveText(conversationId);
    await expect(audit.locator(".workspace-answer-text")).toHaveText(answer);
    await expect(scope).toHaveAttribute("aria-pressed", "true");
    await expect(search).toHaveValue(conversationId);
    assert.deepEqual(unexpected, [], "Only the fixture's read RPCs are permitted");
    assert.deepEqual(pageErrors, []);
  } finally {
    await page.close();
  }
}

module.exports = { checkVerificationAudit };
