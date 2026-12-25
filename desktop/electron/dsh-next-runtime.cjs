const fs = process.versions.electron ? require('original-fs') : require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFile} = require('node:child_process');

const name = 'DSH NEXT';
const filename = name + '.exe';
const cli = 'desktop-cli.js';
const rc5Name='DeepSeek Harness.exe';
const rc5CliParts=['resources','runtime','cli','bin','dsh.cmd'];
const rc5HostParts=['dsh','node_modules','@deepseek-ai','dsh-desktop-host'];
const acpUnavailable = {
  healthy:false, executionSupported:false, errorCode:'DSH_ACP_UNAVAILABLE',
  error:'无法验证 DSH ACP 的原生组件，请核对 DSH NEXT 安装后重新扫描。',
};
const acpVerificationErrors = {
  ENTRY_UNVERIFIED:'未能验证原生执行入口，请核对 DSH NEXT 安装后重新扫描。',
  ACP_PACKAGE_UNVERIFIED:'未能验证 DSH ACP 核心组件，请核对安装后重新扫描。',
  ACP_APP_PACKAGE_UNVERIFIED:'未能验证 DSH ACP 应用组件，请核对安装后重新扫描。',
  ACP_PACKAGES_UNVERIFIED:'未能验证两个 DSH ACP 组件，请核对安装后重新扫描。',
};

function localFile(root, parts) {
  let file = root;
  for (let i = 0; i < parts.length; i++) {
    file = path.join(file, parts[i]);
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink() || !(i + 1 === parts.length ? stat.isFile() : stat.isDirectory())) return null;
  }
  const canonical = fs.realpathSync(file);
  return (process.platform === "win32" ? canonical.toLowerCase() === file.toLowerCase() : canonical === file) ? canonical : null;
}

