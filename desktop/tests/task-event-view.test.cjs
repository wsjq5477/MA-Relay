const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process');
const {taskEventView}=require('../electron/task-event-view.cjs');
const {CollaborationBroker}=require('../electron/collaboration-broker.cjs');
const {fixture}=require('./interconnect-fixture.cjs');
const row=(seq,event)=>({seq,timestamp:'2026-11-03T00:00:00.000Z',event});

test('event pages retain original sequence while excluding bindings, credentials and arbitrary tool payloads',()=>{
  const task={taskId:'original-task',lastSeq:6,events:[
    row(1,{kind:'accepted'}),
    row(2,{kind:'native',native:{sessionId:'private-binding',snapshot:{passwordFile:'private-config'}}}),
    row(3,{kind:'output',text:'Public answer',token:'private-token-field'}),
    row(4,{kind:'tool',arguments:{credential:'private-tool-field'},name:'private-tool-name'}),
    row(5,{kind:'completed',result:{message:'Done',internalConfig:'private-result-field'}}),
    row(6,{kind:'progress',text:'command_execution · read private-tool-argument'}),
  ]};
  const original=JSON.stringify(task),first=taskEventView(task,{afterSeq:0,limit:3});
  assert.deepEqual(first.items.map(item=>item.seq),[1,2,3]);assert.equal(first.cursor,3);assert.equal(first.hasMore,true);
  assert.equal(first.items[1].event.kind,'binding-observed');
  assert.equal(JSON.stringify(first).includes('private-'),false);
  assert.deepEqual(taskEventView(task,{afterSeq:0,limit:3}),first);
  const last=taskEventView(task,{afterSeq:first.cursor,limit:3});
  assert.equal(last.cursor,6);assert.equal(last.hasMore,false);assert.equal(JSON.stringify(last).includes('private-'),false);
  assert.deepEqual(last.items.at(-1).event,{kind:'progress',detailsOmitted:true});
  assert.equal(JSON.stringify(task),original);
});

test('missing retained history is reported as a cursor gap without fabricated events',()=>{
  const task={taskId:'retained-task',lastSeq:11,detailsTruncated:true,events:[row(4,{kind:'progress',text:'Retained'}),row(8,{kind:'completed',result:{message:'Done'}})]};
  const stopped=taskEventView(task,{afterSeq:0,limit:1});
  assert.deepEqual(stopped.items.map(item=>item.seq),[4]);
  assert.equal(stopped.cursor,4);
  assert.equal(stopped.hasMore,true);
  assert.deepEqual(stopped.missingSeqRanges,[{fromSeq:1,toSeq:3}]);
  assert.equal(stopped.missingSeqRangesTruncated,false);

  const view=taskEventView(task,{afterSeq:0,limit:2});assert.deepEqual(view.items.map(item=>item.seq),[4,8]);
  assert.equal(view.cursorGap,true);assert.equal(view.detailsTruncated,true);assert.equal(view.cursor,8);
  assert.equal(view.hasMore,false);
  assert.equal(view.highestObservedSeq,11);
  assert.deepEqual(view.missingSeqRanges,[{fromSeq:1,toSeq:3},{fromSeq:5,toSeq:7},{fromSeq:9,toSeq:11}]);
  assert.equal(view.missingSeqRangesTruncated,false);
  assert.deepEqual(taskEventView({taskId:'unsupported'},{afterSeq:4}),{
    schema:1,supported:false,source:'original-task-events',reason:'backend-events-unavailable',
    taskId:'unsupported',afterSeq:4,cursor:4,items:[],hasMore:false,
  });
  assert.throws(()=>taskEventView(task,{afterSeq:12}),{code:'TASK_EVENT_CURSOR'});
});

