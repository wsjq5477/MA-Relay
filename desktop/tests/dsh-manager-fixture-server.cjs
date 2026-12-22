'use strict';
// Controlled process for end-to-end transport testing; no actual model or Codex account.
const fs=require('node:fs'),path=require('node:path');
const {fixture}=require('./interconnect-fixture.cjs'),{CallerService}=require('../electron/caller-service.cjs');
(async()=>{
 const manifest=process.argv[2];if(!manifest||!path.isAbsolute(manifest))throw Error('Absolute manifest path needed');
 if(fs.existsSync(manifest))throw Error('Fixture manifest already exists');
 const cleanups=[],f=await fixture({after:fn=>cleanups.push(fn)});
 f.state.nativeMetadata=true;f.state.dshIntegration=true;
 const target=await f.register(f.child),identity=await f.admin('register',{kind:'mcp',externalKey:'dsh-controlled-integration',name:'DSH Fixture Manager',purpose:'Integration test only'});
 const service=new CallerService({directory:f.directory,agents:f.registry,network:f.network});f.keep(service);await service.ready;
 const caller=await service.call('callers.create',{operationId:'fixture-create',agentId:identity.agentId,allowedAgentIds:[target.agentId],operations:['delegate','result','cancel']});
 const scope=await service.call('callers.openContext',{operationId:'fixture-open',principalId:caller.principalId});
 const config=scope.configuration,descriptor=config.args.at(-1);
 const info={kind:'SYNTHETIC_CODEX_FIXTURE_ONLY',agentId:target.agentId,command:config.command,args:config.args,env:config.env,descriptor,stopFile:manifest+'.stop'};
 fs.writeFileSync(manifest,JSON.stringify(info,null,2),{flag:'wx'});
 console.log('READY (no credentials printed)');
 let stopped=false;
 const stop=async()=>{if(stopped)return;stopped=true;clearInterval(timer);for(const cleanup of cleanups.reverse())await cleanup();console.log('STOPPED');};
 const timer=setInterval(()=>{if(fs.existsSync(info.stopFile))stop().catch(console.error);},300);
 process.once('SIGINT',()=>stop().catch(console.error));process.once('SIGTERM',()=>stop().catch(console.error));
})().catch(e=>{console.error(e.code||e.name,e.message);process.exitCode=1;});
