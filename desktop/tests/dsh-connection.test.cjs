const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const {configure, status, client, address} = require('../electron/dsh-connection.cjs');
const {NativeCliHost} = require('../electron/native-cli-host.cjs');
const {scanTools} = require('../electron/tool-discovery.cjs');
const {outcome} = require('../electron/dsh-worker.cjs');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function wait(fn) {for(let i = 0; i < 150; i++) {const r = await fn(); if(r) return r; await sleep(40);} throw Error('DSH fixture timeout');}
function sessionPage(sessions, args) {
  return {records: sessions.get(args.address.sessionId).map(event => ({type: 'event', event})), hasMore: false};
}
async function fixture(t, adapter = 'dsh-web', authStatus = 303) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-dsh-web-'));
  const sessions = new Map(), calls = []; let seq = 0, hold = false, drop = false;
  const add = (id, type, data) => sessions.get(id).push({seq: ++seq, time: Date.now(), type, data});
  const finish = (id, turn, message, reason = 'completed') => {add(id, 'assistant/message', {turn, message: {content: [{type: 'text', text: message + ' 中文 reply'}]}}); add(id, 'turn/end', {turn, reason: {kind: reason}});};
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET') { if(req.url === '/?token=synthetic-token') {res.writeHead(authStatus, {'set-cookie':'dsh-test=allowed; HttpOnly', location:'/'}); res.end();} else {res.writeHead(401);res.end();} return; }
    if(req.headers.cookie !== 'dsh-test=allowed') {res.writeHead(401);res.end();return;}
    let text = ''; for await (const part of req) text += part;
    const envelope = JSON.parse(text), method = envelope.method, parameter = method === 'session/list' ? '_request' : 'request';
    const parameters = envelope.payload?.args;
    if(!parameters || Object.keys(parameters).length !== 1 || typeof parameters[parameter] !== 'object' || parameters[parameter] === null) {
      res.setHeader('content-type','application/json');res.end(JSON.stringify({type:'server-response',rpcId:envelope.rpcId,result:{ok:false,error:{code:'gateway/bad-request'}}}));return;
    }
    const args = parameters[parameter];
    calls.push({method, args}); let value;
    if(method === 'session/list') value = {items: [...sessions.keys()].map(sessionId => ({sessionId}))};
    if(method === 'session/create') { const sessionId = 'session-' + sessions.size; sessions.set(sessionId, []); value = {sessionId}; }
    if(method === 'session/projections') value = {kind:'sequenced', asOfSeq: seq, values:{}};
    if(method === 'session/page') value = sessionPage(sessions, args);
    if(method === 'session/prompt') {
      const turn = sessions.get(args.sessionId).filter(e => e.type === 'turn/start').length + 1;
      add(args.sessionId, 'turn/start', {turn});add(args.sessionId, 'user/message', {source:{kind:'user', rpcId:args.requestId}, content:args.content});
      if(!hold) finish(args.sessionId, turn, args.content[0].text);
      value = {accepted:true};
      if(drop) {req.socket.destroy(); return;}
    }
    if(method === 'session/cancel') {const turn = sessions.get(args.sessionId).filter(e => e.type === 'turn/start').length; finish(args.sessionId, turn, '', 'aborted');value={accepted:true};}
    res.setHeader('content-type', 'application/json');res.end(JSON.stringify({type:'server-response', rpcId:envelope.rpcId, result:{ok:true,value}}));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  const item = (await configure({home:directory}, {adapter, url, token:'synthetic-token'})).items[0];
  const host = new NativeCliHost({directory:path.join(directory,'context'), adapter, executable:item.executable});
  const agent = await host.call('connect', {workspace:directory});
  t.after(async () => {
    host.close(); server.closeAllConnections();await new Promise(r=>server.close(r));
    const runs = path.join(directory,'context/runs');
    if(fs.existsSync(runs)) for(const name of fs.readdirSync(runs)) {
      const heartbeat=path.join(runs,name,'heartbeat.json');
      if(!fs.existsSync(heartbeat)) continue;
      const {pid}=JSON.parse(fs.readFileSync(heartbeat,'utf8'));
      await wait(()=>{try{process.kill(pid,0);return false;}catch{return true;}});
    }
    // Yield while Windows releases exited workers' file/directory handles.
    await fs.promises.rm(directory,{recursive:true,force:true,maxRetries:20,retryDelay:100});
  });
  return {directory, host, agent, calls, item, url, sessions, finish, hold:()=>{hold=true;}, drop:()=>{drop=true;}};
}

