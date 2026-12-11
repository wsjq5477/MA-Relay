const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run, pendingPermissionFile } = require('../electron/acp-worker.cjs');

function fixture(t, mode, sessionId, original) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-dsh-acp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const capture = path.join(dir, 'wire.jsonl');
  const worker = path.join(dir, 'server.cjs');
  fs.writeFileSync(worker, `
const fs=require('node:fs');
const readline=require('node:readline');
const [capture,mode,originalJson]=process.argv.slice(2);
const original=originalJson ? JSON.parse(originalJson) : null;
const frame=x=>JSON.stringify({jsonrpc:'2.0',...x})+'\\n';
const send=x=>process.stdout.write(frame(x));
let prompt, resume;
readline.createInterface({input:process.stdin}).on('line',line=>{
  const m=JSON.parse(line);
  fs.appendFileSync(capture,line+'\\n');
  if(m.method==='initialize') send({id:m.id,result:{protocolVersion:1,agentInfo:{name:mode.startsWith('hermes-')?'hermes-agent':'fixture-agent'},agentCapabilities:mode==='load'?{loadSession:true}:mode==='no-resume'?{}:{sessionCapabilities:{resume:{},close:{}}}}});
  if(m.method==='session/load') send({id:m.id,result:null});
  if(m.method==='session/new') {
    if(mode==='auth')send({id:m.id,error:{code:-32000,message:'Authentication required'}});
    else send({id:m.id,result:{sessionId:original?.sessionId ?? 'owned-acp'}});
  }
  if(m.method==='session/resume') {
    resume=m.id;
    send({id:m.id,result:mode==='wrong-session'?{sessionId:'foreign'}:original?{sessionId:original.sessionId}:{}});
  }
  if(m.method==='session/prompt'){
    if(mode==='lost') process.exit(0);
    if(mode==='hermes-failed'||mode==='other-agent-error'||mode==='hermes-ambiguous') {
      send({id:m.id,error:{code:-32603,message:'Internal error',data:{details:mode==='hermes-ambiguous'?'unknown_admission':'admitted_turn_failed'}}});
      return;
    }
    function update(sessionId,text) {
      send({method:'session/update',params:{sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}});
    }
    if (original) {
      for (const chunk of original.chunks) update(original.sessionId, chunk);
    } else {
      update('foreign','foreign content');
      update('owned-acp','first ');
      update('owned-acp','second');
    }
    if (mode === 'held-loss') {
      const disconnectPoll = setInterval(() => {
        if (!fs.existsSync('disconnect.json')) return;
        clearInterval(disconnectPoll);
        process.exit(0);
      }, 20);
      disconnectPoll.unref();
    } else if(mode==='permission-cancel'||mode==='only-persistent'){
      prompt=m.id;
      const options=[{kind:'allow_always',optionId:'persistent'},{kind:'reject_always',optionId:'persistent-reject'}];
      if(mode==='permission-cancel')options.unshift({kind:'allow_once',optionId:'one'});
      send({method:'session/request_permission',id:998,params:{sessionId:'owned-acp',toolCall:{toolCallId:'read-one',kind:'read',title:'Read test fixture'},options}});
    } else if(mode==='dsh-shell-permission'||mode==='dsh-shell-incomplete') {
      prompt=m.id;
      const toolCallId='shell-one';
      const toolCall={toolCallId,kind:'other',title:'pwsh'};
      if(mode==='dsh-shell-permission')toolCall.rawInput={command:'echo AB_PERMISSION_TEST'};
      send({method:'session/update',params:{sessionId:'owned-acp',update:{sessionUpdate:'tool_call',...toolCall}}});
      const options=[{kind:'allow_once',optionId:'one'},{kind:'reject_once',optionId:'no'}];
      send({method:'session/request_permission',id:997,params:{sessionId:'owned-acp',toolCall:{toolCallId},options}});
    } else if(['cancel','cancel-duplicate-terminal','cancel-old-response-only'].includes(mode)) {
      prompt=m.id;
      if(mode==='cancel')send({method:'session/request_permission',id:999,params:{sessionId:'owned-acp',options:[{optionId:'allow'}]}});
      fs.writeFileSync('cancel.json','{}');
    } else {
      send({id:m.id,result:{stopReason:'end_turn'}});
    }
  }
  if(m.id===997||m.id===998&&mode==='only-persistent')send({id:prompt,result:{stopReason:'end_turn'}});
  if(m.method==='session/cancel') {
    if(mode==='cancel-duplicate-terminal'||mode==='cancel-old-response-only') {
      const replies=[{id:resume,result:{}}];
      if(mode==='cancel-duplicate-terminal') {
        replies.push(
          {id:prompt,result:{stopReason:'cancelled'}},
          {id:prompt,result:{stopReason:'end_turn'}},
          {method:'session/update',params:{sessionId:'owned-acp',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'after terminal'}}}}
        );
      }
      process.stdout.write(replies.map(frame).join(''),()=>process.exit(0));
    } else {
      send({id:prompt,result:{stopReason:'cancelled'}});
    }
  }
  if(m.method==='session/close') send({id:m.id,result:{}});
});
`);
  const workspace = fs.realpathSync(dir);
  const generic=['load','no-resume','auth','other-agent-error'].includes(mode)||mode.startsWith('hermes-');
  const job = {
    adapter:generic?'acp':'dsh-acp', profile:generic?'acp-stdio-v1':'desktop-acp-stdio-v1',
    requestId:original?.requestId ?? 'original-request', workspace, dshHome:workspace,
    executable:'native-dsh', message:original?.message ?? 'original prompt', sessionId,
  };
  const wire = () => fs.readFileSync(capture,'utf8').trim().split('\n').map(JSON.parse);
  const eventFile = path.join(dir,'events.jsonl');
  const events = () => fs.existsSync(eventFile) ? fs.readFileSync(eventFile,'utf8').trim().split('\n').map(JSON.parse) : [];
  const execute = () => run(job, dir, {
    write(file, value) { fs.writeFileSync(file, JSON.stringify(value)); },
    safe(value) { return value; },
    launchNative(executable, args, home, adapter) {
      assert.equal(executable, 'native-dsh'); assert.equal(home, workspace);
      assert.deepEqual(args, adapter==='acp'?[]:['--profile', 'acp']);
      const workerArgs = [worker,capture,mode];
      if (original) workerArgs.push(JSON.stringify({sessionId,chunks:original.chunks}));
      return { executable:process.execPath, args:workerArgs, env:{...process.env,ELECTRON_RUN_AS_NODE:'1'} };
    },
  });
  return { execute, wire, events, workspace,
    attempted() { return JSON.parse(fs.readFileSync(path.join(dir,'attempted.json'),'utf8')); },
    pending(id) { return JSON.parse(fs.readFileSync(pendingPermissionFile(dir,id),'utf8')); },
    reply(id, decision) { fs.writeFileSync(path.join(dir,'permission-'+id+'.json'),JSON.stringify({operationId:'permission-decision',decision})); },
    cancel() { fs.writeFileSync(path.join(dir,'cancel.json'),'{}'); },
  };
}

