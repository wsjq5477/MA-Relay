"""Headless accessibility/interaction test against actual isolated RC5 web host.
All displayed data is controlled fixture data, not real agent execution.
"""
import pathlib, re, sys
from playwright.sync_api import sync_playwright
log=pathlib.Path(sys.argv[1]); output=pathlib.Path(sys.argv[2]); output.mkdir(parents=True,exist_ok=True)
login=re.search(r'^dsh web: (http[^\s]+)$',log.read_text(errors='replace'),re.M)
assert login,'no isolated host login URL'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True)
    context=browser.new_context(viewport={'width':1440,'height':960},color_scheme='dark',locale='zh-CN')
    page=context.new_page(); page.set_default_timeout(30000)
    page.goto(login.group(1),wait_until='domcontentloaded')
    # Onboarding notice only (not an account or agreement); test profile has no real credentials.
    proceed=page.get_by_role('button',name='继续',exact=True)
    if proceed.count(): proceed.click()
    page.get_by_role('button',name='AgentBridge 工作台',exact=True).click()
    page.get_by_role('heading',name='协作工作台').wait_for()
    page.get_by_text('Controlled fixture: running test suite',exact=True).wait_for()
    page.get_by_text('Controlled fixture: awaiting permission',exact=True).wait_for()
    page.get_by_text('Controlled fixture: build succeeded',exact=True).wait_for()
    page.screenshot(path=str(output/'fixture-overview.png'))
    page.get_by_label('按任务状态筛选').select_option('waiting')
    assert page.get_by_text('Controlled fixture: awaiting permission',exact=True).is_visible()
    assert not page.get_by_text('Controlled fixture: build succeeded',exact=True).is_visible()
    page.get_by_label('按任务状态筛选').select_option('all')
    page.get_by_role('searchbox',name='搜索任务').fill('Build worker')
    assert page.get_by_text('Controlled fixture: build succeeded',exact=True).is_visible()
    assert not page.get_by_text('Controlled fixture: running test suite',exact=True).is_visible()
    page.get_by_role('searchbox',name='搜索任务').fill('')
    page.get_by_text('Controlled fixture: build succeeded',exact=True).click()
    page.get_by_role('heading',name='原任务详情').wait_for()
    page.get_by_role('heading',name='执行结果').wait_for()
    assert page.locator('pre.result').inner_text()=='Controlled build result'
    page.screenshot(path=str(output/'fixture-detail.png'))
    page.get_by_role('button',name='暂停实时刷新').click()
    page.get_by_role('button',name='继续实时刷新').wait_for()
    page.get_by_role('button',name='关闭',exact=True).click()
    assert not page.get_by_role('heading',name='原任务详情').count()
    print('PASS original native workbench sidebar, authorized snapshot, status/search filtering, event/detail/result, pause and close')
    browser.close()
