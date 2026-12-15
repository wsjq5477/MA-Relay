// Production renderer + disposable Coordinator. Synthetic history; no native/model execution.
const { checkConversationMachineScope } = require("./check-conversation-machine-scope.cjs");
const { checkTaskSource } = require("./check-task-source.cjs");
const { checkOriginalDelegation } = require("./check-original-delegation.cjs");
const { checkDelegationHistory } = require("./check-delegation-history.cjs");
const { checkDelegationEvidenceExplain } = require("./check-delegation-evidence-explain.cjs");
const { checkDelegationActivityBoard, checkDelegationRouteFocus } = require("./check-delegation-activity-board.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, expect } = require("../node_modules/@playwright/test");
const { checkAddMachineFocus } = require("./check-add-machine-focus.cjs");
const { checkDetailFreshness } = require("./check-detail-freshness.cjs");
const { checkTaskDetailSync } = require("./check-task-detail-sync.cjs");
const { checkAuditFocus } = require("./check-audit-focus.cjs");
const { checkCopyFallback } = require("./check-copy-id-fallback.cjs");
const { checkAuditReceipt } = require("./check-audit-receipt.cjs");
const { checkDelegationPreflight } = require("./check-delegation-preflight.cjs");
const { checkSshReadOnlyDetails } = require("./check-ssh-readonly-details.cjs");
const { checkTeamDependencyEvidence } = require("./check-team-dependency-evidence.cjs");
const { checkTeamDependencyPath } = require("./check-team-dependency-path.cjs");
const { checkTeamStopTriage } = require("./check-team-stop-triage.cjs");
const { checkInventoryAdapterView } = require("./check-inventory-adapter-view.cjs");
const { checkAuditPresets } = require("./check-audit-presets.cjs");
const { checkAuditTimeRange } = require("./check-audit-time-range.cjs");
const { checkAuditMetadataCsv } = require("./check-audit-metadata-csv.cjs");
const { checkTeamTaskQuickFind } = require("./check-team-task-quick-find.cjs");
const { checkAgentCapabilityComparison } = require("./check-agent-capability-comparison.cjs");
const { checkAuditConversationReference } = require("./check-audit-conversation-reference.cjs");
const { checkConversationTurnFinder } = require("./check-conversation-turn-finder.cjs");
const { checkConversationLocator } = require("./check-conversation-locator.cjs");
const { checkTeamContextCoverage } = require("./check-team-context-coverage.cjs");
const { checkAgentCompatibilityGoal } = require("./check-agent-compatibility-goal.cjs");
const { checkAgentAuditScope } = require("./check-agent-audit-scope.cjs");
const { checkAuditComparison } = require("./check-audit-comparison.cjs");
const { checkAuditBookmarks } = require("./check-audit-bookmarks.cjs");
const { checkExactTaskLocator } = require("./check-exact-task-locator.cjs");
const { checkOriginalAgentNavigation } = require("./check-original-agent-navigation.cjs");
const { checkInventoryFavorites } = require("./check-inventory-favorites.cjs");
const { checkLocalAgentAliases } = require("./check-local-agent-aliases.cjs");
const { checkTaskTimelineMilestones } = require("./check-task-timeline-milestones.cjs");
const { checkTaskTimelineObservedSpans } = require("./check-task-timeline-observed-spans.cjs");
const { checkTaskStageReceipt } = require("./check-task-stage-receipt.cjs");
const { checkMcpReadinessCopy } = require("./check-mcp-readiness-copy.cjs");
const { checkMarkdownNotePreview } = require("./check-markdown-note-preview.cjs");
const { checkMemoryManifestPreview } = require("./check-memory-manifest-preview.cjs");
const { checkAcpBundlePeek, checkWorkflowRecipePreview, checkWorkflowFilePreview, checkWorkflowDraftBuilder, checkWorkflowDraftPanePreview, checkWorkflowDraftPrompts } = require("./check-offline-preview-tools.cjs");
const { checkMcpRecoveryPlan } = require("./check-mcp-recovery-plan.cjs");
const { checkTeamAcceptanceReadiness } = require("./check-team-acceptance-readiness.cjs");
const { checkTeamAcceptanceReceipt } = require("./check-team-acceptance-receipt.cjs");
const { checkTeamArtifactProvenance } = require("./check-team-artifact-provenance.cjs");
const { checkLocalChecksumVerify } = require("./check-local-checksum-verify.cjs");
const { checkFileDigestHandoff } = require("./check-file-digest-handoff.cjs");
const { checkTeamReviewByOwner } = require("./check-team-review-by-owner.cjs");
const { checkTeamRunPicker } = require("./check-team-run-picker.cjs");
const { checkTeamRecentWork } = require("./check-team-recent-work.cjs");
const { checkTeamLocalHandoff } = require("./check-team-local-handoff.cjs");
const { checkMcpCopyIdentity } = require("./check-mcp-copy-identity.cjs");
const { checkDshRefresh } = require("./check-dsh-refresh.cjs");
const { checkBrowserStatusRecovery } = require("./check-browser-status-recovery.cjs");
const { checkTeamMessageHistory } = require("./check-team-message-history.cjs");
const { checkTeamAttemptMessages } = require("./check-team-attempt-messages.cjs");
const { checkTeamExactTask } = require("./check-team-exact-task.cjs");
const { checkColdGraphViewport } = require("./check-cold-graph-viewport.cjs");
const { checkMissingMachineScope } = require("./check-missing-machine-scope.cjs");
const { checkMachinePins } = require("./check-machine-pins.cjs");
const { checkManagementMachineScope } = require("./check-management-machine-scope.cjs");
const { checkDeferredSettings } = require("./check-deferred-settings.cjs");
const { checkInventoryReveal } = require("./check-inventory-reveal.cjs");
const { checkHiddenGraphLayout } = require("./check-hidden-graph-layout.cjs");
const { checkDeferredGraphCanvas } = require("./check-deferred-graph-canvas.cjs");
const { checkGraphNeighborLens } = require("./check-graph-neighbor-lens.cjs");
const { checkGraphDrag } = require("./check-graph-drag.cjs");
const { checkGraphFilterViewport } = require("./check-graph-filter-viewport.cjs");
const { checkVerificationAudit } = require("./check-verification-audit.cjs");
const { startPreview } = require("./preview-ui.cjs");

const outputIndex = process.argv.indexOf("--output");
if (outputIndex < 0 || !process.argv[outputIndex + 1]) {
  throw new Error(
    "Supply a fresh evidence directory with --output <directory>.",
  );
}
const out = path.resolve(process.argv[outputIndex + 1]);
assert(
  !fs.existsSync(path.join(out, "report.json")),
  "Keep previous evidence; choose a fresh output directory.",
);
const captureOnly = process.argv.includes("--capture-only");
const report = {
  date: new Date().toISOString(),
  version: require("../package.json").version,
  environment:
    "Windows / Chromium / production renderer / disposable Coordinator / synthetic history",
  status: "running",
  modelCalls: 0,
  checks: [],
  unverified: [],
  contrast: [],
  fonts: [],
  externalRequests: [],
  screenshots: [],
  pageErrors: [],
};
let preview, browser, page;

async function navigate(label) {
  await page
    .locator(".sidebar")
    .getByRole("button", { name: label, exact: true })
    .click();
}

async function checkTaskTimeline(compareBaseline = false) {
  const longHistory = [
    { kind: "accepted" },
    { kind: "started" },
    ...Array.from({ length: 120 }, (_, i) => ({
      kind: "progress", text: `正在检查第 ${i + 1} 个文件。`,
    })),
    { kind: "progress", text: "工具 Read · src/relay.ts" },
    { kind: "output", text: "已读取 src/relay.ts" },
    { kind: "waiting", text: "等待文件修改授权。" },
    { kind: "unknown", reason: "连接中断，等待沿原请求核对执行结果。" },
  ];
  const failure = [
    { kind: "accepted" },
    { kind: "started" },
    { kind: "failed", error: { message: "Adapter exited with code 2" } },
  ];
  const eventsById = {
    "preview-task-1": longHistory,
    "preview-task-2": [],
    "preview-task-3": failure,
  };
  const stamp = Date.parse("2026-12-08T03:00:00Z");
  const streamText = (number) => `${number <= 201 ? "First batch · " : ""}Stream entry ${number}.`;
  const stream = Array.from({ length: 5000 }, (_, index) => ({
    kind: "progress", text: streamText(index + 1),
  }));
  let appended = false;
  function advanceStream(task) {
    task.updatedAt = new Date(Date.parse(task.updatedAt) + 1000).toISOString();
    task.lastSeq = stream.length;
  }
  const timelinePage = await browser.newPage();
  timelinePage.on("pageerror", (error) => report.pageErrors.push(error.message));
  const origin = new URL(preview.url).origin;
  const calls = [];
  const external = [];

  try {
    await timelinePage.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        external.push(url.href);
        return route.abort();
      }
      if (url.pathname !== "/rpc") return route.continue();

      const { method, params } = route.request().postDataJSON();
      calls.push({ method, params });
      const taskRead = method === "ipc" && params.op === "task";
      const streamSnapshot = method === "snapshot" && appended;
      if (!taskRead && !streamSnapshot) return route.continue();

      const response = await route.fetch();
      const reply = await response.json();
      if (streamSnapshot) {
        const task = reply.result.tasks.find(({ taskId }) => taskId === "preview-task-1");
        assert.ok(task);
        advanceStream(task);
        return route.fulfill({ response, json: reply });
      }
      const entries = eventsById[params.taskId];
      assert.ok(reply.ok && entries);
      assert.equal(reply.result.taskId, params.taskId);
      const events = entries.map((event, index) => ({
        seq: index + 1,
        timestamp: new Date(stamp + index * 1000).toISOString(),
        event,
      }));
      const result = { ...reply.result, events, lastSeq: events.length };
      if (appended && params.taskId === "preview-task-1") advanceStream(result);
      return route.fulfill({ response, json: { ...reply, result } });
    });

    async function goToAudit(url) {
      await timelinePage.goto(url);
      await timelinePage.locator(".sidebar")
        .getByRole("button", { name: "执行审计", exact: true }).click();
    }
    await goToAudit(preview.url);

    const detail = timelinePage.getByRole("dialog", { name: "任务详情" });
    const timeline = detail.getByRole("region", { name: "执行事件" });
    const status = timeline.getByRole("status");
    const rows = timeline.locator(".event");
    const filter = timeline.getByRole("combobox", { name: "筛选事件类型" });
    const search = timeline.getByRole("searchbox", { name: "搜索执行事件" });
    const requestId = detail.locator(".task-audit-request-id code");

    async function open(index, count) {
      await timelinePage.getByRole("searchbox", { name: "搜索任务" }).fill(`preview-task-${index}`);
      await timelinePage.getByRole("list", { name: "原任务列表" }).getByRole("button").click();
      await expect(requestId).toHaveText(`preview-request-${index}`);
      await detail.getByRole("button", { name: /^执行过程/ }).click();
      await expect(rows).toHaveCount(count);
    }

    await open(1, 126);
    await expect(filter).toHaveValue("all");
    await expect(rows.first().locator("small")).toContainText("已接收");
    await expect(rows.nth(124).locator("small")).toContainText("等待处理");
    await expect(rows.last().locator("small")).toContainText("结果待核对");
    await filter.selectOption("activity");
    await expect(status).toHaveText("显示 122 条，共 126 条。");
    await search.fill("  SRC/RELAY.TS  ");
    await expect(rows.locator("pre")).toHaveText(["工具 Read · src/relay.ts", "已读取 src/relay.ts"]);
    await search.fill("  READ  ");
    await expect(rows.locator("pre")).toHaveText(["工具 Read · src/relay.ts"]);

    await filter.selectOption("outcomes");
    await expect(rows).toHaveCount(0);
    await expect(status).toHaveText("没有匹配的执行事件。共 126 条。");
    await search.fill("连接中断");
    await expect(rows.locator("pre")).toHaveText(["连接中断，等待沿原请求核对执行结果。"]);
    await detail.getByRole("button", { name: "清除事件筛选" }).click();
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await expect(filter).toHaveValue("all");
    await expect(rows).toHaveCount(126);
    await expect(requestId).toHaveText("preview-request-1");

    const close = detail.getByRole("button", { name: "关闭任务详情" });
    await close.click();
    await open(2, 0);
    await expect(status).toHaveText("暂无执行事件。");
    await expect(filter).toHaveCount(0);
    await close.click();

    await open(3, 3);
    await expect(filter).toHaveValue("all");
    await filter.selectOption("outcomes");
    await search.fill(" CODE 2 ");
    await expect(rows.locator("pre")).toHaveText(["Adapter exited with code 2"]);
    await close.click();

    eventsById["preview-task-1"] = stream;
    const evidence = report.largeTaskTimeline = { fixtureEvents: stream.length, before: null };
    const countDOM = async () => ({
      rows: await rows.count(),
      rowElements: await timeline.locator(".event-list *").count(),
    });
    if (compareBaseline && process.env.AGENTBRIDGE_UI_BASELINE) {
      await goToAudit(new URL("/__before/", preview.url).href);
      await open(1, 5000);
      evidence.before = await countDOM();
      assert.deepEqual(evidence.before, { rows: 5000, rowElements: 25000 });
      await goToAudit(preview.url);
    } else if (compareBaseline) {
      report.unverified.push("Task timeline baseline DOM counts require --task-timeline-only with the original renderer build");
    }

    await open(1, 200);
    evidence.after = await countDOM();
    assert.deepEqual(evidence.after, { rows: 200, rowElements: 1000 });
    await expect(status).toHaveText("显示第 1–200 条，符合筛选 5000 条，共 5000 条。");
    await expect(rows.first().locator("pre")).toHaveText(streamText(1));
    await expect(rows.last().locator("pre")).toHaveText(streamText(200));
    const next = timeline.getByRole("button", { name: "下一页", exact: true });
    const previous = timeline.getByRole("button", { name: "上一页", exact: true });
    await next.press("Enter");
    await expect(rows.first().locator("pre")).toHaveText(streamText(201));

    stream.push({ kind: "progress", text: streamText(5001) });
    appended = true;
    await expect(status).toHaveText("显示第 201–400 条，符合筛选 5001 条，共 5001 条。");
    await expect(rows).toHaveCount(200);
    await expect(rows.first().locator("pre")).toHaveText(streamText(201));
    await expect(rows.last().locator("pre")).toHaveText(streamText(400));
    await expect(next).toBeFocused();
    const latest = timeline.getByRole("button", { name: "跳到最新", exact: true });
    await latest.press("Enter");
    await expect(rows.locator("pre")).toHaveText([streamText(5001)]);
    await expect(latest).toBeFocused();
    await search.fill("  ENTRY 5001.  ");
    await expect(rows.locator("pre")).toHaveText([streamText(5001)]);
    await expect(search).toBeFocused();
    await expect(requestId).toHaveText("preview-request-1");

    await search.fill(" FIRST BATCH ");
    await expect(rows).toHaveCount(200);
    await next.press("Enter");
    await expect(rows.locator("pre")).toHaveText([streamText(201)]);
    await expect(next).toHaveAttribute("aria-disabled", "true");
    await expect(next).toBeFocused();
    await previous.press("Enter");
    await expect(rows).toHaveCount(200);
    await expect(previous).toBeFocused();
    report.checks.push("Task timeline: 5,000 loaded events, bounded DOM, ordered keyboard paging, append stability, and search beyond the visible page");

    assert.deepEqual(external, []);
    assert.deepEqual(calls.filter(({ method, params }) =>
      method === "ipc" ? params.op !== "task" :
        ["nodeRequest", "team.execute", "replyPermission", "cancelTask"].includes(method),
    ), []);
    assert.deepEqual([...new Set(calls.filter(({ method }) => method === "ipc")
      .map(({ params }) => params.taskId))], Object.keys(eventsById));

    report.checks.push("Task timeline: 126 ordered events, activity and outcomes, tool and diagnostic search, empty states, reset, and original task reads");
  } finally {
    await timelinePage.close();
  }
}

