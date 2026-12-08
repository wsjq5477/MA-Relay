const { test } = require("node:test");
const assert = require("node:assert/strict");
const { taskEvents, projectTaskEvents, answerFromProjectedEvents, streamingAnswer } = require("../src/api.ts");
const { shareUnchanged } = require("../src/poll-state.ts");
const stamp = "2026-12-09T01:02:03Z";
function row(seq, kind, text, options = {}) {
  return Object.freeze({seq,timestamp:stamp,event:Object.freeze({kind,text,...options})});
}
test("one task projection preserves native answer semantics and raw event objects",()=>{
  const raw=Object.freeze([
    row(1,"native","private trace"),
    row(2,"output","ab"),row(3,"output","abc"),
    row(4,"progress","tool"),
    row(5,"output","a long draft"),row(6,"output","short",{mode:"replace",revision:2}),
    row(7,"reconciled","receipt"),row(8,"completed","ok"),
  ]);
  const options={message:"Synthetic task",events:raw};
  const claude=projectTaskEvents(raw,"claude",false);
  const open=projectTaskEvents(raw,"opencode",false);
  assert.deepEqual(claude.map(r=>r.event.text),["ababc","tool","short","本轮执行完成。"]);
  assert.deepEqual(open.map(r=>r.event.text),["abc","tool","short","本轮执行完成。"]);
  assert.deepEqual(taskEvents(options,"claude"),claude);
  assert.equal(answerFromProjectedEvents(open),"abc\n\nshort");
  assert.equal(streamingAnswer(options,"opencode"),"abc\n\nshort");
  assert.equal(raw[4].event.text,"a long draft");
  assert.equal(open[2].event.revision,2);
  assert.notEqual(open[0].event,raw[1].event);
  assert.equal(answerFromProjectedEvents(projectTaskEvents([
    row(1,"output","discard"),row(2,"output","",{mode:"replace",revision:3}),
  ],"claude",false)),"");
});
test("verification hides raw output without changing recorded completion",()=>{
  const raw=Object.freeze([row(1,"output","opaque marker"),row(2,"completed","raw")]);
  const projected=projectTaskEvents(raw,"codex",true);
  assert.deepEqual(projected.map(r=>r.event.text),["模型真实回复验证通过。"]);
  assert.equal(answerFromProjectedEvents(projected),"");
});
test("metadata-only polls preserve event identity, an equal-length correction does not",()=>{
  const previous={summary:"old",events:[row(1,"output","old",{mode:"replace",revision:1})]};
  const summary=shareUnchanged(previous,{summary:"new",events:JSON.parse(JSON.stringify(previous.events))});
  assert.equal(summary.events,previous.events);
  const corrected=shareUnchanged(summary,{summary:"new",events:[row(1,"output","new",{mode:"replace",revision:2})]});
  assert.notEqual(corrected.events,summary.events);
  assert.equal(answerFromProjectedEvents(projectTaskEvents(corrected.events,"codex",false)),"new");
});