test('DSH reads the saved original result across two observer reconnects without replay', async t => {
  const origin = 'https://dsh.test';
  const executable = 'synthetic-dsh-connection.json';
  const sessionId = 'session-original';
  const requestId = 'request-original';
  const events = [
    {seq: 1, type: 'turn/start', data: {turn: 1}},
    {seq: 2, type: 'user/message', data: {source: {kind: 'user', rpcId: 'earlier-request'}}},
    {seq: 3, type: 'turn/end', data: {turn: 1, reason: {kind: 'completed'}}},
    {seq: 4, type: 'turn/start', data: {turn: 2}},
    {seq: 5, type: 'user/message', data: {source: {kind: 'user', rpcId: requestId}}},
  ];
  const sessions = new Map([[sessionId, events]]);
  const pageReads = [];
  let outage = null;

  t.mock.method(fs, 'readFileSync', (file, encoding) => {
    assert.equal(file, executable);
    assert.equal(encoding, 'utf8');
    return JSON.stringify({adapter: 'dsh-web', origin, token: 'synthetic-token'});
  });
  const fetchDsh = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.origin, origin);
    if (url.pathname === '/') {
      assert.equal(url.search, '?token=synthetic-token');
      assert.equal(options.redirect, 'manual');
      if (outage === 'auth') throw new TypeError('synthetic DSH authentication outage');
      return new Response(null, {status: 303, headers: {'set-cookie': 'dsh-test=allowed; HttpOnly'}});
    }

    assert.equal(url.pathname, '/api/session/page');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.cookie, 'dsh-test=allowed');
    assert.equal(options.headers.origin, origin);
    const {rpcId, method, payload} = JSON.parse(options.body);
    assert.equal(method, 'session/page');
    const args = payload.args.request;
    pageReads.push(args);
    if (outage === 'page') throw new TypeError('synthetic DSH page outage');
    return Response.json({type: 'server-response', rpcId, result: {ok: true, value: sessionPage(sessions, args)}});
  });

  const readOriginal = async () => {
    const connection = await client(executable, origin);
    const page = await connection.rpc('session/page', {address: {sessionId}});
    return outcome(page.records.map(record => record.event), requestId, 3);
  };
  assert.equal((await readOriginal()).reason, undefined);

  outage = 'auth';
  await assert.rejects(readOriginal(), {code: 'DSH_OFFLINE'});
  assert.equal(fetchDsh.mock.callCount(), 3);
  assert.deepEqual(pageReads, [{address: {sessionId}}]);

  events.push(
    {seq: 6, type: 'assistant/message', data: {turn: 2, message: {content: [{type: 'text', text: 'original reply'}]}}},
    {seq: 7, type: 'turn/end', data: {turn: 2, reason: {kind: 'completed'}}},
  );
  outage = null;
  const savedOriginal = structuredClone(await readOriginal());
  assert.ok(savedOriginal.reason, 'the original turn must settle after reconnect');
  assert.equal(fetchDsh.mock.callCount(), 5);
  assert.deepEqual(pageReads, [{address: {sessionId}}, {address: {sessionId}}]);

  events.push(
    {seq: 8, type: 'turn/start', data: {turn: 3}},
    {seq: 9, type: 'user/message', data: {source: {kind: 'user', rpcId: 'newer-request'}}},
    {seq: 10, type: 'assistant/message', data: {turn: 3, message: {content: [{type: 'text', text: 'newer reply'}]}}},
    {seq: 11, type: 'turn/end', data: {turn: 3, reason: {kind: 'completed'}}},
  );

  for (const [stage, code] of [['page', 'DSH_TRANSPORT'], ['auth', 'DSH_OFFLINE']]) {
    outage = stage;
    await assert.rejects(readOriginal(), {code});
    outage = null;
    assert.deepEqual(await readOriginal(), savedOriginal);
  }

  const calls = fetchDsh.mock.calls;
  const rpcMethods = calls
    .filter(call => call.arguments[0].pathname !== '/')
    .map(call => JSON.parse(call.arguments[1].body).method);
  assert.deepEqual(rpcMethods.filter(method => ['session/create', 'session/prompt', 'session/cancel'].includes(method)), []);
  assert.deepEqual(calls.map(call => call.arguments[0].pathname), [
    '/', '/api/session/page',
    '/',
    '/', '/api/session/page',
    '/', '/api/session/page',
    '/', '/api/session/page',
    '/',
    '/', '/api/session/page',
  ]);
  assert.deepEqual(pageReads, Array(5).fill({address: {sessionId}}));
});

