const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {createInterface}=require('node:readline');
const path=require('node:path');
const {fixture}=require('./interconnect-fixture.cjs');
const {CallerService}=require('../electron/caller-service.cjs');
const {MachineHost}=require('../electron/machine-host.cjs');
const {CollaborationBroker}=require('../electron/collaboration-broker.cjs');
const {createCoordinatorService}=require('../electron/coordinator-service.cjs');
const {startCoordinator}=require('../electron/coordinator.cjs');
const {CoordinatorClient}=require('../electron/coordinator-client.cjs');

async function setup(t,targetNode='child'){
  const f=await fixture(t),target=await f.register(f[targetNode]);
  const identity=await f.admin('register',{kind:'mcp',externalKey:'external-super-agent',name:'Super-agent',purpose:'Explicit remote delegation'});
  let controller=new CallerService({directory:f.directory,agents:f.registry,network:f.network}),operation=0;
  f.keep({close(){controller.close();}});
  await controller.ready;
  const admin=(name,args={})=>controller.call('callers.'+name,{operationId:'caller-op-'+ ++operation,...args});
  const caller=await admin('create',{agentId:identity.agentId,allowedAgentIds:[target.agentId],operations:['delegate','result','pending','reply','cancel']});
  const opened=await admin('openContext',{principalId:caller.principalId});
  const scopeOf=context=>({principalId:context.principalId,callerContextId:context.contextId,credentialId:context.credentialId});
  const tool=(name,args={},context=opened)=>controller.tool(scopeOf(context),name,args);
  const descriptor=context=>JSON.parse(fs.readFileSync(context.configuration.args.at(-1),'utf8'));
  const http=async(desc,name,args={},extra={})=>{
    const reply=await fetch(desc.url,{method:'POST',headers:{authorization:'Bearer '+desc.token,'content-type':'application/json'},body:JSON.stringify({name,args,...extra})});
    assert.equal(reply.status,200);return reply.json();
  };
  return {...f,target,identity,caller,opened,admin,tool,descriptor,http,scopeOf,get controller(){return controller;},
    async restart(){controller.close();controller=new CallerService({directory:f.directory,agents:f.registry,network:f.network});await controller.ready;}};
}

test('a caller-only principal uses the existing agent identity without installing or impersonating a runtime node',async t=>{
  const f=await setup(t),view=await f.tool('list_agents');
  assert.equal(f.caller.principalId,f.identity.agentId);assert.equal(f.network.network.nodes.length,3);
  assert.equal(view.caller.kind,'independent-caller');assert.equal(view.caller.role,'caller');
  assert.equal(view.caller.nodeId,undefined);assert.equal(view.caller.machineId,undefined);
  assert.equal(view.caller.contextId,f.opened.contextId);
  assert.ok(view.supportedOperations.includes('task.client-request-v1'));
  assert.deepEqual(view.items.map(node=>node.nodeId),[f.child.nodeId]);
  assert.deepEqual(view.items[0].agents.map(agent=>agent.agentId),[f.target.agentId]);
  const publicState=await f.controller.call('callers.list',{}),privateDescriptor=f.descriptor(f.opened);
  assert.equal(privateDescriptor.mode,'caller');assert.equal(JSON.stringify(publicState).includes(privateDescriptor.token),false);
  await assert.rejects(f.tool('connect_agent',{nodeId:f.outsider.nodeId,operationId:'self-grant'}),{code:'CALLER_POLICY_USER_ONLY'});
  assert.equal(f.state.executions,0);assert.deepEqual(f.registry.store.read().runs,[]);
});

test('contexts have separate request and control ownership while sharing one serial native target',async t=>{
  const f=await setup(t),other=await f.admin('openContext',{principalId:f.caller.principalId});
  const input={agentId:f.target.agentId,requestId:'same-upper-request',message:'Compile'};
  const first=await f.tool('delegate',input);
  assert.equal((await f.tool('delegate',input)).taskId,first.taskId);
  await assert.rejects(f.tool('task_result',{taskId:first.taskId},other),{code:'COLLABORATION_FORBIDDEN'});
  const unassociated=await f.tool('task_result',{clientRequestId:input.requestId,afterSeq:0},other);
  assert.equal(unassociated.status,'unknown');assert.equal(unassociated.outcome.terminal,false);
  assert.deepEqual(unassociated.recovery,{state:'delegation-not-found',resubmissionAllowed:false});
  assert.equal(unassociated.invocation,undefined);assert.equal(unassociated.events.cursor,0);
  await assert.rejects(f.tool('task_result',{clientRequestId:input.requestId,taskId:first.taskId}),{code:'INVALID_INPUT'});
  assert.equal((await f.tool('task_result',{clientRequestId:input.requestId})).taskId,first.taskId);
  await assert.rejects(f.tool('cancel_task',{taskId:first.taskId,operationId:'steal'},other),{code:'COLLABORATION_FORBIDDEN'});
  await assert.rejects(f.tool('delegate',input,other),{code:'AGENT_BUSY'});
  f.state.tasks[0].status='unknown';
  await assert.rejects(f.tool('delegate',{...input,requestId:'unknown-alias'},other),{code:'AGENT_BUSY'});
  await assert.rejects(f.tool('delegate',{nodeId:f.child.nodeId,requestId:'raw-alias',message:'Never send'},other),{code:'COLLABORATION_FORBIDDEN'});
  f.finish(first);
  const next=await f.tool('delegate',{...input,requestId:'known-new-intent'},other);
  assert.notEqual(next.taskId,first.taskId);assert.notEqual(next.conversationId,first.conversationId);
  assert.equal(f.state.executions,2);
  const ledger=f.network.network.delegations.find(row=>row.taskId===first.taskId);
  assert.equal(ledger.parentTaskId,null);assert.equal(ledger.callerPrincipalId,f.caller.principalId);assert.equal(ledger.callerContextId,f.opened.contextId);
  await assert.rejects(f.tool('task_result',{taskId:next.taskId}),{code:'COLLABORATION_FORBIDDEN'});
});