test('UTF8 output is bounded and pagination limits event bytes independently of native execution',()=>{
  const output={kind:'output',text:'中文🌏'.repeat(10000)};
  const task={taskId:'large-task',lastSeq:8,events:[1,2,3,6].map(seq=>row(seq,output))};
  const view=taskEventView(task,{afterSeq:0,limit:100});
  assert.deepEqual(view.items.map(item=>item.seq),[1,2,3]);
  assert.equal(view.cursor,3);assert.equal(view.hasMore,true);assert.equal(view.detailsTruncated,true);
  assert.equal(view.cursorGap,false);
  assert.equal(Object.hasOwn(view,'missingSeqRanges'),false);
  assert.equal(Object.hasOwn(view,'missingSeqRangesTruncated'),false);
  for(const item of view.items){assert.ok(Buffer.byteLength(item.event.text)<=32768);assert.equal(item.event.text.includes('\ufffd'),false);}
  assert.ok(Buffer.byteLength(JSON.stringify(view.items))<132000);
  const next=taskEventView(task,{afterSeq:view.cursor,limit:100});
  assert.equal(next.cursor,6);
  assert.equal(next.hasMore,false);
  assert.deepEqual(next.missingSeqRanges,[{fromSeq:4,toSeq:5},{fromSeq:7,toSeq:8}]);
});

test('event gap evidence is capped independently of the event page',()=>{
  const task={taskId:'sparse-task',lastSeq:67,events:Array.from({length:33},(_,i)=>row(2*i+2,{kind:'progress'}))};
  const expected=Array.from({length:32},(_,i)=>({fromSeq:2*i+1,toSeq:2*i+1}));
  const exact=taskEventView(task,{afterSeq:0,limit:32});
  assert.deepEqual(exact.missingSeqRanges,expected);
  assert.equal(exact.missingSeqRangesTruncated,false);
  const capped=taskEventView(task,{afterSeq:0});
  assert.deepEqual(capped.missingSeqRanges,expected);
  assert.equal(capped.missingSeqRangesTruncated,true);
  assert.equal(capped.cursorGap,true);
  assert.equal(capped.items.length,33);
  assert.equal(capped.cursor,66);
  assert.equal(capped.hasMore,false);
});

test('event gap evidence preserves inclusive endpoints at the safe integer boundary',()=>{
  const max=Number.MAX_SAFE_INTEGER;
  const task={taskId:'safe-seq-task',lastSeq:max,events:[row(max-2,{kind:'accepted'}),row(max,{kind:'progress'})]};
  const view=taskEventView(task,{afterSeq:max-4});
  assert.deepEqual(view.missingSeqRanges,[{fromSeq:max-3,toSeq:max-3},{fromSeq:max-1,toSeq:max-1}]);
  assert.equal(view.cursor,max);
  const exhausted=taskEventView(task,{afterSeq:max});
  assert.equal(exhausted.cursor,max);
  assert.equal(exhausted.cursorGap,false);
  assert.equal(Object.hasOwn(exhausted,'missingSeqRanges'),false);
  const tail=taskEventView({...task,events:task.events.slice(0,1)},{afterSeq:max-1});
  assert.deepEqual(tail.items,[]);
  assert.equal(tail.cursor,max-1);
  assert.equal(tail.hasMore,false);
  assert.deepEqual(tail.missingSeqRanges,[{fromSeq:max,toSeq:max}]);
  assert.throws(()=>taskEventView(task,{afterSeq:max+1}),{code:'TASK_EVENT_CURSOR'});
  assert.throws(()=>taskEventView({...task,lastSeq:max+1},{afterSeq:max}),{code:'TASK_EVENT_STATE'});
});

test('invalid cursors and corrupt source sequences fail without replacing the original task',()=>{
  const task={taskId:'original',lastSeq:1,events:[row(1,{kind:'accepted'})]};
  for(const args of [{},{afterSeq:-1},{afterSeq:1.5},{afterSeq:0,limit:0},{afterSeq:0,limit:101},{limit:1}])assert.throws(()=>taskEventView(task,args),{code:'TASK_EVENT_CURSOR'});
  for(const bad of [{...task,lastSeq:0},{...task,lastSeq:1.5},{...task,events:[row(1,{kind:'accepted'}),row(1,{kind:'started'})]}])assert.throws(()=>taskEventView(bad,{afterSeq:0}),{code:'TASK_EVENT_STATE'});
  assert.equal(task.events.length,1);assert.equal(task.taskId,'original');
});