for(const adapter of ['dsh-desktop', 'dsh-web']) test(adapter + ' authenticates, discovers, runs and continues the original Session without configuration overrides or duplicate prompts', async t => {
  const f = await fixture(t, adapter);
  const found = await scanTools({home:f.directory,environment:{PATH:''},candidates:{claude:[],codex:[],opencode:[],hermes:[],pi:[],dsh:[]}});
  assert.equal(found.length,1);assert.equal(found[0].healthy,true);assert.equal(found[0].adapter,adapter);
  const input = {op:'submit',agentId:f.agent.agentId,requestId:'one',message:'literal $(no-shell) `x`'};
  const first=await f.host.call('ipc', input);
  const result=await wait(async()=>{const r=await f.host.call('ipc',{op:'task',taskId:first.taskId});return r.status==='succeeded'&&r;});
  assert.match(result.result.message,/中文 reply/);
  assert.equal((await f.host.call('ipc',input)).taskId,first.taskId);
  f.host.close();const observer = new NativeCliHost({directory:path.join(f.directory,'context'),adapter,executable:f.item.executable});t.after(()=>observer.close());
  const next=await observer.call('ipc',{op:'continue',conversationId:first.conversationId,requestId:'two',message:'next'});
  const second=await wait(async()=>{const r=await observer.call('ipc',{op:'task',taskId:next.taskId});return r.status==='succeeded'&&r;});
  assert.equal(second.native.sessionId,result.native.sessionId);
  assert.equal(f.calls.filter(c=>c.method==='session/create').length,1);
  assert.equal(f.calls.filter(c=>c.method==='session/prompt').length,2);
  assert(!JSON.stringify(await observer.call('snapshot')).includes('synthetic-token'));
  assert(!JSON.stringify(status({home:f.directory})).includes('synthetic-token'));
  assert(f.calls.every(c=>!['session/selectModel','credentials/set'].includes(c.method)));
});
test('DSH cancellation receipt waits for the original turn aborted event', async t => {
  const f=await fixture(t);f.hold();const first=await f.host.call('ipc',{op:'submit',agentId:f.agent.agentId,requestId:'cancel-me',message:'wait'});
  await wait(()=>f.calls.some(c=>c.method==='session/prompt'));
  assert.equal((await f.host.call('ipc',{op:'cancel',taskId:first.taskId,operationId:'cancel-original'})).state,'unknown');
  await wait(async()=> (await f.host.call('ipc',{op:'task',taskId:first.taskId})).status==='cancelled');
  assert.equal((await f.host.call('ipc',{op:'operation',operationId:'cancel-original'})).state,'confirmed');
  assert.equal(f.calls.filter(c=>c.method==='session/cancel').length,1);
});
test('DSH dropped prompt response remains occupied and recovers by reading original request without replay', async t => {
  const f=await fixture(t);f.drop();const first=await f.host.call('ipc',{op:'submit',agentId:f.agent.agentId,requestId:'lost',message:'once'});
  await wait(async()=> (await f.host.call('ipc',{op:'task',taskId:first.taskId})).status==='unknown');
  await assert.rejects(f.host.call('ipc',{op:'submit',agentId:f.agent.agentId,requestId:'replacement',message:'again'}),{code:'AGENT_BUSY'});
  const job=path.join(f.directory,'context','runs',first.taskId);
  await wait(()=>{try{process.kill(JSON.parse(fs.readFileSync(path.join(job,'heartbeat.json'))).pid,0);return false;}catch{return true;}});
  assert.equal((await f.host.call('ipc',{op:'reconcile',taskId:first.taskId,operationId:'read-original'})).state,'unknown');
  await wait(async()=> (await f.host.call('ipc',{op:'request',requestId:'lost'})).status==='succeeded');
  assert.equal(f.calls.filter(c=>c.method==='session/prompt').length,1);
  assert.equal((await f.host.call('ipc',{op:'operation',operationId:'read-original'})).state,'confirmed');
});
test('DSH connection identity and secret handling reject unsafe URLs and never redirect credentials', async t => {
  const f=await fixture(t);
  for(const url of ['file:///tmp/a','http://example.com/','http://user:secret@localhost/','http://localhost/api','http://localhost/?wrong=x']) assert.throws(()=>address(url),{code:'INVALID_INPUT'});
  await configure({home:f.directory},{adapter:'dsh-web',url:f.url,token:'invalid'});
  await assert.rejects(client(f.item.executable),{code:'DSH_AUTH'});
  assert(!JSON.stringify(status({home:f.directory})).includes('invalid'));
  await configure({home:f.directory},{adapter:'dsh-web',url:f.url,enabled:false});
  assert.equal(status({home:f.directory}).items[0].enabled,false);
});

