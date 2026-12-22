'use strict';
// Run against a fresh synthetic fixture manifest only; no real Codex calls.
const fs=require('node:fs'),{spawn}=require('node:child_process'),readline=require('node:readline'),assert=require('node:assert/strict');
(async()=>{
 const cfg=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));assert.equal(cfg.kind,'SYNTHETIC_CODEX_FIXTURE_ONLY');
 const child=spawn(cfg.command,cfg.args,{env:{...process.env,...cfg.env},stdio:['pipe','pipe','pipe'],windowsHide:true});child.stderr.resume();
 const lines=readline.createInterface({input:child.stdout}),pending=new Map();let seq=0;
 lines.on('line',line=>{const x=JSON.parse(line);pending.get(x.id)?.(x);pending.delete(x.id);});
 const call=(name,args={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>reject(Error('timeout')),10000);pending.set(id,x=>{clearTimeout(timer);if(x.error)return reject(Error(x.error.message));const r=JSON.parse(x.result.content[0].text);if(r.error)reject(Error(r.error.code));else resolve(r);});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}})+'\n');});
 try{
  const tools=await call('list_agents');assert.ok(tools.supportedOperations.includes('native.session-read-v1'));
  const first=await call('delegate',{agentId:cfg.agentId,requestId:'fixture-first',message:'Synthetic-only'});
  const result=await call('task_result',{taskId:first.taskId});assert.equal(result.status,'succeeded');assert.equal(result.outcome.terminal,true);assert.equal(result.canContinue,true);
  const read=await call('native_session_read',{taskId:first.taskId}),goal=await call('native_session_goal_get',{taskId:first.taskId});assert.equal(read.threadId,goal.threadId);assert.equal(goal.goal.status,'paused');
  const next=await call('delegate',{agentId:cfg.agentId,requestId:'fixture-continue',conversationId:first.conversationId,message:'Synthetic followup'});
  const end=await call('task_result',{taskId:next.taskId});assert.equal(end.status,'succeeded');assert.equal(next.conversationId,first.conversationId);assert.equal((await call('native_session_read',{taskId:next.taskId})).threadId,read.threadId);
  const hold=await call('delegate',{agentId:cfg.agentId,requestId:'fixture-hold',message:'HOLD_FIXTURE synthetic cancel'});
  assert.equal((await call('task_result',{taskId:hold.taskId})).status,'running');
  const receipt=await call('cancel_task',{taskId:hold.taskId,operationId:'fixture-cancel'});assert.equal(receipt.state,'confirmed');
  const queried=await call('cancel_task',{taskId:hold.taskId,operationId:'fixture-cancel',queryOnly:true});assert.equal(queried.operationId,receipt.operationId);
  const cancelled=await call('task_result',{taskId:hold.taskId});assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.outcome.terminal,true);
  console.log('PASS synthetic MCP delegate/result/continue/same UUID/native goal-read/cancel/exact operation receipt/terminal cancelled');
 }finally{child.kill();lines.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
