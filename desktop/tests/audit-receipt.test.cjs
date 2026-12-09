const assert=require("node:assert/strict"),{test}=require("node:test"),path=require("node:path");
process.env.TSX_TSCONFIG_PATH=path.resolve(__dirname,"../tsconfig.json");
const {require:requireTsx}=require("tsx/cjs/api");
const {formatExecutionAuditReceipt}=requireTsx("../src/audit-receipt.ts",__filename);
const base={machineId:"OMIT_MACHINE",taskId:"original-task",requestId:"req-101",status:"succeeded",createdAt:"2031-01-03T09:30:00+08:00"};
const ready={id:base.taskId,machineId:base.machineId,status:"ready"};
test("receipt contains only explicit display fields and normalizes the original timestamp",()=>{
 const text=formatExecutionAuditReceipt({...base,message:"OMIT_PROMPT",result:{message:"OMIT_OUTPUT"},workspace:"C:/OMIT_DIRECTORY",native:{sessionId:"OMIT_SESSION"}},{...ready,message:"OMIT_READER"},undefined);
 assert.equal(text.split("\n").length,5);
 assert.match(text,/原请求 ID：req-101/);assert.match(text,/2031-01-03T01:30:00\.000Z/);
 assert.match(text,/已从来源读取/);assert.doesNotMatch(text,/OMIT_/);
});
test("no source or stale data is never a current read and mismatched same IDs are unverified",()=>{
 assert.match(formatExecutionAuditReceipt({...base,machineId:undefined},ready,undefined),/保留记录[\s\S]*来源机器未记录/);
 for(const state of [{...ready,machineId:"other-machine"},{...ready,id:"other-task"},{...ready,machineId:undefined}])
  assert.match(formatExecutionAuditReceipt(base,state,undefined),/详情新鲜度：未确认/);
 for(const status of ["loading","error","missing"])
  assert.match(formatExecutionAuditReceipt(base,{...ready,status},undefined),/保留记录/);
 for(const workbench of ["restoring","interrupted"])
  assert.match(formatExecutionAuditReceipt(base,ready,workbench),/保留记录/);
});
test("opaque IDs and invalid timestamps do not leak payloads into a receipt",()=>{
 for(const requestId of ["https://example.invalid/secret","C:\\data\\secret","req-123\nsecret","sk-token-fake-private","req-365 ","other-user-chosen-tag",{toString(){throw Error("unexpected coercion");}}]){
  const text=formatExecutionAuditReceipt({...base,requestId,status:"__proto__",createdAt:"2031-02-30T09:30:00Z"},ready,undefined);
  assert.match(text,/原请求 ID：(格式不适合分享（已省略）|未记录)/);assert.match(text,/任务状态：未记录/);assert.match(text,/时间（UTC）：未记录/);assert.doesNotMatch(text,/secret|__proto__|other-user/);
 }
 const id="713c9481-451f-4afe-a69b-236fa3f493fb";
 assert.match(formatExecutionAuditReceipt({...base,requestId:id},ready,undefined),new RegExp(id));
});