test('DSH credential saves await private-directory verification and leave no connection on timeout', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-dsh-acl-'));
  t.after(() => fs.rmdirSync(home));

  let rejectVerification;
  const verification = new Promise((_, reject) => { rejectVerification = reject; });
  const privateDirectory = require('../electron/private-directory.cjs');
  const initialize = t.mock.method(privateDirectory, 'ensurePrivateDirectoryAsync', () => verification);
  const save = configure({home}, {adapter:'dsh-web', url:'http://127.0.0.1:3080/', token:'synthetic-token'});
  const denied = assert.rejects(save, {code:'PRIVATE_DIRECTORY_TIMEOUT'});

  assert.equal(initialize.mock.callCount(), 1);
  assert.deepEqual(initialize.mock.calls[0].arguments, [
    path.join(home, '.agentbridge', 'dsh-connections'),
    {timeoutMs:30000},
  ]);
  assert.deepEqual(status({home}).items, []);
  rejectVerification(Object.assign(new Error('controlled ACL timeout'), {code:'PRIVATE_DIRECTORY_TIMEOUT'}));
  await denied;
  assert.deepEqual(fs.readdirSync(home), []);
});

test('DSH native authentication accepts cookie-bearing 302 and 303 only, without following redirects', async t => {
  for(const statusCode of [302,303,301,307,308,200]) {
    const f=await fixture(t,'dsh-web',statusCode);
    if([302,303].includes(statusCode)) assert.equal((await client(f.item.executable)).origin,new URL(f.url).origin);
    else await assert.rejects(client(f.item.executable),{code:'DSH_AUTH'});
    assert.equal(f.calls.length,0,'authentication must never follow into Session RPC or redirect target');
  }
});
test('DSH read-only observer launch failure cannot settle an already dispatched unknown execution', async t => {
  const f=await fixture(t);f.drop();const first=await f.host.call('ipc',{op:'submit',agentId:f.agent.agentId,requestId:'lost-observer',message:'once'});
  await wait(async()=> (await f.host.call('ipc',{op:'task',taskId:first.taskId})).status==='unknown');
  const heartbeat=path.join(f.directory,'context','runs',first.taskId,'heartbeat.json');
  await wait(()=>{try{process.kill(JSON.parse(fs.readFileSync(heartbeat)).pid,0);return false;}catch{return true;}});
  const mkdir=fs.mkdirSync;
  fs.mkdirSync=(directory,...args)=>{if(String(directory).includes('native-'))throw Object.assign(Error('controlled observer launch failure'),{code:'EPERM'});return mkdir(directory,...args);};
  try {assert.equal((await f.host.call('ipc',{op:'reconcile',taskId:first.taskId,operationId:'observe-once'})).state,'unknown');}
  finally {fs.mkdirSync=mkdir;}
  assert.equal((await f.host.call('ipc',{op:'request',requestId:'lost-observer'})).status,'unknown');
  assert.equal(f.calls.filter(c=>c.method==='session/prompt').length,1);
});
test('DSH never settles from old turns, another request, or a completed receipt', () => {
  const rows=[{seq:1,type:'turn/start',data:{turn:1}},{seq:2,type:'user/message',data:{source:{rpcId:'foreign'}}},{seq:3,type:'turn/end',data:{turn:1,reason:{kind:'completed'}}}];
  assert.equal(outcome(rows,'original',0).reason,undefined);
  assert.equal(outcome(rows,'foreign',3).reason,undefined);
  assert.equal(outcome([{seq:1,type:'user/message',data:{source:{rpcId:'original'}}}], 'original',0).reason,undefined);
});