function installation(executable) {
  if (typeof executable !== 'string' || !path.isAbsolute(executable) || ![filename.toLowerCase(),rc5Name.toLowerCase()].includes(path.basename(executable).toLowerCase())) return null;
  let fd;
  try {
    const resolved = fs.realpathSync(executable);
    const edition=path.basename(resolved).toLowerCase()===rc5Name.toLowerCase()?'rc5':'next';
    if (path.basename(resolved).toLowerCase() !== (edition==='rc5'?rc5Name:filename).toLowerCase() || !fs.statSync(resolved).isFile()) return null;
    const app = path.dirname(resolved);
    const archive = localFile(app, ['resources', 'app.asar']);
    if (!archive) return null;
    fd = fs.openSync(archive, 'r');
    const prefix = Buffer.alloc(16);
    if (fs.readSync(fd, prefix, 0, prefix.length, 0) !== prefix.length || prefix.readUInt32LE(0) !== 4) return null;
    const headerSize = prefix.readUInt32LE(4), jsonSize = prefix.readUInt32LE(12), size = fs.fstatSync(fd).size;
    if (jsonSize < 2 || jsonSize > 32 * 1024 * 1024 || headerSize < jsonSize + 8 || 8 + headerSize > size) return null;
    const header = Buffer.alloc(jsonSize);
    if (fs.readSync(fd, header, 0, jsonSize, 16) !== jsonSize) return null;
    const {files} = JSON.parse(header);

    function locate(parts, limit = Number.MAX_SAFE_INTEGER) {
      let node = {files};
      for (const part of parts) {
        node = node.files?.[part];
        if (!node || Object.hasOwn(node, 'link')) return null;
      }
      if (Object.hasOwn(node, 'files') || !Number.isSafeInteger(node.size) || node.size < 1 || node.size > limit) return null;
      if (node.unpacked === true) {
        if (Object.hasOwn(node, 'offset')) return null;
        try {
          const file = localFile(app, ['resources', 'app.asar.unpacked', ...parts]);
          return file && fs.statSync(file).size === node.size ? {file, size:node.size, start:0} : null;
        } catch { return null; }
      }
      if ((node.unpacked !== undefined && node.unpacked !== false) || typeof node.offset !== 'string' || !/^\d+$/.test(node.offset)) return null;
      const start = 8 + headerSize + Number(node.offset);
      return Number.isSafeInteger(start) && node.size <= size - start ? {size:node.size, start} : null;
    }

    function readManifest(parts) {
      const source = locate(parts, 65536);
      if (!source) return null;
      let input = fd;
      try {
        if (source.file) {
          input = fs.openSync(source.file, 'r');
          const stat = fs.fstatSync(input);
          if (!stat.isFile() || stat.size !== source.size) return null;
        }
        const bytes = Buffer.alloc(source.size);
        if (fs.readSync(input, bytes, 0, bytes.length, source.start) !== bytes.length) return null;
        return JSON.parse(bytes);
      } catch { return null; }
      finally { if (input !== fd) fs.closeSync(input); }
    }

    const {name: packageName, version} = readManifest(['package.json']) || {};
    if (edition==='rc5') {
      // Official v0.3.0-rc.5 Windows packaging uses the ordinary Desktop CLI.
      // Verify actual app and private host manifests + bundled public CLI; a
      // similarly named shortcut, data directory or runtime version is not proof.
      if(packageName!=='@deepseek-ai/dsh-desktop'||version!=='0.3.0-rc.5')return null;
      const host=readManifest([...rc5HostParts,'package.json']);
      const runtime=readManifest(['dsh','node_modules','@deepseek-ai','dsh','package.json']);
      const command=localFile(app,rc5CliParts);
      const versionsFile=localFile(app,['resources','runtime','versions.json']);
      if(!versionsFile||fs.statSync(versionsFile).size>65536)return null;
      const versions=JSON.parse(fs.readFileSync(versionsFile,'utf8'));
      if(versions.schemaVersion!==1||![versions.node,versions.pnpm].every(v=>typeof v==='string'&&/^\d+\.\d+\.\d+(?:[.+-][\w.-]+)?$/.test(v)))return null;
      const entryParts=[...rc5HostParts,'lib','cli.js'];
      if(host?.name!=='@deepseek-ai/dsh-desktop-host'||host.version!==version||runtime?.name!=='@deepseek-ai/dsh'||runtime.version!==version||!command||!locate(entryParts))return null;
      const acpPackage=readManifest(['dsh','node_modules','@deepseek-ai','dsh-acp','package.json']);
      const acpApp=readManifest(['dsh','node_modules','@deepseek-ai','dsh-acp-app','package.json']);
      const acpVerificationReason=acpPackage?.name!=='@deepseek-ai/dsh-acp'?'ACP_PACKAGE_UNVERIFIED':acpApp?.name!=='@deepseek-ai/dsh-acp-app'?'ACP_APP_PACKAGE_UNVERIFIED':undefined;
      return {edition,name:'DeepSeek Harness',version,executable:resolved,command,entry:path.join(archive,...entryParts),acpVerificationReason};
    }
    if (packageName !== 'dsh-desktop-next' || typeof version !== 'string' || !/^\d+\.\d+\.\d+-next(?:[.-][\w.-]+)?$/.test(version)) return null;
    const entry = locate(['lib', cli]) && path.join(archive, 'lib', cli);
    const acpPackageVerified = !!entry && readManifest(['node_modules', '@deepseek-ai', 'dsh-acp', 'package.json'])?.name === '@deepseek-ai/dsh-acp';
    const acpAppPackageVerified = !!entry && readManifest(['node_modules', '@deepseek-ai', 'dsh-acp-app', 'package.json'])?.name === '@deepseek-ai/dsh-acp-app';

    let acpVerificationReason;
    if (!entry) acpVerificationReason = 'ENTRY_UNVERIFIED';
    else if (!acpPackageVerified && !acpAppPackageVerified) acpVerificationReason = 'ACP_PACKAGES_UNVERIFIED';
    else if (!acpPackageVerified) acpVerificationReason = 'ACP_PACKAGE_UNVERIFIED';
    else if (!acpAppPackageVerified) acpVerificationReason = 'ACP_APP_PACKAGE_UNVERIFIED';
    return {name, version, executable:resolved, entry, acpVerificationReason};
  } catch { return null; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

// Read native Start menu shortcuts and the RC5 installer's documented HKCU
// uninstall inventory InstallLocation. Both are hints, never execution authority.
// Official per-user NSIS metadata uses DisplayName=DeepSeek Harness.
function shortcutTargets(env) {
  if (process.platform !== 'win32' || !env.SystemRoot || !env.APPDATA) return Promise.resolve([]);
  const powershell = path.join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = String.raw`[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$shell = New-Object -ComObject WScript.Shell
$paths = @($shell.SpecialFolders.Item('Programs'), $shell.SpecialFolders.Item('AllUsersPrograms'))
$targets = @(foreach ($directory in $paths) {
  if ($directory) { Get-ChildItem -LiteralPath $directory -Filter '*.lnk' -File -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.Name -in @('DSH NEXT.lnk','DeepSeek Harness.lnk') } | ForEach-Object { $shell.CreateShortcut($_.FullName).TargetPath } }
})
$registered = @(Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -eq 'DeepSeek Harness' -and $_.InstallLocation } | ForEach-Object { Join-Path $_.InstallLocation 'DeepSeek Harness.exe' -ErrorAction SilentlyContinue })
ConvertTo-Json -InputObject @($targets + $registered) -Compress`;
  return new Promise(resolve => execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], {env, windowsHide:true, timeout:5000, maxBuffer:65536}, (error, stdout) => {
    if (error) return resolve([]);
    try { const targets = JSON.parse(stdout); resolve(Array.isArray(targets) ? targets : []); }
    catch { resolve([]); }
  }));
}