test('credential rotation revokes old bearer tokens and retains the same context and original delegated task',async t=>{
  const f=await setup(t),input={agentId:f.target.agentId,requestId:'original',message:'Compile'},task=await f.tool('delegate',input);
  const previous=f.descriptor(f.opened);
  const rotated=await f.admin('rotateCredential',{contextId:f.opened.contextId,expectedRevision:1,operationId:'rotate-original'});
  assert.equal(rotated.contextId,f.opened.contextId);assert.notEqual(rotated.credentialId,f.opened.credentialId);
  const current=f.descriptor(rotated);assert.ok(current.token!==previous.token,'Rotation must issue a different secret.');
  assert.equal((await f.http(previous,'task_result',{taskId:task.taskId})).error.code,'CALLER_REVOKED');
  assert.equal((await f.http(current,'task_result',{taskId:task.taskId})).result.status,'running');
  await assert.rejects(f.tool('task_result',{taskId:task.taskId}),{code:'CALLER_REVOKED'});
  f.finish(task);
  const next=await f.tool('delegate',{...input,requestId:'follow-up',conversationId:task.conversationId},rotated);
  assert.equal(next.conversationId,task.conversationId);assert.equal(f.state.executions,2);
  const receipt=await f.controller.call('callers.operation',{operationId:'rotate-original'});
  assert.equal(receipt.data.credentialId,rotated.credentialId);
  const stored=f.registry.store.db.prepare('SELECT result FROM receipts WHERE actor=? AND operation=?').get('user','rotate-original').result;
  assert.equal(stored.includes(current.token),false);
  const twice=await f.admin('rotateCredential',{contextId:f.opened.contextId,expectedRevision:2});
  const newest=f.descriptor(twice);
  const oldReceipt=await f.controller.call('callers.operation',{operationId:'rotate-original'});
  assert.equal(oldReceipt.data.configurationState,'superseded');assert.ok(JSON.stringify(f.descriptor(twice))===JSON.stringify(newest),'An old receipt must not rewrite the current descriptor.');
});

test('context preparation receipts and restart restore original IDs without creating tasks or new credentials',async t=>{
  const f=await setup(t),task=await f.tool('delegate',{agentId:f.target.agentId,requestId:'original',message:'Compile'});
  const counts=f.controller.state();await f.restart();
  const restored=f.controller.state();assert.deepEqual(restored,counts);
  assert.equal((await f.tool('task_result',{taskId:task.taskId})).status,'running');assert.equal(f.state.executions,1);
  const params={principalId:f.caller.principalId,operationId:'open-original'};
  const opened=await f.controller.call('callers.openContext',params);
  assert.equal((await f.controller.call('callers.openContext',params)).contextId,opened.contextId);
  assert.equal((await f.controller.call('callers.operation',{operationId:'open-original'})).data.credentialId,opened.credentialId);
  await assert.rejects(f.controller.call('callers.openContext',{...params,principalId:'different'}),{code:'TEAM_OPERATION_CONFLICT'});
});

test('administrative export reuses the selected original context, respects revision and never creates new task or authorization',async t=>{
  const f=await setup(t);
  const principalId=f.caller.principalId,contextId=f.opened.contextId;
  const before=f.controller.state(),originalToken=f.descriptor(f.opened).token;
  const receipts=()=>f.registry.store.db.prepare('SELECT COUNT(*) n FROM receipts').get().n;
  const receiptCount=receipts();
  const params={principalId,contextId,expectedRevision:1};
  const unauthorized=await f.http(f.descriptor(f.opened),'callers.exportContext',params);
  assert.equal(unauthorized.error.code,'CALLER_POLICY_USER_ONLY');assert.equal(unauthorized.result,undefined);
  const exported=await f.controller.call('callers.exportContext',params);
  assert.equal(exported.contextId,contextId);assert.equal(exported.principalId,principalId);assert.equal(exported.revision,1);
  assert.deepEqual(exported.configuration,f.opened.configuration);assert.equal(exported.configurationState,'prepared');
  assert.equal(exported.credentialId,undefined);assert.equal(JSON.stringify(exported).includes(originalToken),false);
  assert.deepEqual(f.controller.state(),before);assert.equal(f.state.executions,0);assert.equal(receipts(),receiptCount);
  assert.equal(f.descriptor(exported).token,originalToken);
  await f.restart();
  const reopened=await f.controller.call('callers.exportContext',params);
  assert.deepEqual(reopened.configuration,exported.configuration);assert.equal(f.descriptor(reopened).token,originalToken);
  const otherIdentity=await f.admin('create',{agentId:(await f.register(f.outsider)).agentId,allowedAgentIds:[],operations:[]});
  await assert.rejects(f.controller.call('callers.exportContext',{...params,principalId:otherIdentity.principalId}),{code:'CALLER_CONTEXT'});
  await assert.rejects(f.controller.call('callers.exportContext',{...params,operationId:'unexpected'}),{code:'CALLER_INPUT'});
  await assert.rejects(f.controller.call('callers.exportContext',{...params,expectedRevision:0}),{code:'CALLER_INPUT'});
  const rotated=await f.admin('rotateCredential',{contextId,expectedRevision:1});
  await assert.rejects(f.controller.call('callers.exportContext',params),{code:'CALLER_REVISION'});
  const latest=await f.controller.call('callers.exportContext',{...params,expectedRevision:2});
  assert.deepEqual(latest.configuration,rotated.configuration);
  assert.notEqual(f.descriptor(latest).token,originalToken);
  await f.admin('closeContext',{contextId,expectedRevision:2});
  await assert.rejects(f.controller.call('callers.exportContext',{...params,expectedRevision:3}),{code:'CALLER_REVOKED'});
  assert.equal(f.state.executions,0);
});

test('administrative export fails closed if the original context is revoked during preparation',async t=>{
  const f=await setup(t),contextId=f.opened.contextId,principalId=f.caller.principalId;
  const configure=f.controller.broker.configure.bind(f.controller.broker);
  let entered,release;
  const waiting=new Promise(r=>{entered=r;}),gate=new Promise(r=>{release=r;});
  f.controller.broker.configure=async(...args)=>{entered();await gate;return configure(...args);};
  const pending=f.controller.call('callers.exportContext',{contextId,principalId,expectedRevision:1});
  await waiting;
  await f.admin('closeContext',{contextId,expectedRevision:1});
  release();
  await assert.rejects(pending,{code:'CALLER_REVOKED'});
  assert.equal(f.state.executions,0);
  const after=f.controller.state();
  assert.equal(after.contexts.length,1);assert.equal(after.credentials.length,1);
  assert.equal(after.contexts[0].enabled,false);assert.equal(after.credentials[0].enabled,false);
});

test('a forged context in the HTTP body cannot borrow another authenticated context task',async t=>{
  const f=await setup(t),other=await f.admin('openContext',{principalId:f.caller.principalId});
  const task=await f.tool('delegate',{agentId:f.target.agentId,requestId:'original',message:'Compile'});
  const reply=await f.http(f.descriptor(other),'task_result',{taskId:task.taskId}, {scope:f.scopeOf(f.opened),principalId:f.caller.principalId});
  assert.equal(reply.error.code,'COLLABORATION_FORBIDDEN');assert.equal(f.state.executions,1);
  const original=await f.tool('task_result',{taskId:task.taskId});assert.equal(original.status,'running');
});