test('DSH preserves output-limit results across a later successful turn', () => {
  for (const reason of ['max-tokens', 'unknown']) {
    for (const answer of ['', 'partial']) {
      const rows = [
        {seq: 4, type: 'turn/start', data: {turn: 2}},
        {seq: 5, type: 'user/message', data: {source: {kind: 'user', rpcId: 'limited'}}},
      ];
      if (answer) {
        rows.push({seq: 6, type: 'assistant/message', data: {turn: 2, message: {content: [{type: 'text', text: answer}]}}});
      }
      assert.deepEqual(outcome(rows, 'limited', 3), {matched: true, answer, reason: undefined});

      rows.push({seq: 7, type: 'turn/end', data: {turn: 2, reason: {kind: reason}}});
      const original = {matched: true, answer, reason};
      assert.deepEqual(outcome(rows, 'limited', 3), original);

      rows.push(
        {seq: 8, type: 'turn/start', data: {turn: 3}},
        {seq: 9, type: 'user/message', data: {source: {kind: 'user', rpcId: 'later'}}},
        {seq: 10, type: 'assistant/message', data: {turn: 3, message: {content: [{type: 'text', text: 'complete reply'}]}}},
        {seq: 11, type: 'turn/end', data: {turn: 3, reason: {kind: 'completed'}}},
      );
      assert.deepEqual(outcome(rows, 'limited', 3), original);
      assert.deepEqual(outcome(rows, 'later', 7), {matched: true, answer: 'complete reply', reason: 'completed'});
      assert.deepEqual(outcome(rows, 'limited', 3), original);
      assert.deepEqual(outcome(rows, 'limit', 3), {matched: false, answer: '', reason: undefined});
    }
  }
});

test('installed Windows Desktop is discoverable without CLI or token, with configuration guidance', async t => {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'ab-desktop-install-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const local=path.join(home,'Local'),app=path.join(local,'Programs/DSH Desktop');
  fs.mkdirSync(path.join(app,'resources/app'),{recursive:true});
  const executable=path.join(app,'DSH Desktop.exe');fs.writeFileSync(executable,'must never launch');
  fs.writeFileSync(path.join(app,'resources/app/package.json'),JSON.stringify({name:'dsh-plugin-desktop',version:'2.0.18'}));
  const options={home,platform:'win32',environment:{Path:'',LOCALAPPDATA:local},candidates:{claude:[],codex:[],opencode:[],hermes:[],pi:[],dsh:[]}};
  const items=await scanTools(options);assert.equal(items.length,1);assert.equal(items[0].adapter,'dsh-desktop');
  assert.equal(items[0].executable,executable);assert.equal(items[0].version,'2.0.18');assert.equal(items[0].healthy,false);assert.equal(items[0].errorCode,'DSH_CONNECTION_REQUIRED');assert.match(items[0].error,/连接 token/);
  await configure({home},{adapter:'dsh-desktop',url:'http://127.0.0.1:12345/',token:'synthetic-token',enabled:false});
  assert.deepEqual(await scanTools(options),[],'disabled service must not reappear as an unconfigured installation');
});

