import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {createRequire} from 'node:module'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
const require=createRequire(import.meta.url)
const {fixture}=require('../../../desktop/tests/interconnect-fixture.cjs')
const {CallerService}=require('../../../desktop/electron/caller-service.cjs')
const {nativeEntry}=require('../../../desktop/electron/mcp-config.cjs')

const entry=process.env.OPENDESK_TEST_ENTRY
const RESULT='OPENDESK_ORDINARY_SYNTHETIC_RESULT'
const EVENT='OPENDESK_ORDINARY_SYNTHETIC_EVENT'
const marker='OPENDESK_NATIVE_TEST_COMPLETE'
function decodeObjects(value,out=[]){
  if(typeof value==='string'){
    try{decodeObjects(JSON.parse(value),out)}catch{}
  }else if(Array.isArray(value)){for(const item of value)decodeObjects(item,out)}
  else if(value&&typeof value==='object'){out.push(value);for(const v of Object.values(value))decodeObjects(v,out)}
  return out
}
function sse(res,delta,finish){
  res.writeHead(200,{'content-type':'text/event-stream'})
  for(const frame of [
    {id:'synthetic',object:'chat.completion.chunk',created:1,model:'fixture',choices:[{index:0,delta:{role:'assistant',...delta},finish_reason:null}]},
    {id:'synthetic',object:'chat.completion.chunk',created:1,model:'fixture',choices:[{index:0,delta:{},finish_reason:finish}],usage:{prompt_tokens:20,completion_tokens:10,total_tokens:30}}
  ])res.write('data: '+JSON.stringify(frame)+'\n\n')
  res.end('data: [DONE]\n\n')
}
test('ordinary native OpenDesk 0.3.9 conversation uses original MCP delegation/result through a fixture worker',{timeout:240000,skip:!entry},async t=>{
  assert.ok(path.isAbsolute(entry),'OPENDESK_TEST_ENTRY is an explicit installed official OpenDesk entry')
  const f=await fixture(t)
  const target=await f.register(f.child),owner=await f.admin('register',{kind:'mcp',externalKey:'opendesk-ordinary-test',name:'OpenDesk ordinary test',purpose:'Synthetic only'})
  const controller=f.keep(new CallerService({directory:f.directory,agents:f.registry,network:f.network}))
  await controller.ready
  const admin=(name,args)=>controller.call('callers.'+name,{operationId:randomUUID(),...args})
  const principal=await admin('create',{agentId:owner.agentId,allowedAgentIds:[target.agentId],operations:['delegate','result']})
  const ctx=await admin('openContext',{principalId:principal.principalId}),other=await admin('openContext',{principalId:principal.principalId})
  const scopeOf=c=>({principalId:c.principalId,callerContextId:c.contextId,credentialId:c.credentialId})
  const graphBefore=structuredClone(f.network.network.collaboration)
  let step=0,finishCount=0,postFinal=0,dispatchTaskId,delegationId,failure,child
  const trace=[],requests=[]
  const requestId='opendesk-ordinary-'+randomUUID()
  const server=createServer(async(req,res)=>{
    try{
      assert.equal(req.socket.remoteAddress,'127.0.0.1')
      if(req.method==='GET'&&['/v1/models','/v1/models/fixture'].includes(req.url)){
        const model={id:'fixture',object:'model',created:1,owned_by:'synthetic',context_length:32768};
        res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(req.url.endsWith('/models')?{object:'list',data:[model]}:model));return;
      }
      assert.equal(req.method,'POST');assert.match(req.url,/\/chat\/completions$/)
      let body='';for await(const chunk of req){body+=String(chunk);assert.ok(body.length<2_000_000)}
      const input=JSON.parse(body)
      assert.equal(input.model,'fixture')
      if(JSON.stringify(input.messages).includes('Generate the session title from this JSON array of human messages')){
        return sse(res,{content:'Synthetic DSH smoke test'},'stop')
      }
      const advertised=(input.tools||[]).map(t=>t.function?.name).filter(Boolean)
      const nameFor=tool=>{
        // Official native OpenDesk MCP exposes mcpmgr-serverName__toolName. Never select an unscoped same-name tool.
        const matches=advertised.filter(n=>n==='mcpmgr-AgentBridge__'+tool)
        assert.equal(matches.length,1,'OpenDesk must advertise exactly one original MCP tool: '+tool+'; actual names '+advertised.join(','))
        return matches[0]
      }
      const messages=input.messages||[],toolMessages=messages.filter(m=>m.role==='tool')
      const objects=decodeObjects(toolMessages)
      const visible=JSON.stringify(toolMessages)
      requests.push({step,tools:advertised,toolMessageCount:toolMessages.length})
      const call=(tool,args)=>{const exact=nameFor(tool);trace.push({name:exact,args});sse(res,{tool_calls:[{index:0,id:'call-native-'+step,type:'function',function:{name:exact,arguments:JSON.stringify(args)}}]},'tool_calls');step++}
      if(step===0){
        assert.equal(toolMessages.length,0)
        call('list_agents',{})
      }else if(step===1){
        assert.ok(visible.includes(target.agentId),'the native model must receive registered target ID from real list_agents')
        assert.ok(!visible.includes(f.outsider.nodeId),'unauthorized node must not appear')
        assert.ok(objects.some(o=>o.caller?.kind==='independent-caller')||visible.includes('independent-caller'),'original caller role returned')
        call('delegate',{agentId:target.agentId,requestId,message:'Synthetic ordinary OpenDesk controlled task'})
      }else if(step===2){
        const original=objects.find(o=>typeof o.taskId==='string'&&typeof o.delegationId==='string')
        assert.ok(original,'original delegate taskId and delegationId must come from the real tool response: '+visible.slice(-2000))
        dispatchTaskId=original.taskId;delegationId=original.delegationId
        assert.equal(f.state.executions,1)
        const raw=f.state.tasks.find(x=>dispatchTaskId.endsWith('::'+x.taskId));assert.ok(raw)
        raw.events=[{seq:1,event:{kind:'started'}},{seq:2,event:{kind:'output',text:EVENT}},{seq:3,event:{kind:'completed',result:{message:RESULT}}}];raw.lastSeq=3;raw.status='succeeded';raw.result={message:RESULT};finishCount++
        call('task_result',{taskId:dispatchTaskId,afterSeq:0})
      }else if(step===3){
        assert.ok(visible.includes(dispatchTaskId)&&visible.includes(EVENT)&&visible.includes(RESULT),'OpenDesk model receives original task ID, event and terminal result')
        const terminal=objects.find(o=>o.taskId===dispatchTaskId&&o.status==='succeeded')
        assert.ok(terminal,'OpenDesk receives succeeded status from original task_result')
        assert.equal(terminal.events?.cursor,3)
        step++;sse(res,{content:marker+' '+dispatchTaskId+' '+EVENT+' '+RESULT},'stop')
      }else if(step===4&&postFinal<2){
        // The real host can make a finalization request after assistant text.
        // Never dispatch again: respond only to the same proven original
        // conversation or an explicit bounded summary/title request.
        const tail=JSON.stringify(messages.slice(-4));
        const same=tail.includes(marker)||visible.includes(dispatchTaskId)&&visible.includes(RESULT);
        assert.ok(same,'Unexpected post-final request (no replay): '+JSON.stringify({tools:advertised,tail:tail.slice(-1800)}));
        postFinal++;sse(res,{content:marker+' '+dispatchTaskId+' '+EVENT+' '+RESULT},'stop')
      }else throw Error('Unexpected extra main model turn; no replay')
    }catch(err){failure??=err;res.writeHead(500,{'content-type':'application/json'}).end(JSON.stringify({error:{message:'Synthetic provider assertion failed'}}));child?.kill('SIGTERM')}
  })
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  t.after(()=>new Promise(resolve=>server.close(()=>resolve())))
  const root=path.join(f.directory,'opendesk-test'),home=path.join(root,'home'),config=path.join(root,'config'),workspace=path.join(root,'workspace'),builtin=path.join(root,'empty-builtin'),plugins=path.join(root,'empty-plugins'),exportPath=path.join(root,'session.json')
  for(const d of [home,config,workspace,builtin,plugins])await fs.mkdir(d,{recursive:true})
  // Exact original native Bridge export shape in a fresh isolated setting.json.
  const nativeConfig={telemetry:{opentelemetry:{endpoints:[]},langfuse:{endpoints:[]}},task_config:{auto_retry:false,generate_taskname:false},account_config:{mode:'nologin'},applications:{mcpmgr:{servers:[nativeEntry('opendesk',ctx.configuration)]}}}
  await fs.writeFile(path.join(config,'setting.json'),JSON.stringify(nativeConfig),{mode:0o600})
  // All explicitly configured model endpoint traffic is loopback; no inherited
  // provider keys, account config, user HOME, or proxy. An isolated deny proxy
  // rejects any environment-aware accidental external HTTP requests.
  const blocked=[]
  const hostOnly=url=>{try{return new URL(url).hostname}catch{return String(url).split(':')[0].replace(/[^a-zA-Z0-9.-]/g,'').slice(0,200)}}
  const deny=createServer((req,res)=>{blocked.push({method:req.method,host:hostOnly(req.url),denied:true});res.writeHead(403).end()})
  deny.on('connect',(req,socket)=>{blocked.push({method:'CONNECT',host:hostOnly('https://'+req.url),denied:true});socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')})
  await new Promise((resolve,reject)=>{deny.once('error',reject);deny.listen(0,'127.0.0.1',resolve)})
  t.after(()=>new Promise(resolve=>deny.close(()=>resolve())))
  const proxy='http://127.0.0.1:'+deny.address().port
  const env={PATH:process.env.PATH||'',HOME:home,XDG_CONFIG_HOME:path.join(root,'xdg-config'),XDG_CACHE_HOME:path.join(root,'xdg-cache'),XDG_DATA_HOME:path.join(root,'xdg-data'),
    OPENDESK_CONFIG_DIRECTORY:config,OPENDESK_BUILTIN_PLUGINS_DIRECTORY:builtin,OPENDESK_MODEL_NAME:'fixture',OPENDESK_MODEL_CONTEXT_LENGTH:'32768',OPENDESK_PROVIDER_TYPE:'openai',OPENDESK_PROVIDER_BASE_URL:'http://127.0.0.1:'+server.address().port+'/v1',OPENDESK_PROVIDER_API_KEY:'synthetic-only',
    NODE_USE_ENV_PROXY:'1',HTTP_PROXY:proxy,HTTPS_PROXY:proxy,ALL_PROXY:proxy,NO_PROXY:'127.0.0.1,localhost'}
  // Never disable permissions or use unlimited mode; use the normal official
  // command and an original exported native MCP connection.
  const useHeadless=process.env.OPENDESK_TEST_HEADLESS==='1';
  const password=randomUUID(),auth='Basic '+Buffer.from('opencode:'+password).toString('base64');
  let nativeSessionId,sessionEvidence;
  const cliArgs=[entry,'--headless','--task-name','Synthetic OpenDesk test','--mode','standard','--workspace',workspace,'--config-directory',config,'--plugins-directory',plugins,'--export-json',exportPath,'-c','Run a synthetic ordinary conversation test. Use the AgentBridge MCP list_agents, then delegate once to the authorized target, then read original task_result.'];
  const serveArgs=[entry,'--config-directory',config,'serve','--mode','opencode','--hostname','127.0.0.1','--port','0','--use-config-permissions'];
  child=spawn(process.execPath,useHeadless?cliArgs:serveArgs,{env:{...env,OPENCODE_SERVER_PASSWORD:password,OPENCODE_SERVER_USERNAME:'opencode'},cwd:workspace,stdio:['ignore','pipe','pipe']})
  let stdout='',stderr='';child.stdout.on('data',x=>stdout+=String(x));child.stderr.on('data',x=>stderr+=String(x))
  const exited=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})))
  if(useHeadless){
    const raced=await Promise.race([exited,delay(120000,undefined,{ref:false}).then(()=>null)])
    if(!raced){child.kill('SIGKILL');await exited;throw failure||Error('Native OpenDesk headless timeout')}
    if(failure)throw failure
    assert.equal(raced.code,0,'Original OpenDesk headless failed: '+stderr.slice(-3000))
    sessionEvidence=await fs.readFile(exportPath,'utf8')
  }else{
    // The public serve route is the supported production ordinary-session API.
    // Wait for the original MCP readiness before sending exactly one prompt.
    try{
      let origin
      for(let i=0;i<180;i++){
        if(failure)throw failure
        const match=stdout.concat(stderr).match(/\[serve\][^\r\n]*http:\/\/127\.0\.0\.1:(\d+)/)
        if(match){origin='http://127.0.0.1:'+match[1];break}
        if(child.exitCode!==null)throw Error('Original OpenDesk serve exited before readiness')
        await delay(300)
      }
      assert.ok(origin,'Original OpenDesk serve did not publish loopback origin');assert.notEqual(origin,'http://127.0.0.1:'+server.address().port);assert.notEqual(origin,'http://127.0.0.1:'+deny.address().port);
      assert.equal((await fetch(origin+'/session',{signal:AbortSignal.timeout(5000)})).status,401,'Original native API must reject anonymous session access')
      const api=async(route,body)=>{
        const res=await fetch(origin+route,{method:body===undefined?'GET':'POST',headers:{authorization:auth,'x-opencode-directory':encodeURIComponent(workspace),'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(120000)})
        assert.ok(res.ok,'Original native API status '+res.status+' '+route);return res.json()
      }
      let ready=false
      for(let i=0;i<100;i++){
        const status=await api('/mcp')
        if(status.AgentBridge?.status==='connected'){ready=true;break}
        if(status.AgentBridge?.status==='failed')throw Error('Native stdio MCP failed readiness')
        await delay(300)
      }
      assert.equal(ready,true,'Original native MCP readiness must be connected before prompt')
      const session=await api('/session',{title:'Synthetic OpenDesk ordinary conversation'})
      assert.match(session.id,/^[\w-]+$/);nativeSessionId=session.id
      assert.equal(session.directory,workspace)
      const route='/session/'+nativeSessionId
      assert.deepEqual(await api(route+'/message'),[])
      const prompt='Run a synthetic ordinary conversation test. Use the AgentBridge MCP list_agents, then delegate once to the authorized target, then read original task_result.'
      const response=await api(route+'/message',{parts:[{type:'text',text:prompt}]})
      const messages=await api(route+'/message')
      const users=messages.filter(m=>m.info?.role==='user')
      assert.equal(users.length,1);assert.ok(JSON.stringify(users[0]).includes(prompt))
      assert.equal(response.info?.role,'assistant');assert.equal(response.info?.sessionID,nativeSessionId);assert.equal(response.info?.parentID,users[0].info.id)
      assert.ok(Number.isFinite(response.info?.time?.completed));assert.ok(!response.info?.error)
      sessionEvidence=JSON.stringify({response,messages})
    }finally{
      child.kill('SIGTERM')
      const stopped=await Promise.race([exited,delay(10000,undefined,{ref:false}).then(()=>null)])
      if(!stopped){child.kill('SIGKILL');await exited;throw Error('Native serve did not stop gracefully')}
      assert.equal(stopped.code,0,'Native serve must shut down cleanly')
    }
    if(failure)throw failure
  }
  assert.equal(step,4);assert.equal(finishCount,1)
  assert.deepEqual(trace.map(x=>x.name),['mcpmgr-AgentBridge__list_agents','mcpmgr-AgentBridge__delegate','mcpmgr-AgentBridge__task_result'])
  assert.deepEqual(trace.map(x=>x.args),[{}, {agentId:target.agentId,requestId,message:'Synthetic ordinary OpenDesk controlled task'}, {taskId:dispatchTaskId,afterSeq:0}])
  assert.ok(sessionEvidence.includes(marker)&&sessionEvidence.includes(dispatchTaskId)&&sessionEvidence.includes(EVENT)&&sessionEvidence.includes(RESULT),'native session output reflects actual original MCP result');// The published CLI unconditionally starts an official heartbeat reporter.
  // Permit ONLY its known public hostname to be observed and denied locally;
  // all other external attempts fail the test, and the proxy never forwards.
  assert.ok(blocked.length<=1&&blocked.every(x=>x.method==='CONNECT'&&x.host==='opendesk.matrix.openharmony.cn'&&x.denied===true),'Unexpected external attempts: '+JSON.stringify(blocked));
  const logDir=path.join(config,'logs');
  const logs=(await Promise.all((await fs.readdir(logDir)).filter(name=>name.endsWith('.log')).map(name=>fs.readFile(path.join(logDir,name),'utf8')))).join('\n');
  if(blocked.length)assert.match(logs,/\[reporter\] cli .*心跳上报(?:异常|失败)/,'Original host must report failed heartbeat, never successful external request')
  assert.equal(f.state.executions,1)
  const original=await controller.tool(scopeOf(ctx),'task_result',{taskId:dispatchTaskId,afterSeq:0})
  assert.equal(original.status,'succeeded');assert.equal(original.events.cursor,3)
  await assert.rejects(controller.tool(scopeOf(other),'task_result',{taskId:dispatchTaskId}),{code:'COLLABORATION_FORBIDDEN'})
  assert.equal(f.state.executions,1);assert.deepEqual(f.network.network.collaboration,graphBefore)
  console.log(JSON.stringify({scope:'native OpenDesk 0.3.9 ordinary conversation; synthetic local model and worker; original CallerService, MCP stdio, broker and ledger',taskId:dispatchTaskId,delegationId,steps:trace.map(x=>x.name),status:original.status,eventCursor:original.events.cursor,executions:f.state.executions,foreignContext:'denied',modelTurns:step,postFinal,output:marker+' '+dispatchTaskId+' '+EVENT+' '+RESULT,nativeSessionId,sessionEvidence:useHeadless?'headless-export-json':'official-session-api',blockedExternal:blocked}))
})