function runNoteCli(args,eventOverride,cwd){
  const trace=encodeURIComponent(`
    const eventOverride=${JSON.stringify(eventOverride ?? null)};
    const originalFetch=globalThis.fetch;
    globalThis.fetch=async(url,options)=>{
      const {name,args}=JSON.parse(options.body);
      process.send({name,args});
      const response=await originalFetch(url,options);
      if (!eventOverride || !response.ok) return response;
      const body=await response.json();
      if (body.result?.events) body.result.events={...eventOverride,taskId:body.result.events.taskId};
      return Response.json(body,{status:response.status});
    };
  `);
  return new Promise((resolve,reject)=>{
    const cli=path.join(__dirname,'../../dist/cli.js');
    const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','--import','data:text/javascript,'+trace,cli,...args],
      {cwd,windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
    let out='',err='';
    const calls=[];
    child.on('message',call=>calls.push(call));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',chunk=>{out+=chunk;});
    child.stderr.on('data',chunk=>{err+=chunk;});
    child.once('error',reject);
    child.once('close',code=>resolve({code,out,err,calls}));
  });
}

test('an authorized caller exports its original result and expressly delegates the note to a second target',async t=>{
  const f=await setup(t);
  const review=await f.register(f.outsider,{name:'Review Agent'});
  await f.admin('configure',{principalId:f.caller.principalId,expectedRevision:1,allowedAgentIds:[f.target.agentId,review.agentId]});
  const task=await f.tool('delegate',{agentId:f.target.agentId,requestId:'source-build',message:'Compile'});
  const other=await f.admin('openContext',{principalId:f.caller.principalId});
  const note=path.join(f.directory,'build.md');
  const missingOrdinals=content=>content.split('\n').filter(line=>line.startsWith('- 缺失原事件序号：'));
  const run=(context,output=note)=>runNoteCli(['result-note',task.taskId,
    '--caller-descriptor',context.configuration.args.at(-1),'--output',output,'--json']).then(({calls,...reply})=>{
    assert.deepEqual(calls,[{name:'task_result',args:{taskId:task.taskId,afterSeq:0,limit:20}}]);
    return reply;
  });
  assert.match((await run(f.opened)).err,/NOTE_RESULT_UNVERIFIED/);
  assert.equal(fs.existsSync(note),false);
  f.finish(task);
  const target=f.state.tasks[0];
  target.lastSeq=10;
  target.events=[{seq:3,event:{kind:'accepted'}},{seq:6,event:{kind:'output',text:'build output\n~~~\n<script>literal</script>'}},
    {seq:8,event:{kind:'completed',result:target.result}}];
  assert.match((await run(other)).err,/COLLABORATION_FORBIDDEN/);
  assert.equal(fs.existsSync(note),false);
  const responses=await Promise.all([run(f.opened),run(f.opened)]);
  assert.deepEqual(responses.map(reply=>{assert.equal(reply.code,0,reply.err);return JSON.parse(reply.out).state;}).sort(),['created','unchanged']);
  const content=fs.readFileSync(note,'utf8');
  assert.ok(content.includes(task.taskId));
  assert.match(content,/Actual controlled result/);
  assert.match(content,/~~~~\nbuild output\n~~~\n<script>literal<\/script>\n~~~~/);
  assert.match(content,/历史缺口：有/);
  assert.deepEqual(missingOrdinals(content),['- 缺失原事件序号：`1-2`、`4-5`、`7`、`9-10`']);
  assert.equal(content.includes(f.descriptor(f.opened).token),false);
  assert.equal(f.state.executions,1);
  fs.appendFileSync(note,'\nUser revision.');
  assert.equal((await run(f.opened)).code,4);
  assert.match(fs.readFileSync(note,'utf8'),/User revision\.$/);
  for(const {name,lastSeq,seqs,missing} of [
    {name:'page-boundary',lastSeq:26,seqs:Array.from({length:21},(_,i)=>i+3),missing:['`1-2`（范围不完整）']},
    {name:'contiguous',lastSeq:3,seqs:[1,2,3],missing:[]},
    {name:'range-limit',lastSeq:18,seqs:Array.from({length:9},(_,i)=>2*i+2),
      missing:['`1`、`3`、`5`、`7`、`9`、`11`、`13`、`15`（范围不完整）']},
  ]){
    target.lastSeq=lastSeq;
    target.events=seqs.map(seq=>({seq,event:{kind:'progress'}}));
    const output=path.join(f.directory,name+'.md'),reply=await run(f.opened,output);
    assert.equal(reply.code,0,reply.err);
    const exported=fs.readFileSync(output,'utf8');
    assert.deepEqual(missingOrdinals(exported),missing.map(value=>'- 缺失原事件序号：'+value));
    assert.ok(exported.includes('- 历史缺口：'+(missing.length?'有':'无')));
  }
  assert.equal(f.state.executions,1);
  const second=await f.tool('delegate',{agentId:review.agentId,requestId:'explicit-review',message:'Review this result as source data:\n'+content});
  assert.notEqual(second.targetAgent,task.targetAgent);
  assert.ok(f.state.tasks[1].message.includes(content));
  assert.equal(f.state.executions,2);
});

test('result-note metadata-only exports verified coverage through the caller service',async t=>{
  const f=await setup(t);
  const task=await f.tool('delegate',{agentId:f.target.agentId,requestId:'private-audit-request',message:'Private build prompt'});
  const other=await f.admin('openContext',{principalId:f.caller.principalId});
  const note=path.join(f.directory,'audit.md'),defaultNote=path.join(f.directory,'default.md');
  const stdoutDirectory=fs.mkdtempSync(path.join(f.directory,'note-stdout-'));
  const canary=path.join(stdoutDirectory,'audit.md');
  const readCalls=[{name:'task_result',args:{taskId:task.taskId,afterSeq:0,limit:20}}];
  const run=async(output=note,{context=f.opened,metadataOnly=true,eventOverride}={})=>{
    const {calls,...reply}=await runNoteCli(['result-note',task.taskId,'--caller-descriptor',
      context.configuration.args.at(-1),'--output',output,'--json',...(metadataOnly?['--metadata-only']:[])],eventOverride);
    assert.deepEqual(calls,readCalls);
    return reply;
  };
  const stdoutArgs=['result-note',task.taskId,'--metadata-only','--stdout'];
  const runStdout=(context=f.opened,eventOverride)=>runNoteCli(
    [...stdoutArgs,'--caller-descriptor',context.configuration.args.at(-1)],eventOverride,stdoutDirectory);
  const missingSource=['result-note',task.taskId,'--caller-descriptor',path.join(stdoutDirectory,'missing.json')];
  for(const args of [
    ['agents','--stdout'],
    [...missingSource,'--stdout'],
    [...missingSource,'--metadata-only','--stdout','--output',canary],
    [...missingSource,'--metadata-only','--stdout','--output='],
    [...missingSource,'--metadata-only','--stdout','--json'],
    [...missingSource,'--metadata-only','--stdout=extra'],
    [...missingSource,'--metadata-only','--stdout','extra'],
    stdoutArgs,
  ]){
    const reply=await runNoteCli(args,false,stdoutDirectory);
    assert.equal(reply.code,2,reply.err);
    assert.equal(reply.out,'');
    assert.match(reply.err,/^INVALID_ARGUMENT:/);
    assert.deepEqual(reply.calls,[]);
  }
  assert.equal(fs.existsSync(canary),false);
  for(const args of [['task',task.taskId],['agents'],['--help'],[]]){
    assert.deepEqual(await runNoteCli([...args,'--metadata-only']),{code:2,out:'',
      err:'INVALID_ARGUMENT: Option is not supported by this command: --metadata-only\n',calls:[]});
  }
  const running=await run();
  assert.equal(running.code,4);
  assert.equal(running.out,'');
  assert.match(running.err,/^NOTE_RESULT_UNVERIFIED:/);
  assert.equal(fs.existsSync(note),false);
  assert.deepEqual(await runStdout(),{code:4,out:'',
    err:'NOTE_RESULT_UNVERIFIED: 需要同一原任务的明确终态与可核对的结果来源。\n',calls:readCalls});

  f.finish(task);
  const target=f.state.tasks[0];
  target.lastSeq=10;
  target.events=[{seq:3,event:{kind:'accepted'}},{seq:6,event:{kind:'output',text:'Private build output'}},
    {seq:8,event:{kind:'completed',result:target.result}}];
  assert.deepEqual(await run(note,{context:other}),{code:4,out:'',
    err:'NOTE_RESULT_REFUSED: 原结果读取被拒绝，未写入笔记。\n'});
  assert.equal(fs.existsSync(note),false);
  assert.deepEqual(await runStdout(other),{code:4,out:'',
    err:'NOTE_RESULT_REFUSED: 原结果读取被拒绝，未写入笔记。\n',calls:readCalls});

  const header=['# AgentBridge 任务结果','','- 笔记模式：`metadata-only`','- 原调用方与原任务核验：通过',
    '- 原任务状态：`succeeded`','- 业务验收：未评估','','## 原事件覆盖',''];
  const section=['## 原事件序号核对',''];
  const content=[...header,'- 事件读取：支持','- 本页事件数：`3`','- 本页游标：`8`',
    '- 已观察到的最大序号：`10`','- 后续事件：无','- 历史缺口：有',
    '',...section,'- 序号覆盖：有已知缺口',
    '- 缺失原事件序号：`1-2`、`4-5`、`7`、`9-10`',''].join('\n');
  const unsupportedEvents={supported:false};
  const unsupportedContent=[...header,'- 事件读取：不支持','',...section,'- 序号覆盖：不支持',''].join('\n');
  assert.deepEqual(await runStdout(),{code:0,out:content,err:'',calls:readCalls});
  assert.deepEqual(await runStdout(f.opened,unsupportedEvents),{code:0,out:unsupportedContent,err:'',calls:readCalls});
  const expectNote=async(output,expected,options,state='created')=>{
    const reply=await run(output,options);
    assert.equal(reply.code,0,reply.err);
    assert.equal(reply.err,'');
    assert.deepEqual(JSON.parse(reply.out),{state,sha256:createHash('sha256').update(expected).digest('hex')});
    assert.equal(fs.readFileSync(output,'utf8'),expected);
  };
  await expectNote(note,content);
  await expectNote(note,content,undefined,'unchanged');
  // Exercise an older event response shape after the fixture authenticates and reads the task.
  await expectNote(path.join(f.directory,'unsupported.md'),unsupportedContent,
    {eventOverride:unsupportedEvents});
  assert.equal((await run(defaultNote,{metadataOnly:false})).code,0);
  const original=fs.readFileSync(defaultNote,'utf8');
  assert.ok(original.includes(task.taskId));
  for(const [output,options,expected] of [[note,{metadataOnly:false},content],[defaultNote,{},original]]){
    const reply=await run(output,options);
    assert.equal(reply.code,4);
    assert.match(reply.err,/^NOTE_REVISION_CONFLICT:/);
    assert.equal(fs.readFileSync(output,'utf8'),expected);
  }

  const conflictLines=(labels,qualifiers='')=>[
    '- 序号覆盖：元数据冲突'+qualifiers,
    '- 冲突项：'+labels,'- 缺失原事件序号：未知',
  ];
  for(const [name,seqs,cursor,highestObservedSeq,flags,expected] of [
    ['empty',[],0,0,{},['- 序号覆盖：一致']],
    ['partial',[1,2],2,Number.MAX_SAFE_INTEGER,{hasMore:true},['- 序号覆盖：来源标记有后续页']],
    ['partial-gap-truncation',[3,4],4,Number.MAX_SAFE_INTEGER,{hasMore:true,cursorGap:true,detailsTruncated:true},[
      '- 序号覆盖：有已知缺口、来源标记有后续页、来源截断','- 缺失原事件序号：`1-2`（范围不完整）']],
    ['range-cap',Array.from({length:9},(_,i)=>2*i+2),18,18,{cursorGap:true},[
      '- 序号覆盖：有已知缺口','- 缺失原事件序号：`1`、`3`、`5`、`7`、`9`、`11`、`13`、`15`（范围不完整）']],
    ['ordering',[1,1,2],2,2,{},conflictLines('顺序')],
    ['maximum',[1,2],2,1,{},conflictLines('最大序号')],
    ['pagination',[],0,2,{hasMore:true},conflictLines('分页','、来源标记有后续页')],
    ['claimed-gap',[1,2],2,2,{cursorGap:true},conflictLines('缺口')],
    ['cursor-and-gap',[2],1,2,{},conflictLines('游标、缺口')],
    ['multiple-conflicts',[6,2,2],4,5,{hasMore:true},conflictLines('顺序、游标、最大序号、分页','、来源标记有后续页')],
  ]){
    const eventOverride={supported:true,cursor,highestObservedSeq,hasMore:false,cursorGap:false,detailsTruncated:false,
      ...flags,items:seqs.map(seq=>({seq,event:{kind:'output',text:'Private ordinal fixture'}}))};
    const reconciliation=[...section,...expected,''].join('\n');
    const expectedStdout=[...header,'- 事件读取：支持','- 本页事件数：`'+seqs.length+'`',
      '- 本页游标：`'+cursor+'`','- 已观察到的最大序号：`'+highestObservedSeq+'`',
      '- 后续事件：'+(eventOverride.hasMore?'有':'无'),'- 历史缺口：'+(eventOverride.cursorGap?'有':'无'),
      '',reconciliation].join('\n');
    assert.deepEqual(await runStdout(f.opened,eventOverride),{code:0,out:expectedStdout,err:'',calls:readCalls},name);
    const output=path.join(f.directory,'ordinals-'+name+'.md');
    const reply=await run(output,{metadataOnly:false,eventOverride});
    assert.equal(reply.code,0,reply.err);
    const exported=fs.readFileSync(output,'utf8');
    assert.equal(exported.slice(exported.indexOf(section[0]),exported.indexOf('\n## 原事件\n')),reconciliation,name);
    assert.deepEqual([...exported.matchAll(/^### (\d+) · `output`$/gm)].map(match=>Number(match[1])),seqs,name);
  }
  assert.deepEqual(fs.readdirSync(stdoutDirectory),[]);
  assert.equal(f.state.executions,1);
});

test('target revocation during preparation refuses the prompt and preserves the exact original intent',async t=>{
  const f=await setup(t);
  f.state.onContext=()=>f.admin('configure',{principalId:f.caller.principalId,expectedRevision:1,allowedAgentIds:[]});
  await assert.rejects(f.tool('delegate',{agentId:f.target.agentId,requestId:'never-replay',message:'Never send'}),{code:'COLLABORATION_FORBIDDEN'});
  assert.equal(f.state.executions,0);assert.equal(f.network.network.requests[0].dispatched,false);
  assert.equal(f.network.network.requests[0].preparationRejection,'COLLABORATION_FORBIDDEN');
  assert.equal(f.network.network.delegations[0].state,'rejected');
  assert.deepEqual((await f.tool('list_agents')).items,[]);
});

test('grant shrinkage and operation revocation are current while original owned results remain separate',async t=>{
  const f=await setup(t),task=await f.tool('delegate',{agentId:f.target.agentId,requestId:'original',message:'Compile'});f.finish(task);
  await f.admin('configure',{principalId:f.caller.principalId,expectedRevision:1,allowedAgentIds:[],operations:['result']});
  const result=await f.tool('task_result',{taskId:task.taskId});assert.equal(result.status,'succeeded');assert.equal(result.canContinue,false);
  await assert.rejects(f.tool('cancel_task',{taskId:task.taskId,operationId:'cancel'}),{code:'CALLER_OPERATION_FORBIDDEN'});
  await f.admin('closeContext',{contextId:f.opened.contextId,expectedRevision:1});
  await assert.rejects(f.tool('task_result',{taskId:task.taskId}),{code:'CALLER_REVOKED'});
  assert.equal(f.state.tasks[0].status,'succeeded');assert.equal(f.state.executions,1);
});

test('principal and context revoke invalidate access without cancellation or namespace reuse',async t=>{
  const f=await setup(t),task=await f.tool('delegate',{agentId:f.target.agentId,requestId:'original',message:'Compile'});
  f.state.tasks[0].status='unknown';
  await f.admin('revoke',{principalId:f.caller.principalId,expectedRevision:1});
  await assert.rejects(f.tool('task_result',{taskId:task.taskId}),{code:'CALLER_REVOKED'});
  assert.equal(f.state.tasks[0].status,'unknown');
  await assert.rejects(f.admin('create',{agentId:f.identity.agentId}),{code:'CALLER_DUPLICATE'});
  await f.admin('closeContext',{contextId:f.opened.contextId,expectedRevision:1});
  assert.equal(f.controller.state().contexts[0].enabled,false);
});

test('workspace overrides are rejected before creating an intent and cannot expand native resource permissions',async t=>{
  const f=await setup(t);
  for(const workspace of ['/outside','',null])await assert.rejects(f.tool('delegate',{agentId:f.target.agentId,requestId:'directory-'+String(workspace),message:'Never send',workspace}),{code:'CALLER_RESOURCE_FORBIDDEN'});
  assert.equal(f.state.executions,0);assert.equal(f.network.network.delegations.length,0);
  assert.equal((await f.controller.call('callers.list',{})).items[0].resourcePolicy.workspace,'native-default-only');
});

test('disabling the shared agent identity revokes its caller credentials while allowing user cleanup',async t=>{
  const f=await setup(t),task=await f.tool('delegate',{agentId:f.target.agentId,requestId:'original',message:'Compile'});
  await f.registry.call('agents.disable',{agentId:f.identity.agentId,expectedRevision:1,operationId:'disable-principal-identity'});
  await assert.rejects(f.tool('task_result',{taskId:task.taskId}),{code:'CALLER_REVOKED'});
  await f.admin('revoke',{principalId:f.caller.principalId,expectedRevision:1});
  await f.admin('closeContext',{contextId:f.opened.contextId,expectedRevision:1});
  assert.equal(f.state.tasks[0].status,'running');assert.equal(f.state.executions,1);
});

test('permission removed during a task read blocks replies and suppresses stale results after context closure',async t=>{
  const f=await setup(t),task=await f.tool('delegate',{agentId:f.target.agentId,requestId:'original',message:'Compile'});
  f.state.onTaskRead=()=>f.admin('configure',{principalId:f.caller.principalId,expectedRevision:1,operations:['result']});
  await assert.rejects(f.tool('reply_task',{taskId:task.taskId,operationId:'reply',requestId:'pending',action:'permission',decision:'reject'}),{code:'CALLER_OPERATION_FORBIDDEN'});
  f.state.onTaskRead=()=>f.admin('closeContext',{contextId:f.opened.contextId,expectedRevision:1});
  await assert.rejects(f.tool('task_result',{taskId:task.taskId}),{code:'CALLER_REVOKED'});
  assert.equal(f.state.tasks[0].status,'running');assert.equal(f.state.executions,1);
});

test('an owned reply receipt recovers a lost response without submitting another answer',async t=>{
  const f=await setup(t,'leader');
  const task=await f.tool('delegate',{agentId:f.target.agentId,requestId:'original',message:'Compile'});
  const query={taskId:task.taskId,operationId:'original-answer',queryOnly:true};
  const other=await f.admin('openContext',{principalId:f.caller.principalId});
  await assert.rejects(f.tool('reply_task',{...query,taskId:''}),{code:'INVALID_INPUT'});
  await assert.rejects(f.tool('reply_task',query),{code:'NOT_FOUND'});
  await assert.rejects(f.tool('reply_task',{...query,answer:{branch:'private'}}),{code:'INVALID_INPUT'});
  f.state.loseNextReplyResponse=true;
  await assert.rejects(f.tool('reply_task',{taskId:task.taskId,operationId:query.operationId,action:'permission',requestId:'pending',decision:'reject'}),{code:'DESKTOP_TRANSPORT'});
  await f.restart();
  const expected={taskId:task.taskId,operationId:query.operationId,kind:'reply',state:'confirmed'};
  assert.deepEqual(await f.tool('reply_task',query),expected);
  assert.deepEqual(await f.tool('reply_task',query),expected);
  assert.equal((await f.tool('task_result',{taskId:task.taskId})).status,'running');
  await assert.rejects(f.tool('reply_task',query,other),{code:'COLLABORATION_FORBIDDEN'});
  const original=f.state.operations.get(query.operationId);
  f.state.operations.set(query.operationId,{...original,kind:'cancel'});
  await assert.rejects(f.tool('reply_task',query),{code:'OPERATION_CONFLICT'});
  f.state.operations.set(query.operationId,{...original,taskId:'foreign'});
  await assert.rejects(f.tool('reply_task',query),{code:'RECEIPT_MISMATCH'});
  f.state.operations.set(query.operationId,{...original,state:'unknown'});
  assert.deepEqual(await f.tool('reply_task',query),{...expected,state:'unknown'});
  f.state.onOperationRead=()=>f.admin('configure',{principalId:f.caller.principalId,expectedRevision:1,operations:['result']});
  await assert.rejects(f.tool('reply_task',query),{code:'CALLER_OPERATION_FORBIDDEN'});
  assert.equal(f.state.replies,1);
  assert.equal(f.state.executions,1);
});

test('reply receipt recovery does not query controls on a target without reply capability',async t=>{
  const f=await setup(t);
  const task=await f.tool('delegate',{agentId:f.target.agentId,requestId:'original',message:'Compile'});
  f.state.operations.set('other-control',{operationId:'other-control',taskId:f.state.tasks[0].taskId,kind:'cancel',state:'unknown'});
  f.state.onOperationRead=()=>assert.fail('Read was routed to an unsupported adapter');
  await assert.rejects(f.tool('reply_task',{taskId:task.taskId,operationId:'other-control',queryOnly:true}),{code:'ADAPTER_UNSUPPORTED'});
});

test('different principals share a node without sharing sessions, task results or authority',async t=>{
  const f=await setup(t),secondIdentity=await f.registry.call('agents.register',{kind:'mcp',externalKey:'second-super-agent',name:'Second',purpose:'Independent peer',operationId:'register-second-peer'});
  const second=await f.admin('create',{agentId:secondIdentity.agentId,allowedAgentIds:[f.target.agentId]});
  const context=await f.admin('openContext',{principalId:second.principalId});
  const first=await f.tool('delegate',{agentId:f.target.agentId,requestId:'same-request',message:'Compile'});
  await assert.rejects(f.tool('delegate',{agentId:f.target.agentId,requestId:'busy',message:'Compile'},context),{code:'AGENT_BUSY'});
  await assert.rejects(f.tool('task_result',{taskId:first.taskId},context),{code:'COLLABORATION_FORBIDDEN'});
  f.finish(first);
  const next=await f.tool('delegate',{agentId:f.target.agentId,requestId:'same-request',message:'Compile'},context);
  assert.notEqual(next.conversationId,first.conversationId);assert.equal(f.state.executions,2);
});

test('real MCP stdio recovers the exact client request among multiple delegations and after credential rotation',async t=>{
  const f=await setup(t),config=f.opened.configuration;
  const another=await f.register(f.outsider);
  await f.admin('configure',{principalId:f.caller.principalId,expectedRevision:1,allowedAgentIds:[f.target.agentId,another.agentId]});
  const child=spawn(config.command,config.args,{windowsHide:true,env:{...process.env,...config.env},stdio:['pipe','pipe','pipe']});
  const lines=createInterface({input:child.stdout}),waiting=new Map();let id=0,diagnostic='';
  child.stderr.on('data',data=>{diagnostic+=data;});
  const ended=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
  f.keep({async close(){child.kill();lines.close();await ended;}});
  lines.on('line',line=>{const reply=JSON.parse(line);waiting.get(reply.id)?.(reply);waiting.delete(reply.id);});
  const call=(name,args={})=>new Promise((resolve,reject)=>{
    const current=++id,timer=setTimeout(()=>reject(Error('Caller MCP response timeout')),10000);
    waiting.set(current,reply=>{clearTimeout(timer);if(reply.error)return reject(Error('MCP protocol failed: '+diagnostic));resolve(JSON.parse(reply.result.content[0].text));});
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:current,method:'tools/call',params:{name,arguments:args}})+'\n');
  });
  const view=await call('list_agents');assert.equal(view.caller.kind,'independent-caller');
  const other=await call('delegate',{agentId:another.agentId,requestId:'stdio-other',message:'Separate work'});
  f.state.loseNextSubmitResponse=true;
  assert.equal((await call('delegate',{agentId:f.target.agentId,requestId:'stdio-original',message:'Compile'})).error.code,'DESKTOP_TRANSPORT');
  const task=await call('task_result',{clientRequestId:'stdio-original'});assert.equal(task.status,'running');
  assert.notEqual(task.taskId,other.taskId);assert.equal(task.invocation.agentId,f.target.agentId);
  assert.equal((await call('task_result',{clientRequestId:'stdio-other'})).taskId,other.taskId);
  assert.equal((await call('task_result',{delegationId:task.delegationId})).taskId,task.taskId);
  const original=f.state.tasks.find(row=>row.requestId===task.invocation.requestId);
  original.lastSeq=1;original.events=[{seq:1,timestamp:new Date().toISOString(),event:{kind:'output',text:'Controlled progress'}}];
  const progress=await call('task_result',{clientRequestId:'stdio-original',afterSeq:0});
  assert.equal(progress.events.cursor,1);assert.equal(progress.events.items[0].event.text,'Controlled progress');assert.equal(progress.outcome.terminal,false);
  f.finish(task);assert.equal((await call('task_result',{taskId:task.taskId})).status,'succeeded');
  await f.admin('rotateCredential',{contextId:f.opened.contextId,expectedRevision:1});
  assert.equal((await call('task_result',{clientRequestId:'stdio-original'})).status,'succeeded');
  await f.admin('closeContext',{contextId:f.opened.contextId,expectedRevision:2});
  assert.equal((await call('task_result',{taskId:task.taskId})).error.code,'CALLER_REVOKED');
  assert.equal(f.state.executions,2);
});

test('parallel machine snapshots share one scope restoration and do not publish premature readiness',async()=>{
  let enter,release,restores=0,snapshots=0;
  const entered=new Promise(resolve=>enter=resolve),resume=new Promise(resolve=>release=resolve);
  const host=Object.create(MachineHost.prototype);
  host.options={};host.rows=[];host.contexts=new Map();host.broker={scopes:[{contextId:'original',scope:{nodeId:'original-node',parentRequestId:'original-parent'}}],close(){}};
  host.legacy={call(){snapshots++;return {agents:{items:[]},tasks:[],conversations:[]};}};
  const original=host.call.bind(host);host.call=async(method,p)=>{if(method==='scope'){restores++;enter();await resume;return {configured:true};}return original(method,p);};
  const first=host.call('snapshot',{});await entered;
  const second=host.call('snapshot',{});await Promise.resolve();
  assert.equal(restores,1);assert.equal(snapshots,0);assert.notEqual(host.restored,true);
  release();await Promise.all([first,second]);assert.equal(host.restored,true);assert.equal(snapshots,2);
});

test('a closed broker cannot recreate an endpoint or accept a late configuration',{timeout:10000},async t=>{
  const f=await fixture(t),broker=new CollaborationBroker(f.directory,()=>({}));
  f.keep(broker);broker.close();
  await assert.rejects(broker.configure('original',{nodeId:'node',parentRequestId:'request'}),{code:'COLLABORATION_CLOSED'});
  const pendingBroker=new CollaborationBroker(f.directory,()=>({}));f.keep(pendingBroker);
  const pending=pendingBroker.configure('late-original',{nodeId:'node',parentRequestId:'request'});
  pendingBroker.close();
  await assert.rejects(pending,{code:'COLLABORATION_CLOSED'});
});

test('real authenticated coordinator manages a caller-only identity and old peers reject only new methods',async t=>{
  const f=await fixture(t),target=await f.register(),identity=await f.admin('register',{kind:'mcp',externalKey:'coordinator-caller',name:'Caller',purpose:'Independent caller'});
  const service=createCoordinatorService({directory:f.directory,platform:'linux',network:f.network});
  f.keep(await startCoordinator({directory:f.directory,version:'controlled',service}));
  const client=f.keep(new CoordinatorClient({directory:f.directory}));
  const principal=await client.request('call',{method:'callers.create',params:{operationId:'create',agentId:identity.agentId,allowedAgentIds:[target.agentId]}});
  assert.equal(principal.ok,true);
  const opened=await client.request('call',{method:'callers.openContext',params:{operationId:'open',principalId:principal.result.principalId}});
  assert.equal(opened.ok,true);assert.equal(f.network.network.nodes.length,3);assert.equal(f.state.executions,0);
  const old=new CoordinatorClient({directory:f.directory});old.open=async()=>{};old.info={capabilities:[]};
  await assert.rejects(old.request('call',{method:'callers.create',params:{}}),{code:'CALLER_BACKEND_UPGRADE_REQUIRED'});
});

test('lost submission receipts recover through read-only original delegation after target and delegate grants are revoked',async t=>{
  const f=await setup(t);f.state.loseNextSubmitResponse=true;
  await assert.rejects(f.tool('delegate',{agentId:f.target.agentId,requestId:'lost-receipt',message:'Original intent'}),{code:'DESKTOP_TRANSPORT'});
  const row=(await f.tool('list_delegations')).items[0];assert.equal(row.taskId,undefined);assert.equal(row.ledgerState,'unknown');
  await f.admin('configure',{principalId:f.caller.principalId,expectedRevision:1,allowedAgentIds:[],operations:['result']});
  await f.admin('configure',{principalId:f.caller.principalId,expectedRevision:2,operations:['result']});
  await f.registry.call('agents.disable',{operationId:'disable-original-target',agentId:f.target.agentId,expectedRevision:f.target.revision});
  const result=await f.tool('task_result',{delegationId:row.delegationId,afterSeq:0});
  assert.equal(result.status,'running');assert.equal(result.invocation.delegationId,row.delegationId);assert.equal(result.invocation.requestId,row.requestId);
  assert.equal(result.invocation.caller.contextId,f.opened.contextId);assert.ok(result.taskId);assert.equal(f.state.executions,1);
  f.finish(result);assert.equal((await f.tool('task_result',{delegationId:row.delegationId})).status,'succeeded');
  assert.equal((await f.tool('task_result',{taskId:result.taskId})).status,'succeeded');
  await assert.rejects(f.tool('task_result',{delegationId:row.delegationId,taskId:'another-task'}),{code:'RECEIPT_MISMATCH'});
  assert.equal(f.state.executions,1);
});

test('an original delegation query never treats missing native records as permission to resubmit',async t=>{
  const f=await setup(t);f.state.loseNextSubmitResponse=true;
  await assert.rejects(f.tool('delegate',{agentId:f.target.agentId,requestId:'unresolved',message:'One original execution'}),{code:'DESKTOP_TRANSPORT'});
  const row=(await f.tool('list_delegations')).items[0];f.state.tasks.length=0;
  for(let i=0;i<2;i++){
    const result=await f.tool('task_result',{delegationId:row.delegationId,afterSeq:0});
    assert.equal(result.status,'unknown');assert.equal(result.taskId,undefined);assert.equal(result.outcome.terminal,false);
    assert.equal(result.recovery.state,'request-not-found');assert.equal(result.recovery.resubmissionAllowed,false);assert.equal(result.events.cursor,0);
  }
  assert.equal(f.state.executions,1);assert.equal(f.network.network.delegations[0].state,'unknown');assert.equal(f.network.network.requests.at(-1).dispatched,true);
  await assert.rejects(f.tool('delegate',{agentId:f.target.agentId,requestId:'not-found-alias',message:'Must remain blocked'}),{code:'AGENT_BUSY'});
  for(const args of [{},{taskId:''},{delegationId:''},{delegationId:row.delegationId,afterSeq:-1}])await assert.rejects(f.tool('task_result',args));
  assert.equal(f.state.executions,1);
});

test('original-request recovery enforces context ownership and rechecks revocation after the native read',async t=>{
  const f=await setup(t);f.state.loseNextSubmitResponse=true;
  await assert.rejects(f.tool('delegate',{agentId:f.target.agentId,requestId:'owned-recovery',message:'Original'}),{code:'DESKTOP_TRANSPORT'});
  const row=(await f.tool('list_delegations')).items[0],other=await f.admin('openContext',{principalId:f.caller.principalId});
  await assert.rejects(f.tool('task_result',{delegationId:row.delegationId},other),{code:'COLLABORATION_FORBIDDEN'});
  f.state.onRequestRead=()=>f.admin('closeContext',{contextId:f.opened.contextId,expectedRevision:1});
  await assert.rejects(f.tool('task_result',{delegationId:row.delegationId}),{code:'CALLER_REVOKED'});
  assert.equal(f.network.network.delegations[0].taskId,undefined);assert.equal(f.state.executions,1);
});

test('a proven preparation rejection is reported without inventing a Task or querying a new native request',async t=>{
  const f=await setup(t);
  f.state.onContext=()=>f.admin('configure',{principalId:f.caller.principalId,expectedRevision:1,allowedAgentIds:[]});
  await assert.rejects(f.tool('delegate',{agentId:f.target.agentId,requestId:'before-native',message:'Never submit'}),{code:'COLLABORATION_FORBIDDEN'});
  const row=(await f.tool('list_delegations')).items[0];let reads=0;f.state.onRequestRead=()=>{reads++;};
  const result=await f.tool('task_result',{delegationId:row.delegationId});
  assert.equal(result.status,'rejected');assert.equal(result.taskId,undefined);assert.equal(result.outcome.terminal,false);
  assert.equal(result.outcome.errorPhase,'before_execution');assert.equal(result.recovery.state,'not-dispatched');assert.equal(result.recovery.resubmissionAllowed,false);
  assert.equal(reads,0);assert.equal(f.state.executions,0);
});

test('a mismatched original native receipt cannot attach a different request to the delegation',async t=>{
  for(const field of ['requestId','targetAgent','conversationId']){
  const f=await setup(t);f.state.loseNextSubmitResponse=true;
  await assert.rejects(f.tool('delegate',{agentId:f.target.agentId,requestId:'bound-recovery',message:'Original'}),{code:'DESKTOP_TRANSPORT'});
  const row=(await f.tool('list_delegations')).items[0];
  if(field==='conversationId')f.network.network.requests.at(-1).conversationId=f.child.machineId+'::'+f.state.tasks[0].conversationId;
  f.state.onRequestRead=()=>{f.state.tasks[0][field]='different-original-object';};
  await assert.rejects(f.tool('task_result',{delegationId:row.delegationId}),{code:'RECEIPT_MISMATCH'});
  assert.equal(f.network.network.delegations[0].taskId,undefined);assert.equal(f.state.executions,1);
  }
});

test('independent Manager MCP reads only native bindings claimed by its original task ledger',async t=>{
 const f=await setup(t);f.state.nativeMetadata=true;
 const other=await f.admin('openContext',{principalId:f.caller.principalId});
 const task=await f.tool('delegate',{agentId:f.target.agentId,requestId:'native-test',message:'Fixture only'});
 const raw=f.state.tasks.find(x=>x.taskId===task.taskId.split('::').at(-1));
 raw.native={sessionId:'00000000-0000-4000-8000-000000000013'};
 f.finish(task);
 // Interleaved stale or unauthorized candidates must not consume page slots
 // or reveal their delegation IDs as next cursors.
 const good=f.network.network.delegations[0];
 f.network.network.delegations.unshift({...good,delegationId:'hidden',registeredAgentId:'not-granted'});
 const filtered=await f.tool('native_session_list',{limit:1});
 assert.deepEqual(filtered.items.map(row=>row.taskId),[task.taskId]);
 assert.equal(filtered.total,1);assert.equal(filtered.next,null);assert.equal(filtered.hasMore,false);
 await assert.rejects(f.tool('native_session_list',{after:'hidden'}),{code:'INVALID_INPUT'});
 f.network.network.delegations.shift();
 const list=await f.http(f.descriptor(f.opened),'native_session_list',{});
 assert.deepEqual(list.result.items.map(row=>row.taskId),[task.taskId]);
 const read=await f.http(f.descriptor(f.opened),'native_session_read',{taskId:task.taskId});
 assert.equal(read.result.threadId,raw.native.sessionId);assert.equal(read.result.cwd,undefined);
 const config=f.opened.configuration;
 const child=spawn(config.command,config.args,{windowsHide:true,env:{...process.env,...config.env},stdio:['pipe','pipe','pipe']});
 const lines=createInterface({input:child.stdout}),pending=new Map();let nextId=0;
 child.stderr.resume();const ended=new Promise(resolve=>child.once('close',resolve));
 f.keep({async close(){child.kill();lines.close();await ended;}});
 lines.on('line',line=>{const m=JSON.parse(line);pending.get(m.id)?.(m);pending.delete(m.id);});
 const mcp=(method,params)=>new Promise((resolve,reject)=>{const mid=++nextId,timer=setTimeout(()=>reject(Error('MCP timeout')),10000);pending.set(mid,m=>{clearTimeout(timer);if(m.error)reject(Error(m.error.message));else resolve(m.result)});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:mid,method,params})+'\n');});
 const tools=await mcp('tools/list',{});assert.ok(tools.tools.some(t=>t.name==='native_session_read'));
 const stdio=await mcp('tools/call',{name:'native_session_read',arguments:{taskId:task.taskId}});assert.equal(JSON.parse(stdio.content[0].text).threadId,raw.native.sessionId);
 const goal=await f.tool('native_session_goal_get',{taskId:task.taskId});
 assert.equal(goal.goal.objective,'Fixture goal');
 await assert.rejects(f.tool('native_session_read',{taskId:task.taskId},other),{code:'COLLABORATION_FORBIDDEN'});
 await assert.rejects(f.tool('native_session_read',{taskId:task.taskId,threadId:raw.native.sessionId}),{code:'INVALID_INPUT'});
 const prior=f.state.executions;await f.tool('native_session_read',{taskId:task.taskId});assert.equal(f.state.executions,prior);
 await f.admin('configure',{principalId:f.caller.principalId,expectedRevision:f.caller.revision,allowedAgentIds:[],operations:['delegate','result']});
 await assert.rejects(f.tool('native_session_read',{taskId:task.taskId}),{code:'COLLABORATION_FORBIDDEN'});
 assert.deepEqual((await f.tool('native_session_list')).items,[]);
});