const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFile} = require('node:child_process');
const {createRequire} = require('node:module');
const {adapters} = require('./builtin-adapters.cjs');
const descriptors = adapters.list();
const versionRejections=new WeakSet();
function openCodeCompatibility(version){
 const supported=typeof version==='string'&&/^[12]\.\d+\.\d+(?:[.+-][\w.-]+)?$/.test(version);
 return {supported,supportedMajors:[1,2],...(!supported?{code:'NATIVE_VERSION',message:'当前适配器支持 OpenCode 1.x 和 2.x，检测到的版本无法识别；请核对原安装后重新扫描。实际接口仍需兼容检查，旧节点、会话和历史保留。'}:{})};
}
function openCodeVersionError(version){const c=openCodeCompatibility(version),error=Object.assign(Error(c.message),{code:'NATIVE_VERSION'});versionRejections.add(error);return error;}
const isOpenCodeVersionRejection=error=>!!error&&versionRejections.has(error);
const tools = Object.fromEntries(descriptors.map(item=>[item.id,item.name]));
function windowsCodex(executable,args,environment,platform) {
  if(platform!=='win32'||path.basename(executable)!=='codex.js'||path.basename(path.dirname(executable))!=='bin')return null;
  const root=path.dirname(path.dirname(executable));
  let pkg;try{pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));}catch{return null;}
  if(pkg.name!=='@openai/codex')return null;
  const arch=process.arch==='arm64'?'arm64':'x64',platformPackage='@openai/codex-win32-'+arch;
  let vendor=path.join(root,'vendor');
  try {
    const manifest=createRequire(path.resolve(executable)).resolve(platformPackage+'/package.json');
    const installed=JSON.parse(fs.readFileSync(manifest,'utf8'));
    const alias=installed.name==='@openai/codex'&&pkg.optionalDependencies?.[platformPackage]==='npm:@openai/codex@'+installed.version&&installed.os?.includes('win32')&&installed.cpu?.includes(arch);
    if(installed.name!==platformPackage&&!alias)throw new Error('Unexpected Codex platform package');
    vendor=path.join(path.dirname(manifest),'vendor');
  } catch(error) { if(error.code!=='MODULE_NOT_FOUND')throw error; }
  const native=path.join(vendor,arch==='arm64'?'aarch64-pc-windows-msvc':'x86_64-pc-windows-msvc','bin','codex.exe');
  if(!fs.existsSync(native)||!fs.statSync(native).isFile())throw Object.assign(new Error('原Codex npm安装缺少Windows原生程序，请修复原安装后重新扫描。'),{code:'TOOL_LAUNCHER'});
  // The npm JS wrapper spawns this binary without windowsHide. Launch the same
  // package's binary directly so the caller's hidden-window option reaches it.
  // Keep the original JS installation identity for existing nodes/contexts.
  const env={...environment,ELECTRON_RUN_AS_NODE:undefined,CODEX_MANAGED_PACKAGE_ROOT:fs.realpathSync(root)};
  delete env.CODEX_MANAGED_BY_NPM;delete env.CODEX_MANAGED_BY_PNPM;delete env.CODEX_MANAGED_BY_BUN;
  let manager=/\bbun\//.test(environment.npm_config_user_agent||'')||/[\\/]\.bun[\\/]install[\\/]global/.test(root)?'BUN':'NPM';
  for(let folder=path.resolve(root);folder!==path.dirname(folder);folder=path.dirname(folder)) {
    const modules=path.join(folder,'node_modules');
    try{if(fs.existsSync(path.join(modules,'.modules.yaml'))&&fs.realpathSync(path.join(modules,'@openai/codex'))===fs.realpathSync(root)){manager='PNPM';break;}}catch{/* Not the owning package-manager directory. */}
  }
  env['CODEX_MANAGED_BY_'+manager]='1';
  return {executable:native,args,env,installationExecutable:executable};
}
function command(executable, args, environment=process.env, platform=process.platform) {
  const native=windowsCodex(executable,args,environment,platform);if(native)return native;
  // Official bundled Desktop dsh.cmd is not an npm shim; invoke the verified
  // immutable Desktop Host entry exactly as the official wrapper does.
  if(platform==='win32'&&path.basename(executable).toLowerCase()==='dsh.cmd'){const dsh=require('./dsh-next-runtime.cjs').rc5Command(executable,args,environment);if(dsh)return dsh;}
  // OpenDesk's npm entry is extensionless JavaScript. Use the same selected
  // installation with the bundled Node, including noninteractive daemon PATHs.
  if (path.basename(executable) === 'opendesk') {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(executable), 'package.json'), 'utf8'));
      if (pkg.name === '@bitclub.ai/opendesk-cli' && (pkg.bin === './opendesk' || pkg.bin?.opendesk === './opendesk' || pkg.bin?.opendesk === 'opendesk'))
        return {executable:process.execPath,args:[executable,...args],env:{...environment,ELECTRON_RUN_AS_NODE:'1'}};
    } catch { /* A different native layout keeps its original launcher. */ }
  }
  if (/\.[cm]?js$/i.test(executable)) return {executable:process.execPath,args:[executable,...args],env:{...environment,ELECTRON_RUN_AS_NODE:'1'}};
  if (!/\.(cmd|bat)$/i.test(executable)) return {executable,args,env:{...environment,ELECTRON_RUN_AS_NODE:undefined}};
  const folder=path.dirname(executable);
  const commandName=path.basename(executable).replace(/\.(cmd|bat)$/i,'').toLowerCase();
  const candidates=descriptors.filter(item=>item.commands.includes(commandName))
    .flatMap(item=>item.npmEntrypoints.map(name=>[name,/\.[cm]?js$/i.test(name)]));
  for(const [name,js] of candidates){const file=path.join(folder,'node_modules',name);if(fs.existsSync(file))return windowsCodex(file,args,environment,platform)||(js?{executable:fs.existsSync(path.join(folder,'node.exe'))?path.join(folder,'node.exe'):process.execPath,args:[file,...args],env:{...environment,ELECTRON_RUN_AS_NODE:'1'}}:{executable:file,args,env:{...environment,ELECTRON_RUN_AS_NODE:undefined}});}
  throw Object.assign(new Error('无法解析工具命令脚本，请使用原生安装后重新扫描。'),{code:'TOOL_LAUNCHER'});
}
// Detached Linux daemons do not load interactive shell startup files. Probe
// known per-user installation layouts without sourcing rc files or changing PATH.
function managedLinuxFolders(home, env) {
  const data=env.XDG_DATA_HOME||path.join(home,'.local/share');
  const fnm=env.FNM_DIR||path.join(data,'fnm'),nvm=env.NVM_DIR||path.join(home,'.nvm');
  const asdf=env.ASDF_DATA_DIR||path.join(home,'.asdf'),mise=env.MISE_DATA_DIR||path.join(data,'mise');
  const folders=[path.join(env.VOLTA_HOME||path.join(home,'.volta'),'bin'),path.join(asdf,'shims'),
    path.join(mise,'shims'),path.join(env.CARGO_HOME||path.join(home,'.cargo'),'bin'),
    path.join(env.BUN_INSTALL||path.join(home,'.bun'),'bin'),env.PNPM_HOME||path.join(data,'pnpm')];
  const prefix=env.npm_config_prefix||env.NPM_CONFIG_PREFIX;
  if(prefix)folders.push(path.join(prefix,'bin'));
  for(const [root,suffix] of [[path.join(fnm,'node-versions'),'installation/bin'],[path.join(nvm,'versions/node'),'bin'],
    [path.join(asdf,'installs/nodejs'),'bin'],[path.join(mise,'installs/node'),'bin']]){
    let versions;try{versions=fs.readdirSync(root,{withFileTypes:true});}catch{continue;}
    for(const version of versions.filter(item=>item.isDirectory()||item.isSymbolicLink()).sort((a,b)=>b.name.localeCompare(a.name,'en',{numeric:true})))
      folders.push(path.join(root,version.name,suffix));
  }
  return folders.filter(Boolean);
}
function linuxHermesFolders(home, env) {
  // Installer options describe the code root separately from the active data
  // home. Expand paths as data, never by sourcing an interactive shell.
  const expand = value => {
    if (typeof value !== 'string' || !value.trim()) return null;
    let missing = false;
    let result = value.trim().replace(/\$\{([^}]+)\}|\$([A-Za-z0-9_]+)/g, (_match, braced, plain) => {
      const replacement = env[braced || plain];
      if (typeof replacement !== 'string') {missing = true; return '';}
      return replacement;
    });
    if (result === '~' || result.startsWith('~/')) result = path.join(home, result.slice(2));
    return !missing && path.isAbsolute(result) && !/[\0\r\n]/.test(result) ? path.resolve(result) : null;
  };
  const install = expand(env.HERMES_INSTALL_DIR);
  const sourceBins = root => [path.join(root, '.hermes/bin'), path.join(root, 'venv/bin')];
  const suffix = env.HERMES_DATA_DIR_SUFFIX || '';
  const standard = /[\0\r\n\\/]/.test(suffix) ? null : path.join(home, '.hermes' + suffix);
  const selected = expand(env.HERMES_HOME);
  const roots = [...new Set([selected,
    selected && path.basename(path.dirname(selected)) === 'profiles' ? path.dirname(path.dirname(selected)) : null,
    standard].filter(Boolean))];
  return {
    // A selected PATH command always wins; an explicit installer root precedes
    // convenience fallbacks when the daemon did not inherit the user's PATH.
    preferred: install ? sourceBins(install) : [],
    fallback: roots.flatMap(root => [path.join(root, 'bin'), ...sourceBins(path.join(root, 'hermes-agent')), path.join(root, 'venv/bin')]),
  };
}
async function scanTools(options={}) {
  const home=options.home||os.homedir(), env=options.environment||process.env;
  const platform=options.platform||process.platform,windows=platform==='win32';
  const pathFolders=((windows?env.Path||env.PATH:env.PATH)||'').split(windows?';':path.delimiter).filter(Boolean);
  const folders=[...pathFolders,path.join(home,'.local/bin'),path.join(home,'.opencode/bin'),path.join(home,'.npm-global/bin'),path.join(home,'.claude/local')];
  if(windows)folders.push(path.join(env.APPDATA||path.join(home,'AppData/Roaming'),'npm'),path.join(home,'scoop/shims'));
  else if(platform==='linux')folders.push(...managedLinuxFolders(home,env));
  const result=[];
  await Promise.all(descriptors.filter(d => d.driver!=='browser-extension'&&!['acp', 'dsh-next', 'dsh-acp', 'dsh-desktop', 'dsh-web', 'opendesk-desktop'].includes(d.id)).map(async({id:adapter,name,commands})=>{
    // Hermes' Windows installer publishes its native launcher under the data
    // home's bin. A running desktop/daemon may predate the installer's PATH edit.
    // Keep this fallback Hermes-only and after PATH; never execute a setup GUI.
    const hermesLinux=platform==='linux'&&adapter==='hermes'?linuxHermesFolders(home,env):null;
    const adapterFolders=hermesLinux?[...pathFolders,...hermesLinux.preferred,...folders,...hermesLinux.fallback]:windows&&adapter==='hermes'?[...folders,
      ...(env.HERMES_HOME?[path.join(env.HERMES_HOME,'bin')]:[]),
      path.join(env.LOCALAPPDATA||path.join(home,'AppData/Local'),'hermes','bin')]:folders;
    const candidates=options.candidates?.[adapter]||[...new Set(adapterFolders)].flatMap(dir=>commands.flatMap(commandName=>(windows?[commandName+'.exe',commandName+'.cmd']:[commandName]).map(file=>path.resolve(dir,file))));
    const seen=new Set();
    let broken;
    for(const candidate of candidates){
      let executable;try {if(!fs.statSync(candidate).isFile())continue;executable=fs.realpathSync(candidate);if(!windows)fs.accessSync(executable,fs.constants.X_OK);}catch{continue;}
      const key=windows?executable.toLowerCase():executable;if(seen.has(key))continue;seen.add(key);
      try{
        const launch=command(executable,['--version'],env,platform);
        // Hermes bootstraps its Python environment even for --version. Match the
        // bounded native MCP probe budget without slowing other tools' failures.
        const probe=await new Promise(resolve=>execFile(launch.executable,launch.args,{env:launch.env,cwd:home,windowsHide:true,timeout:adapter==='hermes'?20000:5000,maxBuffer:65536},(error,stdout,stderr)=>resolve({error,stdout,stderr})));
        // Debian's dsh is Distributed/Dancer's Shell, not DeepSeek Harness.
        // It prints its identity even when --version exits 1. A known foreign
        // command must not become an unhealthy Agent or hide an actual install.
        if(adapter==='dsh'&&/\b(?:Distributed Shell|Dancer['’]s shell)\b/i.test(probe.stdout+'\n'+probe.stderr))continue;
        if(probe.error)throw probe.error;
        const output=probe.stdout;
        const version=String(output).match(/\bv?(\d+\.\d+\.\d+(?:[.+-][\w.-]+)?)/)?.[1];
        if(!version)throw new Error('版本信息不可识别');
        executable=launch.installationExecutable||(/\.(cmd|bat)$/i.test(executable)?(launch.args[0]&&/\.[cm]?js$/i.test(launch.args[0])?launch.args[0]:launch.executable):executable);
        result.push({adapter,name,executable,version,healthy:true,...(adapter==='opencode'?{compatibility:openCodeCompatibility(version)}:{})});broken=undefined;break;
      }catch(error){
        broken||={adapter,name,executable,healthy:false,error:'工具启动检查失败：'+(error.code||error.message)};
        // The first installed command on PATH is the user's selection. A
        // failed version probe must not silently select a different install.
        if(!options.candidates?.[adapter]&&pathFolders.some(dir=>path.resolve(dir)===path.dirname(candidate)))break;
      }
    }
    if(broken)result.push(broken);
  }));
  // command() is also frozen into legacy CLI workers; discovery-only
  // dependencies are loaded exclusively by scanTools().
  const runtime = require('./dsh-next-runtime.cjs');
  const [dshNext,rc5] = await Promise.all([runtime.discover(options),runtime.discoverRc5(options)]);
  const automaticNext = dshNext.some(row => row.adapter === 'dsh-next');
  const dedup=new Set(result.filter(row=>row.adapter==='dsh'&&row.healthy).map(row=>row.executable.toLowerCase()));
  for(const item of rc5){
    if(!dedup.has(item.command.toLowerCase())){
      const stale=result.findIndex(row=>row.adapter==='dsh'&&!row.healthy&&row.executable.toLowerCase()===item.command.toLowerCase());
      // A failed actual version probe is stronger evidence than package metadata.
      // Keep the unhealthy result rather than silently presenting a working CLI.
      if(stale<0)result.push({adapter:'dsh',name:'DeepSeek Harness',executable:item.command,version:item.version,healthy:true});
    }
    result.push({adapter:'dsh-acp',name:'DSH ACP',executable:item.executable,version:item.version,...(item.acpVerificationReason?{...runtime.acpUnavailable,error:'无法验证 DeepSeek Harness RC5 的 DSH ACP 组件，请核对官方安装后重新扫描。'}:{healthy:true})});
  }
  result.push(...dshNext, ...await require('./dsh-connection.cjs').discover(options, {automaticNext,rc5}));
  result.push(...await require('./opendesk-connection.cjs').discover(options));
  return result.sort((a,b)=>a.adapter.localeCompare(b.adapter));
}
module.exports={scanTools,command,tools,openCodeCompatibility,openCodeVersionError,isOpenCodeVersionRejection};
