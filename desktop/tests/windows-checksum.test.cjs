const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { test } = require('node:test');
const { windowsChecksum } = require('../scripts/verify-package.cjs');

test('reports the local Windows installer size and SHA-256', async (t) => {
 const output = path.resolve(__dirname, 'fixture-output');
 const version = '0.6.0-alpha.76.local.20261210';
 const file = 'AgentBridge-0.6.0-alpha.76.local.20261210-Windows-x64-Setup.exe';
 const open = t.mock.method(fs, 'createReadStream', (requestedFile) => {
  assert.equal(requestedFile, path.join(output, file));
  return Readable.from([Buffer.from('a'), Buffer.from('bc')]);
 });

 assert.deepEqual(await windowsChecksum([output, version, 'installer']), {
  version,
  target: 'installer',
  file,
  bytes: 3,
  sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
 });
 assert.equal(open.mock.callCount(), 1);
});
