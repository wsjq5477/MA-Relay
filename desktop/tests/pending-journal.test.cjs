const test = require("node:test"), assert = require("node:assert/strict");
const { recoverJournal } = require("../electron/pending-journal.cjs");
const row = (extra = {}) => ({ id: "original", op: "continue", state: "unknown", machineId: "wsl", params: { conversationId: "parent" }, ...extra });
const missing = () => { throw Object.assign(new Error("not found"), { code: "NOT_FOUND" }); };

test("journal reload after an interrupted observation settles only the original row", async () => {
 const original = row();
 const unrelated = row({ state: "confirmed", machineId: "windows" });
 const malformed = { id: original.id, machineId: original.machineId };
 const receipt = { requestId: original.id, machineId: original.machineId, taskId: "original-task" };
 const query = ["ipc", { op: "request", requestId: original.id, machineId: original.machineId }];
 const initial = JSON.stringify([unrelated, malformed, original]);
 let checkpoint = initial;
 const calls = [];
 const settlements = [];
 const reload = observe => recoverJournal(
  JSON.parse(checkpoint),
  async (...args) => {
   calls.push(args);
   return observe();
  },
  async (entry, state, result) => {
   settlements.push([entry, state, result]);
   checkpoint = JSON.stringify(JSON.parse(checkpoint).map(saved =>
    saved.state === entry.state && saved.id === entry.id && saved.machineId === entry.machineId
     ? { ...saved, state, result }
     : saved
   ));
   return true;
  },
 );

 const interrupted = await reload(() => {
  throw Object.assign(new Error("observation interrupted"), { code: "DESKTOP_TRANSPORT" });
 });
 assert.equal(interrupted.resolved, 0);
 assert.equal(interrupted.remaining, 1);
 assert.deepEqual(interrupted.items.map(({ id, code }) => [id, code]), [["original", "DESKTOP_TRANSPORT"]]);
 assert.equal(checkpoint, initial);
 assert.deepEqual(settlements, []);

 assert.deepEqual(await reload(() => receipt), { resolved: 1, remaining: 0, items: [] });
 assert.deepEqual(calls, [query, query]);
 assert.deepEqual(settlements, [[original, "confirmed", receipt]]);
 assert.deepEqual(JSON.parse(checkpoint), [unrelated, malformed, { ...original, state: "confirmed", result: receipt }]);
});

test("repeating journal read-back preserves another pending checkpoint", async () => {
 const original = row();
 const other = row({ id: "other", state: "pending", params: { conversationId: "other-parent" } });
 const receipt = { requestId: "original", machineId: "wsl", taskId: "original-task" };
 let checkpoint = JSON.stringify([original, other]);
 const calls = [];
 const settlements = [];
 const readBack = () => recoverJournal(
  JSON.parse(checkpoint),
  async (method, params) => {
   calls.push([method, params]);
   if (params.requestId === receipt.requestId && params.machineId === receipt.machineId) {
    return receipt;
   }
   return missing();
  },
  async (entry, state, result) => {
   settlements.push([entry, state, result]);
   const savedRows = JSON.parse(checkpoint);
   checkpoint = JSON.stringify(savedRows.map(saved =>
    saved.id === entry.id && saved.machineId === entry.machineId
     ? { ...saved, state, result }
     : saved
   ));
   return true;
  },
 );

 for (const resolved of [1, 0]) {
  const result = await readBack();
  assert.equal(result.resolved, resolved);
  assert.equal(result.remaining, 1);
  assert.deepEqual(result.items.map(({ id, code }) => [id, code]), [["other", "NOT_FOUND"]]);
  assert.deepEqual(JSON.parse(checkpoint), [{ ...original, state: "confirmed", result: receipt }, other]);
 }
 assert.deepEqual(settlements, [[original, "confirmed", receipt]]);
 assert.deepEqual(calls, [
  ["ipc", { op: "request", requestId: "original", machineId: "wsl" }],
  ["ipc", { op: "request", requestId: "other", machineId: "wsl" }],
  ["ipc", { op: "request", requestId: "other", machineId: "wsl" }],
 ]);
});