test('DSH ACP starts and resumes the original session with only its streamed text', async t => {
  for (const sessionId of [undefined, 'owned-acp']) {
    const f = fixture(t, 'ok', sessionId);
    await f.execute();
    const bind = f.wire().find(row => row.method === (sessionId ? 'session/resume' : 'session/new'));
    assert.deepEqual(bind.params, { cwd:f.workspace, mcpServers:[], ...(sessionId ? {sessionId} : {}) });
    assert.equal(f.wire().filter(row => row.method === 'session/prompt').length, 1);
    assert.deepEqual(f.events().find(row => row.kind === 'native'), {kind:'native',sessionId:'owned-acp'});
    assert.deepEqual(f.events().at(-1), {kind:'terminal',status:'succeeded',text:'first second'});
  }
});

test('DSH ACP refuses an altered session before prompting', async t => {
  const f = fixture(t, 'wrong-session', 'owned-acp');
  await f.execute();
  assert.equal(f.wire().some(row => row.method === 'session/prompt'), false);
  assert.equal(f.events().at(-1).status, 'failed');
  assert.equal(f.events().at(-1).code, 'CONVERSATION_CONFIG');
});

test('DSH ACP holds a disconnected prompt as unknown with one original send', async t => {
  const f = fixture(t, 'lost');
  await f.execute();
  assert.equal(f.wire().filter(row => row.method === 'session/prompt').length, 1);
  assert.equal(f.events().at(-1).kind, 'unknown');
  assert.match(f.events().at(-1).text,/原生 ACP 通道已断开/);
  assert.equal(f.events().some(row => row.kind === 'terminal'), false);
});

