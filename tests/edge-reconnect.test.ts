import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, promises as fs} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn, type ChildProcess} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';
import {WebSocketServer, type WebSocket} from 'ws';
import {initDemo, loadConfig, type EdgeConfig} from '../src/config.js';
import {envelope, type WireMessage} from '../src/protocol.js';
import {EdgeJournal} from '../src/storage/edge-journal.js';

async function createReconnectFixture(configure?: (config: EdgeConfig) => void) {
  const root = mkdtempSync(resolve(tmpdir(),'ab-edge-ack-timeout-')), directory = resolve(root,'demo');
  initDemo(directory);
  const config = loadConfig(resolve(directory,'edge-a.json'),'edge');
  config.heartbeatMs = 100;
  config.agents = config.agents.map(agent => ({...agent,delayMs:20}));
  configure?.(config);
  const server = new WebSocketServer({port:0,host:'127.0.0.1'});
  await new Promise<void>(done => server.once('listening',done));
  config.hubUrl = 'http://127.0.0.1:' + (server.address() as {port:number}).port;
  const file = resolve(root,'controlled-edge.json');
  writeFileSync(file,JSON.stringify(config),{mode:0o600,flag:'wx'});
  let child: ChildProcess | undefined, stderr = '';
  let exited: Promise<void> = Promise.resolve();
  const until = async (probe:()=>boolean|Promise<boolean>, label:string, timeout=12000) => {
    const deadline = Date.now()+timeout;
    while(Date.now()<deadline) {if(await probe()) return; await delay(20);}
    assert.fail(label + '; ' + stderr);
  };
  return {
    config, server, until,
    start() {
      const compiled = import.meta.url.endsWith('.js');
      const childModule = fileURLToPath(new URL(compiled?'./edge-timeout-child.js':'./edge-timeout-child.ts',import.meta.url));
      child = spawn(process.execPath,[...(compiled?[]:['--import','tsx']),childModule,file],{windowsHide:true,stdio:['ignore','ignore','pipe','ipc']});
      child.stderr!.on('data',part => {stderr += part.toString();});
      exited = new Promise<void>(done => child!.once('close',() => done()));
      child.once('error',error => {stderr += error.message;});
      return child;
    },
    async stop() {
      child!.send({op:'stop'});
      await Promise.race([exited,delay(2000)]);
      assert.equal(child!.exitCode,0,stderr);
    },
    async close() {
      if(child && child.exitCode===null && child.signalCode===null) {child.kill('SIGKILL');await exited;}
      for(const client of server.clients) client.terminate();
      await new Promise<void>(done => server.close(() => done()));
      await fs.rm(root,{recursive:true,force:true,maxRetries:8,retryDelay:100});
    },
  };
}

function acknowledge(socket: WebSocket, message: WireMessage) {
  socket.send(JSON.stringify({...envelope(),type:'message.ack',payload:{ackedMessageId:message.messageId}}));
}

