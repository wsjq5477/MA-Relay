// Production renderer and controlled local preview. No model or remote calls.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { gzipSync } = require("node:zlib");
const { chromium, expect } = require("../node_modules/@playwright/test");
const { startPreview } = require("./preview-ui.cjs");
const [baseline, reportPath] = process.argv.slice(2);
assert(baseline && path.isAbsolute(baseline) && reportPath && path.isAbsolute(reportPath));
const current = path.resolve(__dirname, "../dist");
const chunk = /\/assets\/TeamWorkspace-[\w-]+\.js$/;
const report = { status: "running", scripts: {}, checks: [], external: [] };
let preview, browser;
const count = (names, root) => {
  const rows = [...names].map(url => {
    const file = path.basename(url);
    const bytes = fs.readFileSync(path.join(root, "assets", file));
    return { file, bytes: bytes.length, gzip: gzipSync(bytes).length };
  });
  assert.ok(rows.length, "expected production script requests");
  return { rows, bytes: rows.reduce((n, r) => n + r.bytes, 0), gzip: rows.reduce((n, r) => n + r.gzip, 0) };
};
(async () => {
  preview = await startPreview({ port: 0, baseline });
  browser = await chromium.launch({ ...(process.env.AGENTBRIDGE_TEST_CHROMIUM
    ? { executablePath: process.env.AGENTBRIDGE_TEST_CHROMIUM } : { channel: "msedge" }), headless: true });
  const page = await browser.newPage();
  let names = new Set();
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.origin !== preview.url) report.external.push(request.url());
    if (url.origin === preview.url && request.resourceType() === "script" && url.pathname.includes("/assets/")) names.add(url.pathname);
  });
  await page.goto(preview.url + "/__before/");
  await expect(page.locator(".inventory-node")).toHaveCount(3);
  report.scripts.before = count(names, baseline);
  names = new Set();
  await page.goto(preview.url);
  await expect(page.locator(".inventory-node")).toHaveCount(3);
  assert.ok(![...names].some(file => chunk.test(file)), "TeamWorkspace loaded before navigation");
  report.scripts.start = count(names, current);
  assert.ok(report.scripts.start.bytes < report.scripts.before.bytes, "initial JavaScript did not shrink");
  const initial = new Set(names);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(chunk, async route => { await gate; await route.continue(); });
  try {
    await page.getByRole("button", { name: "小队设置", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "正在加载小队设置" })).toBeVisible();
  } finally { release(); }
  await expect(page.getByRole("heading", { name: "小队设置", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "暂无可用的小队智能体" })).toBeVisible();
  const later = new Set([...names].filter(file => !initial.has(file)));
  assert.ok([...later].some(file => chunk.test(file)), "TeamWorkspace chunk missing on first visit");
  report.scripts.teamVisit = count(later, current);
  report.checks.push("Only team navigation requests the chunk; delayed load is announced");
  const failurePage = await browser.newPage();
  await failurePage.route(chunk, route => route.abort());
  await failurePage.goto(preview.url);
  await expect(failurePage.locator(".inventory-node")).toHaveCount(3);
  await failurePage.getByRole("button", { name: "小队设置", exact: true }).click();
  await expect(failurePage.getByRole("alert").filter({ hasText: "无法加载小队设置" })).toBeVisible();
  await failurePage.getByRole("button", { name: "接入配置", exact: true }).click();
  await expect(failurePage.locator(".inventory-node")).toHaveCount(3);
  report.checks.push("A failed team chunk leaves the rest of the workbench usable");
  assert.deepEqual(report.external, []);
  report.status = "passed";
})().catch(error => {
  report.status = "failed"; report.error = error.stack; process.exitCode = 1;
}).finally(async () => {
  await browser?.close();
  await preview?.close();
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report));
});
