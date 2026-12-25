import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {createRequire} from 'node:module'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
const require=createRequire(import.meta.url)
const {fixture}=require('../../../desktop/tests/interconnect-fixture.cjs')
const {CallerService}=require('../../../desktop/electron/caller-service.cjs')
const {nativeEntry}=require('../../../desktop/electron/mcp-config.cjs')

const entry=process.env.DSH_TEST_ENTRY
const RESULT='DSH_ORDINARY_SYNTHETIC_RESULT'
const EVENT='DSH_ORDINARY_SYNTHETIC_EVENT'
const marker='DSH_NATIVE_TEST_COMPLETE'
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
test('ordinary native DSH RC5 headless conversation uses original MCP delegation/result through a fixture worker',{timeout:240000,skip:!entry},async t=>{
  assert.ok(path.isAbsolute(entry),'DSH_TEST_ENTRY is an explicit installed official DSH entry')
  const f=await fixture(t)
  const target=await f.register(f.child),owner=await f.admin('register',{kind:'mcp',externalKey:'dsh-ordinary-test',name:'DSH ordinary test',purpose:'Synthetic only'})
  const controller=f.keep(new CallerService({directory:f.directory,agents:f.registry,network:f.network}))
  await controller.ready
  const admin=(name,args)=>controller.call('callers.'+name,{operationId:randomUUID(),...args})
  const principal=await admin('create',{agentId:owner.agentId,allowedAgentIds:[target.agentId],operations:['delegate','result']})
  const ctx=await admin('openContext',{principalId:principal.principalId}),other=await admin('openContext',{principalId:principal.principalId})
  const scopeOf=c=>({principalId:c.principalId,callerContextId:c.contextId,credentialId:c.credentialId})
  const graphBefore=structuredClone(f.network.network.collaboration)
  let step=0,finishCount=0,dispatchTaskId,delegationId,failure
  const trace=[],requests=[]
  const requestId='dsh-ordinary-'+randomUUID()
  const server=createServer(async(req,res)=>{
    try{
      assert.equal(req.socket.remoteAddress,'127.0.0.1')
      assert.equal(req.method,'POST');assert.match(req.url,/\/chat\/completions$/)
      let body='';for await(const chunk of req){body+=String(chunk);assert.ok(body.length<2_000_000)}
      const input=JSON.parse(body)
      assert.equal(input.model,'fixture')
      if(JSON.stringify(input.messages).includes('Generate the session title from this JSON array of human messages')){
        return sse(res,{content:'Synthetic DSH smoke test'},'stop')
      }
      const advertised=(input.tools||[]).map(t=>t.function?.name).filter(Boolean)
      const nameFor=tool=>{
        // DSH also exposes a built-in list_agents. Never select it by suffix.
        const matches=advertised.filter(n=>n==='mcp__agentbridge__'+tool)
        assert.equal(matches.length,1,'DSH must advertise exactly one original MCP tool: '+tool+'; actual names '+advertised.join(','))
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
        call('delegate',{agentId:target.agentId,requestId,message:'Synthetic ordinary DSH controlled task'})
      }else if(step===2){
        const original=objects.find(o=>typeof o.taskId==='string'&&typeof o.delegationId==='string')
        assert.ok(original,'original delegate taskId and delegationId must come from the real tool response: '+visible.slice(-2000))
        dispatchTaskId=original.taskId;delegationId=original.delegationId
        assert.equal(f.state.executions,1)
        const raw=f.state.tasks.find(x=>dispatchTaskId.endsWith('::'+x.taskId));assert.ok(raw)
        raw.events=[{seq:1,event:{kind:'started'}},{seq:2,event:{kind:'output',text:EVENT}},{seq:3,event:{kind:'completed',result:{message:RESULT}}}];raw.lastSeq=3;raw.status='succeeded';raw.result={message:RESULT};finishCount++
        call('task_result',{taskId:dispatchTaskId,afterSeq:0})
      }else if(step===3){
        assert.ok(visible.includes(dispatchTaskId)&&visible.includes(EVENT)&&visible.includes(RESULT),'DSH model receives original task ID, event and terminal result')
        const terminal=objects.find(o=>o.taskId===dispatchTaskId&&o.status==='succeeded')
        assert.ok(terminal,'DSH receives succeeded status from original task_result')
        assert.equal(terminal.events?.cursor,3)
        step++;sse(res,{content:marker+' '+dispatchTaskId+' '+EVENT+' '+RESULT},'stop')
      }else throw Error('Unexpected extra main model turn; no replay')
    }catch(err){failure=err;res.writeHead(500,{'content-type':'application/json'}).end(JSON.stringify({error:{message:'Synthetic provider assertion failed'}}))}
  })
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  t.after(()=>new Promise(resolve=>server.close(()=>resolve())))
  const home=path.join(f.directory,'dsh-home');await fs.mkdir(home)
  const patch=path.join(home,'patch.json'),mcp=nativeEntry('dsh-web',ctx.configuration);mcp.config.failOnStartupError=true
  await fs.writeFile(patch,JSON.stringify([
    ...['session-log-deepseek','session-telemetry-otel','desktop-product-telemetry','llm-deepseek-account','llm-deepseek'].map(id=>({id,disabled:true})),
    {id:'llm-pi-ai',config:{providers:{fixture:{api:'openai-completions',baseURL:'http://127.0.0.1:'+server.address().port+'/v1',apiKeyEnv:'NATIVE_TEST_KEY',models:[{id:'fixture',contextWindow:32768,maxTokens:4096,reasoningEfforts:false}],retryPolicy:{mode:'normal',maxRetries:0}}}}},
    {id:'agent-default-model',config:{provider:'fixture',model:'fixture'}},
    {insert:[mcp]}
  ]),{mode:0o600})
  // No inherited provider keys, account, user HOME, proxies or production session.
  const env={PATH:process.env.PATH||'',HOME:path.join(home,'isolated-home'),DSH_HOME:home,XDG_CONFIG_HOME:path.join(home,'config'),XDG_CACHE_HOME:path.join(home,'cache'),XDG_DATA_HOME:path.join(home,'data'),DSH_PERMISSION_MODE:'read-only',NATIVE_TEST_KEY:'synthetic-only'}
  const child=spawn(process.execPath,[entry,'--profile','headless','--patch',patch,'Run a synthetic ordinary dialogue test: use the AgentBridge MCP list_agents, then delegate once to the authorized target, then read the original task_result.'],{env,cwd:home,stdio:['ignore','pipe','pipe']})
  let stdout='',stderr='';child.stdout.on('data',x=>stdout+=String(x));child.stderr.on('data',x=>stderr+=String(x))
  const code=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{child.kill('SIGKILL');reject(Error('Native DSH headless timeout'))},180000);child.once('error',reject);child.once('close',c=>{clearTimeout(timer);resolve(c)})})
  if(failure)throw failure
  assert.equal(code,0,'Original DSH headless failed: '+stderr.slice(-3000))
  assert.equal(step,4);assert.equal(finishCount,1)
  assert.deepEqual(trace.map(x=>x.name),['mcp__agentbridge__list_agents','mcp__agentbridge__delegate','mcp__agentbridge__task_result'])
  assert.deepEqual(trace.map(x=>x.args),[{}, {agentId:target.agentId,requestId,message:'Synthetic ordinary DSH controlled task'}, {taskId:dispatchTaskId,afterSeq:0}])
  assert.ok(stdout.includes(marker)&&stdout.includes(dispatchTaskId)&&stdout.includes(EVENT)&&stdout.includes(RESULT),'native headless final output reflects actual MCP result')
  assert.equal(f.state.executions,1)
  const original=await controller.tool(scopeOf(ctx),'task_result',{taskId:dispatchTaskId,afterSeq:0})
  assert.equal(original.status,'succeeded');assert.equal(original.events.cursor,3)
  await assert.rejects(controller.tool(scopeOf(other),'task_result',{taskId:dispatchTaskId}),{code:'COLLABORATION_FORBIDDEN'})
  assert.equal(f.state.executions,1);assert.deepEqual(f.network.network.collaboration,graphBefore)
  console.log(JSON.stringify({scope:'native DSH headless conversation; synthetic local model and worker; original CallerService, MCP stdio, broker and ledger',taskId:dispatchTaskId,delegationId,steps:trace.map(x=>x.name),status:original.status,eventCursor:original.events.cursor,executions:f.state.executions,foreignContext:'denied',modelTurns:step,output:stdout.trim()}))
})
