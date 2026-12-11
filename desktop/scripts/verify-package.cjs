const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'../..'),desktop=path.join(root,'desktop'),version=require('../package.json').version;
function hash(file){return createHash('sha256').update(fs.readFileSync(file)).digest('hex');}
function verifyDesktopWebSocket({asar,app,dependencyDirectory=path.join(desktop,'node_modules/ws'),expectedVersion=require('../package.json').dependencies.ws}){
 let actual;try{actual=JSON.parse(asar.extractFile(app,path.join('node_modules','ws','package.json')).toString());}catch{throw Error('桌面主进程缺少 WebSocket 运行依赖 ws。');}
 const expected=JSON.parse(fs.readFileSync(path.join(dependencyDirectory,'package.json'),'utf8'));
 if(typeof expectedVersion!=='string'||actual.version!==expectedVersion||expected.version!==expectedVersion)throw Error('桌面 WebSocket 运行依赖版本不一致。');
 for(const field of ['name','main','type','exports','browser','dependencies','optionalDependencies','peerDependencies','peerDependenciesMeta'])if(JSON.stringify(actual[field])!==JSON.stringify(expected[field]))throw Error('桌面 WebSocket 运行依赖入口或依赖元数据不一致。');
 const files=['index.js','browser.js','wrapper.mjs',...fs.readdirSync(path.join(dependencyDirectory,'lib')).filter(n=>n.endsWith('.js')).map(n=>'lib/'+n)];
 for(const name of files){let bytes;try{bytes=asar.extractFile(app,path.join('node_modules','ws',...name.split('/')));}catch{throw Error('桌面 WebSocket 运行依赖文件缺失。');}if(createHash('sha256').update(bytes).digest('hex')!==hash(path.join(dependencyDirectory,name)))throw Error('桌面 WebSocket 运行依赖与安装清单不一致。');}
 return {name:'ws',version:actual.version,files:files.length+1,sourceMatches:true,packageMetadataMatches:true};
}
function validWindowsVersion(releaseVersion) {
 return !!releaseVersion && !/[^0-9A-Za-z.+-]/.test(releaseVersion);
}
async function windowsChecksum([outputDirectory, releaseVersion, target, ...extra]) {
 const validTarget = target === 'portable' || target === 'installer';
 if (!outputDirectory || !validWindowsVersion(releaseVersion) || !validTarget || extra.length) {
  throw Error('用法：--windows-checksum <输出目录> <版本> <portable|installer>');
 }
 return hashWindowsTarget(outputDirectory, releaseVersion, target);
}
function windowsTargetFile(releaseVersion, target) {
 const suffix = target === 'installer' ? '-Setup' : '';
 return `AgentBridge-${releaseVersion}-Windows-x64${suffix}.exe`;
}
async function hashWindowsTarget(outputDirectory, releaseVersion, target, regularFileOnly = false) {
 const file = windowsTargetFile(releaseVersion, target);
 const filePath = path.resolve(outputDirectory, file);
 if (regularFileOnly && !(await fs.promises.lstat(filePath)).isFile()) {
  throw Error('Windows 发布文件必须是普通文件：'+file);
 }
 return {version: releaseVersion, target, file, ...await hashWindowsStream(fs.createReadStream(filePath))};
}
async function hashWindowsStream(stream) {
 const digest = createHash('sha256');
 let bytes = 0;
 for await (const chunk of stream) {
  digest.update(chunk);
  bytes += chunk.length;
 }
 return {bytes, sha256: digest.digest('hex')};
}
function windowsChecksumTargets(selection) {
 if (selection === 'both') return ['portable', 'installer'];
 if (selection === 'portable' || selection === 'installer') return [selection];
 return [];
}

async function windowsChecksumManifest([outputDirectory, releaseVersion, selection, ...extra]) {
 const targets = windowsChecksumTargets(selection);
 if (!outputDirectory || !validWindowsVersion(releaseVersion) || !targets.length || extra.length) {
  throw Error('用法：--windows-checksum-manifest <输出目录> <版本> <portable|installer|both>');
 }
 const lines = [];
 for (const target of targets) {
  const {file, sha256} = await hashWindowsTarget(outputDirectory, releaseVersion, target, true);
  lines.push(`${sha256}  ${file}\n`);
 }
 return lines.join('');
}
const windowsChecksumManifestLimit = 64 * 1024;

async function withRegularWindowsFile(file, read) {
 const before = await fs.promises.lstat(file, {bigint: true});
 if (!before.isFile()) throw Error('Expected a regular file');
 const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);
 const handle = await fs.promises.open(file, flags);
 try {
  const opened = await handle.stat({bigint: true});
  const current = await fs.promises.lstat(file, {bigint: true});
  if ([opened, current].some(stat => !stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino)) {
   throw Error('Expected an unchanged regular file');
  }
  return await read(handle, opened);
 } finally {
  await handle.close();
 }
}

