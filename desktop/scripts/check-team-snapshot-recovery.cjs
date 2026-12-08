// Production renderer and disposable preview. Team RPCs are intercepted.
const assert = require("node:assert/strict");
const { chromium, expect } = require("../node_modules/@playwright/test");
const { startPreview } = require("./preview-ui.cjs");

async function main() {
  const executablePath = process.env.AGENTBRIDGE_TEST_CHROMIUM;
  assert.ok(executablePath, "Set AGENTBRIDGE_TEST_CHROMIUM to the non-C-drive Chromium executable.");
  const preview = await startPreview({ port: 0 });
  let browser;
  try {
    browser = await chromium.launch({ executablePath, headless: true });
    const page = await browser.newPage();

    const operationId = "preview-team-pending";
    const intent = JSON.stringify({
      method: "team.registerAgent",
      params: {
        operationId, kind: "mcp", externalKey: "fixture-pending",
        name: "待核对登记", purpose: "合成原意图",
      },
    });
    const empty = { stage: "I07C1", agents: [], teams: [], runs: [], automaticCoordination: false };
    const recovered = {
      ...empty,
      agents: [{
        agentId: "fixture-agent", kind: "mcp", entryKey: "fixture-entry",
        name: "预览名册成员", purpose: "合成读取数据", inputs: "", outputs: "",
        limitations: "", revision: 1, disabled: false,
      }],
    };
    const snapshots = [];
    const queries = [];
    const unexpected = [];
    const pageErrors = [];
    let mode = "failed";
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.route("**/rpc", async route => {
      const { method, params } = route.request().postDataJSON();
      if (method === "preview.preferences") return route.continue();
      if (method === "snapshot") {
        const response = await route.fetch();
        const payload = await response.json();
        payload.result.directory = "";
        return route.fulfill({ response, json: payload });
      }
      if (method === "team.snapshot") {
        snapshots.push(mode);
        return route.fulfill({ json: mode === "failed"
          ? { ok: false, error: { code: "FIXTURE_READ_FAILED", message: "Fixture snapshot failed" } }
          : { ok: true, result: mode === "empty" ? empty : recovered } });
      }
      if (method === "team.operation") {
        queries.push(params);
        return route.fulfill({ json: { ok: true, result: { state: "unknown" } } });
      }
      unexpected.push(method);
      return route.abort();
    });

    await page.goto(preview.url);
    const pendingKey = await page.evaluate(async raw => {
      const directory = "";
      const key = "agentbridge.team.pending." + directory;
      localStorage.setItem(key, raw);
      return key;
    }, intent);
    const team = page.locator(".team-workspace");
    const retry = team.getByRole("button", { name: "重试读取", exact: true });
    const roster = team.getByRole("heading", { name: "暂无可用的小队智能体", exact: true });
    const agents = team.getByRole("button", { name: "智能体", exact: true });
    const initialError = team.getByText("暂无法读取小队设置。", { exact: true });
    const cached = team.getByText("暂无法刷新小队设置。当前显示上次读取的内容。", { exact: true });
    const pending = team.getByRole("button", { name: "查询原小队操作", exact: true });
    const notice = team.getByText(/尚无匹配原ID与完整指纹的收据/);

    await page.locator(".sidebar").getByRole("button", { name: "小队设置", exact: true }).press("Enter");
    await expect(initialError).toBeVisible();
    await expect(roster).toHaveCount(0);
    await expect(agents.locator("span")).toHaveCount(0);
    mode = "empty";
    await expect(retry).toBeEnabled();
    await retry.press("Enter");
    await expect(roster).toBeVisible();
    await expect(initialError).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    await expect(agents.locator("span")).toHaveText("0");

    await pending.press("Enter");
    await expect(notice).toBeVisible();
    mode = "failed";
    await expect(cached).toBeVisible();
    await expect(roster).toBeVisible();
    await expect(agents.locator("span")).toHaveText("0");
    await expect(notice).toBeVisible();
    await expect(pending).toBeEnabled();

    await team.getByRole("button", { name: "登记智能体", exact: true }).press("Enter");
    const draft = team.getByRole("textbox", { name: "智能体名称", exact: true });
    const save = team.getByRole("button", { name: "保存智能体", exact: true });
    await draft.fill("未提交的登记草稿");
    await expect(save).toBeDisabled();
    mode = "recovered";
    await expect(retry).toBeEnabled();
    await retry.press("Enter");
    await expect(team.getByRole("heading", { name: "预览名册成员", exact: true })).toBeVisible();
    await expect(agents.locator("span")).toHaveText("1");
    await expect(cached).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    await expect(agents).toHaveAttribute("aria-current", "page");
    await expect(draft).toHaveValue("未提交的登记草稿");
    await expect(notice).toBeVisible();
    await expect(pending).toBeEnabled();
    await expect(save).toBeDisabled();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), pendingKey), intent);
    assert.deepEqual(snapshots.filter((value, index) => value !== snapshots[index - 1]), ["failed", "empty", "failed", "recovered"]);
    const settings = team.getByRole("button", { name: "小队设置", exact: true });
    const teamName = team.getByRole("textbox", { name: "小队名称", exact: true });
    const charter = team.getByRole("textbox", { name: "小队公共约定", exact: true });
    const member = team.getByRole("checkbox", { name: /预览名册成员/ });
    const saveTeam = team.getByRole("button", { name: "保存小队", exact: true });
    await settings.press("Enter");
    await teamName.fill("未提交的小队");
    await charter.fill("先核对来源。\n发布前由人工确认。");
    await member.check();
    await team.getByRole("combobox", { name: "主智能体", exact: true })
      .selectOption("fixture-agent");
    mode = "failed";
    await expect(cached).toBeVisible({ timeout: 10_000 });
    await expect(teamName).toHaveValue("未提交的小队");
    await expect(charter).toHaveValue("先核对来源。\n发布前由人工确认。");
    mode = "empty";
    await expect(roster).toBeVisible({ timeout: 10_000 });
    await expect(cached).toHaveCount(0);
    await expect(teamName).toHaveCount(0);
    await expect(charter).toHaveCount(0);
    mode = "recovered";
    await expect(member).toBeChecked({ timeout: 10_000 });
    await expect(settings).toHaveAttribute("aria-current", "page");
    await expect(saveTeam).toBeDisabled();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), pendingKey), intent);
    await expect(teamName).toHaveValue("未提交的小队");
    await expect(charter).toHaveValue("先核对来源。\n发布前由人工确认。");
    assert.deepEqual(queries, [{ operationId }]);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(pageErrors, []);
    console.log("Team snapshot read feedback, retry and roster-remount draft preservation passed in the controlled preview.");
  } finally {
    try {
      await browser?.close();
    } finally {
      await preview.close();
    }
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
