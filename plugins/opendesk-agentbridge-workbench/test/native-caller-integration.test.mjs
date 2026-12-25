import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import readline from 'node:readline';
import path from 'node:path';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createCall} from '../lib/transport.mjs';
import {readWorkbench,readTaskDetail} from '../lib/workbench.mjs';
import {startDshHost} from '../../dsh-agentbridge-workbench/test/native-host.mjs';
const require=createRequire(import.meta.url),root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const {fixture}=require(path.join(root,'desktop/tests/interconnect-fixture.cjs'));
const {CallerService}=require(path.join(root,'desktop/electron/caller-service.cjs'));
function mcp(config,t){
 const child=spawn(config.command,config.args,{env:{...process.env,...config.env},stdio:['pipe','pipe','pipe']});child.stderr.resume();
 const lines=readline.createInterface({input:child.stdout}),pending=new Map();let seq=0;
 lines.on('line',line=>{const v=JSON.parse(line);pending.get(v.id)?.(v);pending.delete(v.id);});
 const closed=new Promise(resolve=>child.once('close',resolve));
 t.after(async()=>{child.kill();lines.close();await closed;});
 return (name,args={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>reject(Error('MCP request timeout')),15000);pending.set(id,v=>{clearTimeout(timer);if(v.error)return reject(Error('MCP protocol error'));const r=JSON.parse(v.result.content[0].text);if(r.error)reject(Object.assign(Error(r.error.code),{code:r.error.code}));else resolve(r);});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}})+'\n');});
}
async function cli(args,{failure=false}={}){
 const exe=process.env.OPENDESK_TEST_ENTRY;
 const child=spawn(process.execPath,[exe,'plugins',...args],{env:{...process.env},stdio:['ignore','pipe','pipe']});
 const data=[];child.stdout.on('data',x=>data.push(x));child.stderr.on('data',x=>data.push(x));
 const code=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{child.kill();reject(Error('native CLI timeout'));},180000);child.once('error',reject);child.once('close',c=>{clearTimeout(timer);resolve(c);});});
 const text=Buffer.concat(data).toString('utf8');if(!failure)assert.equal(code,0,'Native CLI failed: '+text.slice(-1000));return {code,text};
}
test('real CallerService, original MCP stdio, workbench reads and context revoke; worker is fixture', {timeout:600000},async t=>{
 const f=await fixture(t),target=await f.register(f.child),identity=await f.admin('register',{kind:'mcp',externalKey:'opendesk-native-fixture-owner',name:'Isolated owner',purpose:'Test only'});
 const controller=new CallerService({directory:f.directory,agents:f.registry,network:f.network});f.keep(controller);await controller.ready;
 let op=0;const admin=(name,args)=>controller.call('callers.'+name,{operationId:'opendesk-test-'+ ++op,...args});
 const principal=await admin('create',{agentId:identity.agentId,allowedAgentIds:[target.agentId],operations:['delegate','result','cancel']});
 const owner=await admin('openContext',{principalId:principal.principalId}),other=await admin('openContext',{principalId:principal.principalId});
 const first=mcp(owner.configuration,t),second=mcp(other.configuration,t);
 const roster=await first('list_agents');assert.deepEqual(roster.items.map(x=>x.nodeId),[f.child.nodeId]);
 const original=await first('delegate',{agentId:target.agentId,requestId:'intent-one',message:'Synthetic fixture only'});
 assert.equal(f.state.executions,1);
 const raw=f.state.tasks.find(x=>original.taskId.endsWith('::'+x.taskId));assert.ok(raw);
 raw.events=[{seq:1,event:{kind:'started'}},{seq:2,event:{kind:'output',text:'Original synthetic event'}},{seq:3,event:{kind:'completed',result:{message:'Actual controlled result'}}}];raw.lastSeq=3;f.finish(original);
 const confirmed=await first('task_result',{taskId:original.taskId,afterSeq:0});assert.equal(confirmed.status,'succeeded');assert.equal(confirmed.events.cursor,3);
 // Reopen the already issued configuration after task creation, as the
 // desktop user's "查看原配置" action does; preserve original task ownership.
 const originalCallerState=controller.state();
 const reopened=await controller.call('callers.exportContext',{principalId:principal.principalId,contextId:owner.contextId,expectedRevision:1});
 assert.deepEqual(reopened.configuration,owner.configuration);assert.deepEqual(controller.state(),originalCallerState);
 assert.equal(reopened.credentialId,undefined);
 const call=createCall(reopened.configuration.args.at(-1)),foreign=createCall(other.configuration.args.at(-1));
 const overview=await readWorkbench(call);assert.equal(overview.tasks.length,1);assert.equal(overview.tasks[0].taskId,original.taskId);assert.equal(overview.tasks[0].live,true);
 const detail=await readTaskDetail(call,{delegationId:original.delegationId});assert.equal(detail.events[1].text,'Original synthetic event');assert.equal(detail.resultMessage,'Actual controlled result');
 assert.equal((await readWorkbench(foreign)).tasks.length,0);
 await assert.rejects(readTaskDetail(foreign,{delegationId:original.delegationId}),{code:'BRIDGE_READ_REJECTED'});
 await assert.rejects(second('task_result',{taskId:original.taskId}),{code:'COLLABORATION_FORBIDDEN'});
 let nativeDsh;
 if(process.env.DSH_TEST_ENTRY){
  nativeDsh=await startDshHost(t,reopened.configuration,{entry:process.env.DSH_TEST_ENTRY,home:process.env.DSH_TEST_HOME});
  const anonymous=await nativeDsh.rpc('snapshot',{},false);assert.equal(anonymous.ok,false);
  const snap=await nativeDsh.rpc('snapshot',{});assert.equal(snap.ok,true);assert.equal(snap.value.tasks.length,1);assert.equal(snap.value.tasks[0].taskId,original.taskId);assert.equal(snap.value.tasks[0].status,'succeeded');
  const checked=await nativeDsh.rpc('detail',{delegationId:original.delegationId,afterSeq:0});assert.equal(checked.ok,true);assert.equal(checked.value.events[1].text,'Original synthetic event');assert.equal(checked.value.resultMessage,'Actual controlled result');
  console.log('Native DSH RC5 workbench actual host RPC returned exact original task and events through actual Bridge stdio; anonymous denied');
 }
 if(process.env.OPENDESK_TEST_ENTRY){
  // The native CLI test profile is isolated and was already installed/granted.
  assert.ok(process.env.OPENDESK_CONFIG_DIRECTORY?.startsWith('/tmp/'),'Only an explicit temporary OpenDesk profile is permitted');
  let pluginConfig={descriptorPath:reopened.configuration.args.at(-1)};
  if(process.env.OPENDESK_USE_EXPORT==='1'){
    const {nativeEntry}=require(path.join(root,'desktop/electron/mcp-config.cjs'));
    const connectionFile=path.join(f.directory,'agentbridge.opendesk.json');
    await fs.writeFile(connectionFile,JSON.stringify({applications:{mcpmgr:{servers:[nativeEntry('opendesk',reopened.configuration)]}}}),{mode:0o600});
    assert.equal((await readWorkbench(createCall({connectionFile}))).tasks[0].taskId,original.taskId);
    pluginConfig={connectionFile};
  }
  await cli(['config','agentbridge-workbench',JSON.stringify(pluginConfig)]);
  const native=(await cli(['call','agentbridge-workbench-agentbridge_workbench','{}'])).text;assert.ok(native.includes(original.taskId)&&native.includes('succeeded')&&native.includes('not-evaluated'));
  const command=(await cli(['run','agentbridge-workbench.bridge-task',original.delegationId,'0'])).text;assert.ok(command.includes('Original synthetic event')&&command.includes('Actual controlled result'));
  console.log('Native OpenDesk call/run both returned exact real AgentBridge task/event evidence; worker synthetic');
 }
 await admin('closeContext',{contextId:owner.contextId,expectedRevision:1});
 if(nativeDsh){const revoked=await nativeDsh.rpc('snapshot',{});assert.equal(revoked.ok,false);console.log('Native DSH RC5 original caller revoke denied; no extra dispatch');}
 if(process.env.OPENDESK_EXPECT_REVOKE_DIAGNOSTIC==='1'){const refused=await cli(['call','agentbridge-workbench-agentbridge_workbench','{}'],{failure:true});assert.ok(refused.text.includes('原连接授权')||refused.text.includes('原记录'));assert.ok(refused.text.includes('BRIDGE_'));assert.ok(!refused.text.includes(original.taskId));console.log('Native OpenDesk revoked read refused with actionable diagnostic');}
 await assert.rejects(readWorkbench(call),e=>['BRIDGE_READ_REJECTED','BRIDGE_NOT_AUTHORIZED'].includes(e.code));
 await assert.rejects(first('task_result',{taskId:original.taskId}),e=>['CALLER_REVOKED','COLLABORATION_FORBIDDEN'].includes(e.code)||/MCP protocol error/.test(e.message));
 assert.equal(f.state.executions,1);assert.equal(raw.status,'succeeded');
 console.log('Actual original stdio -> CallerService -> authorized broker -> original context re-export -> original ledger/task events -> workbench; other context and revoked credential denied; executions=1');
});