test('an event ACK timeout yields to reconnect, preserves the original outbox and invokes its task only once', {timeout:30000}, async t => {
  const fixture = await createReconnectFixture();
  const {config,server,until} = fixture;
  const execution = {taskId:randomUUID(),executionId:randomUUID(),conversationId:randomUUID(),targetAgent:'mock-a',message:'invoke once across an event ACK timeout'};
  const submission = {...envelope(),type:'task.submit',payload:execution};
  const deliveries: {generation:number;seq:number}[] = [];
  let registrations = 0;
  const snapshots = new Map<string,(value:{outbox:number})=>void>();
  server.on('connection',socket => {
    const generation = registrations + 1;
    socket.on('message',raw => {
      const message = JSON.parse(raw.toString()) as WireMessage;
      if (message.type === 'agent.register') {
        registrations++;
        acknowledge(socket,message);
        // Submit the exact same original envelope again after reconnect. Its
        // durable execution must not be invoked a second time.
        socket.send(JSON.stringify(submission));
      }
      if (message.type === 'task.event') {
        deliveries.push({generation,seq:message.payload.seq});
        // Keep the first transport open and deliberately lose its event ACK.
        if (generation > 1) acknowledge(socket,message);
      }
    });
    socket.on('error',() => {});
  });
  try {
    const child = fixture.start();
    child.on('message',(message:{id?:string;outbox:number}) => {if(message.id) snapshots.get(message.id)?.(message);});
    await until(() => deliveries.length>0,'original event was not sent');
    await until(() => registrations>=2,'ACK timeout starved the close/reconnect callbacks');
    await until(async () => {
      const id=randomUUID();
      const response = new Promise<{outbox:number}>(done => snapshots.set(id,done));
      child!.send({op:'snapshot',id});
      const result=await Promise.race([response,delay(1000).then(()=>undefined)]);
      snapshots.delete(id); return result?.outbox===0;
    },'original outbox was not acknowledged');
    assert.equal(registrations,2);
    assert.equal(deliveries.filter(item => item.seq===1).length,2);
    const replay = deliveries.filter(item => item.generation===2).map(item => item.seq);
    assert.deepEqual(replay,Array.from({length:replay.length},(_,index)=>index+1));
    await fixture.stop();
    const db = new DatabaseSync(resolve(config.dataDir,'edge.sqlite'),{readOnly:true});
    try {
      const executions = db.prepare('SELECT task_id,execution_id,invocations,phase,seq,ack_seq FROM executions');
      const rows = executions.all();
      assert.equal(rows.length,1);
      assert.equal(rows[0]!.task_id,execution.taskId);assert.equal(rows[0]!.execution_id,execution.executionId);
      assert.equal(rows[0]!.invocations,1);assert.equal(rows[0]!.phase,'terminal');
      assert.equal(rows[0]!.ack_seq,rows[0]!.seq);
      t.diagnostic('Original execution invoked once; contiguous event replay acknowledged after two transports.');

      await t.test('a reopened journal ignores a duplicate ACK for the first replayed event', () => {
        const seq = 1;
        assert.equal(replay[0], seq);
        const event = db.prepare('SELECT data FROM events WHERE execution_id=? AND seq=?');
        const persisted = event.get(execution.executionId, seq);
        assert.ok(persisted);
        const journal = new EdgeJournal(config.dataDir);
        try {
          assert.deepEqual(journal.outbox(), []);
          journal.acknowledge(execution.executionId, seq);
          assert.deepEqual(journal.outbox(), []);
          assert.deepEqual(event.get(execution.executionId, seq), persisted);
          assert.deepEqual(executions.all(), rows);
        } finally {journal.close();}
      });
    } finally {db.close();}
  } finally {
    await fixture.close();
  }
});

