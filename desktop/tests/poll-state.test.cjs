const { test } = require('node:test');
const assert = require('node:assert/strict');
const { require: requireTsx } = require('tsx/cjs/api');
const { shareUnchanged } = requireTsx('../src/poll-state.ts', __filename);

test('unchanged polling preserves references without losing real heartbeat, status or occupancy updates', () => {
  const previous = { machines: [{ machineId: 'm', online: true, lastSyncedAt: 'first' }], nodes: [{ nodeId: 'n', status: 'connected', busy: false }], tasks: [], journal: [{ requestId: 'original', state: 'unknown' }] };
  assert.equal(shareUnchanged(previous, structuredClone(previous)), previous);
  const heartbeat = structuredClone(previous);
  heartbeat.machines[0].lastSyncedAt = 'second';
  const updated = shareUnchanged(previous, heartbeat);
  assert.equal(updated.machines[0].lastSyncedAt, 'second');
  assert.equal(updated.nodes, previous.nodes);
  assert.equal(updated.tasks, previous.tasks);
  assert.equal(updated.journal, previous.journal);
  const changed = structuredClone(heartbeat);
  changed.nodes[0].busy = true;
  changed.journal[0].state = 'confirmed';
  const live = shareUnchanged(updated, changed);
  assert.equal(live.nodes[0].busy, true);
  assert.equal(live.journal[0].state, 'confirmed');
  assert.equal(live.journal[0].requestId, 'original');
});

test('polling applies removed fields, added fields, empty arrays and reordered rows', () => {
  const before = { error: 'offline', rows: [{ id: 'a' }, { id: 'b' }] };
  const after = { rows: [{ id: 'b' }, { id: 'a' }], online: true };
  assert.deepEqual(shareUnchanged(before, after), after);
  assert.deepEqual(shareUnchanged(after, { rows: [], online: false }), { rows: [], online: false });
  assert.equal(shareUnchanged(null, before), before);
});

test('polling preserves unusual own keys while replacing a field in an unchanged-size object', () => {
  const previous = JSON.parse('{"__proto__":{"id":"original"},"stable":[1],"constructor":{"old":true}}');
  const incoming = JSON.parse('{"__proto__":{"id":"original"},"stable":[1],"toString":{"new":true}}');
  const updated = shareUnchanged(previous, incoming);

  assert.deepEqual(updated, incoming);
  assert.equal(Object.getPrototypeOf(updated), Object.prototype);
  assert.equal(Object.hasOwn(updated, '__proto__'), true);
  assert.equal(Object.hasOwn(updated, 'constructor'), false);
  assert.equal(updated.__proto__, previous.__proto__);
  assert.equal(updated.stable, previous.stable);
});

test('polling retains sparse array length and distinguishes holes from own undefined values', () => {
  const previous = [{ id: 'original' }];
  previous.length = 3;
  const incoming = [{ id: 'original' }];
  incoming.length = 5;

  const grown = shareUnchanged(previous, incoming);
  assert.deepEqual(grown, incoming);
  assert.equal(grown[0], previous[0]);
  assert.deepEqual(shareUnchanged(grown, previous), previous);
  assert.equal(shareUnchanged(grown, incoming), grown);
  assert.deepEqual(shareUnchanged(new Array(1), [undefined]), [undefined]);
  assert.deepEqual(shareUnchanged([undefined], new Array(1)), new Array(1));
});

test('polling uses Object.is for leaf equality when deciding whether to preserve a parent', () => {
  const previous = { value: NaN };
  assert.equal(shareUnchanged(previous, { value: NaN }), previous);
  const updated = shareUnchanged({ value: -0 }, { value: 0 });
  assert.equal(Object.is(updated.value, 0), true);
});