test('authorized task_result reads live events and replays a cursor without another execution',async t=>{
  const f=await fixture(t),task=await f.tool('delegate',{nodeId:f.child.nodeId,requestId:'original',message:'Compile'});
  const original=f.state.tasks[0];original.lastSeq=2;original.events=[row(1,{kind:'accepted'}),row(2,{kind:'output',text:'Still running'})];
  const first=await f.tool('task_result',{taskId:task.taskId,afterSeq:0,limit:1,waitMs:45000});
  assert.equal(first.status,'running');assert.equal(first.outcome.terminal,false);assert.equal(first.outcome.businessAcceptance,'not-evaluated');assert.equal(first.events.cursor,1);
  assert.deepEqual((await f.tool('task_result',{taskId:task.taskId,afterSeq:0,limit:1})).events,first.events);
  const next=await f.tool('task_result',{taskId:task.taskId,afterSeq:1});
  assert.equal(next.events.items[0].event.text,'Still running');assert.equal(next.invocation.taskId,task.taskId);
  f.finish(task);const done=await f.tool('task_result',{taskId:task.taskId,afterSeq:2});
  assert.equal(done.outcome.terminal,true);assert.equal(done.outcome.status,'succeeded');assert.equal(f.state.executions,1);
});

test('real stdio gates event, original-request and reply receipt queries against the live backend',async()=>{
  if(/^c:[\\/]/i.test(os.tmpdir()))throw Error('Non-C temporary directory required.');
  for(const scenario of [
    {support:[],args:{taskId:'original',afterSeq:0},code:'MCP_TASK_EVENTS_BACKEND_UPGRADE_REQUIRED'},
    {support:['task.events-v1'],args:{delegationId:'original',afterSeq:0},code:'MCP_ORIGINAL_REQUEST_BACKEND_UPGRADE_REQUIRED'},
    {support:['task.original-request-v1'],args:{delegationId:'original',afterSeq:0},code:'MCP_TASK_EVENTS_BACKEND_UPGRADE_REQUIRED'},
    {tool:'reply_task',support:[],args:{taskId:'original',operationId:'answer',queryOnly:true},code:'MCP_REPLY_QUERY_BACKEND_UPGRADE_REQUIRED'},
    {tool:'reply_task',support:['reply.query-v1'],args:{taskId:'original',operationId:'answer',queryOnly:'true'},code:'INVALID_INPUT'},
    {tool:'reply_task',support:['reply.query-v1'],args:{taskId:'original',operationId:'answer',queryOnly:true,action:'permission'},code:'INVALID_INPUT'},
    {tool:'reply_task',support:['reply.query-v1'],args:{taskId:'original',operationId:'answer',queryOnly:true}},
  ]){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'bridge-event-gate-'));let reads=0;
  const broker=new CollaborationBroker(directory,(_scope,name,args)=>{if(name==='list_agents')return {supportedOperations:scenario.support};reads++;return {name,args};});
  let child;
  try{
    const config=await broker.configure('event-reader',{nodeId:'caller',parentRequestId:'original'});
    child=spawn(config.command,config.args,{windowsHide:true,env:{...process.env,...config.env},stdio:['pipe','pipe','pipe']});
    let output='';child.stdout.on('data',data=>{output+=data;});const ended=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
    child.stdin.end(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:scenario.tool||'task_result',arguments:scenario.args}})+'\n');
    assert.equal(await ended,0);
    const result=JSON.parse(JSON.parse(output.trim()).result.content[0].text);
    if(scenario.code){assert.equal(result.error.code,scenario.code);assert.equal(reads,0);}
    else {assert.deepEqual(result,{name:scenario.tool,args:scenario.args});assert.equal(reads,1);}
  }finally{child?.kill();broker.close();fs.rmSync(directory,{recursive:true,force:true});}
  }
});
