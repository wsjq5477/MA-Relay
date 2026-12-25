// Production React renderer + production AgentDirectory/CallerService in a
// disposable graph fixture. Actual Edge/Chromium, synthetic native hosts only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),http=require('node:http');
const {graphFixture}=require('./i06b-ui-fixture.cjs');
const [frontArg,outArg]=process.argv.slice(2);
if(!frontArg||!outArg)throw Error('Usage: node windows-independent-caller-ui.cjs <built-frontend> <evidence-directory>');
const frontend=path.resolve(frontArg),out=path.resolve(outArg);
const {chromium}=require(process.env.AGENTBRIDGE_PLAYWRIGHT_PACKAGE||'@playwright/test');
const report={status:'running',scope:'Production renderer and controlled original coordinator; no real Agent or account',checks:[]};
let browser,server,fixture,page;
const wait=async locator=>locator.waitFor({state:'visible',timeout:30000});
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 fixture=await graphFixture({nativeExecution:true,callerAdapter:'codex'});
 const snapshot=await fixture.router.snapshot();
 const local=snapshot.nodes.find(n=>n.adapter==='codex'),remote=snapshot.nodes.find(n=>n.adapter==='opencode');
 assert.ok(local&&remote);
 const graphBefore=structuredClone(snapshot.collaboration);
 const count=method=>fixture.calls.filter(c=>c.method===method).length;
 const get=async (method,p={})=>{const r=await fixture.call(method,p);assert.equal(r.ok,true,r.error?.code);return r.result;};
 server=http.createServer((req,res)=>{
  const file=path.resolve(frontend,decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\/+/, '')||'index.html');
  if(!file.startsWith(frontend+path.sep))return res.writeHead(403).end();
  try{res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.woff2')?'font/woff2':file.endsWith('.png')?'image/png':'text/html; charset=utf-8');res.end(fs.readFileSync(file));}
  catch{res.writeHead(404).end();}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 browser=await chromium.launch({executablePath:process.env.AGENTBRIDGE_TEST_CHROMIUM||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 await context.exposeFunction('bridgeCall',(method,params)=>fixture.call(method,params));
 await context.addInitScript(()=>{window.agentbridge={call:(m,p)=>window.bridgeCall(m,p),preferences:async()=>({theme:'light',version:'UI fixture',platform:'win32'}),pending:async()=>[],recoverPending:async()=>({resolved:0,remaining:0,items:[]}),window:async()=>{},savePreferences:async p=>p,runtimes:async()=>({platform:'win32',distributions:['Ubuntu']})};});
 page=await context.newPage();page.on('dialog',d=>d.accept());
 await page.goto('http://127.0.0.1:'+server.address().port);
 const panel=()=>page.getByRole('region',{name:'独立主 Agent 接入',exact:true});
 async function open(){
  await page.getByRole('button',{name:'关系与授权',exact:true}).click();
  const entry=page.getByRole('button',{name:'独立主 Agent 接入',exact:true});
  await wait(entry);await entry.click();await wait(panel());
  await wait(panel().getByRole('button',{name:'DSH 主 Agent',exact:true}));
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='DSH 主 Agent'&&!b.disabled),null,{timeout:30000});
 }
 await open();
 const mainForm=panel().getByRole('region',{name:'登记主身份',exact:true});
 const targetForm=panel().getByRole('region',{name:'登记执行目标',exact:true});
 const [mainBox,targetBox,targetSelect,callerSelect]=await Promise.all([mainForm.boundingBox(),targetForm.boundingBox(),targetForm.getByRole('combobox',{name:'原生节点',exact:true}).boundingBox(),panel().getByRole('combobox',{name:'主身份',exact:true}).boundingBox()]);
 assert.ok(mainBox&&targetBox&&targetBox.x>mainBox.x&&Math.abs(targetBox.y-mainBox.y)<4,'Wide layout places both registration cards side by side');
 assert.ok(targetSelect&&callerSelect&&targetSelect.y+targetSelect.height<1000&&callerSelect.y+callerSelect.height<1000,'Both selects are in the initial 1440x1000 viewport');
 report.checks.push('Wide first screen exposes both registration cards and both selections.');
 await page.screenshot({path:path.join(out,'01-independent-empty.png')});
 const register=async (label,name)=>{
  const prior=count('agents.register');await panel().getByRole('button',{name:label,exact:true}).click();
  assert.equal(count('agents.register'),prior);
  const form=panel().locator('form').first();assert.equal(await form.getByLabel('名称',{exact:true}).inputValue(),name);
  await form.getByRole('button',{name:'登记身份（不授权）',exact:true}).click();
  await wait(panel().getByText('主身份已登记（无执行授权）。', {exact:false}));
  const row=(await get('agents.list')).items.find(a=>a.name===name);
  assert.ok(row?.agentId);assert.equal((await get('callers.list')).items.some(c=>c.agentId===row.agentId),false);
  await wait(panel().getByText(new RegExp('已登记待授权：.*'+name)));
  assert.equal(await panel().getByText('暂无独立主身份。',{exact:false}).count(),0);
  assert.equal(await panel().getByRole('combobox',{name:'主身份',exact:true}).inputValue(),row.agentId);
  return row;
 };
 const registerTarget=async(node)=>{
  const form=panel().locator('form').nth(1);await form.getByRole('combobox',{name:'原生节点',exact:true}).selectOption(node.nodeId);
  await form.getByRole('button',{name:'登记原生端点（不授权）',exact:true}).click();
  await wait(panel().getByText('原操作已确认。',{exact:false}));
  const row=(await get('agents.list')).items.find(a=>a.endpoint?.nodeId===node.nodeId);
  assert.ok(row?.agentId);return row;
 };
 const create=async(identity,target)=>{
  const caller=panel().getByRole('combobox',{name:'主身份',exact:true});await caller.selectOption(identity.agentId);
  await panel().getByRole('checkbox',{name:new RegExp('^'+target.name+' ·')}).check();
  await panel().getByRole('checkbox',{name:'委派',exact:true}).check();
  await panel().getByRole('checkbox',{name:'原结果与事件',exact:true}).check();
  await panel().getByRole('checkbox',{name:'确认仅为此独立身份授予以上目标和操作',exact:true}).check();
  await panel().getByRole('button',{name:'保存授权',exact:true}).click();
  const card=panel().locator('article.team-card').filter({has:page.getByRole('heading',{name:new RegExp('^'+identity.name+' ·')})});
  await wait(card.getByRole('button',{name:'创建上下文并导出',exact:true}));
  const row=(await get('callers.list')).items.find(c=>c.agentId===identity.agentId);
  assert.deepEqual(row.grants.map(g=>g.agentId),[target.agentId]);assert.deepEqual(row.operations,['delegate','result']);
  await card.getByRole('button',{name:'创建上下文并导出',exact:true}).click();
  await wait(panel().getByRole('heading',{name:'原上下文配置已准备',exact:true}));
  const ctx=(await get('callers.list')).contexts.find(c=>c.principalId===identity.agentId);
  assert.ok(ctx?.contextId);return ctx;
 };
 const dsh=await register('DSH 主 Agent','DSH 主入口'),localTarget=await registerTarget(local);
 const dshContext=await create(dsh,localTarget);
 const opendesk=await register('OpenDesk 主 Agent','OpenDesk 主入口'),remoteTarget=await registerTarget(remote);
 const openContext=await create(opendesk,remoteTarget);
 assert.notEqual(dshContext.contextId,openContext.contextId);
 report.checks.push('Presets only fill forms; both independent identities receive explicit distinct fixed native targets and separate contexts.');
 await page.screenshot({path:path.join(out,'02-two-owners.png')});
 const initialCreates=count('callers.openContext'),initialRotates=count('callers.rotateCredential');
 await page.reload();await open();
 const dshCard=panel().locator('article.team-card').filter({has:page.getByRole('heading',{name:/^DSH 主入口 ·/})});
 const focusVisible=async text=>{
  const heading=panel().getByRole('heading',{name:text,exact:true});
  await wait(heading);
  await page.waitForFunction(name=>{
    const el=document.activeElement;
    if(!el||el.tagName!=='H3'||el.textContent.trim()!==name)return false;
    const r=el.getBoundingClientRect();
    return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth;
  },text,{timeout:10000});
  assert.equal(await heading.evaluate(el=>el===document.activeElement),true);
 };
 await dshCard.getByRole('button',{name:'编辑授权',exact:true}).click();
 await focusVisible('设置执行授权');
 assert.equal(await panel().getByRole('combobox',{name:'主身份',exact:true}).inputValue(),dsh.agentId);
 await dshCard.getByRole('button',{name:'查看原配置',exact:true}).click();
 await wait(panel().getByRole('heading',{name:'原上下文配置已准备',exact:true}));
 await wait(panel().getByText('已读取原上下文的配置；没有创建新上下文或轮换凭据。',{exact:true}));
 await focusVisible('原上下文配置已准备');
 report.checks.push('Explicit edit and original configuration actions scroll and focus the corresponding visible heading.');
 assert.equal(count('callers.openContext'),initialCreates);assert.equal(count('callers.rotateCredential'),initialRotates);
 assert.equal((await get('callers.list')).contexts.length,2);
 assert.equal(count('callers.exportContext'),1);
 await page.screenshot({path:path.join(out,'03-existing-config.png')});
 await page.setViewportSize({width:1080,height:780});
 await page.screenshot({path:path.join(out,'04-compact.png')});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.deepEqual((await fixture.router.snapshot()).collaboration,graphBefore);
 assert.equal([...fixture.hosts.values()].flatMap(h=>h.tasks).length,0);
 report.checks.push('Original configuration returns after full page reload, no new context or credential rotation; graph unchanged; no native tasks.');
 report.status='passed';
})().catch(async e=>{report.status='failed';report.error=String(e.message);process.exitCode=1;try{await page?.screenshot({path:path.join(out,'failure.png')});}catch{}})
.finally(async()=>{await browser?.close();if(server)await new Promise(r=>server.close(r));fixture?.close();fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'independent-caller-ui.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));});
