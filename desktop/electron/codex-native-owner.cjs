'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {ensurePrivateDirectory}=require('./private-directory.cjs'),{atomicWrite}=require('./graph-layout.cjs');
const {NativeSessionControls}=require('./native-session-controls.cjs');
const fail=(code,message)=>Object.assign(new Error(message),{code});
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const canon=p=>{if(typeof p!=='string'||!path.isAbsolute(p))throw fail('OWNER_INPUT','Absolute path required');let v=fs.realpathSync(p);if(!fs.statSync(v).isDirectory())throw fail('OWNER_INPUT','Directory required');return process.platform==='win32'?v.toLowerCase():v;};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
class OwnerSessionStore{
 constructor(profile,{protect=ensurePrivateDirectory}={}){
  const parent=canon(profile),folder=path.join(parent,'native-session-owner-v1');
  protect(folder);if(fs.lstatSync(folder).isSymbolicLink())throw fail('OWNER_STORE','Symlink owner store refused');
  this.directory=folder;this.file=path.join(folder,'claims.json');this.lock=path.join(folder,'owner.lock');
 }
 async locked(callback){
  let fd;try{fd=fs.openSync(this.lock,'wx',0o600);}catch(e){if(e.code==='EEXIST')throw fail('OWNER_LOCKED','Another owner operation or stale lock; inspect original receipts, never delete blindly');throw e;}
  try{
   fs.writeFileSync(fd,JSON.stringify({pid:process.pid,createdAt:new Date().toISOString()}));fs.fsyncSync(fd);
   const state=fs.existsSync(this.file)?JSON.parse(fs.readFileSync(this.file,'utf8')):{version:1,claims:[],receipts:[],audit:[]};
   if(state.version!==1||!['claims','receipts','audit'].every(k=>Array.isArray(state[k])))throw fail('OWNER_STORE','Invalid owner claims ledger');
   const save=()=>{if(state.claims.length>4096||state.receipts.length>4096||state.audit.length>8192)throw fail('OWNER_LEDGER_LIMIT','Owner ledger full; preserve records and review');atomicWrite(this.file,state);};
   return await callback(state,save);
  }finally{fs.closeSync(fd);fs.unlinkSync(this.lock);}
 }
}
async function identity(host,expectedHome){
 const init=host.rpc.initialization;
 if(!init||typeof init.userAgent!=='string'||!init.platformOs||canon(init.codexHome)!==canon(expectedHome))throw fail('DAEMON_IDENTITY_UNCONFIRMED','Connected server is not the explicitly selected native home');
 const response=await host.rpc.request('account/read',{refreshToken:false});
 // API keys or unknown account IDs cannot prove a stable owner identity.
 if(response?.account?.type!=='chatgpt'||typeof response.userId!=='string'||!response.userId)throw fail('ACCOUNT_IDENTITY_UNCONFIRMED','Native ChatGPT account ID not available; owner writes remain disabled');
 return hash([canon(expectedHome),init.platformOs,response.userId,response.account.workspaceName??null]);
}
async function loaded(host,threadId){
 let cursor=null;for(let i=0;i<10;i++){
  const page=await host.rpc.request('thread/loaded/list',{limit:100,cursor});
  if(!Array.isArray(page?.data))throw fail('NATIVE_SCHEMA','Invalid native loaded thread page');
  if(page.data.includes(threadId))return true;cursor=page.nextCursor;if(!cursor)return false;
 }throw fail('NATIVE_UNKNOWN','Loaded thread membership not confirmed');
}
class OwnerNativeSession{
 constructor({store,host,expectedHome}){Object.assign(this,{store,host,expectedHome});}
 async binding(threadId){
  if(!uuid(threadId))throw fail('INVALID_THREAD','Native thread UUID required');
  const account=await identity(this.host,this.expectedHome),thread=await this.host.read(threadId);
  if(!await loaded(this.host,threadId)||typeof thread.modelProvider!=='string'||!thread.modelProvider)throw fail('NATIVE_BINDING_UNCONFIRMED','Existing loaded native thread/provider required');
  return {account,threadId,sessionId:thread.sessionId??null,workspace:canon(thread.cwd),provider:thread.modelProvider};
 }
 async claim(threadId,confirm,operations){
  if(confirm!==true)throw fail('OWNER_CONFIRM_REQUIRED','Explicit owner confirmation required');
  if(!Array.isArray(operations)||!operations.length||operations.some(x=>!['goal','steer','interrupt'].includes(x))||new Set(operations).size!==operations.length)throw fail('OWNER_SCOPE_REQUIRED','Specify allowed native operations explicitly');
  operations=[...operations].sort();
  return this.store.locked(async(state,save)=>{
   const binding=await this.binding(threadId),key=hash(binding);
   const old=state.claims.find(c=>c.key===key);
   if(old?.enabled){if(JSON.stringify(old.operations)!==JSON.stringify(operations))throw fail('CLAIM_CONFLICT','Cannot expand or alter an existing claim');return {key,threadId,enabled:true,operations};}
   if(state.claims.some(c=>c.threadId===threadId&&c.enabled))throw fail('CLAIM_CONFLICT','Another active identity owns this thread claim');
   if(old)throw fail('CLAIM_REVOKED','Revoked grant cannot be silently restored');
   const claim={...binding,key,enabled:true,operations,createdAt:new Date().toISOString()};state.claims.push(claim);state.audit.push({type:'claim',key,at:claim.createdAt});save();
   return {key,threadId,enabled:true,operations};
  });
 }
 async revoke(threadId,confirm){
  if(confirm!==true||!uuid(threadId))throw fail('OWNER_CONFIRM_REQUIRED','Exact owner confirmation required');
  return this.store.locked(async(state,save)=>{const matches=state.claims.filter(c=>c.threadId===threadId&&c.enabled);if(matches.length!==1)throw fail('CLAIM_NOT_FOUND','No unique enabled local claim');matches[0].enabled=false;state.audit.push({type:'revoke',key:matches[0].key,at:new Date().toISOString()});save();return {threadId,enabled:false};});
 }
 async receipt(threadId,operationId){return this.store.locked(async(state)=>{const r=state.receipts.find(r=>r.operationId===operationId&&r.threadId===threadId);if(!r)throw fail('RECEIPT_NOT_FOUND','No original receipt; do not infer operation safety');return structuredClone(r);});}
 // Reconciliation never sends a native mutation or asserts causality.
 async reconcile(threadId,operationId){
  return this.store.locked(async(state,save)=>{
   const binding=await this.binding(threadId),key=hash(binding);
   const claim=state.claims.find(c=>c.enabled&&c.key===key);
   const receipt=state.receipts.find(r=>r.operationId===operationId&&r.threadId===threadId&&r.owner===key);
   if(!claim||!receipt||!claim.operations?.includes(receipt.kind))throw fail('THREAD_NOT_AUTHORIZED','Original active owner grant and receipt required');
   if(receipt.kind!=='interrupt'||!['unknown','attempted'].includes(receipt.state)||!uuid(receipt.expectedTurnId))return structuredClone(receipt);
   let turn,cursor=null;const seen=new Set();
   for(let i=0;i<10;i++){
    const page=await this.host.rpc.request('thread/turns/list',{threadId,limit:50,cursor,sortDirection:'desc',itemsView:'notLoaded'});
    if(!Array.isArray(page?.data))throw fail('NATIVE_SCHEMA','Invalid native turns page');
    turn=page.data.find(t=>t.id===receipt.expectedTurnId);
    if(turn||!page.nextCursor)break;
    if(typeof page.nextCursor!=='string'||seen.has(page.nextCursor))throw fail('NATIVE_SCHEMA','Invalid native turn cursor');
    cursor=page.nextCursor;seen.add(cursor);
   }
   // Missing/active/unknown status cannot resolve the receipt. A terminal turn
   // proves it ended, not that the original interrupt caused the end.
   if(!['completed','failed','interrupted'].includes(turn?.status))return structuredClone(receipt);
   if(hash(await this.binding(threadId))!==key)throw fail('THREAD_NOT_AUTHORIZED','Native identity changed during reconciliation');
   receipt.state='resolved';receipt.terminalEvidence={turnId:turn.id,status:turn.status,observedAt:new Date().toISOString(),interruptCausality:'unproven'};
   state.audit.push({type:'reconcile',key,operationId,at:receipt.terminalEvidence.observedAt});save();
   return structuredClone(receipt);
  });
 }
 async control(p,confirm){
  if(confirm!==true)throw fail('OWNER_CONFIRM_REQUIRED','Explicit owner confirmation required for native control');
  return this.store.locked(async(state,save)=>{
   const binding=await this.binding(p.threadId),key=hash(binding),claim=state.claims.find(c=>c.enabled&&c.key===key);
   if(!claim||!claim.operations?.includes(p.kind))throw fail('THREAD_WRITE_DISABLED','Owner has not explicitly claimed this exact loaded thread identity');
   const authorize=async({threadId,kind})=>{
    if(threadId!==claim.threadId||!claim.enabled||!claim.operations?.includes(kind)||hash(await this.binding(threadId))!==key)return false;
    if(kind==='goal'){const t=await this.host.read(threadId);return t.status?.type==='idle';}
    return true;
   };
   this.host.authorizeGoalMutation=t=>authorize({threadId:t.threadId,kind:'goal'});
   const control=new NativeSessionControls({host:this.host,owner:key,authorize,receipts:state.receipts,save:()=>save()});
   try{return await control.call(p);}finally{this.host.authorizeGoalMutation=null;}
  });
 }
}
module.exports={OwnerSessionStore,OwnerNativeSession};
