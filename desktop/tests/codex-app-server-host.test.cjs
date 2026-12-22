'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {CodexAppServerHost}=require('../electron/codex-app-server-host.cjs');
const workspace=path.resolve(__dirname,'..'),other=path.resolve(workspace,'..'),a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
function fixture(){const calls=[],goals=new Map(),threads=[{id:a,cwd:workspace,status:{type:'idle'}},{id:b,cwd:other,status:{type:'idle'}}];const rpc={async request(m,p){calls.push([m,p]);switch(m){case 'thread/list':return {data:threads.filter(t=>!p.includedThreadIds||p.includedThreadIds.includes(t.id)),nextCursor:null};case 'thread/read':return {thread:threads.find(t=>t.id===p.threadId)};case 'thread/goal/get':return {goal:goals.get(p.threadId)??null};case 'thread/goal/set':goals.set(p.threadId,{objective:p.objective,status:p.status});return {goal:goals.get(p.threadId)};default:throw Error('Unexpected '+m);}}};return{rpc,calls,threads};}
test('metadata filters workspace and scopes account before direct read',async()=>{const f=fixture(),h=new CodexAppServerHost({rpc:f.rpc,workspace});assert.deepEqual((await h.list()).items.map(t=>t.threadId),[a]);assert.equal(f.calls[0][1].currentAccountOnly,true);assert.equal(f.calls[0][1].useStateDbOnly,true);assert.equal((await h.read(a)).threadId,a);assert.equal(f.calls.at(-1)[1].includeTurns,false);await assert.rejects(h.read(b),{code:'THREAD_NOT_AUTHORIZED'});assert.equal(f.calls.filter(c=>c[0]==='thread/read').length,1);});
test('write disabled by default; explicit owner policy isolates second thread and refuses overwrites',async()=>{const f=fixture();f.threads[1].cwd=workspace;const r=new CodexAppServerHost({rpc:f.rpc,workspace});await assert.rejects(r.setPausedGoal(a,'test'),{code:'THREAD_WRITE_DISABLED'});const h=new CodexAppServerHost({rpc:f.rpc,workspace,authorizeGoalMutation:t=>t.threadId===a});await h.setPausedGoal(a,'test');assert.deepEqual((await h.getGoal(a)).goal,{objective:'test',status:'paused'});assert.equal((await h.getGoal(b)).goal,null);await assert.rejects(h.setPausedGoal(b,'no'),{code:'THREAD_NOT_AUTHORIZED'});await assert.rejects(h.setPausedGoal(a,'replacement'),{code:'GOAL_CONFLICT'});await h.setPausedGoal(a,'test');assert.equal(f.calls.filter(c=>c[0]==='thread/goal/set').length,1);});
test('read rechecks scope when native binding changed',async()=>{const f=fixture(),orig=f.rpc.request.bind(f.rpc);f.rpc.request=async(m,p)=>m==='thread/read'?{thread:{id:a,cwd:other}}:orig(m,p);const h=new CodexAppServerHost({rpc:f.rpc,workspace});await assert.rejects(h.read(a),{code:'THREAD_NOT_AUTHORIZED'});});

test('existing CodexHost routes native metadata by enabled agent context, never supplied workspace',async t=>{
 const fs=require('node:fs'),os=require('node:os'),{CodexHost}=require('../electron/codex-host.cjs'),f=fixture();
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'ab-native-context-'));let init=0,closed=0;
 const host=new CodexHost({directory,executable:'fixture',appServerRpcFactory:()=>({...f.rpc,async initialize(){init++},close(){closed++}})});
 t.after(()=>{host.close();fs.rmSync(directory,{recursive:true,force:true});});
 const {agentId}=await host.call('connect',{workspace});
 await assert.rejects(host.call('ipc',{op:'nativeSession.list'}),{code:'NOT_FOUND'});
 const r=await host.call('ipc',{op:'nativeSession.list',agentId,workspace:other});assert.deepEqual(r.items.map(x=>x.threadId),[a]);
 await assert.rejects(host.call('ipc',{op:'nativeSession.read',agentId,threadId:b}),{code:'THREAD_NOT_AUTHORIZED'});
 assert.equal(init,2);assert.equal(closed,2);assert.equal(host.state.tasks.length,0);
});