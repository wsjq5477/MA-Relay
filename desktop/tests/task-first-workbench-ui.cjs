/** Controlled control-plane UI test; synthetic native fixtures, real coordinator and renderer. */
const path=require('node:path'),fs=require('node:fs'),http=require('node:http');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const {graphFixture}=require('./i06b-ui-fixture.cjs');
(async()=>{
 const fixture=await graphFixture({callerAdapter:'codex',nativeExecution:true});
 const root=path.resolve(process.argv[2]||'.workbench-test/task-first-dist');
 const evidence=path.resolve(process.argv[3]||'.workbench-test/task-first-evidence');
 const ensure=(result)=>{if(!result.ok)throw Error(result.error.code+': '+result.error.message);return result.result;};
 let server;
 try{
  const leader=fixture.nodes.find(n=>n.adapter==='codex'),member=fixture.nodes.find(n=>n.adapter==='opencode'&&n.machineId==='ssh-fixture');
  assert(leader&&member);
  await fixture.router.call('saveCollaboration',{leaderId:leader.nodeId,memberIds:[member.nodeId],expectedRevision:0,operationId:'ui-task-first-relation'});
  const parent=await fixture.router.call('nodeRequest',{op:'submit',nodeId:leader.nodeId,machineId:leader.machineId,requestId:'ui-task-first-parent',message:'协调开发与代码审查',collaboration:true});
  const scope={nodeId:leader.nodeId,parentRequestId:'ui-task-first-parent'};
  const controlHost=fixture.hosts.get(member.machineId);
  await fixture.router.collaborationTool(scope,'delegate',{nodeId:member.nodeId,requestId:'ui-task-first-completed',message:'检查应用配置加载流程'},'call',leader.machineId);
  Object.assign(controlHost.tasks[0],{status:'succeeded',waiting:undefined,result:{message:'配置检查完成：未发现异常'},lastSummary:'配置检查完成'});
  await fixture.router.collaborationTool(scope,'delegate',{nodeId:member.nodeId,requestId:'ui-task-first-current',message:'复核任务状态和原生会话关联'},'call',leader.machineId);
  delete controlHost.tasks[1].waiting;
  await fixture.router.snapshot();
  const before=JSON.stringify(fixture.router.network.collaboration);
  const methodsBefore=fixture.calls.length;
  let shouldFail=false;
  server=http.createServer(async(req,res)=>{
   const route=new URL(req.url,'http://localhost').pathname;
   if(route==='/fixture-preload.js'){res.setHeader('content-type','text/javascript');res.end(`window.agentbridge={call:(m,p)=>fetch('/rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({m,p})}).then(r=>r.json()),preferences:async()=>({theme:'light',version:'UI fixture',platform:'win32'}),pending:async()=>[],recoverPending:async()=>({resolved:0}),window:async()=>{},savePreferences:async p=>p,runtimes:async()=>({platform:'win32',distributions:['Ubuntu']})};`);return;}
   if(route==='/rpc'&&req.method==='POST'){
    try{let b='';for await(const x of req)b+=x;const {m,p}=JSON.parse(b);let result=shouldFail&&m==='snapshot'?{ok:false,error:{code:'FIXTURE_OFFLINE',message:'测试：后台连接中断'}}:await fixture.call(m,p||{});res.setHeader('content-type','application/json');res.end(JSON.stringify(result));}catch{res.writeHead(400).end();}return;
   }
   if(route==='/fixture-offline'){shouldFail=true;res.end('ok');return;}
   if(route==='/fixture-online'){shouldFail=false;res.end('ok');return;}
   if(route==='/fixture-state'){res.setHeader('content-type','application/json');res.end(JSON.stringify({tasks:[...fixture.hosts.values()].flatMap(h=>h.tasks).length,relationUnchanged:before===JSON.stringify(fixture.router.network.collaboration),writes:fixture.calls.slice(methodsBefore).filter(x=>['nodeRequest','saveCollaboration','attachNode','manageNode'].includes(x.method)||x.method==='ipc'&&['cancel','submit','reply'].includes(x.p.op)).length}));return;}
   const file=path.resolve(root,decodeURIComponent(route).replace(/^\/+/, '')||'index.html');
   if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
   try{let data=fs.readFileSync(file);res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.woff2')?'font/woff2':'application/octet-stream');res.end(file.endsWith('.html')?data.toString().replace('</head>', '<script src="/fixture-preload.js"></script></head>'):data);}catch{res.writeHead(404).end();}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  if(process.argv.includes('--serve')){console.log('PREVIEW_PORT='+server.address().port);await new Promise(r=>{process.once('SIGTERM',r);process.once('SIGINT',r);});return;}
  const child=spawn(process.execPath,[path.join(__dirname,'task-first-workbench-edge.cjs'),'http://127.0.0.1:'+server.address().port,evidence],{stdio:'inherit'});
  const code=await new Promise(r=>child.once('close',r));process.exitCode=code||0;
 }finally{if(server)await new Promise(r=>server.close(r));fixture.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