test('an initialized DSH NEXT profile is discoverable outside regular app installation paths', async t => {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'ab-next-profile-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const roaming=path.join(home,'roaming'),state=path.join(roaming,'DSH NEXT','home'),data=path.join(home,'custom-next');
  const profile=path.join(data,'profiles','desktop');
  const options={home,platform:'win32',environment:{Path:'',APPDATA:roaming,LOCALAPPDATA:path.join(home,'local')},candidates:{claude:[],codex:[],opencode:[],hermes:[],pi:[],dsh:[]}};
  assert.deepEqual(await scanTools(options),[]);
  fs.mkdirSync(state,{recursive:true});fs.mkdirSync(profile,{recursive:true});
  fs.writeFileSync(path.join(state,'desktop-next-location.json'),JSON.stringify({home:data}));
  fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify({dsh:{profile:{bundles:['@deepseek-ai/dsh-web-app']}}}));
  const items=await scanTools(options);
  assert.deepEqual(items.map(({adapter,name,healthy,executionSupported,errorCode}) =>
    [adapter,name,healthy,executionSupported,errorCode]), [
    ['dsh-acp','DSH ACP',false,false,'DSH_ACP_UNAVAILABLE'],
    ['dsh-next','DSH NEXT',false,false,'DSH_NEXT_INSTALLATION'],
  ]);
  assert(items.every(item=>item.executable===path.join(profile,'cordis.patch.yml')));
  await configure({home},{adapter:'dsh-desktop',url:'http://127.0.0.1:12345/',token:'synthetic-token',enabled:false});
  assert.deepEqual(await scanTools(options),[]);
});