test("accepted original request is confirmed by its receipt without sending a prompt", async () => {
 const calls=[],updates=[];
 const r=await recoverJournal([row()],async(m,p)=>{calls.push(p);return {requestId:'original',taskId:'task',machineId:'wsl'};},async(...u)=>{updates.push(u);return true;});
 assert.equal(r.resolved,1);assert.deepEqual(calls.map(c=>c.op),['request']);assert.equal(updates[0][1],'confirmed');
});
test("request receipt from another identity or source cannot clear the warning", async () => {
 for(const receipt of [{requestId:'other',taskId:'task'},{requestId:'original',taskId:'task',machineId:'windows'},{}]){
  const r=await recoverJournal([row()],async()=>receipt,()=>{throw Error('unexpected settlement');});assert.equal(r.resolved,0);
 }
});
test("missing ordinary submission stays unknown", async () => {
 const r=await recoverJournal([row({op:'submit'})],missing,()=>{throw Error('unexpected settlement');},()=>true);assert.equal(r.resolved,0);
});
test("missing legacy WSL verification continuation is rejected only after checking its exact immutable parent", async () => {
 const calls=[],updates=[];
 const original=row();
 const r=await recoverJournal([original],async(m,p)=>{calls.push(p);if(p.op==='request')return missing();return {conversationId:'wsl::parent',turns:1,items:[{verification:true}]};},async(...u)=>{updates.push(u);return true;},()=>true);
 assert.equal(r.resolved,1);assert.deepEqual(calls.map(c=>c.op),['request','conversation']);assert(calls.every(c=>c.machineId==='wsl'));assert.equal(updates[0][1],'rejected');assert.equal(original.state,'unknown');
});
test("missing receipt with normal, different, or incomplete parent remains unknown", async () => {
 for(const parent of [{conversationId:'other',turns:1,items:[{verification:true}]},{conversationId:'parent',turns:1,items:[{verification:false}]},{conversationId:'parent',turns:2,items:[{verification:true}]},{conversationId:'parent',turns:1}]){
  const r=await recoverJournal([row()],async(m,p)=>p.op==='request'?missing():parent,()=>{throw Error('unexpected settlement');},()=>true);assert.equal(r.resolved,0);
 }
});
test("verification parent rejection cannot be assumed for Windows or unknown host contracts", async()=>{
 const calls=[];
 const r=await recoverJournal([row({machineId:'windows'})],async(m,p)=>{calls.push(p);return missing();},()=>{throw Error('unexpected settlement');});
 assert.equal(r.resolved,0);assert.deepEqual(calls.map(c=>c.op),['request']);
});
test("control receipts settle only confirmed or rejected original operation IDs", async()=>{
 for(const state of ['confirmed','rejected','unknown']){
  const calls=[],updates=[];
  const r=await recoverJournal([row({op:'cancel',params:{taskId:'task'}})],async(m,p)=>{calls.push(p);return {operationId:'original',state};},async(...u)=>{updates.push(u);return true;});
  assert.deepEqual(calls.map(c=>c.op),['operation']);assert.equal(r.resolved,state==='unknown'?0:1);
 }
});
test('uncertain session close recovers by querying the original control and never repeats close',async()=>{
 const calls=[];const original=row({op:'session.close',params:{taskId:'original-task',expectedRevision:1}});
 for(const state of ['unknown','confirmed']){
  const result=await recoverJournal([original],async(method,p)=>{calls.push(p);return {operationId:'original',state};},async()=>true);
  assert.equal(result.resolved,state==='confirmed'?1:0);
 }
 assert.ok(calls.every(p=>p.op==='operation'&&p.taskId==='original-task'&&p.operationId==='original'));
});
test("offline transport and missing machine provenance preserve all unknown records", async()=>{
 for(const item of [row(),row({machineId:undefined})]){
  const r=await recoverJournal([item],async()=>{throw Error('offline');},()=>{throw Error('unexpected settlement');});assert.equal(r.resolved,0);
 }
});
test("a concurrent ledger update is not counted as a successful settlement", async()=>{
 const r=await recoverJournal([row()],async()=>({taskId:'task',requestId:'original'}),async()=>false);assert.equal(r.resolved,0);
});
test('original durable unhealthy rejection settles the original request only; transport and absent receipts cannot',async()=>{
 for(const code of ['AGENT_UNHEALTHY','NOT_FOUND','DESKTOP_UNCONFIRMED','DESKTOP_TRANSPORT']){
  const calls=[],updates=[];
  const result=await recoverJournal([row({op:'submit',machineId:'ssh-original'})],async(m,p)=>{calls.push(p);throw Object.assign(Error('original lookup'),{code});},async(...args)=>{updates.push(args);return true;});
  assert.deepEqual(calls,[{op:'request',requestId:'original',machineId:'ssh-original'}]);
  assert.equal(result.resolved,code==='AGENT_UNHEALTHY'?1:0);
  if(updates.length)assert.equal(updates[0][1],'rejected');
 }
});

test('query results explain unresolved originals without leaking remote error messages or sending prompts',async()=>{
 const secret='synthetic-private-error-content';
 for(const code of ['NOT_FOUND','DESKTOP_TRANSPORT','REMOTE_ERROR','private-token-value']){
  const result=await recoverJournal([row({op:'submit'})],async()=>{throw Object.assign(Error(secret),{code});},()=>{throw Error('must remain unknown');});
  assert.equal(result.remaining,1);assert.equal(result.items[0].id,'original');assert(result.items[0].reason);assert(!JSON.stringify(result).includes(secret));assert(!JSON.stringify(result).includes('private-token-value'));
 }
});

test('only matching original undispatched evidence can settle a legacy runtime rejection without a native lookup',async()=>{
 for(const extra of [{},{requestId:'other'},{machineId:'other'},{state:'unknown'}]){
  const updates=[],calls=[];
  const result=await recoverJournal([row({op:'submit'})],async(m,p)=>{calls.push(p);return missing();},async(...args)=>{updates.push(args);return true;},()=>false,()=>({requestId:'original',machineId:'wsl',state:'rejected',...extra}));
  assert.equal(result.resolved,Object.keys(extra).length?0:1);assert.equal(updates.length,Object.keys(extra).length?0:1);assert.equal(calls.length,Object.keys(extra).length?1:0);
 }
});
