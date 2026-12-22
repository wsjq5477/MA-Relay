'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {OwnerSessionStore,OwnerNativeSession}=require('../electron/codex-native-owner.cjs');
const {CodexAppServerHost}=require('../electron/codex-app-server-host.cjs');
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',turn='00000000-0000-4000-8000-000000000003';
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'agentbridge-owner-fixture-')),home=path.join(root,'home'),profile=path.join(root,'profile'),workspace=path.join(root,'workspace');
 for(const d of [home,profile,workspace])fs.mkdirSync(d);
 const goals=new Map(),calls=[],threads=[a,b].map(id=>({id,sessionId:id,cwd:workspace,modelProvider:'fixture',status:{type:'idle'}}));
 let account='fixture-a',loaded=[a,b],lost=false,turns=[{id:turn,status:'inProgress'}];
 const rpc={initialization:{userAgent:'codex/0.172.0',platformOs:process.platform,codexHome:home},async request(m,p){
  calls.push([m,p]);switch(m){
   case 'account/read':return {account:account?{type:'chatgpt',workspaceName:'fixture'}:null,userId:account};
   case 'thread/list':return {data:threads.filter(x=>!p.includedThreadIds||p.includedThreadIds.includes(x.id))};
   case 'thread/read':return {thread:threads.find(x=>x.id===p.threadId)};
   case 'thread/loaded/list':return {data:loaded};
   case 'thread/goal/get':return {goal:goals.get(p.threadId)??null};
   case 'thread/goal/set':goals.set(p.threadId,{threadId:p.threadId,objective:p.objective,status:p.status});return {goal:goals.get(p.threadId)};
   case 'thread/turns/list':return {data:turns};
   case 'turn/steer':if(lost)throw Object.assign(Error('transport lost'),{code:'NATIVE_UNKNOWN'});return {turnId:p.expectedTurnId};
   case 'turn/interrupt':return {};
   default:throw Error(m);
 }}};
 const store=new OwnerSessionStore(profile),host=new CodexAppServerHost({rpc,workspace}),owner=new OwnerNativeSession({store,host,expectedHome:home});
 t.after(()=>{ /* Preserve only isolated test evidence under non-C temp; no changes to real profile. */ });
 return {store,owner,host,home,profile,goals,calls,threads,changeAccount:x=>account=x,setLoaded:x=>loaded=x,setTurns:x=>turns=x,lose:()=>lost=true};
}
test('explicit owner claim binds loaded thread, account, home and scope; default deny, revoke and no cross-session write',async t=>{
 const f=fixture(t),request={threadId:a,kind:'goal',operationId:'goal-a',objective:'Fixture only'};
 await assert.rejects(f.owner.control(request,true),{code:'THREAD_WRITE_DISABLED'});
 await assert.rejects(f.owner.claim(a,false,['goal']),{code:'OWNER_CONFIRM_REQUIRED'});
 f.setLoaded([b]);await assert.rejects(f.owner.claim(a,true,['goal','steer','interrupt']),{code:'NATIVE_BINDING_UNCONFIRMED'});f.setLoaded([a,b]);
 assert.equal((await f.owner.claim(a,true,['goal'])).enabled,true);
 await assert.rejects(f.owner.control({threadId:a,kind:'steer',operationId:'not-granted',expectedTurnId:turn,message:'deny'},true),{code:'THREAD_WRITE_DISABLED'});
 await assert.rejects(f.owner.claim(a,true,['goal','steer']),{code:'CLAIM_CONFLICT'});
 await assert.rejects(f.owner.control({...request,threadId:b},true),{code:'THREAD_WRITE_DISABLED'});
 f.changeAccount('fixture-b');await assert.rejects(f.owner.control(request,true),{code:'THREAD_WRITE_DISABLED'});
 f.changeAccount(null);await assert.rejects(f.owner.control(request,true),{code:'ACCOUNT_IDENTITY_UNCONFIRMED'});
 f.changeAccount('fixture-a');
 assert.equal((await f.owner.control(request,true)).state,'confirmed');
 const reopened=new OwnerNativeSession({store:new OwnerSessionStore(f.profile),host:f.host,expectedHome:f.home});
 assert.equal((await reopened.control(request,true)).state,'confirmed');
 assert.equal(f.calls.filter(c=>c[0]==='thread/goal/set').length,1);assert.equal(f.goals.has(b),false);
 await f.owner.revoke(a,true);await assert.rejects(reopened.control(request,true),{code:'THREAD_WRITE_DISABLED'});
 await assert.rejects(reopened.claim(a,true,['goal','steer','interrupt']),{code:'CLAIM_REVOKED'});
});
test('separate owner processes share exclusive lease and persistent unknown freeze',async t=>{
 const f=fixture(t);await f.owner.claim(a,true,['goal','steer','interrupt']);f.threads[0].status={type:'active'};
 const other=new OwnerNativeSession({store:new OwnerSessionStore(f.profile),host:f.host,expectedHome:f.home});
 await f.store.locked(async()=>{await assert.rejects(other.claim(a,true,['goal','steer','interrupt']),{code:'OWNER_LOCKED'});});
 const p={threadId:a,kind:'steer',operationId:'lost-turn',expectedTurnId:turn,message:'fixture only'};
 f.lose();assert.equal((await f.owner.control(p,true)).state,'unknown');
 assert.equal((await other.control(p,true)).state,'unknown');await assert.rejects(other.control({...p,operationId:'new-op'},true),{code:'REQUEST_CLAIMED'});
 assert.equal(f.calls.filter(c=>c[0]==='turn/steer').length,1);
});
test('wrong daemon home fails closed',async t=>{const f=fixture(t);const owner=new OwnerNativeSession({store:f.store,host:f.host,expectedHome:f.profile});await assert.rejects(owner.claim(a,true,['goal','steer','interrupt']),{code:'DAEMON_IDENTITY_UNCONFIRMED'});});

