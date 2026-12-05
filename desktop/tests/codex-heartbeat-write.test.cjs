'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { writeHeartbeatRecord: write } = require('../electron/codex-host.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-heartbeat-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function failRename(file, code) {
  const error = Object.assign(new Error(code), { code });
  return {
    error,
    rename(tmp, destination) {
      assert.equal(destination, file);
      assert.equal(path.dirname(tmp), path.dirname(file));
      assert.ok(tmp.startsWith(file + '.') && tmp.endsWith('.tmp'));
      assert.ok(fs.existsSync(tmp));
      throw error;
    },
  };
}

test('Windows heartbeat sharing failures preserve the last real heartbeat until a later write succeeds', (t) => {
  const directory = fixture(t);
  const file = path.join(directory, 'heartbeat.json');
  const unrelated = path.join(directory, 'heartbeat.json.unrelated.tmp');
  const options = { heartbeat: true, platform: 'win32' };
  write(file, { time: 1000, pid: 42 }, options);
  fs.writeFileSync(unrelated, 'keep');
  const before = fs.readFileSync(file);
  for (const [index, code] of ['EPERM', 'EACCES', 'EBUSY', 'EPERM'].entries()) {
    write(file, { time: 2000 + index * 5000, pid: 42 }, { ...options, rename: failRename(file, code).rename });
    assert.deepEqual(fs.readFileSync(file), before);
    assert.deepEqual(fs.readdirSync(directory).sort(), ['heartbeat.json', 'heartbeat.json.unrelated.tmp']);
    assert.equal(fs.readFileSync(unrelated, 'utf8'), 'keep');
  }
  const next = { time: 22000, pid: 42 };
  write(file, next, options);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), next);
});

test('missing heartbeat, permanent errors, non-Windows errors, and durable writes fail closed', (t) => {
  for (const [name, prior, heartbeat, platform, code] of [
    ['heartbeat.json', false, true, 'win32', 'EPERM'],
    ['heartbeat.json', false, true, 'win32', 'EACCES'],
    ['heartbeat.json', false, true, 'win32', 'EBUSY'],
    ['heartbeat.json', true, true, 'win32', 'ENOSPC'],
    ['heartbeat.json', true, true, 'linux', 'EPERM'],
    ['heartbeat.json', true, false, 'win32', 'EPERM'],
    ['terminal.json', true, false, 'win32', 'EBUSY'],
    ['terminal.json', true, true, 'win32', 'EBUSY'],
  ]) {
    const directory = fixture(t);
    const file = path.join(directory, name);
    const before = Buffer.from('{"time":1000,"pid":42}\n');
    if (prior) fs.writeFileSync(file, before);
    const { error, rename } = failRename(file, code);
    assert.throws(() => write(file, { time: 2000, pid: 42 }, { heartbeat, platform, rename }), (actual) => actual === error);
    assert.deepEqual(fs.readdirSync(directory), prior ? [name] : []);
    if (prior) assert.deepEqual(fs.readFileSync(file), before);
  }
});
