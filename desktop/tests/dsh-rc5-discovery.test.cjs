const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {scanTools,command}=require('../electron/tool-discovery.cjs');
const {discoverRc5,launch,nativeHome}=require('../electron/dsh-next-runtime.cjs');
function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'ab-rc5-')),app=path.join(home,'custom','dsh'),exe=path.join(app,'DeepSeek Harness.exe'),archive=path.join(app,'resources','app.asar'),cmd=path.join(app,'resources','runtime','cli','bin','dsh.cmd');
 fs.mkdirSync(path.dirname(cmd),{recursive:true});fs.writeFileSync(exe,'never launch discovery fixture');fs.writeFileSync(cmd,'official launcher shape fixture');fs.writeFileSync(path.join(app,'resources','runtime','versions.json'),JSON.stringify({schemaVersion:1,node:'24.18.1',pnpm:'11.7.0'}));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const version='0.3.0-rc.5';
 function write({shellName='@deepseek-ai/dsh-desktop',shellVersion=version,hostVersion=version,cliVersion=version,entry=true,acp=true,acpApp=true}={}){
  const files={},payload=[];let offset=0;
  function put(parts,data){let n={files};for(const p of parts.slice(0,-1))n=n.files[p]??={files:{}};const bytes=Buffer.from(data);n.files[parts.at(-1)]={size:bytes.length,offset:String(offset)};offset+=bytes.length;payload.push(bytes);}
  const manifest=(parts,name,v=version)=>put([...parts,'package.json'],JSON.stringify({name,version:v}));
  const scope=['dsh','node_modules','@deepseek-ai'];
  manifest([],shellName,shellVersion);
  manifest([...scope,'dsh-desktop-host'],'@deepseek-ai/dsh-desktop-host',hostVersion);
  manifest([...scope,'dsh'],'@deepseek-ai/dsh',cliVersion);
  if(entry)put([...scope,'dsh-desktop-host','lib','cli.js'],'export {};');
  if(acp)manifest([...scope,'dsh-acp'],'@deepseek-ai/dsh-acp');
  if(acpApp)manifest([...scope,'dsh-acp-app'],'@deepseek-ai/dsh-acp-app');
  const json=Buffer.from(JSON.stringify({files})),padding=Buffer.alloc((4-json.length%4)%4),prefix=Buffer.alloc(16);
  prefix.writeUInt32LE(4,0);prefix.writeUInt32LE(8+json.length+padding.length,4);prefix.writeUInt32LE(4+json.length+padding.length,8);prefix.writeUInt32LE(json.length,12);
  fs.writeFileSync(archive,Buffer.concat([prefix,json,padding,...payload]));
 }
 const options={home,platform:'win32',environment:{Path:'',APPDATA:path.join(home,'roaming'),LOCALAPPDATA:path.join(home,'local')},candidates:{claude:[],codex:[],opencode:[],hermes:[],pi:[],dsh:[],'dsh-next':[],'dsh-rc5':[exe,cmd,exe]}};
 return{home,exe,cmd,archive,version,write,options};
}
test('official RC5 custom location is discovered once as ordinary CLI, separate ACP, desktop connection hint; never legacy NEXT',async t=>{
 const f=fixture(t);f.write();
 const rows=await scanTools(f.options);
 assert.deepEqual(rows.map(x=>x.adapter),['dsh','dsh-acp','dsh-desktop']);
 assert.deepEqual(rows.map(x=>x.healthy),[true,true,false]);
 assert.equal(rows[0].executable,f.cmd);assert.equal(rows[0].version,f.version);
 assert.equal(rows[1].executable,f.exe);assert.equal(rows[2].errorCode,'DSH_CONNECTION_REQUIRED');
 const native=command(f.cmd,['--profile','headless','--json','-'],{},'win32');
 assert.deepEqual(native.args,['--expose-internals',path.join(f.archive,'dsh','node_modules','@deepseek-ai','dsh-desktop-host','lib','cli.js'),'--profile','headless','--json','-']);
 assert.equal(native.executable,f.exe);assert.equal(native.installationExecutable,f.cmd);assert.equal(native.env.ELECTRON_RUN_AS_NODE,'1');
 const acp=launch(f.exe,['--profile','acp'],f.home,{});assert.equal(acp.args[0],'--expose-internals');assert.equal(acp.env.DSH_HOME,f.home);
 assert.equal(nativeHome(f.exe,f.home,{DSH_DESKTOP_NEXT_HOME:path.join(f.home,'legacy')}),path.join(f.home,'.dsh'));
 assert.equal(nativeHome(f.exe,f.home,{DSH_HOME:path.join(f.home,'explicit')}),path.join(f.home,'explicit'));
 assert.throws(()=>nativeHome(f.exe,f.home,{DSH_HOME:'relative'}),{code:'CONVERSATION_CONFIG'});
});
test('false shell/version/missing CLI entry and missing wrapper cannot masquerade as RC5',async t=>{
 const f=fixture(t);
 for(const invalid of [{shellName:'other'},{shellVersion:'2.0.1-next'},{hostVersion:'0.3.0-rc.4'},{cliVersion:'0.3.0-rc.4'},{entry:false}]){
  f.write(invalid);assert.deepEqual(await discoverRc5(f.options),[]);
  assert.throws(()=>command(f.cmd,['--version'],{},'win32'),{code:'TOOL_LAUNCHER'});
 }
 f.write();fs.unlinkSync(f.cmd);assert.deepEqual(await discoverRc5(f.options),[]);
});
test('ACP missing independently disables ACP only, generic CLI and Desktop remain registered',async t=>{
 const f=fixture(t);f.write({acpApp:false});
 const rows=await scanTools(f.options);assert.equal(rows.find(x=>x.adapter==='dsh').healthy,true);assert.equal(rows.find(x=>x.adapter==='dsh-acp').healthy,false);assert.equal(rows.find(x=>x.adapter==='dsh-acp').executionSupported,false);
 assert.throws(()=>launch(f.exe,['--profile','acp'],f.home,{}),{code:'TOOL_LAUNCHER'});
});
test('PATH installed official dsh.cmd and alias to same exe do not duplicate physical install',async t=>{
 const f=fixture(t);f.write();
 const options={...f.options,environment:{...f.options.environment,Path:path.dirname(f.cmd)},candidates:{...f.options.candidates}};delete options.candidates['dsh-rc5'];
 const rows=await discoverRc5(options);assert.equal(rows.length,1);assert.equal(rows[0].command,f.cmd);
});

test('verified package metadata does not hide an observed CLI version probe failure',async t=>{const f=fixture(t);f.write();const rows=await scanTools({...f.options,candidates:{...f.options.candidates,dsh:[f.cmd]}});assert.equal(rows.filter(x=>x.adapter==='dsh').length,1);assert.equal(rows.find(x=>x.adapter==='dsh').healthy,false);assert.equal(rows.find(x=>x.adapter==='dsh-acp').healthy,true);});
