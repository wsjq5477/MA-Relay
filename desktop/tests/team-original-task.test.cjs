const assert=require("node:assert/strict"),{test}=require("node:test"),path=require("node:path");
process.env.TSX_TSCONFIG_PATH=path.resolve(__dirname,"../tsconfig.json");
const {require:tsx}=require("tsx/cjs/api");
const {findTeamOriginalTask}=tsx("../src/team-original-task.ts",__filename);
const {formatExecutionAuditReceipt}=tsx("../src/audit-receipt.ts",__filename);
const a={taskId:"same-task-id",requestId:"team-8cb84e8f-0142-4a12-87c1-d1c215d7d759",nodeId:"bound-node"};
const node={nodeId:a.nodeId,machineId:"source-only"};
const machine={machineId:node.machineId};
const original={...a,machineId:node.machineId};
const other={...original,requestId:"req-801",machineId:"other"};
test("selects the sole original Team task by request, node and machine despite a same-ID task",()=>{
 assert.equal(findTeamOriginalTask(a,[other,original],[node],[machine]),original);
 assert.equal(findTeamOriginalTask(a,[original,other],[node],[machine]),original);
});
test("no original shortcut for ambiguous or missing source evidence",()=>{
 assert.equal(findTeamOriginalTask(a,[original,{...original}],[node],[machine]),undefined);
 assert.equal(findTeamOriginalTask(a,[original,{...original,machineId:"other"}],[node],[machine]),undefined);
 assert.equal(findTeamOriginalTask(a,[original,{...other,machineId:node.machineId}],[node],[machine]),undefined);
 assert.equal(findTeamOriginalTask(a,[original,{...other,machineId:undefined}],[node],[machine]),undefined);
 assert.equal(findTeamOriginalTask(a,[original],[node,{...node,machineId:"elsewhere"}],[machine]),undefined);
 assert.equal(findTeamOriginalTask(a,[original],[node],[machine,{...machine}]),undefined);
 assert.equal(findTeamOriginalTask({...a,continuationError:"TEAM_SESSION_CHANGED"},[original],[node],[machine]),undefined);
 assert.equal(findTeamOriginalTask(a,[{...original,nodeId:undefined}],[node],[machine]),undefined);
 assert.equal(findTeamOriginalTask(a,[{...original,machineId:undefined}],[node],[machine]),undefined);
 assert.equal(findTeamOriginalTask(a,[original],[{...node,supersededBy:"different"}],[machine]),undefined);
});
test("copies native Team request ID shape but not arbitrary suffixes",()=>{
 const text=formatExecutionAuditReceipt({...original,status:"succeeded"},undefined,undefined);
 assert.match(text,new RegExp(a.requestId));
 assert.doesNotMatch(formatExecutionAuditReceipt({...original,requestId:"team-not-a-request"},undefined,undefined),/team-not-a-request/);
});

test("keeps a completed original receipt scoped to its run when readback is replayed",()=>{
 const otherRunAnchor={...a,requestId:"team-8cb84e8f-0142-4a12-87c1-d1c215d7d760"};
 const pending=Object.freeze({...original,status:"pending"});
 const submissions=Object.freeze([pending]);
 const read=(anchor,tasks)=>{
  const task=findTeamOriginalTask(anchor,tasks,[node],[machine]);
  return {
   task,
   receipt:task && formatExecutionAuditReceipt(task,undefined,undefined),
  };
 };

 assert.equal(findTeamOriginalTask(a,submissions,[node],[machine]),pending);
 const completed=Object.freeze({...pending,status:"succeeded"});
 const readback=Object.freeze([completed]);
 const originalRead=read(a,readback);
 assert.equal(originalRead.task,completed);
 assert.match(originalRead.receipt,new RegExp(a.requestId));
 assert.deepEqual(read(otherRunAnchor,readback),{task:undefined,receipt:undefined});
 assert.deepEqual(read(a,readback),originalRead);
 assert.deepEqual(submissions,[pending]);
 assert.deepEqual(readback,[completed]);
});