test('installed DSH NEXT and DSH ACP are verified separately without launching', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-next-install-'));
  t.after(() => fs.rmSync(home, {recursive:true, force:true}));
  const app = path.join(home, 'custom', 'DSH NEXT');
  const executable = path.join(app, 'DSH NEXT.exe');
  fs.mkdirSync(path.join(app, 'resources'), {recursive:true});
  fs.writeFileSync(executable, 'discovery must not start this executable');
  const archive = path.join(app, 'resources', 'app.asar');
  const acp = JSON.stringify({name:'@deepseek-ai/dsh-acp', version:'2.0.23'});
  const acpApp = JSON.stringify({name:'@deepseek-ai/dsh-acp-app', version:'2.0.23'});
  function writeArchive(appManifest = acpApp, acpManifest = acp, entry = ' ', packageName = 'dsh-desktop-next') {
    const payload = [];
    let offset = 0;
    const pack = value => {
      if (typeof value !== 'string') return value;
      const bytes = Buffer.from(value);
      const file = {size:bytes.length, offset:String(offset)};
      offset += bytes.length;
      payload.push(bytes);
      return file;
    };
    const packageFiles = value => value === null ? {} : {'package.json':pack(value)};
    const files = {
      ...packageFiles(JSON.stringify({name:packageName, version:'2.0.23-next'})),
      lib:{files:entry === null ? {} : {'desktop-cli.js':pack(entry)}},
      node_modules:{files:{'@deepseek-ai':{files:{
        'dsh-acp':{files:packageFiles(acpManifest)},
        'dsh-acp-app':{files:packageFiles(appManifest)},
      }}}},
    };
    const header = Buffer.from(JSON.stringify({files}));
    const prefix = Buffer.alloc(16), padding = Buffer.alloc((4 - header.length % 4) % 4);
    prefix.writeUInt32LE(4, 0);
    prefix.writeUInt32LE(8 + header.length + padding.length, 4);
    prefix.writeUInt32LE(4 + header.length + padding.length, 8);
    prefix.writeUInt32LE(header.length, 12);
    fs.writeFileSync(archive, Buffer.concat([prefix, header, padding, ...payload]));
  }
  const options = {home, platform:'win32', environment:{Path:'', APPDATA:path.join(home, 'roaming'), LOCALAPPDATA:path.join(home, 'local')}, candidates:{claude:[], codex:[], opencode:[], hermes:[], pi:[], dsh:[], 'dsh-next':[executable]}};
  const {launch} = require('../electron/dsh-next-runtime.cjs');
  const next = {adapter:'dsh-next', name:'DSH NEXT', version:'2.0.23-next', executable:fs.realpathSync(executable), healthy:true};
  const acpRow = {...next, adapter:'dsh-acp', name:'DSH ACP'};
  const unavailable = error => ({
    ...acpRow, healthy:false, executionSupported:false, errorCode:'DSH_ACP_UNAVAILABLE', error,
  });
  const entryError = '未能验证原生执行入口，请核对 DSH NEXT 安装后重新扫描。';
  const coreError = '未能验证 DSH ACP 核心组件，请核对安装后重新扫描。';
  const appError = '未能验证 DSH ACP 应用组件，请核对安装后重新扫描。';
  const bothError = '未能验证两个 DSH ACP 组件，请核对安装后重新扫描。';
  const unavailableNext = {...next, healthy:false, executionSupported:false, errorCode:'DSH_NEXT_INSTALLATION',
    error:'无法验证 DSH NEXT 的原生执行入口，请核对安装后重新扫描。'};
  const headlessArgs = ['--profile', 'headless'], acpArgs = ['--profile', 'acp'];
  const entry = path.join(path.dirname(next.executable), 'resources', 'app.asar', 'lib', 'desktop-cli.js');

  writeArchive();
  assert.deepEqual(await scanTools(options), [acpRow, next]);
  assert.deepEqual(launch(executable, headlessArgs, home, {}).args, [entry, ...headlessArgs]);
  assert.deepEqual(launch(executable, acpArgs, home, {}).args, [entry, ...acpArgs]);

  const unpacked = {unpacked:true, size:Buffer.byteLength(acpApp)};
  for (const [appManifest, acpManifest, error] of [
    [acpApp, null, coreError],
    [acpApp, acpApp, coreError],
    [null, acp, appError],
    [unpacked, acp, appError],
    [acp, acp, appError],
    ['{', acp, appError],
    [acpApp.padEnd(65537), acp, appError],
    [{size:1, offset:'4294967296'}, acp, appError],
    [{link:'node_modules/@deepseek-ai/dsh-acp/package.json'}, acp, appError],
    ['{', acpApp, bothError],
  ]) {
    writeArchive(appManifest, acpManifest);
    assert.deepEqual(await scanTools(options), [unavailable(error), next]);
    assert.deepEqual(launch(executable, headlessArgs, home, {}).args, [entry, ...headlessArgs]);
    assert.throws(() => launch(executable, acpArgs, home, {}), {code:'TOOL_LAUNCHER'});
  }

  writeArchive(unpacked);
  const folder = path.join(archive + '.unpacked', 'node_modules', '@deepseek-ai', 'dsh-acp-app');
  fs.mkdirSync(folder, {recursive:true});
  fs.writeFileSync(path.join(folder, 'package.json'), acpApp);
  assert.deepEqual(await scanTools(options), [acpRow, next]);
  assert.deepEqual(launch(executable, acpArgs, home, {}).args, [entry, ...acpArgs]);
  fs.renameSync(folder, folder + '-alias');
  fs.symlinkSync(folder + '-alias', folder, 'junction');
  assert.deepEqual(await scanTools(options), [unavailable(appError), next]);
  assert.throws(() => launch(executable, acpArgs, home, {}), {code:'TOOL_LAUNCHER'});

  const unpackedEntry = {unpacked:true, size:1};
  for (const [appManifest, acpManifest, cliEntry] of [
    [acpApp, acp, null], [null, null, null], [acpApp, acp, unpackedEntry],
  ]) {
    writeArchive(appManifest, acpManifest, cliEntry);
    assert.deepEqual(await scanTools(options), [unavailable(entryError), unavailableNext]);
    assert.throws(() => launch(executable, headlessArgs, home, {}), {code:'TOOL_LAUNCHER'});
    assert.throws(() => launch(executable, acpArgs, home, {}), {code:'TOOL_LAUNCHER'});
  }
  const physicalEntry = path.join(archive + '.unpacked', 'lib', 'desktop-cli.js');
  fs.mkdirSync(path.dirname(physicalEntry), {recursive:true});
  fs.writeFileSync(physicalEntry, ' ');
  assert.deepEqual(await scanTools(options), [acpRow, next]);
  assert.deepEqual(launch(executable, acpArgs, home, {}).args, [entry, ...acpArgs]);

  writeArchive(acpApp, acp, ' ', 'unrelated');
  assert.deepEqual(await scanTools(options), []);
  assert.throws(() => launch(executable, acpArgs, home, {}), {code:'TOOL_LAUNCHER'});
  assert.deepEqual(status(options).items, []);
});