async function readWindowsChecksums(handle) {
 const buffer = Buffer.alloc(windowsChecksumManifestLimit + 1);
 let length = 0;
 while (length < buffer.length) {
  const {bytesRead} = await handle.read(buffer, length, buffer.length - length, length);
  if (!bytesRead) break;
  length += bytesRead;
 }
 if (length > windowsChecksumManifestLimit) throw Error('SHA256SUMS exceeds 64 KiB');
 const lines = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(buffer.subarray(0, length)).split(/\r?\n/);
 if (lines.at(-1) === '') lines.pop();
 if (!lines.length) throw Error('Empty SHA256SUMS');
 const entries = new Map();
 for (const line of lines) {
  const match = /^([0-9a-f]{64})  ([^\x00-\x1f\x7f\u0085\u2028\u2029<>:"\/\\|?*]+)$/i.exec(line);
  if (!match) throw Error('Malformed SHA256SUMS');
  const [, digest, file] = match;
  const key = file.toLowerCase();
  if (file.startsWith(' ') || /[. ]$/.test(file) || entries.has(key)) throw Error('Malformed SHA256SUMS');
  entries.set(key, {file, digest: digest.toLowerCase()});
 }
 return entries;
}

async function verifyWindowsChecksums([outputDirectory, releaseVersion, selection, manifestPath, ...extra]) {
 const targets = windowsChecksumTargets(selection);
 if (!outputDirectory || !validWindowsVersion(releaseVersion) || !manifestPath || extra.length || !targets.length) {
  console.error('error  用法：--windows-checksum-verify <输出目录> <版本> <portable|installer|both> <SHA256SUMS>');
  return 2;
 }
 let entries;
 try {
  entries = await withRegularWindowsFile(path.resolve(manifestPath), readWindowsChecksums);
 } catch {
  console.error('error  invalid or unreadable SHA256SUMS (limit 64 KiB)');
  return 2;
 }
 let exitCode = 0;
 for (const target of targets) {
  const file = windowsTargetFile(releaseVersion, target);
  const entry = entries.get(file.toLowerCase());
  if (entry?.file !== file) {
   console.log(`error  ${file}  missing checksum entry`);
   exitCode = 2;
   continue;
  }
  try {
   const {sha256} = await withRegularWindowsFile(path.resolve(outputDirectory, file), handle =>
    hashWindowsStream(fs.createReadStream(null, {fd: handle.fd, autoClose: false})));
   if (sha256 === entry.digest) console.log(`match  ${file}`);
   else {
    console.log(`mismatch  ${file}`);
    exitCode = Math.max(exitCode, 1);
   }
  } catch {
   console.log(`error  ${file}  unavailable regular file`);
   exitCode = 2;
  }
 }
 return exitCode;
}

async function hashWindowsComparisonFile(outputDirectory, file) {
 const filePath = path.resolve(outputDirectory, file);
 if (filePath.startsWith('\\\\')) throw Error('Expected a local file path');
 return withRegularWindowsFile(filePath, async (handle, opened) => {
  if (opened.nlink !== 1n) throw Error('Expected a file with one link');
  const result = await hashWindowsStream(fs.createReadStream(null, {fd: handle.fd, autoClose: false}));
  const current = await fs.promises.lstat(filePath, {bigint: true});
  if (!current.isFile() || current.nlink !== 1n || current.dev !== opened.dev || current.ino !== opened.ino ||
      current.size !== opened.size || current.size !== BigInt(result.bytes) ||
      current.mtimeNs !== opened.mtimeNs || current.ctimeNs !== opened.ctimeNs) {
   throw Error('Expected an unchanged regular file');
  }
  return result;
 });
}

async function compareWindowsChecksums([leftDirectory, rightDirectory, releaseVersion, selection, ...extra]) {
 const targets = windowsChecksumTargets(selection);
 if (!leftDirectory || !rightDirectory || !validWindowsVersion(releaseVersion) || !targets.length || extra.length) {
  console.error('error  usage: --windows-checksum-compare <left-dir> <right-dir> <version> <portable|installer|both>');
  return 2;
 }
 let exitCode = 0;
 for (const target of targets) {
  const file = windowsTargetFile(releaseVersion, target);
  let side = 'left';
  try {
   const left = await hashWindowsComparisonFile(leftDirectory, file);
   side = 'right';
   const right = await hashWindowsComparisonFile(rightDirectory, file);
   const same = left.bytes === right.bytes && left.sha256 === right.sha256;
   console.log(`${same ? 'same' : 'different'}  ${file}  left=${left.bytes}/${left.sha256}  right=${right.bytes}/${right.sha256}`);
   if (!same) exitCode = Math.max(exitCode, 1);
  } catch {
   console.log(`error  ${file}  ${side} candidate unavailable or invalid`);
   exitCode = 2;
  }
 }
 console.log(`overall  ${['same', 'different', 'error'][exitCode]}  (byte comparison only)`);
 return exitCode;
}

async function verify(){
 const [mode, ...args] = process.argv.slice(2);
 if (mode === '--windows-checksum') {
  console.log(JSON.stringify(await windowsChecksum(args), null, 2));
  return;
 }
 if (mode === '--windows-checksum-manifest') {
  process.stdout.write(await windowsChecksumManifest(args));
  return;
 }
 if (mode === '--windows-checksum-verify') {
  process.exitCode = await verifyWindowsChecksums(args);
  return;
 }
 if (mode === '--windows-checksum-compare') {
  process.exitCode = await compareWindowsChecksums(args);
  return;
 }
 const {localManifest}=require('../electron/ssh-install.cjs');
 const resources=path.join(desktop,'release/win-unpacked/resources'),{manifest,digest}=localManifest(path.join(resources,'linux-package'));
 const browserBundle=require('./build-browser-extension.cjs').verifyBrowserBundle({directory:path.join(resources,'browser-extension')});
 if(manifest.version!==version)throw Error('Linux 离线包与桌面版本不一致。');
 const backend=fs.readdirSync(path.join(desktop,'electron')).filter(f=>f.endsWith('.cjs'));
 for(const name of backend)if(hash(path.join(desktop,'electron',name))!==hash(path.join(resources,'bridge/desktop/electron',name)))throw Error('后台模块与源码不一致：'+name);
 const core=[];
 function checkCore(directory,relative=''){
  for(const item of fs.readdirSync(directory,{withFileTypes:true})){
   const name=path.join(relative,item.name),source=path.join(directory,item.name);
   if(item.isDirectory())checkCore(source,name);
   else if(item.isFile()){
    for(const target of ['bridge','linux-package'])if(hash(source)!==hash(path.join(resources,target,'dist',name)))throw Error('核心构建与发布包不一致：'+target+'/dist/'+name);
    core.push(name);
   }
  }
 }
 checkCore(path.join(root,'dist'));
 for(const name of backend)if(hash(path.join(desktop,'electron',name))!==hash(path.join(resources,'linux-package/desktop/electron',name)))throw Error('Linux 后台模块与源码不一致：'+name);
 const asar=await import('@electron/asar');
 const app=path.join(resources,'app.asar');
 const desktopWebSocketRuntime=verifyDesktopWebSocket({asar,app});
 const bootstrap=path.join(desktop,'electron/bootstrap.sh');
 for(const target of ['bridge/bootstrap.sh','linux-package/desktop/electron/bootstrap.sh'])if(hash(bootstrap)!==hash(path.join(resources,target)))throw Error('WSL 启动脚本与源码不一致：'+target);
 for(const name of backend)if(createHash('sha256').update(asar.extractFile(app,path.join('electron',name))).digest('hex')!==hash(path.join(desktop,'electron',name)))throw Error('窗口包模块与源码不一致：'+name);
 const packagedVersion=JSON.parse(asar.extractFile(app,'package.json').toString()).version;if(packagedVersion!==version)throw Error('窗口包版本不一致。');
 for(const name of fs.readdirSync(path.join(desktop,'dist/assets')))if(createHash('sha256').update(asar.extractFile(app,path.join('dist','assets',name))).digest('hex')!==hash(path.join(desktop,'dist/assets',name)))throw Error('前端资源与构建输出不一致。');
 const exe=path.join(desktop,'release',`AgentBridge-${version}-Windows-x64.exe`);
 const report={date:new Date().toISOString(),status:'passed',version,browserBundle,desktopWebSocketRuntime,backendModules:backend.length,coreFiles:core.length,coreBuildMatches:true,linuxBackendMatches:true,linuxFiles:manifest.files.length,linuxManifestDigest:digest,appAsarSourceMatches:true,frontendMatches:true,bootstrapMatches:true,...(fs.existsSync(exe)&&process.argv.includes('--portable')?{portable:{file:path.relative(root,exe).replaceAll(path.sep,'/'),bytes:fs.statSync(exe).size,sha256:hash(exe)}}:{})};
 if(process.argv.includes('--portable')&&!report.portable)throw Error('Windows 便携 EXE 不存在。');
 const output=process.env.AGENTBRIDGE_PACKAGE_REPORT?path.resolve(process.env.AGENTBRIDGE_PACKAGE_REPORT):path.join(root,'artifacts/package-check',version,'package.json');fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}
if(require.main===module)verify().catch(error=>{console.error('发布资源校验失败：'+error.message);process.exitCode=1;});
module.exports={verifyDesktopWebSocket,windowsChecksum};
