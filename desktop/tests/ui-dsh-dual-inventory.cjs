'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { mock } = require('./ui-workspace-fixture.cjs');
const out = path.resolve(process.argv[2] || path.join(__dirname, '../../artifacts/ui-dsh-dual-inventory'));
const executable = 'E:/fixture/dsh/dsh.exe';
const errorText = '受控夹具：DSH ACP 检查失败，请重新扫描。';
const emptyText = '当前类型筛选没有匹配的 Agent。选择「全部适配器」可查看其他类型。';
const fixture = [
  ['fixture-dsh-next', 'dsh-next', 'DSH NEXT', true],
  ['fixture-dsh-acp', 'dsh-acp', 'DSH ACP', false],
].map(([nodeId, adapter, name, connected]) => ({
  nodeId, adapter, name, executable, machineId: 'local', version: 'fixture-dsh-version',
  online: true, connected, healthy: connected, executionSupported: connected, available: connected,
  status: connected ? 'connected' : 'tool_error', ...(connected ? {} : { error: errorText }),
}));
const report = { date: new Date().toISOString(), version: require('../package.json').version,
  environment: 'Frozen production dist / Chromium / synthetic Windows IPC', fixture,
  modelCalls: 0, status: 'failed', pageErrors: [] };
const pages = [];
let frozen, server, browser, origin, expect;
function installInventory(nodes) {
  const control = window.__dshInventory = { phase: 'broken', phases: [] };
  const original = window.agentbridge.call;
  window.agentbridge.call = async (method, params) => {
    const reply = await original(method, params);
    if (method === 'snapshot' && reply.ok) {
      const { phase } = control;
      reply.result.nodes.push(nodes[0]);
      if (phase === 'broken') reply.result.nodes.push(nodes[1]);
      if (phase === 'recovered') {
        const { error, ...recovered } = nodes[1];
        reply.result.nodes.push({ ...recovered, connected: true, healthy: true,
          executionSupported: true, available: true, status: 'connected' });
      }
      control.phases.push(phase);
    }
    return reply;
  };
}
async function verify(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  pages.push(page);
  page.on('pageerror', error => report.pageErrors.push(error.message));
  await page.addInitScript({ content: `(${mock.toString()})({}); (${installInventory.toString()})(${JSON.stringify(fixture)});` });
  await page.goto(origin);
  const cards = page.locator('.inventory-node');
  const next = cards.locator('xpath=self::*[@data-inventory-node-id="fixture-dsh-next"]');
  const acp = cards.locator('xpath=self::*[@data-inventory-node-id="fixture-dsh-acp"]');
  const type = page.getByRole('combobox', { name: 'Agent 类型', exact: true });
  const scan = page.getByRole('button', { name: '重新扫描 · 本机测试机器', exact: true });
  const empty = page.getByText(emptyText, { exact: true });
  const shot = name => page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
  await expect(cards).toHaveCount(5);
  await expect(page.locator('section[aria-label="本机测试机器"] .inventory-node')).toHaveCount(4);
  for (const [card, adapter] of [[next, 'dsh-next'], [acp, 'dsh-acp']]) {
    await expect(card).toHaveCount(1);
    await expect(card.locator('.inventory-node-icon')).toHaveAttribute('data-adapter', adapter);
  }
  const search = page.getByRole('searchbox').or(page.getByRole('textbox', { name: /搜索|查找/ }))
    .or(page.getByPlaceholder(/搜索|查找|安装位置/)).and(page.locator('input:visible'));
  await search.fill(executable);
  await expect(cards).toHaveCount(2);
  await expect(scan).toBeEnabled();
  const descriptions = [];
  for (const [card, prefix] of [[next, '已接入'], [acp, '未接入']]) {
    const details = card.locator('.inventory-node-details');
    await details.locator('summary').press('Enter');
    await expect(details.locator('code:visible')).toHaveText(executable);
    await expect(details.locator('p:visible')).toHaveText(new RegExp(`^${prefix} · \\S`));
    descriptions.push((await details.locator('p').innerText()).slice(`${prefix} · `.length));
  }
  // The supplied renderer delegates capability wording to an omitted helper.
  assert.notEqual(...descriptions, 'each adapter should describe its own capabilities');
  await expect(acp.getByText(errorText, { exact: true })).toBeVisible();
  await expect(acp.getByText('工具检查异常', { exact: true })).toBeVisible();
  await expect(next.getByText(errorText, { exact: true })).toHaveCount(0);
  const start = next.getByRole('button', { name: '开始会话', exact: true });
  if (await start.count()) await expect(start).toBeEnabled();
  else {
    await expect(next.locator('.inventory-node-name .ui-status')).toHaveText('已接入');
    await expect(next.locator('.inventory-configure')).toBeEnabled();
  }
  await expect(acp.locator('.inventory-start')).toHaveCount(0);
  await expect(acp.locator('.inventory-configure')).toBeEnabled();
  const summary = acp.locator('.inventory-menu > summary');
  await summary.press('Enter');
  const attach = acp.getByRole('button', { name: '接入', exact: true });
  await expect(attach).toBeDisabled();
  await expect(acp.getByRole('button', { name: /^(开始会话|接入|检查|启用(?: Agent)?)$/ })
    .and(page.locator(':enabled'))).toHaveCount(0);
  await attach.evaluate(button => button.focus());
  await expect(summary).toBeFocused();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `horizontal overflow at ${width}px`);
  await scan.focus();
  await page.keyboard.press('Escape');
  await expect(acp.locator('.inventory-menu[open]')).toHaveCount(0);
  await expect(summary).toBeFocused();
  await shot(width === 390 ? 'narrow' : 'desktop');
  for (const node of fixture) {
    await type.selectOption(`adapter:${node.adapter}`);
    await expect(cards).toHaveCount(1);
    await expect(cards).toHaveAttribute('data-inventory-node-id', node.nodeId);
    await expect(empty).toHaveCount(0);
  }
  await type.selectOption({ label: '全部适配器' });
  await expect(cards).toHaveCount(2);
  const attention = page.getByRole('button', { name: '待设置或异常', exact: true });
  await attention.click();
  await expect(cards).toHaveCount(1);
  await expect(acp).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '显示 1 / 2 个 Agent' }))
    .toHaveText('显示 1 / 2 个 Agent，1 个有待设置或异常记录。');
  await type.selectOption('adapter:dsh-next');
  await expect(cards).toHaveCount(0);
  await expect(attention).toHaveAttribute('aria-pressed', 'true');
  await type.selectOption('all');
  await page.getByRole('button', { name: '全部状态', exact: true }).click();
  await expect(cards).toHaveCount(2);
  if (width === 390) return;
  await page.evaluate(() => { window.__dshInventory.phase = 'recovered'; });
  await expect(acp).toHaveAttribute('aria-label', /(?:可开始会话|已接入)$/, { timeout: 30_000 });
  await expect(acp.getByText(errorText, { exact: true })).toHaveCount(0);
  await expect(cards).toHaveCount(2);
  await expect(next).toBeVisible();
  const details = acp.locator('.inventory-node-details');
  if (!(await details.locator('code').isVisible())) await details.locator('summary').press('Enter');
  await expect(details.locator('code:visible')).toHaveText(executable);
  await shot('recovery');
  await type.selectOption('adapter:dsh-acp');
  await page.evaluate(() => { window.__dshInventory.phase = 'removed'; });
  await expect(type.locator('option:checked')).toContainText('（清单中暂无记录）', { timeout: 30_000 });
  await expect(empty).toBeVisible();
  await expect(cards).toHaveCount(0);
  await shot('empty-state');
  await type.selectOption('all');
  await expect(cards).toHaveCount(1);
  await expect(next).toBeVisible();
}
(async () => {
  fs.mkdirSync(out, { recursive: true });
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = out;
  const playwright = require('../node_modules/@playwright/test');
  expect = playwright.expect;
  const executablePath = process.env.AGENTBRIDGE_TEST_CHROMIUM || undefined;
  frozen = fs.mkdtempSync(path.join(out, 'renderer-'));
  fs.cpSync(path.resolve(__dirname, '../dist'), frozen, { recursive: true });
  server = http.createServer((req, res) => {
    try {
      const file = path.resolve(frozen, decodeURIComponent(new URL(req.url, origin).pathname).replace(/^\/+/, '') || 'index.html');
      if (!file.startsWith(frozen + path.sep)) return res.writeHead(403).end();
      const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' }).end(fs.readFileSync(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await playwright.chromium.launch({ executablePath, headless: true, args: ['--disable-background-networking', '--no-proxy-server'] });
  report.browser = browser.version();
  try {
    for (const [width, height] of [[390, 844], [1280, 960]]) await verify(width, height);
  } finally {
    report.observations = await Promise.all(pages.map(page => page.evaluate(() => ({
      width: innerWidth, phases: window.__dshInventory.phases, calls: window.__testControl.calls,
    }))));
  }
  assert.deepEqual(report.observations.flatMap(item => item.calls.filter(call => call.businessAttempt || call.managementAttempt)), []);
  assert.deepEqual(report.pageErrors, []);
  report.status = 'passed';
})().catch(error => {
  report.error = error.stack;
  process.exitCode = 1;
}).finally(async () => {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  if (frozen) fs.rmSync(frozen, { recursive: true, force: true });
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
});
