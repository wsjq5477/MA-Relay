'use strict';
const {spawn}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {AppServerRpc,CodexAppServerHost}=require('../electron/codex-app-server-host.cjs');
(async()=>{
 const root=fs.mkdtempSync(path.join(process.env.TEMP,'agentbridge-native-test-')),home=path.join(root,'home'),work=path.join(root,'work');
 fs.mkdirSync(home);fs.mkdirSync(work);
 const env={...process.env,CODEX_HOME:home,TEMP:root,TMP:root};
 for(const key of Object.keys(env))if(/(?:API_KEY|AUTH_TOKEN|ACCESS_TOKEN|REFRESH_TOKEN)/i.test(key))delete env[key];
 const p=spawn(process.env.TEST_CODEX_EXE||'codex',['app-server','--stdio'],{shell:false,windowsHide:true,env,stdio:['pipe','pipe','pipe']});const r=new AppServerRpc(p,30000);
 try{
 await r.initialize();console.log('initialize confirmed; isolated home');
 const s1=await r.request('thread/start',{cwd:work,approvalPolicy:'never',sandbox:'read-only'}),s2=await r.request('thread/start',{cwd:work,approvalPolicy:'never',sandbox:'read-only'});
 const a=s1.thread.id,b=s2.thread.id;assert.notEqual(a,b);
 // An empty thread is not indexed in 0.172.0. Persist each using an
 // isolated paused goal, then clear it. No model turn is submitted.
 for(const threadId of [a,b]){await r.request('thread/goal/set',{threadId,objective:'Fixture seed only',status:'paused',origin:'user'});await r.request('thread/goal/clear',{threadId});}
 const host=new CodexAppServerHost({rpc:r,workspace:work,authorizeGoalMutation:t=>t.threadId===a});
 const list=await host.list();console.log('list count='+list.items.length);
 assert.ok(list.items.some(t=>t.threadId===a));assert.ok(list.items.some(t=>t.threadId===b));
 assert.equal((await host.read(a)).threadId,a);assert.equal((await host.read(b)).threadId,b);
 const {NativeTestControls}=require('./codex-native-test-controls-fixture.cjs'),receipts=[],ledger=path.join(root,'receipts.json');
 const opt={host,owner:'isolated-test',authorize:p=>p.threadId===a,receipts,save:r=>fs.writeFileSync(ledger,JSON.stringify(r))};
 const controls=new NativeTestControls(opt);
 const goalRequest={operationId:'isolated-goal',kind:'goal',threadId:a,objective:'AgentBridge isolated verification only'};
 assert.equal((await controls.call(goalRequest)).state,'confirmed');
 const reopened=new NativeTestControls({...opt,receipts:JSON.parse(fs.readFileSync(ledger,'utf8'))});
 assert.equal((await reopened.call(goalRequest)).state,'confirmed');
 await assert.rejects(controls.call({operationId:'wrong-test',kind:'goal',threadId:b,objective:'do not write'}),{code:'THREAD_NOT_AUTHORIZED'});
 await assert.rejects(controls.call({operationId:'idle-steer',kind:'steer',threadId:a,expectedTurnId:'00000000-0000-4000-8000-000000000010',message:'No active turn'}),{code:'TURN_PRECONDITION'});
 await assert.rejects(controls.call({operationId:'idle-interrupt',kind:'interrupt',threadId:a,expectedTurnId:'00000000-0000-4000-8000-000000000010'}),{code:'TURN_PRECONDITION'});
 const goal=(await host.getGoal(a)).goal;assert.equal(goal.status,'paused');assert.equal(goal.tokensUsed,0);assert.equal((await host.getGoal(b)).goal,null);
 const {OwnerSessionStore,OwnerNativeSession}=require('../electron/codex-native-owner.cjs');
 const account=await r.request('account/read',{refreshToken:false});
 assert.ok(!account.userId,'Isolation must not have a signed-in ChatGPT account');
 const profile=path.join(root,'owner-fixture-profile');fs.mkdirSync(profile);
 const owner=new OwnerNativeSession({store:new OwnerSessionStore(profile),host,expectedHome:home});
 await assert.rejects(owner.claim(a,true,['goal']),{code:'ACCOUNT_IDENTITY_UNCONFIRMED'});
 console.log('PASS list/read/goal get/set; isolated thread B unchanged; zero tokens; no turn/start; unauthenticated owner claim refused');
 }finally{r.close();}
 console.log('fixture directory: '+root);
})().catch(e=>{console.error(e.code||e.name,e.message);process.exitCode=1;});
