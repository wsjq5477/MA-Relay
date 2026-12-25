// Real renderer + actual coordinator, controlled native worker only.
const {chromium}=require(process.env.AGENTBRIDGE_PLAYWRIGHT_PACKAGE||'playwright-core');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const [url,output]=process.argv.slice(2);
const wait=l=>l.waitFor({state:'visible',timeout:30000});
const executablePath=process.env.AGENTBRIDGE_TEST_CHROMIUM||(process.platform==='win32'?'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe':'/usr/bin/chromium');
(async()=>{
 fs.mkdirSync(output,{recursive:true});const browser=await chromium.launch({executablePath,headless:true});let page;
 try {
  const context=await browser.newContext({viewport:{width:1500,height:1000},deviceScaleFactor:1});page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const fixture=async name=>{const r=await context.request.get(url+'/fixture-'+name);assert(r.ok(),await r.text());return r.json();};
  const screenshot=name=>page.screenshot({path:path.join(output,name+'.png'),fullPage:true});
  const button=name=>page.getByRole('button',{name,exact:true});
  await page.goto(url);await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:/^(协作|关系与授权)$/}).click();
  await wait(page.getByRole('heading',{name:'协作与实时路由'}));const initial=await fixture('state');
  await button('编辑授权').click();const modal=page.getByRole('dialog',{name:'连接策略与确认'});await wait(modal);
  await modal.getByLabel('策略所属主 Agent').selectOption(initial.leaderId);
  const save=modal.getByRole('button',{name:'保存预授权范围'});await wait(save);assert(await save.isDisabled());
  await modal.getByText('明确确认此主身份的预授权目标',{exact:true}).click();assert(await save.isEnabled());await save.click();
  await wait(modal.getByText('授权操作已确认；未执行任何任务。',{exact:true}));await modal.getByRole('button',{name:'关闭连接策略'}).click();
  await wait(page.getByText('预授权 · 未连接',{exact:true}).first());assert.equal((await fixture('state')).tasks,0);
  await button('全部关系').click();await wait(page.locator('.routing-relation-entry').first());assert((await page.locator('.routing-relation-entry').count())>=10);
  await screenshot('00-idle-relations');await button('实时会话').click();
  await page.evaluate(()=>{window.__routeEvents=[];new MutationObserver(()=>{for(const e of document.querySelectorAll('.routing-event')){const row=e.closest('.routing-channel');window.__routeEvents.push({at:Date.now(),id:row?.getAttribute('title'),direction:e.classList.contains('in')?'in':'out',text:e.textContent});}}).observe(document.body,{childList:true,subtree:true});});
  await fixture('seed');await page.waitForFunction(()=>document.querySelectorAll('.routing-channel.active').length===10,null,{timeout:30000});
  await page.waitForFunction(()=>new Set(window.__routeEvents.filter(e=>e.direction==='out').map(e=>e.id)).size===10,null,{timeout:30000});const eventTimeline=await page.evaluate(()=>window.__routeEvents);fs.writeFileSync(path.join(output,'event-timeline-out.json'),JSON.stringify(eventTimeline,null,2));const started=await fixture('state');assert.equal(started.active,10);assert.equal(new Set(started.originalIds).size,10);await screenshot('01-routing-ten-sessions');
  await page.reload();await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:/^(协作|关系与授权)$/}).click();await wait(page.getByRole('heading',{name:'协作与实时路由'}));await page.waitForFunction(()=>document.querySelectorAll('.routing-channel.active').length===10,null,{timeout:30000});assert.equal(await page.locator('.routing-pulse').count(),0);
  const first=page.locator('.routing-channel[title="controlled-session-1"]');await first.scrollIntoViewIfNeeded();await fixture('finish');await wait(first.locator('.routing-event.in'));await wait(page.locator('.routing-pulse.in').first());await screenshot('02-original-return');
  await fixture('new');await page.waitForFunction(()=>document.querySelectorAll('.routing-channel.active').length===10&&document.querySelectorAll('.routing-history-row').length===11,null,{timeout:30000});
  const sameEndpoint=page.locator('.routing-target-group').filter({has:page.locator('.routing-channel[title="controlled-session-1"]')});assert.equal(await sameEndpoint.count(),1);assert.equal(await sameEndpoint.locator('.routing-channel').count(),2);assert.equal(await sameEndpoint.locator('.routing-channel[title="controlled-session-11"].active').count(),1);assert.equal(await sameEndpoint.locator('.routing-channel[title="controlled-session-1"]').count(),1);await sameEndpoint.scrollIntoViewIfNeeded();await screenshot('02a-same-target-two-original-sessions');
  const row=page.locator('.routing-history-row').filter({hasText:'隔离原任务 2：检查受控结果'});await row.click();const drawer=page.getByRole('dialog',{name:'任务详情'});await wait(drawer);await wait(drawer.getByRole('button',{name:'处理这条原执行'}));assert.equal(await drawer.getByRole('button',{name:'取消本轮',exact:true}).count(),0);
  await drawer.getByRole('button',{name:'处理这条原执行'}).click();await drawer.getByRole('button',{name:'取消本轮',exact:true}).click();await wait(page.getByRole('dialog',{name:'取消当前轮次？'}));await screenshot('03-cancel-confirm');await button('继续执行').click();await drawer.getByRole('button',{name:'返回只读审计'}).click();await page.keyboard.press('Escape');
  await page.setViewportSize({width:1000,height:604});await screenshot('04a-routing-1000x604');await page.setViewportSize({width:800,height:760});await screenshot('04-routing-narrow');assert((await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))<=2);
  await fixture('offline');await button('刷新数据').click();await wait(page.getByText('上次记录 · 当前未核对',{exact:true}));assert(await button('编辑授权').isDisabled());assert.equal(await page.locator('.routing-pulse').count(),0);assert.equal(await page.locator('.routing-history-icon.unknown').count(),11);assert.equal(await page.locator('.routing-history-icon.success').count(),0);await screenshot('05-stale');
  const state=await fixture('state');assert.equal(state.tasks,11);assert.equal(state.delegations,11);assert.equal(state.active,10);assert.equal(state.policyWrites,1);assert.equal(state.cancelWrites,0);assert.equal(new Set(state.originalIds).size,11);assert.deepEqual(errors,[]);fs.writeFileSync(path.join(output,'state.json'),JSON.stringify(state,null,2));console.log('PASS real renderer, control plane, 10 routes, original events, one grant, zero UI dispatch/cancel, stale gate',state);
 }catch(e){if(page)await page.screenshot({path:path.join(output,'unexpected-state.png'),fullPage:true}).catch(()=>{});throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