async function capture(name) {
  await expect(page.locator(".workbench")).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const overflow = await page.evaluate(() => {
    const content = document.querySelector(".main > .content");
    return {
      document: document.documentElement.scrollWidth > innerWidth + 1,
      content: content.scrollWidth > content.clientWidth + 1,
    };
  });
  assert.deepEqual(
    overflow,
    { document: false, content: false },
    `${name}: horizontal overflow`,
  );
  const file = `${name}.png`;
  await page.screenshot({ path: path.join(out, file), animations: "disabled" });
  report.screenshots.push({ file, viewport: page.viewportSize(), overflow });
}

async function checkLargeAudit() {
  const total = 525;
  const deep = total - 1;
  const taskId = "large-task-" + deep;
  const requestId = "large-request-" + deep + "-" + "x".repeat(240);
  const executionId = "large-execution-" + deep;
  const conversationId = "large-conversation-" + deep;
  const title = (index) => index === deep
    ? "合成历史任务 " + index + " · " + "原执行记录".repeat(24)
    : "合成历史任务 " + index + " · 引用 " + executionId;
  const refreshedSummary = "预览已刷新第 51 条记录。";
  const initialAgent = "Deep audit history agent";
  const newAgent = "Renamed historical audit agent";
  const newMachine = "Renamed execution audit machine";
  const auditPage = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  auditPage.on("pageerror", (error) => report.pageErrors.push(error.message));

  try {
    let history;
    let refreshed = false;
    let renamed = false;
    let auditCalls;
    await auditPage.addInitScript(() => {
      const normalize = String.prototype.toLocaleLowerCase;
      window.auditFixtureNormalizations = 0;
      String.prototype.toLocaleLowerCase = function(...args) {
        if (String(this).startsWith("合成历史任务 ")) window.auditFixtureNormalizations++;
        return normalize.apply(this, args);
      };
    });
    const normalizations = () => auditPage.evaluate(() => window.auditFixtureNormalizations);
    await auditPage.route("**/rpc", async (route) => {
      const request = route.request().postDataJSON();
      auditCalls?.push(request);
      const { method, params } = request;
      if (method === "ipc" && params.op === "task" && params.taskId === taskId) {
        return route.fulfill({ json: { ok: true, result: history[deep] } });
      }
      if (method !== "snapshot") return route.continue();
      const response = await route.fetch();
      const payload = await response.json();
      if (!history) {
        const original = payload.result.tasks.find(task => task.taskId === "preview-task-1");
        assert.ok(original, "A preview task supplies the machine and node identities");
        const statuses = ["succeeded", "running", "failed", "cancelled", "unknown"];
        const stamp = Date.parse(original.updatedAt);
        history = Array.from({ length: total }, (_, index) => ({
          ...original,
          taskId: "large-task-" + index,
          ...(index === deep ? { nodeId: "deep-audit-history-agent" } : {}),
          requestId: index === deep ? requestId : "large-request-" + index,
          executionId: "large-execution-" + index,
          conversationId: "large-conversation-" + index,
          message: title(index),
          status: statuses[index % statuses.length],
          updatedAt: new Date(stamp - index * 1000).toISOString(),
          lastSummary: "",
        }));
      }
      payload.result.nodes = [...payload.result.nodes, { ...payload.result.nodes[0], nodeId: "deep-audit-history-agent", machineId: history[deep].machineId, name: renamed ? newAgent : initialAgent, removed: true }];
      if (renamed) payload.result.machines = payload.result.machines.map(machine =>
        machine.machineId === history[deep].machineId ? { ...machine, name: newMachine } : machine,
      );
      payload.result.tasks = history.map((task, index) =>
        refreshed && index === 50 ? { ...task, lastSummary: refreshedSummary } : task,
      ).reverse();
      return route.fulfill({ response, json: payload });
    });

    const audit = auditPage.locator(".execution-audit");
    const rows = audit.locator(".audit-records li > button");
    const states = audit.getByRole("group", { name: "按任务状态筛选" });
    const status = audit.getByRole("status");
    const search = audit.getByRole("searchbox", { name: "搜索任务" });
    const more = audit.getByRole("button", { name: /^再显示 \d+ 个任务$/ });
    const all = states.getByRole("button", { name: /全部/ });
    const finished = states.getByRole("button", { name: /已完成/ });

    async function openAudit(url, mounted) {
      await auditPage.goto(url);
      await auditPage.locator(".sidebar").getByRole("button", { name: "执行审计", exact: true }).click();
      await expect(rows).toHaveCount(mounted);
      await expect(states.locator("button span")).toHaveText(["525", "105", "105", "105", "210"]);
      return { initialRows: await rows.count() };
    }

    async function findExact(id) {
      await search.fill(" " + id.toUpperCase() + " ");
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(title(deep));
      return await rows.count();
    }

    const evidence = { fixtureRows: total, baseline: null };
    report.largeAudit = evidence;
    if (process.env.AGENTBRIDGE_UI_BASELINE) {
      evidence.baseline = await openAudit(new URL("/__before/", preview.url).href, total);
      evidence.baseline.exactRequestRows = await findExact(requestId);
    } else {
      report.unverified.push("Large-audit baseline DOM count and exact-ID lookup require a baseline renderer build");
    }

    evidence.candidate = await openAudit(preview.url, 50);
    auditCalls = [];
    await expect(status).toHaveText("当前机器范围内显示 50 个任务，符合筛选 525 个，共 525 个。");
    await expect(rows.first()).toContainText(title(0));
    await expect(rows.filter({ hasText: title(deep) })).toHaveCount(0);
    const initialNormalizations = await normalizations();
    assert.ok(initialNormalizations >= total);
    await search.fill(initialAgent.toLowerCase());
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(title(deep));
    await search.fill("");
    await expect(rows).toHaveCount(50);
    evidence.candidate.warmTitleNormalizations = (await normalizations()) - initialNormalizations;
    assert.equal(evidence.candidate.warmTitleNormalizations, 0,
      "searching an unchanged snapshot must reuse normalized task titles");

    await search.fill(initialAgent.toLowerCase());
    await expect(rows).toHaveCount(1);
    renamed = true;
    await expect(rows).toHaveCount(0);
    await search.fill(newAgent.toLowerCase());
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(title(deep));
    await expect(rows).toContainText(newMachine);
    await search.fill(newMachine.toLowerCase());
    await expect(rows).toHaveCount(50);
    await expect(rows.first()).toContainText(title(0));
    await search.fill("");
    await expect(rows).toHaveCount(50);

    await more.focus();
    await more.press("Enter");
    await expect(rows).toHaveCount(100);
    await expect(rows.nth(50)).toBeFocused();
    await expect(rows.nth(50)).toContainText(title(50));
    const beforeMetadataRefresh = await normalizations();
    refreshed = true;
    await expect(rows.nth(50)).toContainText(refreshedSummary);
    assert.equal(await normalizations(), beforeMetadataRefresh,
      "updating a task summary does not re-normalize unchanged titles");
    await expect(rows).toHaveCount(100);
    await expect(rows.nth(50)).toBeFocused();
    await auditPage.keyboard.press("Tab");
    await expect(rows.nth(51)).toBeFocused();

    await finished.click();
    await expect(rows).toHaveCount(50);
    await expect(status).toHaveText("当前机器范围内显示 50 个任务，符合筛选 105 个，共 525 个。");
    await more.press("Enter");
    await expect(rows).toHaveCount(100);
    await expect(more).toHaveText("再显示 5 个任务");
    await more.press("Enter");
    await expect(rows).toHaveCount(105);
    await expect(rows.nth(100)).toBeFocused();
    await expect(more).toHaveCount(0);

    await search.fill("missing-large-request");
    await audit.getByRole("button", { name: "清除搜索和状态筛选", exact: true }).press("Enter");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(all).toHaveAttribute("aria-pressed", "true");
    await expect(rows).toHaveCount(50);
    await finished.click();

    await search.fill(executionId);
    await expect(rows).toHaveCount(50);
    await expect(status).toContainText("当前状态隐藏了 1 个 ID 完全匹配的任务。");
    await audit.getByRole("button", { name: "查看范围内全部状态" }).press("Enter");
    await expect(all).toBeFocused();
    await expect(search).toHaveValue(executionId);
    await expect(rows).toHaveCount(50);
    await expect(rows.first()).toContainText(title(deep));
    await expect(states.locator("button span")).toHaveText(["525", "105", "105", "105", "210"]);

    evidence.candidate.exactRequestRows = await findExact(requestId);
    await findExact(taskId);
    await findExact(conversationId);
    await search.press("Escape");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(rows).toHaveCount(50);

    await auditPage.setViewportSize({ width: 390, height: 750 });
    await expect(audit.locator(".audit-record-head")).toBeHidden();
    await expect(more).toBeVisible();
    assert.ok(await audit.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
    await findExact(requestId);
    await rows.press("Enter");
    const detail = auditPage.getByRole("dialog", { name: "任务详情" });
    await expect(detail.locator(".task-audit-origin dd")).toHaveText(requestId);
    await expect.poll(() => auditCalls.some(({ method, params }) =>
      method === "ipc" && params.op === "task" && params.taskId === taskId
        && params.machineId === history[deep].machineId,
    )).toBe(true);
    await auditPage.keyboard.press("Escape");
    await expect(detail).toHaveCount(0);
    await expect(rows).toBeFocused();

    await auditPage.setViewportSize({ width: 800, height: 600 });
    await auditPage.keyboard.press("Enter");
    await expect(detail.locator(".task-audit-origin dd")).toHaveText(requestId);
    await expect(detail.getByRole("button", { name: "关闭任务详情" })).toBeFocused();
    const remainingControls = new Set([
      detail.getByRole("button", { name: "复制原请求 ID", exact: true }),
      detail.getByRole("button", { name: /^执行过程/ }),
    ]);
    const tabStops = await detail.locator("button, input, select, textarea, a[href], summary, [tabindex]").count();
    for (let tab = 0; tab < tabStops && remainingControls.size; tab++) {
      await auditPage.keyboard.press("Tab");
      assert.ok(await detail.evaluate(dialog => dialog.contains(document.activeElement)));
      for (const control of remainingControls) {
        if (!(await control.evaluate(button => button === document.activeElement))) continue;
        await expect(control).toBeInViewport({ ratio: 1 });
        await expect.poll(() => control.evaluate(button => {
          const { left, top, width, height } = button.getBoundingClientRect();
          return button.contains(document.elementFromPoint(left + width / 2, top + height / 2));
        })).toBe(true);
        remainingControls.delete(control);
      }
    }
    assert.equal(remainingControls.size, 0, "Tab reaches Copy and Execution Timeline at 800 × 600");
    await auditPage.keyboard.press("Escape");
    await expect(detail).toHaveCount(0);
    await expect(rows).toBeFocused();
    report.checks.push("800 × 600 task detail with a long original request ID, visible tab stops, and Escape focus restoration");

    assert.deepEqual(auditCalls.filter(({ method, params }) =>
      method === "ipc" ? params.op !== "task" :
        ["nodeRequest", "team.execute", "team.configureAutomation", "replyPermission", "cancelTask"].includes(method),
    ), []);

    report.checks.push("525-task execution audit: mounted rows, full counts, deep exact IDs, progressive keyboard focus, snapshot refresh, and original detail at 390 px");
  } finally {
    await auditPage.close();
  }
}

async function checkLargeConversationAudit() {
  const total = 1200;
  const primaryCount = 1135;
  const deepIndex = primaryCount - 2;
  const verificationIndex = primaryCount - 1;
  const idAt = index => `paging-conversation-${index}`;
  const titleAt = index => `合成会话 ${index}`;
  const deepId = idAt(deepIndex);
  const verificationId = idAt(verificationIndex);
  const other = { machineId: "paging-other-machine", name: "Paging other machine",
    kind: "ssh", platform: "linux", online: true, connectionState: "online" };
  const auditPage = await browser.newPage();
  auditPage.on("pageerror", error => report.pageErrors.push(error.message));
  const calls = [];
  let fixture;

  try {
    await auditPage.route("**/rpc", async route => {
      const { method, params } = route.request().postDataJSON();
      calls.push({ method, params });
      if (method === "ipc" && params.op === "conversation") {
        const result = fixture?.history.find(conversation =>
          conversation.conversationId === params.conversationId &&
          conversation.machineId === params.machineId);
        assert.ok(result, "Read the original conversation on its owning machine");
        return route.fulfill({ json: { ok: true, result } });
      }
      if (method !== "snapshot") return route.continue();
      const response = await route.fetch();
      const payload = await response.json();
      const snapshot = payload.result;
      if (!fixture) {
        const template = snapshot.conversations.find(conversation => conversation.kind !== "verification");
        assert.ok(template);
        const machine = snapshot.machines.find(machine => machine.machineId === template.machineId);
        const task = template.items?.[0] ?? snapshot.tasks.find(task => task.conversationId === template.conversationId) ?? snapshot.tasks[0];
        assert.ok(machine && task);
        const stamp = Date.parse(template.updatedAt);
        const history = Array.from({ length: total }, (_, index) => {
          const conversationId = idAt(index);
          const machineId = index < primaryCount ? machine.machineId : other.machineId;
          const title = titleAt(index) + (index < deepIndex ? ` · ${deepId} · ${verificationId}` : "");
          const updatedAt = new Date(stamp - index * 1000).toISOString();
          return { ...template, conversationId, machineId, title, turns: 1,
            ...(index === deepIndex ? { nodeId: "deep-conversation-history-agent" } : {}),
            kind: index === verificationIndex ? "verification" : template.kind,
            createdAt: updatedAt, updatedAt,
            items: [{ ...task, taskId: `paging-task-${index}`, requestId: `paging-request-${index}`,
              conversationId, machineId, message: title, createdAt: updatedAt, updatedAt }],
          };
        });
        fixture = { machine, history };
      }
      snapshot.machines.push(other);
      snapshot.nodes = [...snapshot.nodes, { ...snapshot.nodes[0], nodeId: "deep-conversation-history-agent", machineId: fixture.machine.machineId, name: "Deep conversation history agent", removed: true }];
      snapshot.conversations = fixture.history;
      return route.fulfill({ response, json: payload });
    });

    await auditPage.goto(preview.url);
    await auditPage.locator(".sidebar").getByRole("button", { name: "会话审计", exact: true }).click();
    const audit = auditPage.locator(".workspace-conversations");
    const rows = audit.locator(".workspace-conversation-choice");
    const tabs = audit.locator(".machine-tabs");
    const status = audit.locator(".workspace-audit-summary").getByRole("status");
    const search = audit.getByRole("searchbox", { name: "搜索会话" });
    const checks = audit.getByRole("checkbox", { name: "显示连接验证记录" });
    const more = audit.getByRole("button", { name: /^再显示 \d+ 个会话$/ });
    const reveal = audit.getByRole("button", { name: "显示匹配的连接验证记录" });
    const selectedId = audit.locator(".audit-conversation-id code");
    const reads = () => calls.filter(({ method, params }) => method === "ipc" && params.op === "conversation");

    await expect(rows).toHaveCount(50);
    await expect(status).toHaveText("当前机器范围内显示 50 个会话，符合筛选 1199 个，共 1200 个。");
    const evidence = report.largeConversationAudit = { fixtureRows: total, initialRows: await rows.count() };
    const machine = tabs.getByRole("button", { name: fixture.machine.name, exact: true });
    await machine.click();
    await expect(status).toHaveText("当前机器范围内显示 50 个会话，符合筛选 1134 个，共 1135 个。");
    const beforeReveal = reads().length;
    await more.press("Enter");
    await expect(rows).toHaveCount(100);
    await expect(rows.nth(50)).toBeFocused();
    await expect(rows.nth(50).locator("strong")).toHaveText(/^合成会话 50 ·/);
    evidence.revealedRows = await rows.count();
    evidence.focusedRow = await rows.evaluateAll(elements => elements.indexOf(document.activeElement) + 1);
    await auditPage.keyboard.press("Tab");
    await expect(rows.nth(51)).toBeFocused();
    assert.equal(reads().length, beforeReveal);
    await rows.nth(50).press("Enter");
    await expect(selectedId).toHaveText(idAt(50));
    await search.fill("missing-paging-id");
    await expect(rows).toHaveCount(0);
    await expect(selectedId).toHaveText(idAt(50));
    await search.press("Escape");
    await expect(rows).toHaveCount(50);
    await expect(audit.locator('.workspace-conversation-choice[aria-current="true"]')).toHaveCount(0);
    await expect(selectedId).toHaveText(idAt(50));

    await search.fill("deep conversation history agent");
    await expect(rows).toHaveCount(1);
    await expect(rows.first().locator("strong")).toHaveText(titleAt(deepIndex));
    await search.fill(` ${deepId.toUpperCase()} `);
    await expect(rows).toHaveCount(50);
    await expect(rows.first().locator("strong")).toHaveText(titleAt(deepIndex));
    evidence.deepIdFirstRow = await rows.first().locator("strong").innerText();
    await rows.first().press("Enter");
    await expect(selectedId).toHaveText(deepId);

    const verificationQuery = ` ${verificationId.toUpperCase()} `;
    await search.fill(verificationQuery);
    await expect(status).toContainText("连接验证筛选隐藏了 ID 完全匹配的会话。");
    await expect(selectedId).toHaveText(deepId);
    await more.press("Enter");
    await expect(rows).toHaveCount(100);
    await reveal.press("Enter");
    await expect(checks).toBeFocused();
    await expect(checks).toBeChecked();
    await expect(search).toHaveValue(verificationQuery);
    await expect(machine).toHaveAttribute("aria-pressed", "true");
    await expect(rows).toHaveCount(50);
    await rows.first().press("Enter");
    await expect(selectedId).toHaveText(verificationId);
    evidence.openedVerificationId = await selectedId.innerText();
    await expect.poll(() => [...new Set(reads()
      .filter(({ params }) => params.machineId === fixture.machine.machineId)
      .map(({ params }) => params.conversationId))]).toEqual([idAt(50), deepId, verificationId]);

    await tabs.getByRole("button", { name: other.name, exact: true }).click();
    await search.fill(verificationQuery);
    await expect(rows).toHaveCount(0);
    await expect(reveal).toHaveCount(0);
    await search.press("Escape");
    await expect(rows).toHaveCount(50);
    await expect(more).toHaveText("再显示 15 个会话");
    await more.press("Enter");
    await expect(rows).toHaveCount(65);
    await expect(rows.nth(50)).toBeFocused();
    await expect(more).toHaveCount(0);
    evidence.otherMachineFinalRows = await rows.count();
    assert.deepEqual(calls.filter(({ method, params }) =>
      method === "ipc" ? params.op !== "conversation" :
        ["nodeRequest", "team.execute", "replyPermission", "cancelTask"].includes(method),
    ), []);
    report.checks.push("1,200-conversation audit: DOM row counts, keyboard paging, deep ID priority, hidden verification, stable detail and machine scope");
  } finally {
    await auditPage.unrouteAll({ behavior: "wait" });
    await auditPage.close();
  }
}

async function checkAuditNavigation() {
  const auditPage = await browser.newPage();
  auditPage.on("pageerror", error => report.pageErrors.push(error.message));
  const taskQuery = "navigation task query";
  const conversationQuery = "navigation conversation query";
  const machineQuery = "navigation machine query";
  const requests = [];
  let fixture;
  let otherDirectory = false;

  try {
    await auditPage.route("**/rpc", async route => {
      const request = route.request().postDataJSON();
      const { method, params } = request;
      requests.push(request);
      if (method === "ipc" && ["task", "conversation"].includes(params.op)) {
        const result = params.op === "task"
          ? { ...fixture.task, updatedAt: "2026-12-08T11:00:12.345+99:00" }
          : fixture.conversation;
        return route.fulfill({ json: { ok: true, result } });
      }
      if (method !== "snapshot") return route.continue();
      const response = await route.fetch();
      const payload = await response.json();
      const snapshot = payload.result;
      if (!fixture) {
        const original = snapshot.tasks.find(task => task.taskId === "preview-task-1");
        const template = snapshot.conversations.find(conversation => conversation.kind !== "verification");
        assert.ok(original && template && snapshot.directory);
        const machine = snapshot.machines.find(machine => machine.machineId === original.machineId);
        assert.ok(machine);
        const task = {
          ...original, conversationId: "navigation-original-conversation",
          message: taskQuery, status: "succeeded", waiting: undefined,
          createdAt: "2026-12-08T11:00:12.345+08:00",
        };
        const conversation = {
          ...template, conversationId: task.conversationId, machineId: task.machineId,
          nodeId: task.nodeId, targetAgent: task.targetAgent, items: [task], turns: 1,
          updatedAt: "2026-12-08T00:00:45.678-04:00",
        };
        fixture = { task, conversation, machine, directory: snapshot.directory };
      }
      snapshot.directory = otherDirectory
        ? path.join(fixture.directory, "navigation-fixture")
        : fixture.directory;
      snapshot.tasks = [fixture.task];
      snapshot.conversations = [fixture.conversation];
      return route.fulfill({ response, json: payload });
    });

    const go = name => auditPage.locator(".sidebar")
      .getByRole("button", { name, exact: true }).click();
    const board = auditPage.locator(".execution-audit");
    const conversations = auditPage.locator(".workspace-conversations");
    const taskSearch = board.getByRole("searchbox", { name: "搜索任务" });
    const conversationSearch = conversations.getByRole("searchbox", { name: "搜索会话" });
    const machineSearch = auditPage.getByRole("searchbox", { name: "搜索机器与 Agent" });
    const checks = conversations.getByRole("checkbox", { name: "显示连接验证记录" });
    const states = board.getByRole("group", { name: "按任务状态筛选" });
    const all = states.getByRole("button", { name: /^全部/ });
    const finished = states.getByRole("button", { name: /^已完成/ });
    const scope = panel => panel.locator(".machine-tabs")
      .getByRole("button", { pressed: true });
    const row = board.getByRole("list", { name: "原任务列表" }).getByRole("button");
    const refresh = auditPage.getByRole("button", { name: "刷新数据" });

    async function setControls() {
      await go("接入配置");
      await machineSearch.fill(machineQuery);
      await go("会话审计");
      await conversationSearch.fill(conversationQuery);
      await checks.check();
      await go("执行审计");
      await board.locator(".machine-tabs")
        .getByRole("button", { name: fixture.machine.name, exact: true }).click();
      await taskSearch.fill(taskQuery);
      await finished.click();
    }

    async function expectDefaults() {
      await expect(taskSearch).toHaveValue("");
      await expect(all).toHaveAttribute("aria-pressed", "true");
      await expect(scope(board)).toHaveText("全部机器");
      await go("会话审计");
      await expect(conversationSearch).toHaveValue("");
      await expect(checks).not.toBeChecked();
      await expect(scope(conversations)).toHaveText("全部机器");
      await go("接入配置");
      await expect(machineSearch).toHaveValue("");
    }

    await auditPage.goto(preview.url);
    await setControls();
    await expect(row).toContainText(taskQuery);
    await expect(scope(board)).toHaveText(fixture.machine.name);
    await row.press("Enter");
    const detail = auditPage.getByRole("dialog", { name: "任务详情" });
    await expect(detail.locator(".task-audit-origin dd")).toHaveText(fixture.task.requestId);
    const diagnostics = detail.locator(".technical-details");
    await diagnostics.locator("summary").press("Enter");
    await expect(diagnostics.getByText("不可用", { exact: true })).toBeVisible();
    const created = diagnostics.locator("time");
    await expect(created).toBeVisible();
    await expect(created).toHaveText("2026-12-08T03:00:12.345Z");
    await expect(created).toHaveAttribute("datetime", fixture.task.createdAt);
    await detail.getByRole("button", { name: /^(?!.*复制).*会话/ }).click();
    await expect(detail).toHaveCount(0);
    await expect(conversationSearch).toHaveValue(conversationQuery);
    await expect(checks).toBeChecked();
    await expect(scope(conversations)).toHaveText(fixture.machine.name);
    await expect(conversations.locator(".workspace-conversation-choice")).toHaveCount(0);
    await expect(conversations.locator(".audit-conversation-id code"))
      .toHaveText(fixture.conversation.conversationId);
    const updated = conversations.locator(".workspace-conversation-heading time");
    await expect(updated).toBeVisible();
    await expect(updated).toHaveText("2026-12-08T04:00:45.678Z");
    await expect(updated).toHaveAttribute("datetime", fixture.conversation.updatedAt);
    for (const op of ["task", "conversation"]) {
      const id = op + "Id";
      await expect.poll(() => requests.some(({ method, params }) =>
        method === "ipc" && params.op === op && params[id] === fixture[op][id]
        && params.machineId === fixture.machine.machineId,
      )).toBe(true);
    }
    await go("执行审计");
    await expect(taskSearch).toHaveValue(taskQuery);
    await expect(finished).toHaveAttribute("aria-pressed", "true");
    await expect(scope(board)).toHaveText(fixture.machine.name);
    await expect(row).toContainText(taskQuery);
    await go("接入配置");
    await expect(machineSearch).toHaveValue(machineQuery);
    const browserState = await auditPage.evaluate(() =>
      JSON.stringify([location.href, { ...localStorage }, { ...sessionStorage }]),
    );

    await go("执行审计");
    otherDirectory = true;
    await refresh.click();
    await expectDefaults();
    await setControls();
    otherDirectory = false;
    await refresh.click();
    await expectDefaults();
    await setControls();
    await auditPage.reload();
    await go("执行审计");
    await expectDefaults();

    const requestText = JSON.stringify(requests);
    for (const query of [taskQuery, conversationQuery, machineQuery]) {
      assert.ok(!browserState.includes(query));
      assert.ok(!requestText.includes(query));
    }
    assert.deepEqual(requests.filter(({ method, params }) =>
      method === "ipc"
        ? ["submit", "continue", "verify", "reconcile"].includes(params.op)
        : ["nodeRequest", "team.execute", "replyPermission", "cancelTask"].includes(method),
    ), []);
    report.checks.push("Task-to-original-conversation round trip retains page queries, status, and machine scope; directory changes and reload clear view controls");
  } finally {
    await auditPage.close();
  }
}

async function checkSnapshotFreshness() {
  const readPage = await browser.newPage({ viewport: { width: 980, height: 660 } });
  const callStart = preview.fixture.calls.length;
  let failSnapshot = true;
  try {
    readPage.on("pageerror", error => report.pageErrors.push(error.message));
    await readPage.route("**/preview-preload.js", async route => {
      const response = await route.fetch();
      const preload = await response.text();
      await route.fulfill({
        response,
        body: `${preload}\nwindow.agentbridge.pending = async () => [\n` +
          '  { id: "preview-pending", state: "unknown" },\n];\n',
      });
    });
    await readPage.route("**/rpc", async route => {
      const { method } = route.request().postDataJSON();
      if (method === "preview.preferences") return route.continue();
      if (method !== "snapshot") {
        return route.fulfill({
          json: {
            ok: false,
            error: { code: "PREVIEW_READ_ONLY", message: "此预览场景仅转发读取。" },
          },
        });
      }
      if (failSnapshot) {
        return route.fulfill({
          json: {
            ok: false,
            error: { code: "PREVIEW_READ_FAILED", message: "预览注入：后台读取失败。" },
          },
        });
      }
      const response = await route.fetch();
      const payload = await response.json();
      // This scenario only exercises workspace polling, with no directory-scoped RPCs.
      payload.result.directory = "";
      return route.fulfill({ response, json: payload });
    });

    await readPage.goto(preview.url);
    const alert = readPage.locator(".error-banner");
    const sync = readPage.locator(".sync-status");
    const connection = readPage.locator(".connection-dot");
    const machines = readPage.locator(".inventory-machine h2");
    const inventoryHelp = readPage.locator(".inventory-status-source");
    const eligibility = "“待设置或异常”仅匹配清单中在线的机器与 Agent。";
    const nodes = readPage.locator(".inventory-node");
    const tasks = readPage.locator(".workspace-task");
    const pending = readPage.locator(".notice-banner").filter({ hasText: "原执行资源保留占位" });
    const sidebar = readPage.locator(".sidebar");
    await expect(alert).toContainText("尚未成功读取后台数据。");
    await expect(alert.locator("time")).toHaveCount(0);
    await expect(sync).toHaveText("读取失败");
    await expect(machines).toHaveCount(0);
    await expect(inventoryHelp).toHaveCount(0);

    failSnapshot = false;
    await expect(nodes).toHaveCount(3);
    const machineNames = await machines.allTextContents();
    assert.ok(machineNames.length);
    await expect(sync).toHaveText("自动同步");
    await expect(inventoryHelp).toHaveText(eligibility);
    await expect(pending).toBeVisible();
    await sidebar.getByRole("button", { name: "执行审计", exact: true }).click();
    await expect(tasks).toHaveCount(4);

    failSnapshot = true;
    await expect(alert).toContainText("当前状态未知。");
    await expect(alert.locator("time")).toHaveAttribute("datetime", /^\d{4}-/);
    await expect(sync).toHaveText("同步中断");
    await expect(connection).toHaveText("显示上次读取的数据");
    await expect(tasks).toHaveCount(4);
    await expect(tasks.filter({ hasText: "核对 Linux 后台的连接恢复" })).toContainText("结果待核对");
    await expect(pending).toBeVisible();
    await sidebar.getByRole("button", { name: "接入配置", exact: true }).click();
    await expect(machines).toHaveText(machineNames);
    await expect(inventoryHelp).toHaveText(eligibility + "依据上次读取的清单，当前状态可能已变化。");

    failSnapshot = false;
    await expect(alert).toHaveCount(0);
    await expect(sync).toHaveText("自动同步");
    await expect(connection).toHaveText(/^\d+ 台机器在线$/);
    await expect(machines).toHaveText(machineNames);
    await expect(inventoryHelp).toHaveText(eligibility);
    await expect(pending).toBeVisible();
    await sidebar.getByRole("button", { name: "执行审计", exact: true }).click();
    await expect(tasks).toHaveCount(4);
    assert.ok(preview.fixture.calls.slice(callStart).every(({ method }) => method === "snapshot"));
    report.checks.push(
      "Initial poll failure, stale machine/task rows and retained pending records, and recovery using read-only preview requests",
    );
  } finally {
    await readPage.unrouteAll({ behavior: 'wait' });
    await readPage.close();
  }
}

async function checkFirstUseReadiness() {
  const fixture = await browser.newPage({ viewport: { width: 980, height: 660 } });
  let connectedCount = 0;
  let callerCapable = false;
  let relationState = "none";
  const unexpected = [];
  try {
    await fixture.route("**/rpc", async route => {
      const { method } = route.request().postDataJSON();
      if (method === "preview.preferences") return route.continue();
      if (method !== "snapshot") {
        unexpected.push(method);
        return route.abort();
      }
      const response = await route.fetch();
      const payload = await response.json();
      const data = payload.result;
      data.directory = "";
      data.nodes = data.nodes.filter(node => node.connected).slice(0, connectedCount).map((node, index) => ({
        ...node, adapter: "codex", executionSupported: true, capabilitySource: undefined,
        connectionCapabilities: { execution: true, bridgeMcp: index === 0 && callerCapable, delegation: index === 1 },
      }));
      data.tasks = [];
      data.conversations = [];
      data.delegations = [];
      data.relations = [];
      data.collaboration = { leaderId: null, memberIds: [], revision: 0 };
      if (relationState !== "none") {
        const [caller, recipient] = data.nodes;
        assert.ok(caller && recipient);
        data.collaboration = { leaderId: caller.nodeId, memberIds: [recipient.nodeId], revision: 1 };
        data.machines = data.machines.map((machine, index) => index === 0 ? { ...machine, name: "Guide fixture " + relationState } : machine);
        if (relationState === "legacy") delete data.relations;
        if (relationState === "disabled") data.relations = [{ ...data.collaboration, enabled: false }];
        if (relationState === "reversed") data.relations = [{
          ...data.collaboration, leaderId: recipient.nodeId, memberIds: [caller.nodeId], enabled: true,
        }];
        if (relationState === "valid") data.relations = [{ ...data.collaboration, enabled: true }];
      }
      return route.fulfill({ response, json: payload });
    });
    await fixture.goto(preview.url);
    const guide = fixture.locator(".access-guide");
    const step = guide.locator('[aria-current="step"]');
    const authorize = guide.getByRole("button", { name: "设置授权" });
    const refresh = fixture.getByRole("button", { name: "刷新数据" });
    await expect(step).toContainText("接入 Agent");
    await expect(guide).toContainText("先接入至少两个 Agent");
    await expect(authorize).toHaveCount(0);
    connectedCount = 1;
    await refresh.click();
    await expect(guide).toContainText("再接入一个 Agent");
    await expect(step).toContainText("接入 Agent");
    await expect(authorize).toHaveCount(0);
    connectedCount = 2;
    await refresh.click();
    await expect(guide).toContainText("没有确认能调用 Bridge MCP");
    await expect(step).toContainText("接入 Agent");
    await expect(authorize).toHaveCount(0);

    callerCapable = true;
    await refresh.click();
    await expect(step).toContainText("配置关系");
    await expect(authorize).toBeVisible();
    const audit = guide.getByRole("button", { name: "查看执行审计" });
    async function readRelation(state) {
      relationState = state;
      await refresh.click();
      await expect(fixture.locator(".machine-tabs").getByRole("button", { name: "Guide fixture " + state, exact: true })).toBeVisible();
    }
    for (const state of ["empty", "disabled", "reversed"]) {
      await readRelation(state);
      await expect(step).toContainText("配置关系");
      await expect(audit).toHaveCount(0);
    }

    for (const state of ["legacy", "valid"]) {
      await readRelation(state);
      await expect(step).toContainText("从原生会话委派");
      await expect(audit).toBeVisible();
    }
    assert.deepEqual(unexpected, []);
    report.checks.push("First delegation checks directional roles, explicit empty/disabled relations, valid legacy fallback, and saved pair");
  } finally {
    // Snapshot polling may have an active route.fetch while this page tears down.
    await fixture.unrouteAll({ behavior: "wait" });
    await fixture.close();
  }
}

async function checkInventoryStatusFilter() {
  const inventoryPage = await browser.newPage({ viewport: { width: 980, height: 660 } });
  const unexpectedCalls = [];
  try {
    await inventoryPage.route("**/rpc", async (route) => {
      const { method } = route.request().postDataJSON();
      if (method === "preview.preferences") return route.continue();
      if (method !== "snapshot") {
        unexpectedCalls.push(method);
        return route.fulfill({ json: { ok: false, error: { code: "FIXTURE_READ_ONLY" } } });
      }
      const response = await route.fetch();
      const { result } = await response.json();
      result.directory = "";
      result.machines = [
        { machineId: "local", name: "Fixture local", kind: "linux", platform: "linux", online: true },
        { machineId: "remote", name: "Fixture remote", kind: "ssh", platform: "linux", online: true, connectionState: "online" },
        { machineId: "offline", name: "Fixture offline", kind: "ssh", platform: "linux", online: false, connectionState: "disconnected" },
      ];
      const node = (name, machineId, fields = {}) => ({
        nodeId: name, name, machineId, adapter: "acp", status: "connected",
        online: true, connected: true, healthy: true, available: true,
        busy: false, activeTasks: 0, executionSupported: true, ...fields,
      });
      result.nodes = [
        node("Synth setup", "local", { status: "needs_check" }),
        node("Synth ready", "local"),
        node("Synth unsupported", "local", { status: "unsupported", connected: false, executionSupported: false }),
        node("Synth error", "remote", { status: "tool_error" }),
        node("Synth cached error", "offline", { status: "tool_error" }),
      ];
      return route.fulfill({ response, json: { ok: true, result } });
    });

    await inventoryPage.goto(preview.url);
    const controls = inventoryPage.getByRole("group", { name: "Agent 状态筛选" });
    const attention = controls.getByRole("button", { name: "待设置或异常", exact: true });
    const reset = controls.getByRole("button", { name: "全部状态", exact: true });
    const status = inventoryPage.locator(".inventory-status-filter").getByRole("status");
    const rows = inventoryPage.locator(".inventory-node h3");
    await expect(controls).toHaveCount(1);
    await expect(rows).toHaveCount(5);
    await expect(status).toContainText("显示 5 / 5 个 Agent");
    await attention.press("Enter");
    await expect(attention).toBeFocused();
    await expect(attention).toHaveAttribute("aria-pressed", "true");
    await expect(rows).toHaveText(["Synth setup", "Synth error"]);
    await expect(status).toContainText("显示 2 / 5 个 Agent");
    await expect(inventoryPage.locator(".inventory-machine")).toHaveCount(2);
    assert.ok(await inventoryPage.locator(".main > .content").evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ));

    const selected = inventoryPage.locator(".inventory-toolbar")
      .getByRole("button", { name: "Fixture local", exact: true });
    await selected.click();
    await expect(rows).toHaveText(["Synth setup"]);
    await expect(status).toContainText("显示 1 / 3 个 Agent");
    const search = inventoryPage.getByRole("searchbox", { name: "搜索机器与 Agent" });
    await search.fill(" SYNTH READY ");
    await expect(rows).toHaveCount(0);
    await expect(status).toContainText("显示 0 / 1 个 Agent");
    await expect(inventoryPage.getByRole("heading", { name: "没有匹配的待设置或异常记录" })).toBeVisible();

    await reset.press("Enter");
    await expect(reset).toBeFocused();
    await expect(reset).toHaveAttribute("aria-pressed", "true");
    await expect(selected).toHaveClass(/\bactive\b/);
    await expect(search).toHaveValue(" SYNTH READY ");
    await expect(rows).toHaveText(["Synth ready"]);
    await search.fill("no-fixture-match");
    const searchEmpty = inventoryPage.getByRole("heading", { name: "没有匹配的机器或 Agent", exact: true });
    await expect(searchEmpty).toBeVisible();
    await attention.press("Enter");
    await expect(searchEmpty).toBeVisible();
    await expect(inventoryPage.getByText("试试机器名称、Agent 名称或安装位置。", { exact: true })).toBeVisible();
    assert.deepEqual(unexpectedCalls, []);
    report.checks.push("Inventory status filter: recorded setup and error states, offline exclusion, scoped counts, keyboard reset, and no writes at 980 × 660");
  } finally {
    // Allow already-intercepted snapshot reads to finish before disposing their response.
    await inventoryPage.unrouteAll({ behavior: "wait" });
    await inventoryPage.close();
  }
}

