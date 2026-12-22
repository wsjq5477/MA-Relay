'use strict';
// Native integration fixture. One explicit isolated repo per process; no real user task attached.
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {AgentDirectory}=require('../electron/agent-directory.cjs'),{AgentNetwork}=require('../electron/agent-network.cjs'),{CallerService}=require('../electron/caller-service.cjs'),{CodexHost}=require('../electron/codex-host.cjs');
const fail=code=>Object.assign(Error(code),{code});
(async()=>{
 const [manifest,repo,exe,label]=process.argv.slice(2);
 if(!manifest||!repo||!exe||!['A','B'].includes(label)||![manifest,repo,exe].every(path.isAbsolute)||fs.existsSync(manifest))throw Error('Usage: ABS_MANIFEST ABS_FIXTURE_REPO ABS_CODEX_EXE A|B');
 const workspace=fs.realpathSync(repo);if(!fs.statSync(workspace).isDirectory()||!fs.existsSync(path.join(workspace,'verify.py')))throw Error('Synthetic task verification repo required');
 const directory=fs.mkdtempSync(path.join(path.dirname(manifest),'ab-native-integration-')),nativeDirectory=path.join(directory,'native');
 const native=new CodexHost({directory:nativeDirectory,executable:exe});
 let agentId;
 const host={close(){native.close()},setCollaboration(){},async call(method,p={}){
  if(method==='discover')return {items:[{adapter:'codex',name:'Codex fixture '+label,executable:exe,version:'0.172.0',healthy:true,executionSupported:true}]};
  if(method==='context'){
   if(p.adapter!=='codex'||p.executable!==exe||p.workspace&&fs.realpathSync(p.workspace)!==workspace)throw fail('FIXTURE_SCOPE');
   if(!agentId)agentId=(await native.call('connect',{workspace})).agentId;
   return {agentId,contextId:'test-'+label,workspace};
  }
  if(method==='ipc'&&['submit','continue'].includes(p.op)){
   // Manager is not allowed to dispatch arbitrary prompts into this integration server.
   // Only exact synthetic project task or explicitly marked continuation/cancel test.
   const text=p.message??'';
   if(typeof text!=='string'||text.length>12000||!text.includes('PSTACK_FIXTURE_'+label))throw fail('FIXTURE_PROMPT_REQUIRED');
  }
  return native.call(method,p);
 }};
 const network=new AgentNetwork({directory,platform:process.platform,createHost:()=>host});
 const snapshot=await network.snapshot(),node=snapshot.nodes.find(n=>n.adapter==='codex');
 if(!node)throw Error('Codex node unavailable');
 await network.call('manageNode',{nodeId:node.nodeId,action:'attach',operationId:'attach-'+label});
 const registry=new AgentDirectory({directory,network});network.options.agentDirectory=()=>registry;
 const target=await registry.call('agents.register',{operationId:'register-'+label,kind:'native',nodeId:node.nodeId,name:'Codex pstack fixture '+label,purpose:'Synthetic local acceptance only'});
 const identity=await registry.call('agents.register',{operationId:'manager-'+label,kind:'mcp',externalKey:'dsh-native-pstack-'+label,name:'DSH test Manager',purpose:'Synthetic task only'});
 const service=new CallerService({directory,agents:registry,network});await service.ready;
 const caller=await service.call('callers.create',{operationId:'create-'+label,agentId:identity.agentId,allowedAgentIds:[target.agentId],operations:['delegate','result','cancel']});
 const scope=await service.call('callers.openContext',{operationId:'open-'+label,principalId:caller.principalId});
 const config=scope.configuration;
 const info={kind:'REAL_CODEX_EXEC_IN_SYNTHETIC_WORKSPACE',label,workspace,agentId:target.agentId,command:config.command,args:config.args,env:config.env,stopFile:manifest+'.stop',stateFile:path.join(nativeDirectory,'codex-state.json')};
 fs.writeFileSync(manifest,JSON.stringify(info,null,2),{flag:'wx'});
 console.log('READY fixture '+label+' (private descriptor not printed)');
 let stopped=false;const stop=async()=>{if(stopped)return;const snapshot=await native.call('snapshot');if(snapshot.tasks.some(t=>!['succeeded','failed','cancelled'].includes(t.status))){console.log('REFUSE_STOP_ACTIVE_FIXTURE_TASK');return;}stopped=true;clearInterval(timer);service.close();registry.close();network.close();console.log('STOPPED '+label);};
 const timer=setInterval(()=>{if(fs.existsSync(info.stopFile))stop().catch(e=>console.error(e.code||'STOP_ERROR'));},500);
 process.once('SIGINT',()=>stop().catch(console.error));
})().catch(e=>{console.error(e.code||e.name,e.message);process.exitCode=1;});