test('DSH ACP isolates concurrent original turns when one transport disconnects', {timeout:15000}, async t => {
  const heldTurn = {
    sessionId: 'held-acp',
    requestId: 'held-original',
    message: 'held original prompt',
    chunks: ['held first ', 'held second'],
  };
  const completedTurn = {
    sessionId: 'completed-acp',
    requestId: 'completed-original',
    message: 'completed original prompt',
    chunks: ['completed first ', 'completed second'],
  };
  const held = fixture(t, 'held-loss', heldTurn.sessionId, heldTurn);
  const completed = fixture(t, 'ok', completedTurn.sessionId, completedTurn);
  assert.notEqual(held.workspace, completed.workspace);
  const streamedEvents = turn => [
    {kind:'native',sessionId:turn.sessionId},
    {kind:'started'},
    ...turn.chunks.map(text => ({kind:'output',text,delta:true})),
  ];
  const completedEvents = [
    ...streamedEvents(completedTurn),
    {kind:'terminal',status:'succeeded',text:completedTurn.chunks.join('')},
  ];

  const running = held.execute();
  try {
    const deadline = Date.now() + 6000;
    while (held.events().filter(event => event.kind === 'output').length < heldTurn.chunks.length) {
      assert.ok(Date.now() < deadline, 'Expected both chunks from the held original');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    await completed.execute();
    assert.deepEqual(completed.events(), completedEvents);
    assert.deepEqual(held.events(), streamedEvents(heldTurn));
  } finally {
    fs.writeFileSync(path.join(held.workspace, 'disconnect.json'), '{}');
    await running;
  }

  assert.deepEqual(held.events(), [
    ...streamedEvents(heldTurn),
    {kind:'unknown',text:'原生 ACP 通道已断开，尚无可确认的终态；保留原请求，不重新派发。'},
  ]);
  assert.deepEqual(completed.events(), completedEvents);

  for (const [f, turn, closes] of [[held, heldTurn, false], [completed, completedTurn, true]]) {
    const frames = f.wire();
    assert.deepEqual(frames.map(frame => frame.method), [
      'initialize', 'session/resume', 'session/prompt', ...(closes ? ['session/close'] : []),
    ], turn.requestId);
    assert.deepEqual(frames[1].params, {cwd:f.workspace,mcpServers:[],sessionId:turn.sessionId}, turn.requestId);
    assert.deepEqual(frames[2].params, {sessionId:turn.sessionId,prompt:[{type:'text',text:turn.message}]}, turn.requestId);
    assert.deepEqual(f.attempted(), {requestId:turn.requestId,sessionId:turn.sessionId}, turn.requestId);
  }
});

test('only an explicit Hermes ACP failed turn settles as failed', async t => {
  for (const mode of ['hermes-failed', 'hermes-ambiguous', 'other-agent-error']) {
    const f = fixture(t, mode);
    await f.execute();
    assert.equal(f.wire().filter(row => row.method === 'session/prompt').length, 1);
    const outcome = f.events().at(-1);
    if (mode === 'hermes-failed') {
      assert.equal(outcome.kind, 'terminal');
      assert.equal(outcome.status, 'failed');
      assert.equal(outcome.code, 'HERMES_ACP_TURN_FAILED');
    } else {
      assert.equal(outcome.kind, 'unknown');
    }
  }
});

test('DSH ACP declines unsolicited permission and waits for the original cancel terminal', async t => {
  const f = fixture(t, 'cancel');
  await f.execute();
  const denied = f.wire().find(row => row.id === 999);
  assert.deepEqual(denied.result, {outcome:{outcome:'cancelled'}});
  const cancellations = f.wire().filter(row => row.method === 'session/cancel');
  assert.equal(cancellations.length, 1);
  assert.equal(cancellations[0].params.sessionId, 'owned-acp');
  assert.equal(f.events().at(-1).status, 'cancelled');
});

test('DSH ACP settles the original prompt when cancellation races transport closure', {timeout:15000}, async t => {
  for (const mode of ['cancel-old-response-only', 'cancel-duplicate-terminal']) {
    const f = fixture(t, mode, 'owned-acp');
    await f.execute();
    const frames = f.wire();
    const prompts = frames.filter(row => row.method === 'session/prompt');
    assert.equal(prompts.length, 1, mode);
    assert.notEqual(prompts[0].id, frames.find(row => row.method === 'session/resume').id, mode);
    assert.deepEqual(prompts[0].params, {sessionId:'owned-acp',prompt:[{type:'text',text:'original prompt'}]}, mode);
    assert.deepEqual(f.attempted(), {requestId:'original-request',sessionId:'owned-acp'}, mode);
    assert.deepEqual(frames.filter(row => row.method === 'session/cancel'), [
      {jsonrpc:'2.0',method:'session/cancel',params:{sessionId:'owned-acp'}},
    ], mode);

    const expected = mode === 'cancel-duplicate-terminal'
      ? {kind:'terminal',status:'cancelled',text:'已收到 ACP 原请求的取消终态。'}
      : {kind:'unknown',text:'原生 ACP 通道已断开，尚无可确认的终态；保留原请求，不重新派发。'};
    const events = f.events();
    assert.deepEqual(events.filter(row => row.kind === 'terminal' || row.kind === 'unknown'), [expected], mode);
    assert.deepEqual(events.filter(row => row.kind === 'output').map(row => row.text), ['first ', 'second'], mode);
  }
});

test('generic ACP loads the original ID only when the agent advertises it', async t => {
  const allowed=fixture(t,'load','owned-acp');
  await allowed.execute();
  assert.deepEqual(allowed.wire().find(row=>row.method==='session/load').params,{sessionId:'owned-acp',cwd:allowed.workspace,mcpServers:[]});
  assert.equal(allowed.events().at(-1).status,'succeeded');
  const refused=fixture(t,'no-resume','owned-acp');
  await refused.execute();
  assert.deepEqual(refused.wire().map(row=>row.method),['initialize']);
  assert.equal(refused.events().at(-1).code,'CONVERSATION_CONFIG');
});

test('ACP reports native login requirements before sending a prompt', async t => {
  const f = fixture(t, 'auth');
  await f.execute();
  assert.deepEqual(f.wire().map(row => row.method), ['initialize', 'session/new']);
  assert.equal(f.events().at(-1).status, 'failed');
  assert.equal(f.events().at(-1).code, 'ACP_AUTH_REQUIRED');
});

async function waitingPermission(f) {
  const deadline = Date.now() + 6000;
  do {
    const match = f.events().find(event => event.kind === 'permission');
    if (match) return f.pending(match.id);
    await new Promise(resolve => setTimeout(resolve, 20));
  } while (Date.now() < deadline);
  throw Error('Expected native permission request');
}

test('DSH ACP never selects permanent options for a one-time decision', {timeout:15000}, async t => {
  const f = fixture(t, 'only-persistent');
  const running = f.execute();
  const permission = await waitingPermission(f);
  assert.equal(permission.canAllowOnce,false);
  f.reply(permission.id,'reject');
  await running;
  assert.deepEqual(f.wire().find(row=>row.id===998).result,{outcome:{outcome:'cancelled'}});
  const receipt = f.events().find(row=>row.kind==='permission_receipt');
  assert.equal(receipt.state,'confirmed');
  assert.equal(receipt.operationId,'permission-decision');
});

test('DSH ACP displays the full command for a generic native PowerShell request', {timeout:15000}, async t => {
  const f = fixture(t, 'dsh-shell-permission');
  const running = f.execute();
  const permission = await waitingPermission(f);
  assert.deepEqual(permission.resources,['pwsh','echo AB_PERMISSION_TEST']);
  assert.equal(permission.canAllowOnce,true);
  f.reply(permission.id,'once');
  await running;
  assert.deepEqual(f.wire().find(row=>row.id===997).result,{outcome:{outcome:'selected',optionId:'one'}});
});

test('DSH ACP blocks approval when a native PowerShell request omits its command', {timeout:15000}, async t => {
  const f = fixture(t, 'dsh-shell-incomplete');
  const running = f.execute();
  const permission = await waitingPermission(f);
  assert.deepEqual(permission.resources,['pwsh']);
  assert.equal(permission.canAllowOnce,false);
  f.reply(permission.id,'reject');
  await running;
  assert.deepEqual(f.wire().find(row=>row.id===997).result,{outcome:{outcome:'selected',optionId:'no'}});
});

test('DSH ACP cancels the waiting permission before cancelling the original prompt', {timeout:15000}, async t => {
  const f = fixture(t, 'permission-cancel');
  const running = f.execute();
  const permission = await waitingPermission(f);
  assert.equal(permission.canAllowOnce,true);
  f.cancel();
  f.reply(permission.id,'once');
  await running;
  const frames = f.wire();
  const permissionReply = frames.findIndex(row=>row.id===998);
  const cancel = frames.findIndex(row=>row.method==='session/cancel');
  assert.ok(permissionReply >= 0 && cancel > permissionReply);
  assert.deepEqual(frames[permissionReply].result,{outcome:{outcome:'cancelled'}});
  assert.equal(f.events().at(-1).status,'cancelled');
});

test('the terminal task does not confirm a reply without an ACP write receipt', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'ab-acp-reply-receipt-'));
  const {NativeCliHost} = require('../electron/native-cli-host.cjs');
  const host = new NativeCliHost({directory,adapter:'acp'});
  t.after(() => {
    host.close();
    fs.rmSync(directory,{recursive:true,force:true});
  });
  const taskId = 'original-acp-task';
  const run = path.join(directory,'runs',taskId);
  fs.mkdirSync(run,{recursive:true});
  host.state.tasks.push({taskId,status:'running',lastSeq:0,events:[],permissions:['pending-id']});
  host.state.operations.push({taskId,kind:'reply',operationId:'uncertain-reply',requestId:'pending-id',state:'unknown'});
  fs.writeFileSync(path.join(run,'events.jsonl'),JSON.stringify({kind:'terminal',status:'succeeded',text:'response'})+'\n');
  const operation = await host.call('ipc',{op:'operation',taskId,operationId:'uncertain-reply'});
  assert.equal(operation.state,'unknown');
  assert.equal((await host.call('ipc',{op:'task',taskId})).status,'succeeded');
  assert.deepEqual(await host.call('ipc',{op:'pending',taskId}),{permissions:[],forms:[]});
});