test('Linux Web profile is a configuration hint without reading native credentials or launching dsh', async t => {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'ab-web-install-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  for(const custom of [false,true]) {
    const root=custom?path.join(home,'custom-dsh'):path.join(home,'.dsh'),profile=path.join(root,'profiles/web');
    fs.mkdirSync(profile,{recursive:true});fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify({name:'dsh-profile-web'}));
    const options={home,platform:'linux',environment:{PATH:'',...(custom?{DSH_HOME:root}:{})},candidates:{claude:[],codex:[],opencode:[],hermes:[],pi:[],dsh:[]}};
    const items=await scanTools(options);assert.equal(items.length,1);assert.equal(items[0].adapter,'dsh-web');assert.equal(items[0].healthy,false);assert.equal(items[0].errorCode,'DSH_CONNECTION_REQUIRED');
    assert.equal(items[0].executable,path.join(profile,'package.json'));assert.match(items[0].error,/本机器.*连接 token/);
    fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify({name:'unrelated'}));
    assert.deepEqual(await scanTools(options),[]);
  }
  fs.writeFileSync(path.join(home,'.dsh/profiles/web/package.json'),JSON.stringify({name:'dsh-profile-web'}));
  await configure({home},{adapter:'dsh-web',url:'http://127.0.0.1:12345/',token:'synthetic-token',enabled:false});
  const items=await scanTools({home,platform:'linux',environment:{PATH:''},candidates:{claude:[],codex:[],opencode:[],hermes:[],pi:[],dsh:[]}});
  assert.deepEqual(items,[],'disabled service must not reappear as a profile hint');
});
test('DSH damaged connection is isolated from other discovered tools and secrets never enter coordinator journals', async t => {
  const f = await fixture(t);
  fs.writeFileSync(f.item.executable, '{broken');
  const found = await scanTools({home:f.directory,environment:{PATH:''},candidates:{claude:[],codex:[],opencode:[],hermes:[],pi:[],dsh:[]}});
  assert.equal(found.length, 1); assert.equal(found[0].healthy, false);
  const {MachineHost} = require('../electron/machine-host.cjs');
  const {AgentNetwork} = require('../electron/agent-network.cjs');
  const {createCoordinatorService} = require('../electron/coordinator-service.cjs');
  const home = path.join(f.directory,'private-home');
  const directory = path.join(f.directory,'coordinator');
  const network = new AgentNetwork({directory, platform:'linux', createHost:()=>new MachineHost({directory:path.join(directory,'machine'),home,legacy:{close(){}}})});
  const service = createCoordinatorService({directory, network, teamTickMs:600000});t.after(()=>service.close());
  const machineId = network.catalog.localMachineId;
  const result = await service.call({method:'dsh.configure', params:{machineId,adapter:'dsh-web',url:f.url,token:'synthetic-new-token'}});
  assert.equal(result.ok,true);assert(!JSON.stringify(result).includes('synthetic-new-token'));
  const check = await service.call({method:'dsh.status',params:{machineId}});assert.equal(check.result.items.length,1);
  for(const name of ['pending.json','runtime.json','machine-history.json','network.json']) if(fs.existsSync(path.join(directory,name))) assert(!fs.readFileSync(path.join(directory,name),'utf8').includes('synthetic-new-token'));
  assert.equal((await service.call({method:'dsh.status',params:{machineId:'foreign'}})).ok,false);
});
