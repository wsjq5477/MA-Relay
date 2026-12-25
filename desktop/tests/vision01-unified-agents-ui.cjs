/** Real production coordinator with isolated controlled hosts and production UI. */
const path=require('node:path'),fs=require('node:fs'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.AGENTBRIDGE_PLAYWRIGHT_PACKAGE||'playwright-core');
const {graphFixture}=require('./i06b-ui-fixture.cjs');
const root=path.resolve(process.argv[2]||'desktop/dist'),out=path.resolve(process.argv[3]||'.workbench-test/vision01-evidence');
const executablePath=process.env.AGENTBRIDGE_TEST_CHROMIUM||(process.platform==='win32'?'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe':'/usr/bin/chromium');
const wait=loc=>loc.waitFor({state:'visible',timeout:30000});
const check=(flag,msg)=>assert(flag,msg);
const snap=async f=>{let r=await f.call('snapshot');assert(r.ok,r.error?.message);return r.result;};
const checks=[];
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({executablePath,headless:true});
 let fixture,server,context,page;
 const close=async()=>{if(context)await context.close();if(server)await new Promise(r=>server.close(r));if(fixture)fixture.close();context=server=fixture=null;};
 try{
  async function start(options){
    await close();fixture=await graphFixture({callerAdapter:'codex',nativeExecution:true,...options});
    let shouldFail=false;
    server=http.createServer(async(req,res)=>{
      const pathname=new URL(req.url,'http://localhost').pathname;
      if(pathname==='/fixture-preload.js'){res.setHeader('content-type','text/javascript');res.end(`window.agentbridge={call:(m,p)=>fetch('/rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({m,p})}).then(r=>r.json()),preferences:async()=>({theme:'light',version:'UI fixture',platform:'win32'}),pending:async()=>[],recoverPending:async()=>({resolved:0}),window:async()=>{},savePreferences:async p=>p,runtimes:async()=>({platform:'win32',distributions:[]})};`);return;}
      if(pathname==='/rpc'&&req.method==='POST'){try{let b='';for await(const x of req)b+=x;const {m,p}=JSON.parse(b);const result=shouldFail&&m==='snapshot'?{ok:false,error:{code:'OFFLINE',message:'受控：后台连接中断'}}:await fixture.call(m,p||{});res.setHeader('content-type','application/json');res.end(JSON.stringify(result));}catch{res.writeHead(400).end();}return;}
      if(pathname==='/fixture-offline'){shouldFail=true;res.end('ok');return;}
      const file=path.resolve(root,decodeURIComponent(pathname).replace(/^\/+/, '')||'index.html');if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
      try{let data=fs.readFileSync(file);res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.woff2')?'font/woff2':file.endsWith('.png')?'image/png':'application/octet-stream');res.end(file.endsWith('.html')?data.toString().replace('</head>','<script src="/fixture-preload.js"></script></head>'):data);}catch{res.writeHead(404).end();}
    });
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    const url='http://127.0.0.1:'+server.address().port;
    context=await browser.newContext({viewport:{width:1000,height:604},deviceScaleFactor:1});page=await context.newPage();
    await page.goto(url);const nav=page.getByRole('navigation',{name:'主导航'});await wait(nav.getByRole('button',{name:'Agents',exact:true}));assert.equal(await nav.getByRole('button').count(),2);assert.equal(await nav.getByRole('button',{name:'Agents',exact:true}).getAttribute('aria-current'),'page');assert.equal(await page.locator('.sidebar').count(),0);
    await wait(page.getByRole('heading',{name:'Agents',exact:true}));return url;
  }
  await start({remote:false,distributions:[],attachInitially:false,discoveredAdapters:['codex','opencode','dsh','opendesk']});
  const group=page.getByRole('region',{name:'Windows 测试机',exact:true});
  await wait(group.getByRole('heading',{name:'Codex',exact:true}));
  check((await page.locator('.inventory-machine').count())===1,'No remote required');
  const local=fixture.nodes.find(n=>n.adapter==='codex');
  const host=fixture.hosts.get(local.machineId);
  check(host.calls.some(c=>c.method==='discover'),'Original automatic discovery did not run');
  check(await group.locator('.inventory-node').filter({has:page.getByRole('heading',{name:'Codex',exact:true})}).getByText('2.0.24',{exact:true}).isVisible(),'Original version missing');
  for(const name of ['Codex','OpenCode','DSH','OpenDesk'])await wait(group.getByRole('heading',{name,exact:true}));
  const switchEl=group.getByRole('switch',{name:/Codex/});
  check(await switchEl.getAttribute('aria-checked')==='false','Discovered state not off');
  check(await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'Agent 网络',exact:true}).count()===0,'Duplicated page');
  check(await page.getByText('首次委派',{exact:true}).count()===0,'Routing content on Agents page');
  check(await group.getByRole('button',{name:'添加 Agent · Windows 测试机',exact:true}).count()===1,'Duplicated add action');
  assert.equal(await page.getByRole('button',{name:'添加 Agent',exact:true}).count(),0);
  await page.screenshot({path:path.join(out,'01-local-discovery.png')});
  // Search and unified filter stay usable without a redundant sidebar/secondary heading.
  const search=page.getByRole('searchbox',{name:'搜索机器与 Agent'});
  await search.fill('DSH');await wait(group.getByRole('heading',{name:'DSH',exact:true}));assert.equal(await group.getByRole('heading',{name:'Codex',exact:true}).count(),0);await search.fill('');
  await page.getByText('筛选',{exact:true}).click();await wait(page.getByRole('combobox',{name:'Agent 类型'}));await page.getByText('筛选',{exact:true}).click();
  // Configuration lives behind one contextual chevron, no duplicate config control.
  await group.locator('summary[aria-label="Windows 测试机 / Codex 的更多操作"]').click();
  const config=group.getByRole('button',{name:'配置 Windows 测试机 / Codex',exact:true});
  await wait(config);await config.click();await wait(page.getByRole('dialog',{name:'Codex 配置',exact:true}));
  await page.getByRole('button',{name:'关闭 Agent 配置',exact:true}).click();
  // Explicit attached toggle mutates original coordinator once; no optimistic success.
  await switchEl.focus();await switchEl.press('Enter');
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('[role=switch]')).some(el=>el.getAttribute('aria-label')?.includes('Codex')&&el.getAttribute('aria-checked')==='true'));
  assert((await snap(fixture)).nodes.find(n=>n.nodeId===local.nodeId).connected);
  // Off opens confirmation, cancel does not write, confirm changes only registration.
  await switchEl.click();let confirmation=page.getByRole('dialog',{name:'断开 Agent'});await wait(confirmation);
  await confirmReturn(confirmation);
  check(await switchEl.getAttribute('aria-checked')==='true','Cancel changed original state');
  await switchEl.click();confirmation=page.getByRole('dialog',{name:'断开 Agent'});await wait(confirmation);
  await page.screenshot({path:path.join(out,'02-disconnect-confirmation.png')});
  await confirmation.getByRole('button',{name:'确认断开',exact:true}).click();
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('[role=switch]')).some(el=>el.getAttribute('aria-label')?.includes('Codex')&&el.getAttribute('aria-checked')==='false'));
  assert.equal((await snap(fixture)).nodes.find(n=>n.nodeId===local.nodeId).connected,false);
  // Manual type catalog shows unseen adapter without manufacturing an executable.
  const discoverCount=host.calls.filter(c=>c.method==='discover').length;
  await group.getByRole('button',{name:'重新扫描 · Windows 测试机'}).click();
  await page.waitForFunction(()=>document.querySelector('.network-notice')?.textContent.includes('扫描完成'));
  check(host.calls.filter(c=>c.method==='discover').length>discoverCount,'Missing original discover');
  await group.getByRole('button',{name:'添加 Agent · Windows 测试机',exact:true}).click();
  const picker=page.getByRole('dialog',{name:'添加 Agent',exact:true});
  await wait(picker);await picker.getByRole('combobox',{name:'添加 Agent 类型'}).selectOption('pi');
  await wait(picker.getByText('当前未发现所选类型的 Agent。',{exact:false}));
  assert.equal(await picker.getByRole('button',{name:'添加并接入',exact:true}).count(),0);
  await page.screenshot({path:path.join(out,'03-type-catalog.png')});
  await picker.getByRole('button',{name:'新建自定义运行时'}).click();
  await wait(page.getByRole('dialog',{name:'新建自定义运行时'}));
  await wait(page.getByRole('button',{name:'ACP',exact:true}));
  await page.screenshot({path:path.join(out,'04-custom-supported.png')});
  await page.getByRole('button',{name:'关闭',exact:true}).click();
  await picker.getByRole('button',{name:'关闭添加 Agent'}).click();
  await page.getByRole('button',{name:'添加远端机器',exact:true}).click();
  await wait(page.getByRole('dialog'));
  await page.screenshot({path:path.join(out,'05-add-remote.png')});
  assert.equal((await snap(fixture)).machines.length,1);
  checks.push('Local only auto discovery, exact version, keyboard attach, confirmed disconnect, cancellation retains state, rescan, unseen type and custom protocol, remote setup no write');
  // No remote model, no new relation/execute calls.
  assert.equal(fixture.calls.some(c=>c.method==='nodeRequest'||c.method==='saveCollaboration'||c.method==='customRuntime.create'),false);
  await start({remote:true,attachInitially:true});
  await wait(page.getByRole('region',{name:'Linux 测试服务器',exact:true}));
  await wait(page.getByRole('region',{name:'WSL · Ubuntu',exact:true}));
  await page.screenshot({path:path.join(out,'06-machines-wide.png')});
  await fixture.inject('offline');await page.getByRole('button',{name:'刷新数据'}).click();
  const remote=page.getByRole('region',{name:'Linux 测试服务器',exact:true});
  await wait(remote.getByRole('button',{name:'重连',exact:true}));
  await wait(remote.getByText('连接待核对',{exact:true}));
  check(await remote.getByRole('switch',{name:/OpenCode/}).isDisabled(),'Offline registration switch must be disabled');
  await page.setViewportSize({width:800,height:760});
  await wait(page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'协作',exact:true}));assert.equal(await page.locator('.sidebar').count(),0);
  await page.screenshot({path:path.join(out,'07-machines-narrow-offline.png')});
  const overflow=await page.evaluate(()=>{const c=document.querySelector('.content');return c.scrollWidth-c.clientWidth});assert(overflow<=2,overflow); const cw=await page.locator('.content').evaluate(el=>el.clientWidth); assert(cw>=720,`narrow content width ${cw}`);
  const settings=page.getByRole('button',{name:'设置',exact:true});await settings.focus();await settings.press('Enter');await wait(page.getByRole('region',{name:'更多工具'}));
  await wait(page.getByText('Agent 能力对比',{exact:true}));
  await page.getByRole('region',{name:'更多工具'}).getByRole('button',{name:'执行审计',exact:true}).click();await wait(page.getByRole('heading',{name:'执行审计',exact:true}));
  await page.getByRole('button',{name:'返回设置',exact:true}).click();await wait(page.getByRole('heading',{name:'设置',exact:true}));
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'Agents',exact:true}).click();
  checks.push('Remote + WSL grouped, offline reconnect and disabled switch, narrow no horizontal overflow, settings gear preserves audit and capability tools');
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({checks,scope:'original coordinator plus controlled native hosts; no real Agent or SSH'},null,2));
  console.log(checks.join('\nPASS '));
 }catch(e){if(page)await page.screenshot({path:path.join(out,'unexpected.png')}).catch(()=>{});throw e;}
 finally{await close();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
async function confirmReturn(dialog){await dialog.getByRole('button',{name:'返回',exact:true}).click();await dialog.waitFor({state:'hidden'});}