async function checkContrast(theme, audit = false, targetPage = page) {
  const samples = await targetPage.evaluate((audit) => {
    function paintedBackground(selector) {
      const layers = [];
      for (
        let element = document.querySelector(selector);
        element;
        element = element.parentElement
      ) {
        layers.unshift(getComputedStyle(element).backgroundColor);
      }
      const result = layers.reduce(
        (background, color) => {
          const channels = color.match(/[\d.]+/g).map(Number);
          const alpha = channels[3] ?? 1;
          return background.map(
            (value, i) => channels[i] * alpha + value * (1 - alpha),
          );
        },
        [255, 255, 255],
      );
      return `rgb(${result.join(", ")})`;
    }
    const selectors = audit ? [
      ["audit result count", ".workspace-audit-summary > p", ".workspace-audit-summary"],
      ...(document.querySelector(".workspace-audit-summary > .text-btn")
        ? [["audit recovery action", ".workspace-audit-summary > .text-btn", ".workspace-audit-summary > .text-btn"]]
        : []),
    ] : [
      ["sidebar brand", ".sidebar .brand strong", ".sidebar"],
      [
        "active navigation",
        ".sidebar .nav-item.active",
        ".sidebar .nav-item.active",
      ],
      ["guide text", ".access-guide p", ".access-guide"],
      [
        "primary action",
        ".page-heading .btn.primary",
        ".page-heading .btn.primary",
      ],
    ];
    return selectors.map(([name, textSelector, backgroundSelector]) => ({
      name,
      color: getComputedStyle(document.querySelector(textSelector)).color,
      background: paintedBackground(backgroundSelector),
    }));
  }, audit);
  const luminance = (color) =>
    color
      .match(/[\d.]+/g)
      .slice(0, 3)
      .map(Number)
      .map((value) => {
        const channel = value / 255;
        return channel <= 0.04045
          ? channel / 12.92
          : ((channel + 0.055) / 1.055) ** 2.4;
      })
      .reduce(
        (sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index],
        0,
      );
  for (const sample of samples) {
    const values = [luminance(sample.color), luminance(sample.background)].sort(
      (a, b) => b - a,
    );
    const ratio = (values[0] + 0.05) / (values[1] + 0.05);
    report.contrast.push({ theme, ...sample, ratio: Number(ratio.toFixed(2)) });
    assert(
      ratio >= 4.5,
      `${theme} ${sample.name}: text contrast ${ratio.toFixed(2)} < 4.5`,
    );
  }
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  preview = await startPreview({ port: 0, baseline: process.env.AGENTBRIDGE_UI_BASELINE });
  browser = await chromium.launch({ ...(process.env.AGENTBRIDGE_TEST_CHROMIUM ? {executablePath: process.env.AGENTBRIDGE_TEST_CHROMIUM} : {channel: "msedge"}), headless: true });
  report.browserVersion = browser.version();
  report.nodeVersion = process.version;
  if (process.argv.includes("--task-timeline-only")) {
    await checkTaskTimeline(true);
    assert.deepEqual(report.pageErrors, []);
    report.status = "passed";
    return;
  }
  if (!captureOnly) {
    await checkSnapshotFreshness();
    await checkInventoryStatusFilter();
    await checkMissingMachineScope(browser, preview.url);
    await checkMachinePins(browser, preview.url);
    report.checks.push("Local machine shortcuts retain unique live identities and never rewrite malformed storage or switch automatically");
    await checkManagementMachineScope(browser, preview.url);
    await checkDeferredSettings(browser, preview.url);
    report.checks.push("Settings loads on demand; a delayed original-operation deep link survives load but not route exit");
    report.checks.push("Machine management preserves the selected audit scope after disconnect, remove and original rejection");
    report.inventoryReveal = await checkInventoryReveal(browser, preview.url);
    report.checks.push("Large inventory progressively reveals ordinary cards and retains operational exceptions and complete search");
    report.checks.push("Inventory and audit retain a missing machine scope and allow an explicit reset");
    await checkFirstUseReadiness();
    await checkDelegationPreflight(browser, preview.url);
    await checkSshReadOnlyDetails(browser, preview.url);
    report.checks.push("SSH support diagnostic copies only safe fixed evidence and preserves retained-state labels");
    report.checks.push("SSH details are read-only, reveal no endpoint secrets, and never adopt a replacement connection");
    report.checks.push("Directed delegation preflight uses saved evidence and fails closed across wire, identity and capability changes");
    await checkAuditNavigation();
    await checkGraphDrag(browser, preview.url);
    await checkGraphFilterViewport(browser, preview.url);
    report.checks.push("Saved graph viewport survives scoped navigation; deliberate zoom and original receipts preserve behavior");
    report.checks.push("A held graph pointer drag saves only the final position after release");
    await checkHiddenGraphLayout(browser, preview.url);
    await checkColdGraphViewport(browser, preview.url);
    report.checks.push("First graph view fits before its initial save and preserves a following user pan receipt");
    await checkDeferredGraphCanvas(browser, preview.url);
    await checkGraphNeighborLens(browser, preview.url);
    report.checks.push("Saved relation lens shows exact directional neighbors without mutating layout or relationship");
    report.checks.push("Graph canvas mounts on first visit; pending recovery is already live and reopening reuses the canvas");
    report.checks.push("Hidden graph does not save layout; existing receipts still settle and visible graph still saves");
    await checkDetailFreshness(browser, preview.url);
    await checkTaskDetailSync(browser, preview.url);
    await checkAuditFocus(browser, preview.url);
    await checkCopyFallback(browser, preview.url);
    await checkAuditReceipt(browser, preview.url);
    report.checks.push("Read-only task receipt keeps exact provenance and copies approved fields in a narrow keyboard flow");
    await checkMcpCopyIdentity(browser, preview.url);
    await checkDshRefresh(browser, preview.url);
    await checkBrowserStatusRecovery(browser, preview.url);
    await checkTeamMessageHistory(browser, preview.url);
    await checkTeamAttemptMessages(browser, preview.url);
    await checkTeamExactTask(browser, preview.url);
    await checkTeamDependencyEvidence(browser, preview.url);
    await checkTeamDependencyPath(browser, preview.url);
    await checkTeamStopTriage(browser, preview.url);
    report.checks.push("Team dependencies and stop triage distinguish unresolved records, terminal evidence, and receipts");
    report.checks.push("Team direct prerequisites show their recorded status, absence and uncertainty in order");
    await checkInventoryAdapterView(browser, preview.url);
    await checkAgentCapabilityComparison(browser, preview.url);
    await checkAuditConversationReference(browser, preview.url);
    await checkConversationTurnFinder(browser, preview.url);
    report.checks.push("Conversation turn finder locates the exact displayed record across duplicate text and resets on source changes");
    await checkConversationLocator(browser, preview.url);
    await checkTeamContextCoverage(browser, preview.url);
    await checkAgentCompatibilityGoal(browser, preview.url);
    report.checks.push("Capability goal only ranks current recorded support and preserves known versus unknown");
    report.checks.push("Loaded context receipts group by exact recipient and reset across runs without writes");
    report.checks.push("Conversation locator opens only a unique exact authorized audit record after a user gesture");
    await checkAgentAuditScope(browser, preview.url);
    await checkAuditComparison(browser, preview.url);
    await checkAuditBookmarks(browser, preview.url);
    await checkExactTaskLocator(browser, preview.url);
    report.checks.push("Task locators accept only exact current identities, reject replacement receipts and do not restart work");
    report.checks.push("Audit bookmarks persist exact source proof and never open duplicate, retained or replacement records");
    await checkOriginalAgentNavigation(browser, preview.url);
    await checkInventoryFavorites(browser, preview.url);
    await checkLocalAgentAliases(browser, preview.url);
    report.checks.push("Local Agent aliases preserve native names, exact machine and workspace scope, and corrupt storage");
    await checkTaskTimelineMilestones(browser, preview.url);
    await checkTaskTimelineObservedSpans(browser, preview.url);
    await checkTaskStageReceipt(browser, preview.url);
    report.checks.push("Current reported stage durations copy only allowlisted evidence and disappear on retained history");
    report.checks.push("Recorded timeline spans require unique compatible endpoints and do not change under event filters");
    report.checks.push("Timeline jumps focus only recorded milestones across pages without changing the current filter");
    await checkMcpReadinessCopy(browser, preview.url);
    await checkAcpBundlePeek(browser, preview.url);
    report.checks.push("ACP local package preview shows file byte counts and blank content without retaining sources, rejecting duplicate keys");
    await checkWorkflowRecipePreview(browser, preview.url);
    await checkWorkflowFilePreview(browser, preview.url);
    await checkWorkflowDraftBuilder(browser, preview.url);
    await checkWorkflowDraftPanePreview(browser, preview.url);
    await checkWorkflowDraftPrompts(browser, preview.url);
    report.checks.push("Custom draft prompts are explicit and local, and generated output clears when edited");
    report.checks.push("Offline draft comparison targets only explicitly chosen panes and guards delayed files");
    report.checks.push("Offline workflow drafting validates optionally linked steps without modifying existing previews");
    report.checks.push("Per-version local workflow file selection discards stale reads and preserves the other preview");
    await checkMemoryManifestPreview(browser, preview.url);
    await checkMarkdownNotePreview(browser, preview.url);
    report.checks.push("Portable memory Markdown checks exact framing, size and declared state without retaining content");
    report.checks.push("Offline memory provider manifest preview validates scope and duplicate keys without install or raw text");
    report.checks.push("Offline workflow preview compares only projected steps, validates both inputs and never displays raw content");
    await checkMcpRecoveryPlan(browser, preview.url);
    report.checks.push("MCP manual recovery sequence is current, scoped, and does not run probes or modify configuration");
    report.checks.push("MCP readiness summary copies allowlisted scoped evidence only, with stale and clipboard fallback checks");
    report.checks.push("Inventory favorites respect exact source pairs, workspace isolation, existing filters and malformed storage");
    await checkTeamAcceptanceReadiness(browser, preview.url);
    await checkTeamAcceptanceReceipt(browser, preview.url);
    report.checks.push("Team acceptance clipboard exports current aggregate counts without names, text, or remote writes");
    await checkTeamReviewByOwner(browser, preview.url);
    report.checks.push("Team owner review filters exact membership and never guesses stale or duplicate sources");
    await checkTeamRunPicker(browser, preview.url);
    await checkTeamRecentWork(browser, preview.url);
    report.checks.push("Recent Team work resumes only unique, confirmed records and is isolated by local workspace");
    await checkTeamLocalHandoff(browser, preview.url);
    report.checks.push("Team local handoff drafts isolate exact runs and workspaces, require explicit save, and stay read-only on outage");
    report.checks.push("Team run search and status preserve current selection until an explicit choice");
    await checkTeamArtifactProvenance(browser, preview.url);
    await checkLocalChecksumVerify(browser, preview.url);
    await checkFileDigestHandoff(browser, preview.url);
    report.checks.push("Sender computes and copies the current local file SHA-256 with no stale read or upload");
    report.checks.push("Local file SHA-256 verification checks bytes without uploads and ignores superseded digests");
    report.checks.push("Team artifact version comparison limits the input to one task and reports index matches without checking files");
    report.checks.push("Team artifact references disclose the exact historical report without opening paths or using stale context");
    report.checks.push("Team acceptance snapshot separates blockers and review, honors search and reports stale reads without actions");
    report.checks.push("Read-only task details locate the exact Agent; scoped filters and keyboard focus are preserved");
    report.checks.push("Audit comparison handles exact source pairs, privacy projection, explicit selection and scope expiry");
    report.checks.push("Agent entry scopes original task receipts to recorded machine and node, without automatic reads or writes");
    report.checks.push("Audit session reference prioritizes exact sources, copies the selected ID and preserves manual fallback");
    report.checks.push("Agent capability comparison keeps machine scope, source uncertainty and keyboard independence");
    await checkAuditPresets(browser, preview.url);
    await checkAuditTimeRange(browser, preview.url);
    await checkAuditMetadataCsv(browser, preview.url);
    report.checks.push("Audit metadata CSV preserves filtered scope, order and literal IDs beyond one rendered page; no stale downloads");
    report.checks.push("Audit time range keeps exact IDs recoverable and excludes invalid or future records only inside ranges");
    await checkTeamTaskQuickFind(browser, preview.url);
    report.checks.push("Team work item search preserves disclosure state and keeps the underlying work intact");
    report.checks.push("Audit presets apply explicitly within one directory, omit search text and reject missing or corrupt scopes");
    report.checks.push("Machine inventory adapter selection composes with search and preserves source controls");
    report.checks.push("Team original task entry requires a unique source, rejects a wrong refresh receipt and returns focus to the original run");
    report.checks.push("Team attempt disclosures show only linked messages from the current run and keep original controls unchanged");
    report.checks.push("Team message history is isolated by selected run and merges with the latest read-only poll");
    report.checks.push("Browser pairing status distinguishes failed current reads from retained history before enabling create or revoke");
    report.checks.push("DSH status distinguishes initial failure, last confirmed read-only status, and recovery");
    report.checks.push("MCP clipboard result belongs to the configuration path that was actually copied");
    report.checks.push("Clipboard fallback selects exact original ID but does not take focus after a delayed rejection");
    report.checks.push("Task audit keyboard handoff focuses the destination without stealing focus on ordinary entry or polling");
    report.checks.push("Original task drawer distinguishes workbench outage, recovery, and source read loss");
    report.checks.push("Late detail responses use current snapshot metadata and cannot replace a reopened original conversation");
  }
  page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    reducedMotion: "reduce",
  });
  page.on("pageerror", (error) => report.pageErrors.push(error.message));
  page.on("request", (request) => {
    if (
      /^https?:/.test(request.url()) &&
      new URL(request.url()).origin !== new URL(preview.url).origin
    ) {
      report.externalRequests.push(request.url());
    }
  });
  if (process.env.AGENTBRIDGE_UI_BASELINE) {
    await page.goto(preview.url.replace(/\/$/, "") + "/__before/");
    await expect(page.locator(".inventory-node")).toHaveCount(3);
    await capture("00-machines-before");
  }
  let guideFixture = "initial";
  let emptyAudits = false;
  let auditTaskSucceeded = false;
  let auditCalls = null;
  const auditResult = "原任务已在预览中完成。";
  const queries = [];
  await page.route("**/rpc", async route => {
    const request = route.request().postDataJSON();
    auditCalls?.push(request);
    const snapshotRead = request.method === "snapshot";
    const auditTaskRead = request.method === "ipc" && request.params.op === "task" &&
      request.params.taskId === "preview-task-1";
    if (auditTaskSucceeded && (snapshotRead || auditTaskRead)) {
      const response = await route.fetch();
      const payload = await response.json();
      const task = snapshotRead ? payload.result?.tasks?.find(task => task.taskId === "preview-task-1") : payload.result;
      if (!task) return route.fulfill({ response, json: payload });
      Object.assign(task, { status: "succeeded", result: { message: auditResult } });
      return route.fulfill({ response, json: payload });
    }
    if (request.method === "ipc" && request.params.op === "reconcile") {
      queries.push(request.params);
      return route.fulfill({ json: { ok: true, result: {} } });
    }
    if (request.method !== "snapshot" || (guideFixture === "initial" && !emptyAudits)) return route.continue();
    const response = await route.fetch();
    const payload = await response.json();
    if (emptyAudits) {
      payload.result.tasks = [];
      payload.result.conversations = [];
      return route.fulfill({ response, json: payload });
    }
    const [caller, target] = payload.result.nodes;
    const original = payload.result.tasks.find(task => task.status === "succeeded");
    payload.result.relations = [{
      relationId: "guide-relation", enabled: true, leaderId: caller.nodeId, memberIds: [target.nodeId], revision: 1,
    }];
    payload.result.collaboration = { leaderId: caller.nodeId, memberIds: [target.nodeId], revision: 1 };
    payload.result.delegations = [{
      delegationId: "guide-delegation",
      leaderId: caller.nodeId,
      memberId: guideFixture === "success" ? original.nodeId : "other-target",
      requestId: original.requestId,
      taskId: original.taskId,
      conversationId: original.conversationId,
      state: "succeeded",
    }];
    return route.fulfill({ response, json: payload });
  });
  await page.goto(preview.url);
  await expect(page.locator(".inventory-node")).toHaveCount(3);
  await capture("01-machines-light");
  if (!captureOnly) {
    report.fonts = await page.evaluate(() =>
      Array.from(document.fonts, (face) => ({
        family: face.family,
        status: face.status,
      })),
    );
    assert(
      report.fonts.some(
        (face) => face.family === "IBM Plex Sans" && face.status === "loaded",
      ),
      "The bundled IBM Plex Sans must actually load",
    );
    const installation = page.locator(".inventory-node-details").first();
    await installation.locator("summary").click();
    await expect(installation.locator("code")).toBeVisible();
    await capture("19-installation-path");
    report.fonts = await page.evaluate(() =>
      Array.from(document.fonts, (face) => ({
        family: face.family,
        status: face.status,
      })),
    );
    assert(
      report.fonts.some(
        (face) => face.family === "IBM Plex Mono" && face.status === "loaded",
      ),
      "Source paths must load the bundled IBM Plex Mono",
    );
    await installation.locator("summary").click();
  }
  if (!captureOnly) await checkContrast("light");
  await navigate("关系与授权");
  await expect(page.locator(".agent-graph-panel")).toBeVisible();
  await capture("02-graph-light");
  await navigate("执行审计");
  await expect(page.locator(".workspace-task")).toHaveCount(4);
  await capture("03-audit-light");
  if (!captureOnly) {
    const rows = page.getByRole("list", { name: "原任务列表" }).getByRole("button");
    const states = page.getByRole("group", { name: "按任务状态筛选" });
    const summary = page.locator(".execution-audit .workspace-audit-summary");
    const status = summary.getByRole("status");
    const all = states.getByRole("button", { name: /全部/ });
    const recover = summary.getByRole("button", { name: "查看范围内全部状态" });
    const reset = summary.getByRole("button", { name: "清除搜索和状态筛选", exact: true });
    const scope = page.locator(".execution-audit .workspace-scope");
    const activeScope = scope.locator(".machine-tabs button.active");
    const initialScope = (await activeScope.innerText()).trim();
    await expect(status).toHaveText("当前机器范围内显示 4 个任务，共 4 个。");
    await states.getByRole("button", { name: /待处理/ }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("结果待核对");
    const search = page.getByRole("searchbox", { name: "搜索任务" });
    await search.fill("missing-receipt-id");
    await expect(page.getByRole("heading", { name: "没有匹配的任务" })).toBeVisible();
    await expect(status).toHaveText("当前机器范围内显示 0 个任务，共 4 个。");
    await expect(recover).toHaveCount(0);
    await search.press("Escape");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(states.getByRole("button", { name: /待处理/ })).toHaveAttribute("aria-pressed", "true");
    await all.click();
    await search.fill(" PREVIEW-REQUEST-1 ");
    await expect(rows).toHaveCount(1);
    const originMachine = (await rows.locator(".audit-record-target small").innerText()).trim();
    await scope.getByText(originMachine, { exact: true }).click();
    await search.fill(" PREVIEW-REQUEST-1 ");
    await expect(activeScope).toHaveText(originMachine);
    await expect(rows).toHaveCount(1);
    await states.getByRole("button", { name: /待处理/ }).click();
    await search.fill("missing-receipt-id");
    await expect(recover).toHaveCount(0);
    await reset.click();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(all).toHaveAttribute("aria-pressed", "true");
    await expect(activeScope).toHaveText(originMachine);
    await expect(rows.first()).toBeVisible();
    assert.ok((await rows.locator(".audit-record-target small").allTextContents())
      .every(name => name.trim() === originMachine));
    await search.fill(" PREVIEW-REQUEST-1 ");
    await states.getByRole("button", { name: /已完成/ }).click();
    await expect(reset).toHaveCount(0);
    await expect(status).toContainText("当前状态隐藏了 1 个 ID 完全匹配的任务。");
    await expect(page.getByRole("heading", { name: "当前状态下没有匹配的任务" })).toBeVisible();
    await checkContrast("light", true);
    await recover.focus();
    await recover.press("Enter");
    await expect(all).toBeFocused();
    await expect(activeScope).toHaveText(originMachine);
    await expect(search).toHaveValue(" PREVIEW-REQUEST-1 ");
    assert.deepEqual(queries, []);
    await expect(rows).toHaveCount(1);
    await rows.click();
    const original = page.getByRole("dialog", { name: "任务详情" });
    await expect(original.locator(".task-audit-origin dd")).toHaveText("preview-request-1");
    // Keep the real Windows clipboard untouched during the fixture.
    await page.evaluate(() => {
      window.auditClipboard = { values: [], reject: false };
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async text => {
          if (window.auditClipboard.reject) throw new Error("fixture denied");
          window.auditClipboard.values.push(text);
        } },
      });
    });
    const copyId = original.getByRole("button", { name: "复制原请求 ID", exact: true });
    await copyId.focus();
    await copyId.press("Enter");
    await expect(copyId).toBeFocused();
    await expect(original.getByText("已复制原请求 ID。", { exact: true })).toBeVisible();
    assert.deepEqual(await page.evaluate(() => window.auditClipboard.values), ["preview-request-1"]);
    await page.evaluate(() => { window.auditClipboard.reject = true; });
    await copyId.press("Enter");
    await expect(original.getByText("复制失败，请选中原请求 ID 手动复制。", { exact: true })).toBeVisible();
    await expect(original.locator(".task-audit-request-id code")).toHaveText("preview-request-1");
    await page.evaluate(() => { delete navigator.clipboard; delete window.auditClipboard; });
    report.checks.push("Exact original request ID copies explicitly and remains selectable if copying fails");
    await expect(original.getByRole("button", { name: "处理这条原执行" })).toBeVisible();
    await original.getByRole("button", { name: "处理这条原执行" }).click();
    await expect(original.getByRole("button", { name: "返回只读审计" })).toBeVisible();
    await expect(original.getByRole("region", { name: "原执行路径" })).toContainText("调用方未记录");
    await expect(original.getByRole("button", { name: "取消本轮", exact: true })).toHaveCount(0);
    await original.getByRole("button", { name: "核对原任务" }).click();
    assert.deepEqual(queries.map(({ taskId }) => taskId), ["preview-task-1"]);
    await original.getByRole("button", { name: "返回只读审计" }).click();
    await capture("22-task-audit-detail");
    await original.getByRole("button", { name: "关闭任务详情" }).click();
    const otherMachine = (await scope.locator(".machine-tabs button").allTextContents())
      .map(label => label.trim()).find(label => label !== initialScope && label !== originMachine);
    if (otherMachine) {
      await scope.getByText(otherMachine, { exact: true }).click();
      await search.fill("PREVIEW-REQUEST-1");
      await expect(activeScope).toHaveText(otherMachine);
      await expect(rows).toHaveCount(0);
      await expect(recover).toHaveCount(0);
    } else {
      report.unverified.push("Off-machine exact ID requires a second machine in the preview fixture");
    }
    await scope.getByText(initialScope, { exact: true }).click();
    await search.fill("preview-task-2");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("已完成");
    await search.fill("");
    report.checks.push("Audit state filters, empty results, original request and task ID lookup, and read-only recovery");

    const pendingFilter = states.getByRole("button", { name: /待处理/ });
    const machineTabs = page.locator(".execution-audit .machine-tabs");
    const machineName = await rows.filter({ hasText: "结果待核对" })
      .locator(".audit-record-target small").innerText();
    const machine = machineTabs.getByRole("button", { name: machineName, exact: true });
    await machine.click();
    await pendingFilter.click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText("结果待核对");

    auditCalls = [];
    await rows.focus();
    await page.keyboard.press("Enter");
    const close = original.getByRole("button", { name: "关闭任务详情" });
    await expect(close).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(original).toHaveCount(0);
    await expect(rows).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(close).toBeFocused();
    await expect(original.locator(".task-audit-origin dd")).toHaveText("preview-request-1");
    auditTaskSucceeded = true;
    await expect(rows).toHaveCount(0);
    await expect(original.locator(".task-audit-origin dd")).toHaveText("preview-request-1");
    await expect(original.getByText(auditResult, { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(original).toHaveCount(0);
    await expect(pendingFilter).toBeFocused();
    await expect(pendingFilter).toHaveAttribute("aria-pressed", "true");
    await expect(machine).toHaveAttribute("aria-pressed", "true");
    assert.deepEqual(auditCalls.filter(({ method, params }) =>
      method === "ipc" ? params.op !== "task" :
        ["nodeRequest", "team.execute", "team.configureAutomation", "replyPermission", "cancelTask"].includes(method),
    ), []);
    auditCalls = null;
    auditTaskSucceeded = false;
    await machineTabs.getByRole("button", { name: "全部机器", exact: true }).click();
    report.checks.push("Audit Escape restores the connected row or the selected status filter after an original task refresh, with no execution writes");
    await checkLargeAudit();
    await checkLargeConversationAudit();
    await checkConversationMachineScope(browser, preview.url);
    await checkTaskSource(browser, preview.url);
    report.checks.push("Source-less retained task details stay local; explicit original-machine reads still work");
    await checkOriginalDelegation(browser, preview.url);
    await checkDelegationHistory(browser, preview.url);
    await checkDelegationEvidenceExplain(browser, preview.url);
    await checkDelegationActivityBoard(browser, preview.url);
    await checkDelegationRouteFocus(browser, preview.url);
    report.checks.push("Verified direction filter keeps duplicate names separate and clears on revocation or outage");
    report.checks.push("Delegation activity board verifies saved direction, parallel executions and exact audit opens");
    report.checks.push("Delegation evidence explanations use current provenance only and preserve original task navigation");
    report.checks.push("Recent delegation search and status filter preserve exact original-task evidence and make no writes");
    report.checks.push("Recent delegation never picks an ambiguous original task; exact receipts keep the original machine");
    report.checks.push("Original conversation selection and task navigation preserve machine identity across duplicate IDs and missing original");
  }
  await navigate("会话审计");
  await page
    .locator(".workspace-conversation-choice")
    .filter({ hasText: "为协作工作流补充验收记录" })
    .click();
  await expect(page.locator(".workspace-answer-text")).toContainText(
    "验收记录包含",
  );
  await capture("04-conversations-light");
  if (!captureOnly) {
    const search = page.getByRole("searchbox", { name: "搜索会话" });
    const list = page.getByRole("complementary", { name: "会话列表" });
    const choices = list.locator(".workspace-conversation-choice");
    const id = page.locator(".audit-conversation-id code");
    const summary = page.locator(".workspace-conversations .workspace-audit-summary");
    const status = summary.getByRole("status");
    const recover = summary.getByRole("button", { name: "显示匹配的连接验证记录" });
    const selectedId = await id.innerText();
    assert.ok(selectedId.trim());
    await search.fill(` ${selectedId.toUpperCase()} `);
    await expect(choices).toHaveCount(1);
    await expect(choices).toHaveAttribute("aria-current", "true");
    await expect(status).toContainText("显示 1 个会话");
    await search.fill("missing-conversation-id");
    await expect(list.getByRole("heading", { name: "没有匹配的会话" })).toBeVisible();
    await expect(recover).toHaveCount(0);
    await expect(id).toHaveText(selectedId);
    await search.press("Escape");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    report.checks.push("Conversation audit ID lookup, scoped count, and no-match search keep the open detail available");

    emptyAudits = true;
    await page.reload();
    for (const [label, noun, searchLabel] of [
      ["执行审计", "任务", "搜索任务"],
      ["会话审计", "会话", "搜索会话"],
    ]) {
      await navigate(label);
      await page.getByRole("searchbox", { name: searchLabel }).fill("missing-id");
      await expect(page.getByRole("heading", { name: `当前机器范围内还没有${noun}` })).toBeVisible();
      const emptySummary = page.locator(".workspace-audit-summary");
      await expect(emptySummary.getByRole("status")).toHaveText(`当前机器范围内显示 0 个${noun}，共 0 个。`);
      await expect(emptySummary.getByRole("button")).toHaveCount(0);
    }
    emptyAudits = false;
    await page.reload();
    report.checks.push("An empty audit snapshot is distinguished from a search miss on both pages");
  }
  await navigate("小队设置");
  await capture("05-teams-light");
  if (!captureOnly) {
    await expect(page.locator('.team-new-run')).toHaveCount(0);
    await expect(page.locator('.team-run-picker')).toHaveCount(0);
    await page.getByRole('button', {name: '登记智能体', exact: true}).click();
    await expect(page.getByRole('heading', {name: '登记智能体', exact: true})).toBeFocused();
    await expect(page.getByRole('button', {name: '保存智能体', exact: true})).toBeVisible();
    await capture('20-agent-registration');
    await page.locator('.team-tabs').getByRole('button', {name: '小队设置', exact: true}).click();
    await expect(page.getByRole('heading', {name: '暂无可用的小队智能体', exact: true})).toBeVisible();
    await expect(page.getByRole('button', {name: '保存小队', exact: true})).toHaveCount(0);
    await expect(page.getByRole('button', {name: '登记智能体', exact: true})).toBeVisible();
    await capture('21-team-configuration');
    await page.locator('.team-tabs').getByRole('button', {name: '工作范围与审计', exact: true}).click();
    report.checks.push('Empty teams offer one registration action, focus the form, and hide the unusable team form until a member exists');
  }
  await navigate("设置");
  await capture("06-settings-light");
  await page.getByLabel("主题", { exact: true }).selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await navigate("接入配置");
  await capture("07-machines-dark");
  if (!captureOnly) await checkContrast("dark");
  await navigate("执行审计");
  await capture("08-audit-dark");
  if (!captureOnly) await checkContrast("dark", true);
  await navigate("会话审计");
  await capture("09-conversations-dark");
  if (!captureOnly) {
    await checkContrast("dark", true);
    await checkVerificationAudit(browser, preview.url, (auditPage) =>
      checkContrast("dark", true, auditPage),
    );
    report.checks.push("Dark conversation audit: keyboard recovery preserves machine scope and exact query, opens the original verification record, and issues only read RPCs");
  }
  await navigate("设置");
  await page.getByLabel("主题", { exact: true }).selectOption("light");
  await page.setViewportSize({ width: 980, height: 660 });
  for (const [label, file] of [
    ["接入配置", "10-machines-compact"],
    ["关系与授权", "24-graph-compact"],
    ["执行审计", "11-audit-compact"],
    ["会话审计", "12-conversations-compact"],
    ["小队设置", "13-teams-compact"],
    ["设置", "14-settings-compact"],
  ]) {
    await navigate(label);
    if (label === "执行审计" && !captureOnly) {
      const audit = page.locator(".execution-audit");
      await expect(audit.locator(".audit-export > summary")).toBeVisible();
      await expect(audit.getByRole("combobox", { name: "CSV 内容" })).toBeHidden();
      const layout = await audit.evaluate((root) => {
        const full = (root, view) => [...root.querySelectorAll(".audit-record")].filter((row) => {
          const rect = row.getBoundingClientRect();
          return rect.top >= view.top && rect.bottom <= Math.min(view.bottom, innerHeight);
        }).length;
        const view = root.closest(".content").getBoundingClientRect();
        const status = root.querySelector(".audit-filters").getBoundingClientRect();
        const time = root.querySelector(".audit-time-range").getBoundingClientRect();
        return { visibleRows: full(root, view), filtersShareRow: time.top < status.bottom && time.bottom > status.top };
      });
      assert.ok(layout.visibleRows >= 2, JSON.stringify(layout));
      assert.ok(layout.filtersShareRow, JSON.stringify(layout));
    }
    await capture(file);
  }
  report.checks.push(
    "Six pages, light/dark, 1440×960 and 980×660 captured without horizontal overflow",
  );
  if (!captureOnly)
    report.checks.push(
      "Representative brand, active navigation, guide text and primary action text contrast is at least 4.5:1 in both themes",
    );

  if (!captureOnly) {
    const toggle = page.getByRole("button", { name: "收起侧栏", exact: true });
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "展开侧栏", exact: true })).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.setViewportSize({ width: 1440, height: 960 });
    await navigate("接入配置");
    const guide = page.getByRole("region", { name: "首次委派" });
    await expect(guide.locator("[aria-current=step]")).toContainText("配置关系");
    await expect(guide.locator(".access-guide-example")).toHaveCount(0);
    guideFixture = "mismatch";
    await page.getByRole("button", { name: "刷新数据" }).click();
    await expect(guide.locator("[aria-current=step]")).toContainText("从原生会话委派");
    await expect(guide.getByText("已记录一条成功的委派。")).toHaveCount(0);
    const example = guide.locator(".access-guide-example");
    const summary = example.locator("summary");
    const promptBox = example.getByRole("textbox", { name: "只读委派提示词", exact: true });
    const copy = example.getByRole("button", { name: "复制只读委派提示词", exact: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await summary.press("Enter");
    await expect(promptBox).toBeVisible();
    await expect(promptBox).toHaveAttribute("readonly", "");
    assert.ok(await example.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    auditCalls = [];
    await page.evaluate(() => {
      window.__firstUseClipboard = { calls: [], deny: false, original: Object.getOwnPropertyDescriptor(navigator, "clipboard") };
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
        writeText: async text => {
          window.__firstUseClipboard.calls.push(text);
          if (window.__firstUseClipboard.deny) throw new Error("fixture denied");
        }
      } });
    });
    try {
      const proposed = await promptBox.inputValue();
      assert.equal(proposed, "请通过 Bridge MCP，向已授权的子 Agent 委派一次只读连通测试：只让它回复「委派已收到」，请勿读取或修改文件。接收方不明确时请先问我；授权或连接失败时请说明原因，不要换接收方。结果未知时只查询原请求，不要重新提交。");
      await copy.press("Enter");
      await expect(example.getByRole("status")).toHaveText("已复制提示词，尚未发起委派。");
      await page.evaluate(() => { window.__firstUseClipboard.deny = true; });
      await copy.press("Enter");
      await expect(example.getByRole("status")).toHaveText("复制失败，可在提示词框中手动复制。");
      await expect(copy).toBeFocused();
      await promptBox.focus();
      await page.keyboard.press("Control+a");
      assert.equal(await promptBox.evaluate(el => el.selectionEnd - el.selectionStart), proposed.length);
      assert.deepEqual(await page.evaluate(() => window.__firstUseClipboard.calls), [proposed, proposed]);
      assert.deepEqual(auditCalls.filter(({method,params}) => !["snapshot", "graphPending", "graphLayout", "preview.preferences"].includes(method)), []);
      await expect(guide.locator("[aria-current=step]")).toContainText("从原生会话委派");
    } finally {
      auditCalls = null;
      await page.evaluate(() => {
        const original = window.__firstUseClipboard.original;
        if (original) Object.defineProperty(navigator, "clipboard", original);
        else delete navigator.clipboard;
        delete window.__firstUseClipboard;
      });
      await page.setViewportSize({ width: 1440, height: 960 });
    }
    report.checks.push("First-use read-only prompt copies only text and remains keyboard-selectable if clipboard is denied");
    await guide.getByRole("button", { name: "查看执行审计" }).click();
    await expect(page.getByRole("heading", { name: "执行审计" })).toBeVisible();
    guideFixture = "success";
    await navigate("接入配置");
    await page.getByRole("button", { name: "刷新数据" }).click();
    await expect(guide.getByText("已记录一条成功的委派。")).toBeVisible();
    await expect(example).toHaveCount(0);
    await guide.getByRole("button", { name: "查看原任务" }).click();
    const delegated = page.getByRole("dialog", { name: "任务详情" });
    await expect(delegated.locator(".task-audit-origin dd")).toHaveText("preview-request-2");
    await expect(delegated.getByRole("region", { name: "原执行路径" })).toContainText("绑定目标");
    await capture("23-delegated-task");
    await delegated.getByRole("button", { name: "关闭任务详情" }).click();
    report.checks.push("First delegation advances only on matching original success and opens the original read-only request");
    await navigate("关系与授权");
    const saved = page.locator(".graph-saved-relations:visible");
    await expect(saved).toHaveCount(1);
    const disclosure = saved.locator(":scope > summary");
    await disclosure.focus();
    await disclosure.press("Enter");
    await expect(saved).toContainText("全部机器 · 后台关系快照");
    await expect(saved.getByRole("list", { name: "已授权的目标" }).getByRole("listitem")).toHaveCount(1);
    await expect(saved.getByRole("list", { name: "已授权的目标" }).getByRole("listitem")).toContainText("允许委派给");
    await expect(saved.getByRole("list", { name: "已授权的目标" }).getByRole("listitem")).toContainText("机器");
    await disclosure.press("Enter");
    report.checks.push("Saved delegation relationships are shown in a read-only keyboard disclosure");
    await navigate("接入配置");
    const search = page.getByRole("searchbox", { name: "搜索机器与 Agent" });
    await search.fill("没有这台机器");
    await expect(
      page.getByText("没有匹配的机器或 Agent", { exact: true }),
    ).toBeVisible();
    await capture("15-search-empty");
    await page
      .getByRole("button", { name: "清空机器搜索", exact: true })
      .click();
    await expect(search).toBeFocused();
    await expect(page.locator(".inventory-node")).toHaveCount(3);
    report.checks.push(
      "Search, empty state and clear-to-focus work without changing resource identities",
    );

    await page.getByRole("button", { name: "收起侧栏", exact: true }).click();
    await expect(page.locator(".workbench")).toHaveClass(/sidebar-collapsed/);
    await capture("16-sidebar-collapsed");
    await page.reload();
    await expect(page.locator(".workbench")).toHaveClass(/sidebar-collapsed/);
    await page.getByRole("button", { name: "展开侧栏", exact: true }).click();
    report.checks.push(
      "Sidebar preference survives reload; navigation remains accessible by name",
    );

    const addMachine = page.getByRole("button", { name: "添加 Linux 机器", exact: true });
    await addMachine.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await capture("17-add-machine-dialog");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(addMachine).toBeFocused();
    await checkAddMachineFocus(page, preview.url, addMachine);
    report.checks.push("Linux machine dialog focuses stage headings and restores focus in the mocked flow");
    const configure = page.locator(".inventory-configure").first();
    let freshHandshake = false;
    const mcpMethods = [];
    await page.route("**/rpc", async (route) => {
      const payload = route.request().postDataJSON();
      if (!payload.method.startsWith("mcp.")) return route.continue();
      mcpMethods.push(payload.method);
      if (payload.method !== "mcp.status") return route.abort();
      return route.fulfill({ json: { ok: true, result: {
        nodeId: payload.params.nodeId, adapter: payload.params.adapter,
        enabled: true, installed: true, conflict: false, state: "installed",
        facts: { config: "present", nativeLoad: freshHandshake ? "loaded" : "reload_required",
          connection: "connected", tools: freshHandshake ? "available" : "unknown",
          authorization: "valid", ownership: "bridge" },
        evidence: { observation: { freshness: "current",
          observedAt: new Date(Date.now() - (freshHandshake ? 0 : 120000)).toISOString() } },
      } } });
    });
    await configure.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const nextStep = page.locator(".mcp-next-step");
    await expect(nextStep).toContainText("请在原生客户端重新加载 MCP 配置后核对。");
    const handshake = page.locator(".mcp-status-grid > div").filter({ hasText: "原生 MCP 握手" });
    await expect(handshake.locator("dd")).toHaveText("未验证");
    assert.ok(mcpMethods.length > 0);
    assert.ok(mcpMethods.every((method) => method === "mcp.status"));
    report.checks.push("Agent configuration explains the next MCP step without probing or writing configuration");
    await capture("18-agent-configuration");
    await page.keyboard.press("Escape");
    await expect(configure).toBeFocused();
    report.checks.push(
      "Machine and native configuration dialogs open, close with Escape, and return native configuration focus",
    );

    freshHandshake = true;
    const desktopSize = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 750 });
    await configure.click();
    await expect(handshake.locator("dd")).toHaveText("已连接");
    const grid = page.locator(".mcp-status-grid");
    await expect(grid).toBeVisible();
    assert.equal(await grid.evaluate(e => getComputedStyle(e).gridTemplateColumns.split(" ").length), 1);
    assert.ok(await grid.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
    assert.ok(mcpMethods.every(method => method === "mcp.status"));
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.setViewportSize(desktopSize);
    report.checks.push("Native MCP handshake shows stale evidence as unverified and fresh evidence as connected in a narrow configuration panel");
    assert.equal(await page.locator(".inventory-start").count(), 0);
    await navigate("会话审计");
    assert.equal(await page.locator(".workspace-followup textarea").count(), 0);
    const executionWrites = preview.fixture.calls.filter((call) =>
      ["nodeRequest", "team.execute", "replyPermission", "cancelTask"].includes(
        call.method,
      ),
    );
    assert.equal(executionWrites.length, 0);
    report.checks.push(
      "Configuration/audit remains read-only for execution: no start/follow-up controls or execution requests",
    );
  }
  if (!captureOnly) await checkTaskTimeline();
  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.externalRequests, []);
  if (!captureOnly)
    report.checks.push(
      "Bundled IBM Plex Sans and path-only IBM Plex Mono load; UI, icons and fonts make no external HTTP requests",
    );
  report.status = "passed";
})()
  .catch(async (error) => {
    report.status = "failed";
    report.error = error.stack;
    process.exitCode = 1;
    try {
      await page?.screenshot({ path: path.join(out, "failure.png") });
    } catch {}
  })
  .finally(async () => {
    await browser?.close();
    await preview?.close();
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(
      path.join(out, "report.json"),
      JSON.stringify(report, null, 2) + "\n",
    );
    console.log(JSON.stringify(report, null, 2));
  });
