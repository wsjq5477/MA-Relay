// Local Linux / Playwright chromium / vite production bundle / synthetic IPC, model 0.
// Unlike tests/windows-*.cjs this case launches plain chromium (no Edge channel and no
// Windows absolute executable path), so it runs on this machine:
//   PLAYWRIGHT_BROWSERS_PATH=<repo>/artifacts/maintenance-offline/pw-browsers \
//   LD_LIBRARY_PATH=<repo>/artifacts/maintenance-offline/pw-libs/root/usr/lib/x86_64-linux-gnu \
//   node tests/ui-maintenance-progress.cjs
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium,expect}=require('../node_modules/@playwright/test'),{mock}=require('./ui-workspace-fixture.cjs');
const out=path.resolve(process.argv[2]||process.env.AGENTBRIDGE_MAINTENANCE_UI_DIR||path.join(__dirname,'../../artifacts/ui-maintenance-progress/2026-10-21'));
fs.mkdirSync(out,{recursive:true});
const report={date:new Date().toISOString(),version:require('../package.json').version,environment:'Linux Node / Playwright chromium / vite production dist / synthetic IPC',modelCalls:0,status:'running',checks:[],pageErrors:[],observations:{}};
let frozen,server,browser,context,page;const calls=[];
async function collect(){if(page&&!page.isClosed())calls.push(...await page.evaluate(()=>window.__testControl.calls.splice(0)));}
async function check(label){await collect();assert.equal(calls.filter(c=>c.businessAttempt).length,0);assert.deepEqual(report.pageErrors,[]);report.checks.push(label);await page.screenshot({path:path.join(out,String(report.checks.length).padStart(2,'0')+'.png')});}
// Extends the shared synthetic snapshot with the maintenance fields this case needs: the shared
// fixture has no installProgress/daemonMaintenance/upload-warning and no controllable receipt.
function maintenanceControl(initial){
 const control=window.__maintenanceControl={machines:{...(initial.machines||{})},graphPending:initial.graphPending||[],operations:{...(initial.operations||{})},pendingAt:0,operationCalls:[]};
 control.preview=initial.preview;
 control.previewCalls=0;
 const original=window.agentbridge.call;
 window.agentbridge.call=async(method,params={})=>{
  if(method==='machine.daemonPreview'&&params.machineId==='remote'&&control.preview){
   const {result,hold,error,transport}=control.preview;
   control.previewCalls++;
   if(hold)await new Promise(resolve=>{control.releasePreview=resolve;});
   if(transport)throw new Error(transport);
   if(error)return {ok:false,error:{code:'PREVIEW_FAILED',message:error}};
   return {ok:true,result:structuredClone(result)};
  }
  if(method==='graphPending')return {ok:true,result:structuredClone(control.graphPending)};
  if(method==='machine.operation'){
   control.operationCalls.push({operationId:params.operationId,at:Date.now()});
   const receipt=control.operations[params.operationId];
   return receipt?{ok:true,result:structuredClone(receipt)}:{ok:true,result:{operationId:params.operationId,state:'unknown'}};
  }
  if(method==='machine.maintainDaemon')control.pendingAt=Date.now();
  const reply=await original(method,params);
  if(method==='snapshot'&&reply&&reply.ok){
   reply.result.machines=reply.result.machines.map(m=>{const patch=control.machines[m.machineId];if(!patch)return m;const merged={...m};for(const [key,value] of Object.entries(patch)){if(value===null)delete merged[key];else merged[key]=structuredClone(value);}return merged;});
  }
  return reply;
 };
}
async function fresh(patch={},width=1280,height=860){await collect();await context?.close();context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'});page=await context.newPage();page.on('pageerror',e=>report.pageErrors.push(e.message));await page.addInitScript(mock,{});await page.addInitScript(maintenanceControl,patch);await page.goto('http://127.0.0.1:'+server.address().port);await expect(page.locator('.inventory-node')).toHaveCount(3);}
function dialog(){return page.getByRole('dialog',{name:'后台维护',exact:true});}
function receiptDetails(role='status'){return dialog().getByRole(role,{name:'上次维护结果',exact:true});}
async function openMaintenance(){const group=page.locator('.inventory-machine').filter({hasText:'远端测试机器'});await group.locator('summary[aria-label="远端测试机器 的更多操作"]').click();await group.getByRole('button',{name:'后台维护',exact:true}).click();await expect(dialog()).toContainText('0.6.0-alpha.24');}
const ledger=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('agentbridge-machine-operation:controlled-ui-state-profile')||'null'));
const operationCalls=()=>page.evaluate(()=>window.__maintenanceControl.operationCalls.map(c=>({operationId:c.operationId,delay:c.at-window.__maintenanceControl.pendingAt})));
(async()=>{
 frozen=fs.mkdtempSync(path.join(os.tmpdir(),'ab-maintenance-ui-'));const renderer=path.join(frozen,'renderer');fs.cpSync(path.resolve(__dirname,'../dist'),renderer,{recursive:true});
 server=http.createServer((req,res)=>{try{const relative=decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\/+/,'')||'index.html';const file=path.resolve(renderer,relative);if(!file.startsWith(renderer+path.sep))return res.writeHead(403).end();res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});report.browser=browser.version();report.node=process.version;

 // 1) Upload phase, byte counters, warning-as-hint, and live snapshot resolution in the dialog.
 await fresh({machines:{remote:{installProgress:{phase:'uploading',completedBytes:524288,totalBytes:2097152},progressWarning:{code:'SSH_PROGRESS_WARNING',causeCode:'EPIPE',message:'进度显示更新失败（EPIPE），上传继续；发送维护前仍须保存本地台账。'}}}});
 await openMaintenance();
 await expect(dialog()).toContainText('正在上传 512 KiB / 2.0 MiB');
 await expect(dialog().getByRole('progressbar',{name:'后台维护进度'})).toHaveAttribute('aria-valuenow','25');
 await expect(dialog().getByRole('status').filter({hasText:'进度显示更新失败'})).toContainText('上传仍在继续');
 assert.equal(await dialog().getByRole('alert').count(),0,'progress warning must render as a hint, not a failure');
 const card=page.locator('.inventory-machine').filter({hasText:'远端测试机器'});
 await expect(card).toContainText('正在上传 512 KiB / 2.0 MiB');
 await page.evaluate(()=>{window.__maintenanceControl.machines.remote.installProgress={phase:'verifying',completedBytes:2097152,totalBytes:2097152};});
 await expect(dialog()).toContainText('正在校验 2.0 MiB / 2.0 MiB',{timeout:8000});
 await check('Machine card and dialog show upload stage, byte counters and a non-failure progress warning; the open dialog follows the live snapshot instead of the stale click-time object');
 await page.getByRole('button',{name:'关闭后台维护'}).click();

 // 2) Unconfirmed original operation: actions disabled, waiting text, bounded 1s/2s auto-query of the same operationId, then settlement.
 await fresh();
 await openMaintenance();
 await dialog().getByRole('button',{name:'升级后台',exact:true}).click();
 await dialog().getByRole('button',{name:'确认升级',exact:true}).click();
 await expect(dialog().getByText('已发送维护指令，等待远端切换（原操作已保留，不会重做）')).toBeVisible();
 const noUpgrade=()=>dialog().getByText(/无需升级/);
 await expect(noUpgrade()).toHaveCount(0);
 await expect(dialog().getByRole('button',{name:'升级后台',exact:true})).toBeDisabled();
 await expect(dialog().getByRole('button',{name:'确认升级',exact:true})).toBeDisabled();
 const stored=await ledger();assert.equal(stored.length,1);assert.equal(stored[0].action,'maintainDaemon');assert.equal(stored[0].connectionId,'fixture-ssh');const originalId=stored[0].operationId;
 await page.evaluate(id=>{const c=window.__maintenanceControl;c.machines.remote={...(c.machines.remote||{}),daemonMaintenance:{operationId:id,state:'unknown',action:'upgrade'}};},originalId);
 await expect(receiptDetails().getByText(originalId,{exact:true})).toBeVisible();
 await expect.poll(async()=>(await operationCalls()).filter(c=>c.delay>500).length,{timeout:8000}).toBeGreaterThanOrEqual(2);
 const timed=await operationCalls();report.observations.pollDelays=timed.map(c=>c.delay);
 const polls=timed.filter(c=>c.delay>500);
 assert.ok(polls[0].delay>=600&&polls[0].delay<=2500,'first auto-query must be about 1s after the unknown receipt, got '+polls[0].delay);
 assert.ok(polls[1].delay>=2400&&polls[1].delay<=6500,'second auto-query must back off to about 2s, got '+polls[1].delay);
 assert.ok(timed.filter(c=>c.delay<=500).length<=1,'the dialog must not add unbounded immediate queries to the operation lane');
 assert.ok(timed.every(c=>c.operationId===originalId),'every automatic query must target the retained original operationId');
 await dialog().getByRole('button',{name:'查询原维护操作',exact:true}).click();
 await expect.poll(async()=>(await operationCalls()).length).toBeGreaterThan(timed.length);
 await page.evaluate(id=>{const c=window.__maintenanceControl;c.operations[id]={operationId:id,state:'confirmed',data:{action:'upgrade',machineId:'remote',connectionId:'fixture-ssh',version:'0.6.0-alpha.32'}};c.machines.remote={...(c.machines.remote||{}),daemonMaintenance:{operationId:id,state:'confirmed',action:'upgrade'}};},originalId);
 await expect(dialog().getByText('已发送维护指令，等待远端切换（原操作已保留，不会重做）')).toHaveCount(0,{timeout:15000});
 await expect(dialog().getByRole('button',{name:'升级后台',exact:true})).toBeEnabled();
 await expect(dialog().getByRole('button',{name:'确认升级',exact:true})).toBeEnabled();
 await expect(receiptDetails().getByText('升级已确认，重连状态另行核对',{exact:true})).toBeVisible();
 await expect(receiptDetails().getByText(originalId,{exact:true})).toBeVisible();
 assert.equal(await ledger(),null,'the settled original intent must be removed from the local ledger');
 const settled=await page.evaluate(()=>window.__maintenanceControl.operationCalls.length);
 await page.waitForTimeout(4500);
 assert.equal(await page.evaluate(()=>window.__maintenanceControl.operationCalls.length),settled,'auto-query must stop once the original operation is settled');
 assert.ok((await operationCalls()).every(c=>c.operationId===originalId),'manual and automatic queries must retain the original operationId');
 await check('Unconfirmed maintenance retains the original operation ID in the dialog, backs off automatic queries, and stops polling after confirmation');

 // 3) Terminal rejection reason is visible in the dialog.
 await fresh({machines:{remote:{daemonMaintenance:{operationId:'rejected-maintenance',state:'rejected',action:'upgrade',error:{code:'DAEMON_STAGE_REJECTED',message:'后台维护未执行或未完成；原版本与历史保留。'}}}}});
 await openMaintenance();
 const rejected=receiptDetails('alert');
 await expect(rejected.getByText('rejected-maintenance',{exact:true})).toBeVisible();
 await expect(rejected.getByText('升级已拒绝',{exact:true})).toBeVisible();
 await expect(rejected.getByText('DAEMON_STAGE_REJECTED',{exact:true})).toBeVisible();
 await expect(rejected.getByText('后台维护未执行或未完成；原版本与历史保留。',{exact:true})).toBeVisible();
 await check('Rejected upgrade receipt shows the original ID, exact code and recorded reason as an alert');
 await page.getByRole('button',{name:'关闭后台维护'}).click();

 // 4) A terminal maintenance receipt is not a fresh SSH connection.
 const id='auto-upgrade-fixture-'+ 'a'.repeat(80);
 const receiptPayload={installPath:'/fixture/private/daemon',password:'fixture-private-password',version:'0.6.0-alpha.32'};
 await fresh({machines:{remote:{daemonVersion:null,online:true,connectionState:'reconnecting',daemonMaintenance:{operationId:id,state:'confirmed',action:'replace',data:receiptPayload}}}},390,844);
 const case4Start=calls.length;
 const remote=page.locator('.inventory-machine').filter({hasText:'远端测试机器'});
 const checkpoint=()=>page.locator('.inventory-machine').filter({hasText:'远端测试机器'}).locator('.inventory-machine-title').getByRole('button',{name:/^(?:上次)?(?:替换|升级).* · 查看$/});
 await expect(checkpoint()).toHaveText('替换已确认，重连未确认 · 查看');
 await checkpoint().click();
 const confirmed=receiptDetails();
 const confirmedText=confirmed.getByText('替换已确认，重连状态另行核对',{exact:true});
 const connection=confirmed.getByText(/^当前连接：/);
 await expect(confirmedText).toBeVisible();
 await expect(connection).toHaveText('当前连接：重连中');
 const displayedId=confirmed.getByText(id,{exact:true});
 await expect(displayedId).toBeVisible();
 await expect(confirmed).toHaveCSS('user-select','text');
 assert.equal(await displayedId.evaluate(element=>{
  const range=document.createRange();
  range.selectNodeContents(element);
  const selection=window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  const selected=selection.toString();
  selection.removeAllRanges();
  return selected;
 }),id,'the full original ID must be selectable');
 await expect(confirmed).not.toContainText(/在线|健康|实际版本|已安装/);
 for(const sentinel of Object.values(receiptPayload))await expect(confirmed).not.toContainText(sentinel);
 assert.ok(await dialog().evaluate(modal=>[document.documentElement,modal,modal.querySelector('.modal-body')].every(element=>element.scrollWidth<=element.clientWidth+1)),'390px receipt dialog and document must not overflow horizontally');
 // Each uncertain snapshot follows a known state so both updates are observed.
 for(const [online,connectionState,label] of [
  [true,'online','在线'],
  [false,'disconnected','已断开'],
  [false,null,'尚未确认'],
  [false,'disconnected','已断开'],
  [false,'online','尚未确认'],
  [true,'disconnected','尚未确认'],
 ]){
  await page.evaluate(patch=>{Object.assign(window.__maintenanceControl.machines.remote,patch);},{online,connectionState});
  await expect(connection).toHaveText('当前连接：'+label,{timeout:10000});
  await expect(confirmedText).toBeVisible();
  await expect(displayedId).toBeVisible();
  if(online&&connectionState==='online')await expect(checkpoint()).toHaveText('替换已确认，当前在线 · 查看',{timeout:10000});
 }
 await page.evaluate(()=>{const m=window.__maintenanceControl.machines.remote;m.online=true;m.connectionState='reconnecting';m.daemonMaintenance={...m.daemonMaintenance,action:'upgrade'};});
 await expect(confirmed.getByText('升级已确认，重连状态另行核对',{exact:true})).toBeVisible({timeout:10000});
 await expect(connection).toHaveText('当前连接：重连中');
 await expect(displayedId).toBeVisible();
 await page.evaluate(()=>{const m=window.__maintenanceControl.machines.remote;m.daemonMaintenance={...m.daemonMaintenance,state:'unknown'};});
 await expect(confirmed.getByText('升级尚未确认',{exact:true})).toBeVisible({timeout:10000});
 await expect(connection).toHaveCount(0);
 await page.getByRole('button',{name:'关闭后台维护'}).click();
 await expect(dialog()).toHaveCount(0);
 await page.evaluate(()=>{const m=window.__maintenanceControl.machines.remote;m.online=false;m.connectionState='disconnected';m.daemonMaintenance={...m.daemonMaintenance,action:'replace',state:'rejected',error:{code:'DAEMON_BUSY',message:'原任务仍在执行'}};});
 await expect(checkpoint()).toHaveText('上次替换因忙碌未执行 · 查看',{timeout:10000});
 await expect(remote.getByRole("status").filter({hasText:"原任务仍在执行"})).toBeVisible();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'390px card has no horizontal overflow');
 await checkpoint().click();
 const busy=receiptDetails();
 await expect(busy.getByText(id,{exact:true})).toBeVisible();
 await expect(busy.getByText('替换已拒绝',{exact:true})).toBeVisible();
 await expect(busy.getByText('DAEMON_BUSY',{exact:true})).toBeVisible();
 await expect(busy.getByText('原任务仍在执行',{exact:true})).toBeVisible();
 await expect(connection).toHaveCount(0);
 await expect(receiptDetails('alert')).toHaveCount(0);
 assert.equal((await operationCalls()).length,0,'receipt views and snapshot changes must not query maintenance operations');
 await check('390px: confirmed maintenance details follow live connection snapshots and retain a selectable original ID, with neutral history for a busy rejection');
 await collect();
 assert.equal(calls.slice(case4Start).filter(c=>c.method==='machine.maintainDaemon').length,0,'receipt views and snapshot changes must not dispatch maintenance');

 // 5) A successful, current preview is required even without maintenance history.
 const version='0.6.0-alpha.24',older='0.6.0-alpha.23',comparisonStart=calls.length;
 const equal={daemonVersion:version,targetVersion:version,previewId:'fixture-equal',installPath:'/fixture',stateDirectory:'/fixture/state'};
 const online={online:true,connectionState:'online',daemonVersion:version};
 const row=()=>dialog().getByText(/^实际版本：/);
 const upgrade=()=>dialog().getByRole('button',{name:'升级后台',exact:true});
 const previewCalls=()=>page.evaluate(()=>window.__maintenanceControl.previewCalls);
 const expectEqual=async()=>{
  await expect(row()).toHaveText('实际版本：'+version+' · 本程序版本：'+version);
  await expect(noUpgrade()).toHaveCount(1);
  await expect(noUpgrade()).toHaveText('当前预览中，后台版本与本程序配套版本一致，无需升级。');
  await expect(noUpgrade()).toBeVisible();
  await expect(upgrade()).toBeDisabled();
 };
 const recheck=async preview=>{
  await page.evaluate(p=>{const c=window.__maintenanceControl;c.preview=p;if(p.hold)delete c.releasePreview;},preview);
  await dialog().getByRole('button',{name:'重新检查维护状态',exact:true}).click();
  if(preview.hold)await page.waitForFunction(()=>typeof window.__maintenanceControl.releasePreview==='function');
 };
 await fresh({machines:{remote:{...online,daemonMaintenance:null}},preview:{result:equal}});
 await openMaintenance();
 await expectEqual();
 await expect(dialog().locator('[aria-label="上次维护结果"]')).toHaveCount(0);
 await expect(dialog()).not.toContainText('以上只是历史记录');
 await recheck({hold:true,error:'预览失败'});
 await expect(noUpgrade()).toHaveCount(0);
 await page.evaluate(()=>window.__maintenanceControl.releasePreview());
 await expect(dialog().getByRole('alert')).toContainText('预览失败');
 await expect(noUpgrade()).toHaveCount(0);
 await recheck({result:equal});
 await expectEqual();
 await recheck({result:equal,hold:true});
 await expect(noUpgrade()).toHaveCount(0);
 await recheck({result:{...equal,daemonVersion:older,previewId:'fixture-different'}});
 await expect(row()).toHaveText('实际版本：'+older+' · 本程序版本：'+version);
 await page.evaluate(async()=>{window.__maintenanceControl.releasePreview();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
 await expect(row()).toHaveText('实际版本：'+older+' · 本程序版本：'+version);
 await expect(upgrade()).toBeEnabled();
 await expect(noUpgrade()).toHaveCount(0);
 assert.equal(await previewCalls(),5,'one initial preview and four explicit rechecks');
 await check('Fresh equality without history disappears during reload, after a failed IPC response and after a late superseded response');

 // 6) Preserve historical evidence separately from the current comparison.
 const refusal={operationId:id,state:'rejected',action:'upgrade',error:{code:'DAEMON_STAGE_REJECTED',message:'原版本与历史保留。'}};
 await fresh({machines:{remote:{...online,daemonMaintenance:refusal}},preview:{result:equal}},390,844);
 await checkpoint().click();
 await expectEqual();
 const history=receiptDetails();
 for(const text of [id,'升级已拒绝',refusal.error.code,refusal.error.message])
  await expect(history.getByText(text,{exact:true})).toBeVisible();
 await expect(history).toContainText('以上只是历史记录，不代表当前失败。');
 await expect(history).not.toContainText(/无需升级|已受管|运行正常|安装已验证/);
 await history.getByText(id,{exact:true}).selectText();
 assert.equal(await page.evaluate(()=>window.getSelection().toString()),id);
 assert.ok(await dialog().evaluate(modal=>[document.documentElement,modal,modal.querySelector('.modal-body')].every(e=>e.scrollWidth<=e.clientWidth+1)),'390px comparison must not overflow');
 await check('390px equality preserves selectable rejection ID, exact reason and code outside the comparison');

 const prior={operationId:id,state:'confirmed',action:'replace'};
 await fresh({machines:{remote:{...online,daemonMaintenance:prior}},preview:{result:equal}});
 await checkpoint().click();
 await expectEqual();
 const live=receiptDetails();
 await expect(live.getByText(id,{exact:true})).toBeVisible();
 await expect(live.getByText('替换已确认，重连状态另行核对',{exact:true})).toBeVisible();
 await expect(live).toContainText('当前连接：在线');
 await expect(live).not.toContainText('无需升级');
 for(const [connectionState,label] of [['reconnecting','重连中'],['online','在线']]){
  await page.evaluate(state=>{window.__maintenanceControl.machines.remote.connectionState=state;},connectionState);
  await expect(live).toContainText('当前连接：'+label,{timeout:10000});
  await expect(noUpgrade()).toHaveCount(0);
 }
 assert.equal(await previewCalls(),1,'snapshot changes must not request a preview');
 await recheck({result:equal});
 await expectEqual();
 await recheck({transport:'预览通道失败'});
 await expect(dialog().getByRole('alert')).toContainText('预览通道失败');
 await expect(noUpgrade()).toHaveCount(0);
 await expect(live.getByText(id,{exact:true})).toBeVisible();
 await check('Reconnect requires a fresh preview and transport failure invalidates equality while retaining the receipt');

 // 6a) A fresh equal preview invalidates an already-open upgrade confirmation.
 const available={...equal,daemonVersion:older,previewId:'fixture-upgradable'};
 await fresh({machines:{remote:{...online,daemonMaintenance:prior}},preview:{result:available}});
 await checkpoint().click();
 await upgrade().click();
 const confirmUpgrade=dialog().getByRole('button',{name:'确认升级',exact:true});
 await expect(confirmUpgrade).toBeEnabled();
 await recheck({result:equal});
 await expectEqual();
 await expect(confirmUpgrade).toBeVisible();
 await expect(confirmUpgrade).toBeDisabled();
 await confirmUpgrade.evaluate(button=>button.click());
 await expect(receiptDetails().getByText(id,{exact:true})).toBeVisible();
 await expect(receiptDetails().getByText('替换已确认，重连状态另行核对',{exact:true})).toBeVisible();
 assert.equal(await previewCalls(),2,'one initial preview and one explicit recheck');
 assert.deepEqual(await operationCalls(),[],'no maintenance operation queries');
 assert.equal(await page.evaluate(()=>window.__maintenanceControl.pendingAt),0,'disabled confirmation must not dispatch');
 await check('Fresh equality disables the open upgrade confirmation and preserves the unrelated replacement receipt');
 await dialog().getByRole('button',{name:'返回',exact:true}).click();
 await dialog().getByRole('button',{name:'停止后台',exact:true}).click();
 await expect(dialog().getByRole('button',{name:'确认停止',exact:true})).toBeEnabled();

 // 7) Opening an unknown operation deliberately skips preview loading.
 await fresh({machines:{remote:{...online,daemonMaintenance:{...prior,state:'unknown'}}},preview:{result:equal}});
 await checkpoint().click();
 await expect(receiptDetails().getByText(id,{exact:true})).toBeVisible();
 await expect(receiptDetails().getByText('替换尚未确认',{exact:true})).toBeVisible();
 await expect(dialog().getByRole('button',{name:'查询原维护操作',exact:true})).toBeVisible();
 await expect(dialog().getByText('已发送维护指令，等待远端切换（原操作已保留，不会重做）')).toBeVisible();
 await expect(row()).toHaveCount(0);
 assert.equal(await previewCalls(),0,'pending original operation must suppress preview requests');
 await expect(noUpgrade()).toHaveCount(0);
 await check('Unknown replacement retains its original ID and query action without requesting or displaying a preview');

 // 8) All remaining negative cases must load their controlled preview first.
 for(const [patch,change] of [
  [{daemonVersion:null},{}],[{daemonVersion:older},{}],
  [{connectionState:'reconnecting'},{}],[{online:false,connectionState:'disconnected'},{}],
  [{online:false},{}],[{connectionState:'disconnected'},{}],
  [{daemonVersion:''},{daemonVersion:'',targetVersion:''}],[{daemonVersion:' '},{daemonVersion:' ',targetVersion:' '}],
  [{daemonVersion:'unknown'},{daemonVersion:'unknown',targetVersion:'unknown'}],
  [{},{replacementRequired:true}],
 ]){
  await fresh({machines:{remote:{...online,daemonMaintenance:prior,...patch}},preview:{result:{...equal,...change}}});
  await checkpoint().click();
  await expect(row()).toBeVisible();
  assert.equal(await previewCalls(),1,'each non-pending case must load its controlled preview');
  await expect(noUpgrade()).toHaveCount(0);
  if(change.replacementRequired)await expect(dialog().getByRole('button',{name:'替换后台为 '+version})).toBeDisabled();
 }
 await check('Loaded previews suppress equality for inconsistent connections, missing or conflicting versions, blank or unknown versions and replacement');
 await collect();
 assert.equal(calls.slice(comparisonStart).filter(c=>c.method==='machine.maintainDaemon').length,0,'comparison cases are read-only');
 assert.equal(calls.filter(c=>c.method==='machine.maintainDaemon').length,1,'exactly one maintenance dispatch is allowed');
 assert.equal(calls.filter(c=>c.businessAttempt).length,0);
 report.status='passed';
})().catch(async error=>{report.status='failed';report.error={message:error.message,stack:error.stack};process.exitCode=1;try{report.failureText=await page.locator('body').innerText();await page?.screenshot({path:path.join(out,'failure.png')});}catch{}}).finally(async()=>{await collect();report.calls=calls;await context?.close();await browser?.close();if(server)await new Promise(r=>server.close(r));if(frozen)fs.rmSync(frozen,{recursive:true,force:true});fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,checks:report.checks.length,browser:report.browser,error:report.error?.message}));});
