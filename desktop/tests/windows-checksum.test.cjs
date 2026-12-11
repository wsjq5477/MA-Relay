const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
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

test('emits a complete GNU checksum manifest for the selected Windows files', (t) => {
 const output = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbridge-checksum-'));
 const version = '0.6.0-alpha.76.local.20261210';
 const portable = `AgentBridge-${version}-Windows-x64.exe`;
 const installer = `AgentBridge-${version}-Windows-x64-Setup.exe`;
 const portableLine = `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  ${portable}\n`;
 const installerLine = `2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824  ${installer}\n`;
 const script = path.resolve(__dirname, '../scripts/verify-package.cjs');
 t.after(() => {
  fs.rmSync(path.join(output, portable), { force: true });
  fs.rmSync(path.join(output, installer), { force: true });
  fs.rmdirSync(output);
 });

 const run = (...args) => spawnSync(process.execPath, [
  script, '--windows-checksum-manifest', output, ...args,
 ], { encoding: 'utf8' });
 function expectSuccess(result, stdout) {
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, stdout);
 }
 function expectFailure(result, message) {
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, message);
 }

 fs.writeFileSync(path.join(output, portable), 'abc');
 expectSuccess(run(version, 'portable'), portableLine);
 expectFailure(run(version, 'both'), /ENOENT/);
 fs.writeFileSync(path.join(output, installer), 'hello');
 expectSuccess(run(version, 'installer'), installerLine);
 expectSuccess(run(version, 'both'), portableLine + installerLine);

 expectFailure(run(`../${version}`, 'portable'), /用法/);
 expectFailure(run(`${version}\n`, 'portable'), /用法/);
 expectFailure(run(version, 'portable\ninstaller'), /用法/);
 expectFailure(run(version, 'portable', 'installer'), /用法/);
});

test('checks selected Windows delivery files against a bounded SHA256SUMS', (t) => {
 const output = fs.mkdtempSync(path.join(os.tmpdir(), 'agentbridge-checksum-verify-'));
 t.after(() => fs.rmSync(output, {recursive: true, force: true}));
 const version = '0.6.0-alpha.76.local.20261210';
 const portable = `AgentBridge-${version}-Windows-x64.exe`;
 const installer = `AgentBridge-${version}-Windows-x64-Setup.exe`;
 const manifest = path.join(output, 'SHA256SUMS');
 const guard = path.join(output, 'guard.cjs');
 const script = path.resolve(__dirname, '../scripts/verify-package.cjs');
 const abc = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
 const hello = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';
 const portableRow = `${abc}  ${portable}\n`;
 const installerRow = `${hello}  ${installer}\n`;
 const unrelatedRow = `${hello}  unrelated.zip\n`;
 fs.writeFileSync(guard, `
const fs = require('node:fs');
const allowed = JSON.parse(process.argv.pop());
const open = fs.promises.open;
const createReadStream = fs.createReadStream;
fs.promises.open = function (file, ...args) {
 if (!allowed.includes(file)) process.exit(99);
 return open.call(this, file, ...args);
};
fs.createReadStream = function (file, options) {
 if (file !== null) process.exit(99);
 return createReadStream.call(this, file, options);
};
`);
 const run = (selection, allowed, checksumFile = manifest) => {
  const result = spawnSync(process.execPath, [
   '--require', guard, script, '--windows-checksum-verify', output, version, selection, checksumFile,
   JSON.stringify(allowed),
  ], {encoding: 'utf8'});
  assert.ifError(result.error);
  return [result.status, result.stdout, result.stderr];
 };
 const manifestError = [2, '', 'error  invalid or unreadable SHA256SUMS (limit 64 KiB)\n'];

 fs.writeFileSync(path.join(output, portable), 'abc');
 fs.writeFileSync(manifest, portableRow + installerRow + unrelatedRow);
 assert.deepEqual(run('portable', [manifest, path.join(output, portable)]), [0, `match  ${portable}\n`, '']);
 assert.deepEqual(run('both', [manifest, path.join(output, portable)]), [
  2, `match  ${portable}\nerror  ${installer}  unavailable regular file\n`, '',
 ]);
 fs.writeFileSync(path.join(output, installer), 'hello');
 fs.writeFileSync(manifest, (portableRow + installerRow + unrelatedRow).replaceAll('\n', '\r\n'));
 assert.deepEqual(run('installer', [manifest, path.join(output, installer)]), [0, `match  ${installer}\n`, '']);
 assert.deepEqual(run('both', [manifest, path.join(output, portable), path.join(output, installer)]), [0, `match  ${portable}\nmatch  ${installer}\n`, '']);
 fs.writeFileSync(path.join(output, installer), 'changed');
 assert.deepEqual(run('both', [manifest, path.join(output, portable), path.join(output, installer)]), [1, `match  ${portable}\nmismatch  ${installer}\n`, '']);

 fs.writeFileSync(manifest, `${abc}  ${portable.toLowerCase()}\n`);
 assert.deepEqual(run('portable', [manifest]), [
  2, `error  ${portable}  missing checksum entry\n`, '',
 ]);
 for (const malformed of [
  portableRow + `${abc}  ../unrelated.zip\n`,
  portableRow + `${abc} unrelated.zip\n`,
  portableRow + unrelatedRow + unrelatedRow.toUpperCase(),
  portableRow + unrelatedRow.replace(/\n$/, '\r'),
  ' '.repeat(64 * 1024 + 1),
 ]) {
  fs.writeFileSync(manifest, malformed);
  assert.deepEqual(run('portable', [manifest]), manifestError);
 }

 fs.writeFileSync(manifest, portableRow + installerRow);
 fs.unlinkSync(path.join(output, installer));
 const alias = path.join(output, 'linked-SHA256SUMS');
 try {
  fs.symlinkSync(manifest, alias, 'file');
 } catch (error) {
  if (!['EACCES', 'ENOSYS', 'EPERM'].includes(error.code)) throw error;
  t.diagnostic(`File symlink assertions unavailable (${error.code})`);
  return;
 }
 fs.symlinkSync(path.join(output, portable), path.join(output, installer), 'file');
 assert.deepEqual(run('portable', [], alias), manifestError);
 assert.deepEqual(run('installer', [manifest]), [2, `error  ${installer}  unavailable regular file\n`, '']);
});
