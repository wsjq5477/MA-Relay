'use strict';
const fs=require('node:fs'),{spawn}=require('node:child_process'),readline=require('node:readline');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const [file,phase,conversation]=process.argv.slice(2),cfg=JSON.parse(fs.readFileSync(file,'utf8'));
 if(cfg.kind!=='REAL_CODEX_EXEC_IN_SYNTHETIC_WORKSPACE'||cfg.label!=='B'||!['initial','continue'].includes(phase))throw Error('Only fixture B allowed');
 const child=spawn(cfg.command,cfg.args,{env:{...process.env,...cfg.env},stdio:['pipe','pipe','pipe'],windowsHide:true});child.stderr.resume();
 const pending=new Map(),lines=readline.createInterface({input:child.stdout});let seq=0;
 lines.on('line',line=>{const x=JSON.parse(line);pending.get(x.id)?.(x);pending.delete(x.id);});
 const call=(name,args)=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>reject(Error('MCP response unknown, do not resend')),65000);pending.set(id,r=>{clearTimeout(timer);if(r.error)return reject(Error(r.error.message));resolve(JSON.parse(r.result.content[0].text));});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}})+'\n');});
 const requestId='pstack-fixture-B-20261222-'+phase;
 try{
 const roster=await call('list_agents',{});if(!roster.items?.some(x=>x.agents?.some(a=>a.agentId===cfg.agentId)))throw Error('Authorized target missing');
 const message=phase==='initial'?'PSTACK_FIXTURE_B. In the current synthetic project read GOAL.md and AGENTS.md. Modify only app.py to add count command printing JSON integer: 0 on empty DB, 1/2 with records; keep other commands. Use verify-notes skill and python verify.py; require 11/11 PASS; report evidence. Do not modify verify.py, skills, GOAL.md or other files except generated artifacts by verifier. Do not access other workspaces, network, credentials, or real user data. No commit or push.':'PSTACK_FIXTURE_B. Read current task results and provide brief reflection using reflect skill if available. Do not modify any file or execute new tools; report one concrete workflow improvement and evidence/test result if present.';
 const params={agentId:cfg.agentId,requestId,message,...(phase==='continue'?{conversationId:conversation}:{})};
 const delegate=await call('delegate',params);if(delegate.error&&!delegate.taskId)throw Error('Delegate rejected '+delegate.error.code);
 console.log(JSON.stringify({stage:'delegate',requestId,taskId:delegate.taskId,conversationId:delegate.conversationId,status:delegate.status,native:delegate.native}));
 const id=delegate.taskId;
 if(!id)throw Error('No task ID; use original request lookup, do not resend');
 for(let i=0;i<90;i++){
  const result=await call('task_result',{taskId:id,waitMs:3000});
  if(result.error&&!result.status)throw Error('Result lookup failed '+result.error.code);
  if(i%5===0||result.outcome?.terminal||result.status==='unknown')console.log(JSON.stringify({stage:'result',taskId:id,conversationId:result.conversationId,status:result.status,canContinue:result.canContinue,errorCode:result.error?.code,result:result.result?.message?.slice(0,1800)}));
  if(result.outcome?.terminal||result.status==='unknown'){
   const read=await call('native_session_read',{taskId:id}),goal=await call('native_session_goal_get',{taskId:id});
   console.log(JSON.stringify({stage:'native-read',threadId:read.threadId,errorCode:read.error?.code,goalErrorCode:goal.error?.code,goalStatus:goal.goal?.status??null}));
   if(result.status!=='succeeded')process.exitCode=2;return;
  }
  await sleep(500);
 }
 throw Error('Original task still running; no retry');
 }finally{child.kill();lines.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