async function discover(options = {}) {
  if ((options.platform || process.platform) !== 'win32') return [];
  const env = options.environment || process.env;
  const local = env.LOCALAPPDATA || path.join(options.home || os.homedir(), 'AppData', 'Local');
  const directories = [path.join(local, 'Programs'), env.ProgramFiles, env['ProgramFiles(x86)']].filter(Boolean);
  const candidates = options.candidates?.['dsh-next'] ?? directories.map(directory => path.join(directory, name, filename));
  const detected = candidates.map(installation).filter(row=>row&&row.edition!=='rc5');
  if (!detected.some(row => row.entry) && !options.candidates?.['dsh-next']) detected.push(...(await shortcutTargets(env)).map(installation).filter(row=>row&&row.edition!=='rc5'));
  return [...new Map(detected.map(row => [row.executable.toLowerCase(), row])).values()]
    .flatMap(({entry, acpVerificationReason, ...row}) => [
      {...row, adapter:'dsh-next', ...(entry ? {healthy:true} : {
        healthy:false, executionSupported:false, errorCode:'DSH_NEXT_INSTALLATION',
        error:'无法验证 DSH NEXT 的原生执行入口，请核对安装后重新扫描。',
      })},
      {...row, adapter:'dsh-acp', name:'DSH ACP', ...(acpVerificationReason ? {
        ...acpUnavailable, error:acpVerificationErrors[acpVerificationReason],
      } : {healthy:true})},
    ]);
}

function launch(executable, args, home, env = process.env) {
  const target = installation(executable);
  if (!target?.entry || (args[0] === '--profile' && args[1] === 'acp' && target.acpVerificationReason) || !path.isAbsolute(home || '')) throw Object.assign(new Error('DSH NEXT 的原生安装或数据目录不可用，请重新扫描。'), {code:'TOOL_LAUNCHER'});
  return {executable:target.executable, args:[...(target.edition==='rc5'?['--expose-internals']:[]),target.entry, ...args], env:{...env, ELECTRON_RUN_AS_NODE:'1', DSH_HOME:home}};
}

function rc5FromCommand(executable) {
  if(typeof executable!=='string'||path.basename(executable).toLowerCase()!=='dsh.cmd')return null;
  const root=path.resolve(path.dirname(executable),'../../../..');
  const candidate=installation(path.join(root,rc5Name));
  try{return candidate?.edition==='rc5'&&fs.realpathSync(executable)===candidate.command?candidate:null;}catch{return null;}
}
async function discoverRc5(options={}) {
  if((options.platform||process.platform)!=='win32')return [];
  const env=options.environment||process.env,home=options.home||os.homedir();
  const roots=[path.join(env.LOCALAPPDATA||path.join(home,'AppData','Local'),'Programs'),env.ProgramFiles,env['ProgramFiles(x86)']].filter(Boolean);
  const defaults=roots.map(folder=>path.join(folder,'DeepSeek Harness',rc5Name));
  const pathEntries=(env.Path||env.PATH||'').split(';').filter(Boolean).map(folder=>path.join(folder,'dsh.cmd'));
  const explicit=options.candidates?.['dsh-rc5'];
  const candidates=explicit??[...defaults,...pathEntries,...await shortcutTargets(env)];
  const detected=candidates.map(item=>path.basename(item).toLowerCase()==='dsh.cmd'?rc5FromCommand(item):installation(item)).filter(row=>row?.edition==='rc5');
  return [...new Map(detected.map(row=>[row.executable.toLowerCase(),row])).values()];
}
function rc5Command(executable,args,env=process.env) {
  const target=rc5FromCommand(executable);if(!target)return null;
  return {executable:target.executable,args:['--expose-internals',target.entry,...args],env:{...env,ELECTRON_RUN_AS_NODE:'1'},installationExecutable:target.command};
}
function nativeHome(executable,home,env=process.env) {
  if(installation(executable)?.edition!=='rc5')return require('./dsh-desktop-config.cjs').nextHome(home,env);
  const raw=env.DSH_HOME?.trim()||path.join(home,'.dsh');
  const selected=raw==='~'||/^~[\\/]/.test(raw)?path.join(home,raw.slice(2)):raw;
  if(!path.isAbsolute(selected))throw Object.assign(new Error('DSH_HOME must be absolute to preserve the original session binding.'),{code:'CONVERSATION_CONFIG'});
  return path.resolve(selected);
}
module.exports = {discover, discoverRc5, rc5Command, nativeHome, launch, acpUnavailable};