test('interrupt reconciliation requires exact original turn terminal evidence; never replays the mutation',async t=>{
 const f=fixture(t);await f.owner.claim(a,true,['interrupt']);f.threads[0].status={type:'active'};
 const p={threadId:a,kind:'interrupt',operationId:'stop-old',expectedTurnId:turn};
 assert.equal((await f.owner.control(p,true)).state,'attempted');
 assert.equal((await f.owner.reconcile(a,p.operationId)).state,'attempted');
 const other='00000000-0000-4000-8000-000000000004';
 f.setTurns([{id:other,status:'completed'}]);assert.equal((await f.owner.reconcile(a,p.operationId)).state,'attempted');
 f.setTurns([{id:turn,status:'interrupted'}]);
 f.changeAccount('wrong');await assert.rejects(f.owner.reconcile(a,p.operationId),{code:'THREAD_NOT_AUTHORIZED'});
 f.changeAccount('fixture-a');
 const reopened=new OwnerNativeSession({store:new OwnerSessionStore(f.profile),host:f.host,expectedHome:f.home});
 const r=await reopened.reconcile(a,p.operationId);
 assert.equal(r.state,'resolved');assert.equal(r.terminalEvidence.turnId,turn);assert.equal(r.terminalEvidence.interruptCausality,'unproven');
 assert.deepEqual(await reopened.receipt(a,p.operationId),r);
 assert.equal(f.calls.filter(c=>c[0]==='turn/interrupt').length,1);
 f.setTurns([{id:other,status:'inProgress'}]);assert.equal((await reopened.control({...p,operationId:'stop-next',expectedTurnId:other},true)).state,'attempted');
 await f.owner.revoke(a,true);await assert.rejects(reopened.reconcile(a,'stop-next'),{code:'THREAD_NOT_AUTHORIZED'});
});
