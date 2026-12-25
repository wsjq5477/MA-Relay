import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import readline from 'node:readline';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {readWorkbench,readTaskDetail} from '../lib/workbench.mjs';
import {createCall} from '../lib/transport.mjs';
import {startDshHost} from '../../dsh-agentbridge-workbench/test/native-host.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..'),require=createRequire(import.meta.url);
const load=f=>require(path.join(root,'desktop/electron',f));
const {AgentNetwork}=load('agent-network.cjs'),{MachineHost}=load('machine-host.cjs'),{CodexHost}=load('codex-host.cjs'),{AgentDirectory}=load('agent-directory.cjs'),{CallerService}=load('caller-service.cjs'),{adapters}=load('builtin-adapters.cjs');
const marker='AGENTBRIDGE_CLOUD_NATIVE_SMOKE_20261224';
const eid=process.argv[2];
if(!eid||!path.isAbsolute(eid)||path.basename(eid)!=='codex')throw Error('Explicit absolute existing Codex executable required');
const exe=await fs.realpath(eid);
const testBase=path.join(root,'.workbench-test');await fs.mkdir(testBase,{recursive:true});
if(!['--run-once','--observe'].includes(process.argv[3]))throw Error('Explicit --run-once for one new authorized test or --observe ORIGINAL_DIR required');
const observe=process.argv[3]==='--observe';
const directory=observe?await fs.realpath(process.argv[4]):await fs.mkdtemp(path.join(testBase,'live-codex-')),machineDirectory=path.join(directory,'native');
if(observe&&!directory.startsWith(testBase+path.sep+'live-codex-'))throw Error('Only original isolated smoke directory allowed');
if(!observe)await fs.mkdir(machineDirectory);
const evidencePath=path.join(directory,'evidence.json');
const evidence=observe?JSON.parse(await fs.readFile(evidencePath,'utf8')):{kind:'real-native-codex',marker,requestId:'cloud-codex-smoke-once',workspaceRoot:directory,dispatchCount:0};
if(observe&&(!evidence.taskId||evidence.dispatchCount!==1))throw Error('Original one-dispatch receipt required');
const writeEvidence=()=>fs.writeFile(evidencePath,JSON.stringify(evidence,null,2),{mode:0o600});
const candidates=Object.fromEntries(adapters.list().map(a=>[a.id,a.id==='codex'?[exe]:[]]));
const legacy=new CodexHost({directory:path.join(directory,'legacy'),executable:exe});
const host=new MachineHost({directory:machineDirectory,legacy,candidates,platform:'linux',home:os.homedir(),environment:process.env});
const network=new AgentNetwork({directory:path.join(directory,'network'),platform:'linux',createHost:()=>host});
let registry,service,child,lines;const nativeCleanup=[];
try{
 let config,target;
 if(observe){
  registry=new AgentDirectory({directory:path.join(directory,'registry'),network});network.options.agentDirectory=()=>registry;
  service=new CallerService({directory:path.join(directory,'caller'),agents:registry,network});await service.ready;
  const receipt=await service.call('callers.operation',{operationId:'open-once'});
  config=receipt.data.configuration;assert.ok(config,'Original caller context must be valid');
 }else{
 const snapshot=await network.snapshot();
 const nodes=snapshot.nodes.filter(n=>n.adapter==='codex');
 assert.equal(nodes.length,1,'One actual Codex installation required');
 const node=nodes[0];assert.equal(snapshot.nodes.length,1,'No other node allowed in isolated test');
 await network.call('manageNode',{nodeId:node.nodeId,action:'attach',operationId:'attach-codex-once'});
 registry=new AgentDirectory({directory:path.join(directory,'registry'),network});network.options.agentDirectory=()=>registry;
 target=await registry.call('agents.register',{operationId:'register-native',kind:'native',nodeId:node.nodeId,name:'Cloud Codex smoke',purpose:'One isolated smoke test'});
 const identity=await registry.call('agents.register',{operationId:'register-owner',kind:'mcp',externalKey:'cloud-native-smoke',name:'Isolated smoke caller',purpose:'One isolated smoke test'});
 service=new CallerService({directory:path.join(directory,'caller'),agents:registry,network});await service.ready;
 const caller=await service.call('callers.create',{operationId:'grant-once',agentId:identity.agentId,allowedAgentIds:[target.agentId],operations:['delegate','result']});
 const opened=await service.call('callers.openContext',{operationId:'open-once',principalId:caller.principalId});
 config=opened.configuration;
 }
 child=spawn(config.command,config.args,{env:{...process.env,...config.env},stdio:['pipe','pipe','pipe']});child.stderr.resume();
 lines=readline.createInterface({input:child.stdout});const pending=new Map();let seq=0;
 lines.on('line',line=>{const v=JSON.parse(line);pending.get(v.id)?.(v);pending.delete(v.id)});
 const mcp=(name,args={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>reject(Error('MCP response unknown; do not resend')),65000);pending.set(id,v=>{clearTimeout(timer);if(v.error)return reject(Error('MCP protocol error'));const x=JSON.parse(v.result.content[0].text);if(x.error&&!x.status)reject(Object.assign(Error(x.error.code),{code:x.error.code}));else resolve(x);});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}})+'\n');});
 if(!observe){
 const roster=await mcp('list_agents');assert.equal(roster.items.length,1);assert.deepEqual(roster.items[0].agents.map(a=>a.agentId),[target.agentId]);
 evidence.permission={oneCodexNode:true,operations:['delegate','result'],authorizedTargets:1};await writeEvidence();
 const prompt='This is one isolated smoke test. In the current working directory only, create hello.txt containing exactly '+marker+' followed by newline, then reply with the marker. Do not inspect any other paths, read credentials, access business files, network, or change configuration. Do not commit or push. If permission prevents creating the file, report the blocker.';
 evidence.dispatchCount=1;await writeEvidence();
 let delegate;
 try{delegate=await mcp('delegate',{agentId:target.agentId,requestId:evidence.requestId,message:prompt})}catch(error){evidence.dispatchError=error.code||error.message;await writeEvidence();throw error;}
 evidence.taskId=delegate.taskId;evidence.conversationId=delegate.conversationId;evidence.delegationId=delegate.delegationId;evidence.status=delegate.status;await writeEvidence();
 console.log('Original task accepted: '+JSON.stringify({taskId:evidence.taskId,status:evidence.status,dispatchCount:1}));
 }else{evidence.observationOnly=true;}
 for(let i=0;i<40;i++){
  const result=await mcp('task_result',{taskId:evidence.taskId,waitMs:3000,afterSeq:evidence.cursor??0,limit:30});
  evidence.status=result.status;evidence.cursor=result.events?.cursor??evidence.cursor;evidence.terminal=result.outcome?.terminal===true;
  evidence.resultMessage=result.result?.message?.slice(0,4000);evidence.errorCode=result.error?.code;evidence.errorMessage=result.error?.message?.slice(0,1000);
  // Native binding comes from the isolated production host ledger, not ~/.codex sessions.
  const native=await host.call('snapshot');
  const raw=native.tasks.find(t=>evidence.taskId.endsWith('::'+t.taskId));
  if(raw?.native?.sessionId)evidence.nativeSessionId=raw.native.sessionId;
  const agent=native.agents.items.find(a=>a.agentId===raw?.targetAgent);
  if(agent?.workspace){
   const real=await fs.realpath(agent.workspace);
   assert.ok(real.startsWith(directory+path.sep),'Native workspace escaped isolated directory');
   evidence.workspace=real;
  }
  await writeEvidence();
  if(evidence.terminal||evidence.status==='unknown')break;
 }
 if(evidence.workspace){
  try{const file=path.join(evidence.workspace,'hello.txt');const st=await fs.lstat(file);assert.ok(st.isFile()&&!st.isSymbolicLink());evidence.fileMatches=(await fs.readFile(file,'utf8'))===marker+'\n';}catch(error){evidence.fileMatches=false;evidence.fileError=error.code||'INVALID_FILE';}
 }
 const call=createCall(config.args.at(-1));
 try{const overview=await readWorkbench(call),detail=await readTaskDetail(call,{delegationId:evidence.delegationId});evidence.workbench={sameTask:overview.tasks.some(t=>t.taskId===evidence.taskId),status:detail.status,cursor:detail.cursor,errorCode:detail.errorCode,errorHint:detail.errorHint,events:detail.events.map(e=>({seq:e.seq,kind:e.kind,errorCode:e.errorCode,errorHint:e.errorHint})),resultMatches:detail.resultMessage?.includes(marker)===true};}catch(error){evidence.workbenchError=error.code||error.message;}
 if(observe&&process.env.DSH_TEST_ENTRY){
  const dsh=await startDshHost({after:fn=>nativeCleanup.push(fn)},config,{entry:process.env.DSH_TEST_ENTRY,home:process.env.DSH_TEST_HOME,port:18769});
  const snap=await dsh.rpc('snapshot',{});assert.equal(snap.ok,true);const row=snap.value.tasks.find(x=>x.taskId===evidence.taskId);assert.equal(row.status,evidence.status);assert.equal(row.errorCode,evidence.errorCode);
  const detail=await dsh.rpc('detail',{delegationId:evidence.delegationId,afterSeq:0});assert.equal(detail.ok,true);assert.equal(detail.value.status,evidence.status);assert.equal(detail.value.errorCode,evidence.errorCode);if(evidence.workbench?.errorHint)assert.equal(detail.value.errorHint,evidence.workbench.errorHint);assert.ok(detail.value.events.some(x=>x.kind==='failed'&&x.errorCode===evidence.errorCode));
  evidence.dsh={nativeHost:true,originalTaskStatus:row.status,errorCode:row.errorCode,errorHint:detail.value.errorHint,originalFailedEvent:true,readOnly:true};await writeEvidence();console.log('Real native DSH RC5 observed original actual Codex failed task/error/event without any redispatch');
 }
 if(observe&&process.env.OPENDESK_TEST_ENTRY){
  assert.ok(process.env.OPENDESK_CONFIG_DIRECTORY?.startsWith('/tmp/'),'Only isolated OpenDesk profile allowed');
  const run=async args=>{const p=spawn(process.execPath,[process.env.OPENDESK_TEST_ENTRY,'plugins',...args],{env:{...process.env,HOME:process.env.OPENDESK_TEST_HOME||'/tmp/ab-opendesk-home'},stdio:['ignore','pipe','pipe']});const chunks=[];p.stdout.on('data',c=>chunks.push(c));p.stderr.on('data',c=>chunks.push(c));const code=await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{p.kill();reject(Error('OpenDesk timeout'))},180000);p.once('close',c=>{clearTimeout(timeout);resolve(c)});p.once('error',reject)});return {code,text:Buffer.concat(chunks).toString('utf8')};};
  try{let v=await run(['config','agentbridge-workbench',JSON.stringify({descriptorPath:config.args.at(-1)})]);assert.equal(v.code,0);
   v=await run(['call','agentbridge-workbench-agentbridge_workbench','{}']);assert.equal(v.code,0);assert.ok(v.text.includes(evidence.taskId)&&v.text.includes(evidence.status));if(evidence.errorCode)assert.ok(v.text.includes(evidence.errorCode));if(evidence.workbench?.errorHint)assert.ok(v.text.includes(evidence.workbench.errorHint));
   v=await run(['run','agentbridge-workbench.bridge-task',evidence.delegationId,'0']);assert.equal(v.code,0);assert.ok(v.text.includes(evidence.taskId)&&v.text.includes(evidence.status));if(evidence.errorCode)assert.ok(v.text.includes(evidence.errorCode));if(evidence.workbench?.errorHint)assert.ok(v.text.includes(evidence.workbench.errorHint));if(evidence.status==='failed')assert.ok(v.text.includes('\"kind\": \"failed\"')||v.text.includes('\"kind\":\"failed\"'));
   evidence.openDesk={nativeHost:true,originalTaskStatus:evidence.status,errorCode:evidence.errorCode,errorHint:evidence.workbench?.errorHint,originalFailedEvent:evidence.status==='failed',readOnly:true};
  }catch(e){evidence.openDeskError=e.message?.slice(0,300)}
 }
 evidence.totalDelegations=network.network.delegations.length;
 await writeEvidence();
 console.log('Result: '+JSON.stringify({taskId:evidence.taskId,status:evidence.status,nativeSessionId:evidence.nativeSessionId,fileMatches:evidence.fileMatches,terminal:evidence.terminal,errorCode:evidence.errorCode,workbench:evidence.workbench,dispatchCount:evidence.dispatchCount,totalDelegations:evidence.totalDelegations,evidencePath,openDesk:evidence.openDesk}));
 if(evidence.status!=='succeeded'||!evidence.fileMatches||!evidence.nativeSessionId||evidence.totalDelegations!==1)process.exitCode=2;
}catch(error){evidence.error=error.code||error.message;await writeEvidence();console.error('Stopped without replay: '+evidence.error+'; evidence '+evidencePath);process.exitCode=1;}
finally{for(const cleanup of nativeCleanup.reverse())await cleanup();child?.kill();lines?.close();service?.close();registry?.close();network.close();}