test('interleaved originals resume independently across a loopback reconnect', {timeout:30000}, async () => {
  const original = (targetAgent: string) => ({
    ...envelope(),type:'task.submit',payload:{
      taskId:randomUUID(),executionId:randomUUID(),conversationId:randomUUID(),targetAgent,
      message:`Complete the original task on ${targetAgent}`,
    }});
  const first = original('mock-a'), second = original('mock-b');
  const originals = [first,second];
  const fixture = await createReconnectFixture(config => {
    const mock = config.agents.find(agent => agent.agentId === first.payload.targetAgent);
    assert.ok(mock);
    config.agents = [{...mock,delayMs:500},{...mock,agentId:second.payload.targetAgent,delayMs:20}];
  });
  const {server,config,until} = fixture;
  type OriginalEvent = Extract<WireMessage,{type:'task.event'}>;
  type EventPayload = OriginalEvent['payload'] & Pick<OriginalEvent,'taskId'|'executionId'>;
  const deliveries: {generation:number;payload:EventPayload}[] = [];
  const receipts = new Set<string>();
  let generations = 0, firstAck = 0, interrupted: WebSocket | undefined;
  server.on('connection',socket => {
    const generation = ++generations;
    let registered = false;
    socket.on('message',raw => {
      const message = JSON.parse(raw.toString()) as WireMessage;
      if (message.type === 'agent.register') {
        acknowledge(socket,message);
        if (!registered) {
          registered = true;
          for (const submission of generation === 1 ? [first] : originals) socket.send(JSON.stringify(submission));
        }
      }
      if (generation === 2 && message.type === 'message.ack') receipts.add(message.payload.ackedMessageId);
      if (message.type !== 'task.event') return;
      const payload = {taskId:message.taskId,executionId:message.executionId,...message.payload};
      deliveries.push({generation,payload});
      if (generation === 1 && (interrupted || payload.executionId === second.payload.executionId)) {
        interrupted = socket;
        return;
      }
      acknowledge(socket,message);
      if (generation === 1 && payload.executionId === first.payload.executionId) {
        firstAck = payload.seq;
        if (payload.seq === 1) socket.send(JSON.stringify(second));
      }
    });
    socket.on('error',() => {});
  });

  try {
    fixture.start();
    await until(() => interrupted !== undefined,'second original did not reach the first transport');
    const db = new DatabaseSync(resolve(config.dataDir,'edge.sqlite'),{readOnly:true});
    try {
      const states = db.prepare('SELECT task_id,execution_id,agent_id,payload,invocations,phase,seq,ack_seq FROM executions ORDER BY rowid');
      const events = db.prepare('SELECT seq,data FROM events WHERE execution_id=? AND seq<=? ORDER BY seq');
      let source = states.all();
      await until(() => {
        source = states.all();
        return source.length === 2 && source[0]!.ack_seq === firstAck &&
          source.every(row => Number(row.seq) > Number(row.ack_seq));
      },'both originals did not have durable pending events before disconnect');
      assert.equal(generations,1);
      assert.ok(Number(source[0]!.ack_seq) > 0);
      assert.equal(source[1]!.ack_seq,0);
      const originalEvents = source.map(row => events.all(String(row.execution_id),Number(row.seq)));
      interrupted!.terminate();

      await until(() => {
        const rows = states.all();
        return originals.every(submission => receipts.has(submission.messageId)) &&
          rows.length === 2 && rows.every(row => row.phase === 'terminal' && row.ack_seq === row.seq);
      },'redelivered submissions or original event streams were not acknowledged');
      await fixture.stop();
      assert.equal(generations,2);
      const final = states.all();
      assert.equal(final.length,2);
      assert.equal(deliveries[0]?.payload.executionId,first.payload.executionId);
      assert.ok(deliveries.every(({payload}) => originals.some(({payload:execution}) => execution.executionId === payload.executionId)));
      for (const [index,submission] of originals.entries()) {
        const {taskId,executionId,targetAgent} = submission.payload;
        const row = final[index]!;
        assert.equal(row.task_id,taskId);
        assert.equal(row.execution_id,executionId);
        assert.equal(row.agent_id,targetAgent);
        assert.deepEqual(JSON.parse(String(row.payload)),submission.payload);
        assert.equal(row.invocations,1);
        const stream = events.all(executionId,Number(row.seq));
        assert.deepEqual(stream.slice(0,Number(source[index]!.seq)),originalEvents[index]);
        const expected = stream.map(({seq,data}) => ({taskId,executionId,seq,event:JSON.parse(String(data))}));
        assert.deepEqual(expected.map(item => item.seq),Array.from({length:Number(row.seq)},(_,i) => i+1));
        assert.equal(expected.at(-1)?.event.kind,'completed');
        assert.equal(expected.filter(item => item.event.kind === 'completed').length,1);
        const observed = deliveries.filter(item => item.payload.executionId === executionId);
        const before = observed.filter(item => item.generation === 1).map(({payload}) => payload);
        const resumed = observed.filter(item => item.generation === 2).map(({payload}) => payload);
        assert.ok(before.length > 0);
        assert.deepEqual(before,expected.slice(0,before.length));
        assert.deepEqual(resumed,expected.slice(Number(source[index]!.ack_seq)));
      }
    } finally {db.close();}
  } finally {
    await fixture.close();
  }
});
