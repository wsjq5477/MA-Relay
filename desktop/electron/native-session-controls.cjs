'use strict';
// Scoped native control logic, invoked only after explicit local owner claim.
const {createHash}=require('node:crypto');
const fail=(code,message)=>Object.assign(new Error(message),{code});
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
class NativeSessionControls{
 constructor({host,owner,authorize,receipts,save}){if(typeof owner!=='string'||!owner||typeof authorize!=='function'||!Array.isArray(receipts)||typeof save!=='function')throw fail('OWNER_POLICY_REQUIRED','Explicit isolated owner, policy and operation ledger required');Object.assign(this,{host,owner,authorize,receipts,save});this.queue=Promise.resolve();}
 call(input){const next=this.queue.then(()=>this.run(input));this.queue=next.catch(()=>{});return next;}
 async run(p){
  if(!p||!uuid(p.threadId)||typeof p.operationId!=='string'||!p.operationId||p.operationId.length>128||!['goal','steer','interrupt'].includes(p.kind))throw fail('INVALID_INPUT','Exact thread and operation IDs required');
  if(p.kind!=='goal'&&!uuid(p.expectedTurnId))throw fail('INVALID_INPUT','Expected active turn ID required');
  if(p.kind==='steer'&&(typeof p.message!=='string'||!p.message.trim()||p.message.length>4000))throw fail('INVALID_INPUT','Steer message required');
  if(p.kind==='goal'&&(typeof p.objective!=='string'||!p.objective.trim()||p.objective.length>4000))throw fail('INVALID_INPUT','Goal objective required');
  const target=await this.host.read(p.threadId);
  if(!await this.authorize({owner:this.owner,threadId:p.threadId,kind:p.kind,expectedTurnId:p.expectedTurnId,target}))throw fail('THREAD_NOT_AUTHORIZED','Thread not explicitly granted');
  const fingerprint=createHash('sha256').update(JSON.stringify([this.owner,p.threadId,p.kind,p.expectedTurnId??null,p.message??null,p.objective??null])).digest('hex');
  const prior=this.receipts.find(r=>r.operationId===p.operationId);
  if(prior){if(prior.owner!==this.owner||prior.fingerprint!==fingerprint)throw fail('OPERATION_CONFLICT','Original operation changed');return structuredClone(prior);}
  if(this.receipts.some(r=>r.threadId===p.threadId&&['unknown','attempted'].includes(r.state)))throw fail('REQUEST_CLAIMED','Unconfirmed native operation; reconcile original ID');
  if(p.kind!=='goal'){
   const page=await this.host.rpc.request('thread/turns/list',{threadId:p.threadId,limit:1,sortDirection:'desc',itemsView:'summary'});
   const turn=page?.data?.[0];if(turn?.id!==p.expectedTurnId||turn.status!=='inProgress')throw fail('TURN_PRECONDITION','Active turn does not match expected turn ID');
  }
  if(!await this.authorize({owner:this.owner,threadId:p.threadId,kind:p.kind,expectedTurnId:p.expectedTurnId,target}))throw fail('THREAD_NOT_AUTHORIZED','Owner authorization changed');
  const receipt={operationId:p.operationId,threadId:p.threadId,owner:this.owner,kind:p.kind,fingerprint,...(p.kind!=='goal'?{expectedTurnId:p.expectedTurnId}:{}),state:'unknown'};this.receipts.push(receipt);this.save(this.receipts);
  try{
   if(p.kind==='goal'){await this.host.setPausedGoal(p.threadId,p.objective);receipt.state='confirmed';}
   else if(p.kind==='steer'){const result=await this.host.rpc.request('turn/steer',{threadId:p.threadId,expectedTurnId:p.expectedTurnId,input:[{type:'text',text:p.message,text_elements:[]}]});if(result?.turnId===p.expectedTurnId)receipt.state='confirmed';}
   else{await this.host.rpc.request('turn/interrupt',{threadId:p.threadId,turnId:p.expectedTurnId});receipt.state='attempted';} // ack only; need native turn terminal event before confirmation
  }catch(error){receipt.errorCode=error.code||'NATIVE_UNKNOWN';}
  this.save(this.receipts);return structuredClone(receipt);
 }
}
module.exports={NativeSessionControls};
