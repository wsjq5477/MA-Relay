// Real local TCP SSH/SFTP and production installer + unmodified package daemon.
// The only agent is a synthetic Pi protocol process; no real model/account.
// Usage: node this-file <current source root> <old package dir> <new package dir>
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process'),{createHash,generateKeyPairSync,randomUUID}=require('node:crypto');
const [repoArg,oldArg,newArg]=process.argv.slice(2);if(!repoArg||!oldArg||!newArg)throw Error('explicit isolated source and packages required');
const repo=path.resolve(repoArg),oldPackage=path.resolve(oldArg),newPackage=path.resolve(newArg);
const {Server,utils}=require(path.join(repo,'node_modules/ssh2'));
const {SshManager}=require(path.join(repo,'desktop/electron/ssh-host.cjs')),{SshInstaller}=require(path.join(repo,'desktop/electron/ssh-install.cjs'));
const delay=ms=>new Promise(r=>setTimeout(r,ms)),read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const old=read(path.join(oldPackage,'manifest.json')),target=read(path.join(newPackage,'manifest.json'));
assert.equal(old.version,'0.6.0-alpha.71');assert.equal(target.version,'0.6.0-alpha.77');assert.ok(process.getuid&&process.getuid()>0,'non-root Linux only');
// Linux UNIX domain socket names are limited; keep fixture HOME short even if package cache TMPDIR is long.
const root=fs.mkdtempSync('/tmp/ab-ssh-auto-real-'),home=path.join(root,'remote-home'),clientDir=path.join(root,'client'),bin=path.join(home,'fixture-bin');
for(const p of [home,clientDir,bin])fs.mkdirSync(p,{recursive:true,mode:0o700});
const coordinatorId='ssh-auto-fixture-'+randomUUID(),keyFile=path.join(root,'synthetic-key.pem'),invocationLog=path.join(home,'fixture-invocations.jsonl');
const key=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs1',format:'pem'}}).privateKey;
fs.writeFileSync(keyFile,key,{mode:0o600});const parsed=utils.parseKey(key);
const serverKey=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs1',format:'pem'}}).privateKey;
fs.writeFileSync(path.join(bin,'pi'),`#!${process.execPath}
const fs=require('node:fs'),path=require('node:path');
const args=process.argv.slice(2);
if(args.includes('--version')){console.log('pi 1.0.0');process.exit(0)}
let prompt='';process.stdin.setEncoding('utf8');process.stdin.on('data',x=>prompt+=x);
process.stdin.on('end',()=>{fs.appendFileSync(${JSON.stringify(invocationLog)},JSON.stringify({prompt})+'\\n');
 const d=args[args.indexOf('--session-dir')+1];fs.mkdirSync(d,{recursive:true});const id='synthetic-third-party-pi-session';
 fs.writeFileSync(path.join(d,'session.jsonl'),JSON.stringify({type:'session',id,cwd:process.cwd()})+'\\n');
 const emit=v=>console.log(JSON.stringify(v));emit({type:'session',id,cwd:process.cwd()});
 emit({type:'message_end',message:{role:'assistant',content:[{type:'text',text:'SYNTHETIC_HISTORY_MARKER'}],stopReason:'stop'}});
 emit({type:'agent_end',willRetry:false});emit({type:'agent_settled',aborted:false});
});
`,{mode:0o700});
const peers=new Set(),children=new Set(),managers=[],report={scope:'actual non-root local TCP SSH, actual installer, plain released-source alpha.71 and current alpha.77 candidate production daemon builds; synthetic Pi worker only',uid:process.getuid(),status:'running',checks:[]};
let server;
const attrs=s=>({mode:s.mode,uid:s.uid,gid:s.gid,size:s.size,atime:Math.floor(s.atimeMs/1000),mtime:Math.floor(s.mtimeMs/1000)});
function serve(sftp){
 const handles=new Map();let next=0;
 const safe=p=>{const n=path.resolve(p);if(n!==home&&!n.startsWith(home+'/'))throw Error('fixture path outside isolated HOME');return n;};
 const err=(id,e)=>sftp.status(id,e?.code==='ENOENT'?2:e?.code==='EACCES'?3:4),ok=id=>sftp.status(id,0);
 const wrap=(name,fn)=>sftp.on(name,(id,...args)=>{try{fn(id,...args);}catch(e){err(id,e);}});
 wrap('OPEN',(id,p,flags,a)=>{const h=Buffer.from(String(++next)),fd=fs.openSync(safe(p),((flags&2)?((flags&32)?'wx':'w'):'r'),a.mode||0o600);handles.set(h.toString(),{fd,p});sftp.handle(id,h);});
 wrap('WRITE',(id,h,pos,data)=>{fs.writeSync(handles.get(h.toString()).fd,data,0,data.length,pos);ok(id);});
 wrap('READ',(id,h,pos,len)=>{const b=Buffer.alloc(len),n=fs.readSync(handles.get(h.toString()).fd,b,0,len,pos);n?sftp.data(id,b.subarray(0,n)):sftp.status(id,1);});
 wrap('CLOSE',(id,h)=>{const item=handles.get(h.toString());if(item?.fd!==undefined)fs.closeSync(item.fd);handles.delete(h.toString());ok(id);});
 for(const name of ['STAT','LSTAT'])wrap(name,(id,p)=>sftp.attrs(id,attrs((name==='LSTAT'?fs.lstatSync:fs.statSync)(safe(p)))));
 wrap('FSTAT',(id,h)=>sftp.attrs(id,attrs(fs.fstatSync(handles.get(h.toString()).fd))));
 wrap('SETSTAT',(id,p,a)=>{if(a.mode!==undefined)fs.chmodSync(safe(p),a.mode);ok(id);});
 wrap('MKDIR',(id,p,a)=>{fs.mkdirSync(safe(p),{mode:a.mode||0o700});ok(id);});
 wrap('OPENDIR',(id,p)=>{const h=Buffer.from(String(++next));handles.set(h.toString(),{dir:safe(p),read:false});sftp.handle(id,h);});
 wrap('READDIR',(id,h)=>{const item=handles.get(h.toString());if(item.read)return sftp.status(id,1);item.read=true;sftp.name(id,fs.readdirSync(item.dir).map(filename=>({filename,longname:filename,attrs:attrs(fs.lstatSync(path.join(item.dir,filename)))})));});
 wrap('RENAME',(id,a,b)=>{fs.renameSync(safe(a),safe(b));ok(id);});wrap('REMOVE',(id,p)=>{fs.unlinkSync(safe(p));ok(id);});
 sftp.on('close',()=>{for(const item of handles.values())if(item.fd!==undefined)try{fs.closeSync(item.fd);}catch{}handles.clear();});
}
const makeManager=pkg=>{const m=new SshManager({directory:clientDir,coordinatorId,openSshFiles:[],installer:new SshInstaller({directory:clientDir,coordinatorId,packageDirectory:pkg}),reserveAutomaticUpgrade:()=>()=>{}});managers.push(m);return m;};
async function until(readFn,predicate,timeout=180000){const end=Date.now()+timeout;while(Date.now()<end){let row;try{row=await readFn();}catch(error){row=error;}if(predicate(row))return row;await delay(300);}throw Error('original observed state timeout');}
const strictHostEnv={HOME:home,XDG_CONFIG_HOME:path.join(home,'config'),XDG_DATA_HOME:path.join(home,'data'),XDG_STATE_HOME:path.join(home,'state'),XDG_CACHE_HOME:path.join(home,'cache'),PATH:bin+':/usr/bin:/bin',LANG:'C.UTF-8',TMPDIR:path.join(home,'tmp')};
fs.mkdirSync(strictHostEnv.TMPDIR,{recursive:true,mode:0o700});
(async()=>{
 server=new Server({hostKeys:[serverKey]},peer=>{peers.add(peer);peer.on('error',()=>{});peer.on('close',()=>peers.delete(peer));peer.on('authentication',ctx=>{
  if(ctx.username!=='fixture'||ctx.method!=='publickey'||!ctx.key.data.equals(parsed.getPublicSSH()))return ctx.reject(['publickey']);
  if(ctx.signature&&!parsed.verify(ctx.blob,ctx.signature,ctx.hashAlgo))return ctx.reject(['publickey']);
  ctx.accept();
 });peer.on('ready',()=>peer.on('session',accept=>{const session=accept();session.on('sftp',accept=>serve(accept()));session.on('exec',(accept,_reject,info)=>{
  const channel=accept(),child=spawn('/bin/sh',['-c',info.command],{cwd:home,env:strictHostEnv,stdio:['pipe','pipe','pipe']});children.add(child);
  channel.pipe(child.stdin);child.stdout.pipe(channel,{end:false});child.stderr.pipe(channel.stderr,{end:false});child.on('close',code=>{children.delete(child);channel.exit(code??1);channel.end();});child.on('error',()=>{channel.exit(1);channel.end();});
  channel.on('close',()=>{if(children.has(child))child.kill('SIGTERM')});
 });}));});
 await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});
 let manager=makeManager(oldPackage);
 const created=await manager.call('machine.createSshDraft',{host:'127.0.0.1',port:server.address().port,username:'fixture',authKind:'privateKey',keyPath:keyFile});
 const id=created.connectionId,params={connectionId:id};
 let p=await manager.call('machine.testSsh',params);assert.ok(p.trustChallenge,'new synthetic SSH host must require trust');
 await manager.call('machine.trustHost',{...params,challengeId:p.trustChallenge.challengeId,fingerprint:p.trustChallenge.fingerprint});
 p=await manager.call('machine.testSsh',params);assert.equal(p.stage,'ready');assert.equal(p.probe.daemonVersion,old.version);
 const oldProbe=p.probe;
 try{await manager.call('machine.connectSsh',{...params,operationId:'fixture-old-install',installIfNeeded:true});}
 catch(error){
  if(error.code!=='DAEMON_START_FAILED')throw error;
  // A daemon that cannot bind its real socket is not a successful install +
  // reconnect. The installer did complete actual file verification/activation.
  const currentPath=path.join(oldProbe.installPath,'current.json'),oldCurrent=read(currentPath),identity=read(path.join(oldProbe.stateDirectory,'machine.json'));
  assert.equal(oldCurrent.version,old.version);
  assert.equal(oldCurrent.digest,new SshInstaller({directory:clientDir,coordinatorId,packageDirectory:oldPackage}).bundle().digest);
  assert.equal(identity.uid,process.getuid());assert.equal(identity.profileId,oldProbe.profileId);assert.equal(identity.ownerCoordinatorId,coordinatorId);
  const daemonLog=fs.readFileSync(path.join(oldProbe.stateDirectory,'logs/daemon.log'),'utf8');
  const osCode=daemonLog.match(/listen (EPERM|EACCES|EINVAL)/)?.[1]||'unconfirmed';
  report.checks.push('Actual old plain α.71 package verified, activated current.json and initialized original non-root owner/profile/UID identity; actual daemon start failed before any native task.');
  report.daemonStart={code:error.code,socketListen:osCode,source:oldCurrent.version,sourceDigest:oldCurrent.digest,uid:identity.uid,profileId:identity.profileId};
  assert.equal(fs.existsSync(invocationLog),false);
  // Genuine source rebuild differs from the published compatible pin. Never
  // remove the pin or claim this is the exact released bundle.
  const client=await manager.authenticate(manager.find(params));
  const sameInstaller=new SshInstaller({directory:clientDir,coordinatorId,packageDirectory:newPackage});
  const releasedPin=sameInstaller.release(old.version);
  if(releasedPin.digest!==oldCurrent.digest){
   await assert.rejects(sameInstaller.probe(client),{code:'SSH_VERSION_CONFLICT'});
   report.checks.push('Rebuilt old source digest differs from frozen published .71 pin; production probe preserves old directory and refuses automatic reuse.');
   report.pin={publishedDigest:releasedPin.digest,sourceRebuildDigest:oldCurrent.digest,refusal:'SSH_VERSION_CONFLICT'};
  }
  // Independently verify candidate upload/staging only; no activation or
  // replacement in the failed original profile. No new daemon start here.
  const separate=new SshInstaller({directory:path.join(root,'separate-target-profile'),coordinatorId,packageDirectory:newPackage});
  const probe=await separate.probe(client);assert.notEqual(probe.profileId,oldProbe.profileId);
  const staged=await separate.stageMaintenance(client,probe,'fixture-stage-only',()=>{});
  assert.equal(staged.release.version,target.version);assert.ok(fs.existsSync(path.join(staged.directory,'desktop/electron/remote-maintenance.cjs')));
  assert.equal(fs.existsSync(path.join(probe.installPath,'current.json')),false);
  assert.deepEqual(read(currentPath),oldCurrent);assert.deepEqual(read(path.join(oldProbe.stateDirectory,'machine.json')),identity);
  report.checks.push('Separate fresh target profile: production SFTP candidate upload, extraction, every-file digest verification and staged maintenance controller load succeeded; no target activation, original current.json and machine identity unchanged.');
  report.targetStage={version:staged.release.version,digest:staged.release.digest,activated:false};
  report.status='blocked';process.exitCode=2;return;
 }
 let c=manager.find(params);assert.equal(c.stage,'online');assert.equal(c.daemonVersion,old.version);
 const before=structuredClone(c.identity),originalMachine=read(path.join(before.stateDirectory,'machine.json')),oldInstall=read(path.join(before.installDirectory,'current.json'));
 report.checks.push('Actual old release-source package installed via production SSH/SFTP/installer and real daemon identity/hello bound.');
 let host=manager.host(params);
 const found=(await host.request('discover')).items.find(i=>i.adapter==='pi'&&i.executable===path.join(bin,'pi'));
 assert.ok(found?.healthy,'isolated synthetic Pi discoverable');
 const agent=await host.request('context',{nodeId:'fixture-pi',adapter:'pi',executable:found.executable});
 const originalRequest='fixture-completed-history';
 const task=await host.request('ipc',{op:'submit',agentId:agent.agentId,requestId:originalRequest,message:'Synthetic completed history only'});
 const completed=await until(()=>host.request('ipc',{op:'request',requestId:originalRequest}),row=>row?.status==='succeeded',30000);
 assert.equal(completed.taskId,task.taskId);assert.equal(completed.result.message,'SYNTHETIC_HISTORY_MARKER');
 const calls=()=>fs.readFileSync(invocationLog,'utf8').trim().split('\n').filter(Boolean).length;assert.equal(calls(),1);
 const receiptBefore=await host.request('daemon.receiptRead',{requestId:originalRequest});
 assert.equal(receiptBefore.state,'confirmed');report.checks.push('Original actual daemon completed one synthetic CLI task, native request receipt and original result confirmed.');
 manager.close();
 // No manual reconnect or user operation: autoReconnect persisted when the
 // original client closed. Same client identity and trust, newer package.
 manager=makeManager(newPackage);assert.equal(manager.find(params).autoReconnect,true);await manager.start();
 c=await until(()=>manager.find(params),row=>row?.stage==='online'&&row.daemonVersion===target.version,240000);
 const after=c.identity,nowMachine=read(path.join(after.stateDirectory,'machine.json')),nowInstall=read(path.join(after.installDirectory,'current.json'));
 for(const field of ['daemonId','machineId','connectionId','uid','profileId','installDirectory','stateDirectory'])assert.equal(after[field],before[field],field);
 for(const field of ['daemonId','ownerCoordinatorId','profileId','uid','stateDirectory'])assert.equal(nowMachine[field],originalMachine[field],field);
 assert.equal(nowInstall.version,target.version);assert.notEqual(nowInstall.digest,oldInstall.digest);
 assert.ok(fs.existsSync(oldInstall.versionPath),'old installed version retained');
 const operations=manager.lifecycleOperations.filter(op=>op.automatic);assert.equal(operations.length,1);assert.equal(operations[0].state,'confirmed');
 host=manager.host(params);
 const recovered=await host.request('ipc',{op:'request',requestId:originalRequest});assert.equal(recovered.taskId,completed.taskId);assert.equal(recovered.status,'succeeded');assert.equal(recovered.result.message,completed.result.message);
 const receiptAfter=await host.request('daemon.receiptRead',{requestId:originalRequest});assert.equal(receiptAfter.state,'confirmed');assert.equal(calls(),1);
 const originalId=operations[0].operationId;
 assert.equal((await manager.call('machine.operation',{operationId:originalId})).state,'confirmed');
 report.checks.push('Startup autoReconnect with no additional user request actually staged/replaced old package; version71→77, original profile UID daemon/machine/state identity, task/request/receipt/result/old directory preserved; exactly one automatic receipt, synthetic worker execution count unchanged.');
 report.original={taskId:completed.taskId,requestId:originalRequest,daemonId:before.daemonId,profileId:before.profileId,source:old.version,target:target.version,operationId:originalId};
 await manager.call('machine.disconnect',params);manager.close();manager=makeManager(newPackage);await manager.start();await delay(1500);
 assert.equal(manager.find(params).stage,'disconnected_manual');assert.equal(manager.find(params).autoReconnect,false);assert.equal(manager.lifecycleOperations.filter(op=>op.automatic).length,1);assert.equal(calls(),1);
 report.checks.push('Explicit disconnect stayed disconnected after startup; no new maintenance or native prompt.');
 report.status='passed';
})().catch(e=>{report.status='failed';report.error={code:e.code,message:e.message,stack:e.stack?.split('\n').slice(0,5).join('\n')};process.exitCode=1;}).finally(async()=>{
 for(const m of managers)m.close();for(const p of peers)p.end();for(const child of children)child.kill('SIGTERM');if(server)await new Promise(r=>server.close(r));
 let safeCleanup=true;const profiles=path.join(home,'state/agentbridge/profiles');
 if(fs.existsSync(profiles))for(const id of fs.readdirSync(profiles)){const d=path.join(profiles,id);if(!fs.existsSync(path.join(d,'daemon.lock')))continue;
  try{const identity=read(path.join(d,'machine.json')),lock=read(path.join(d,'daemon.lock'));assert.equal(identity.ownerCoordinatorId,coordinatorId);assert.equal(identity.uid,process.getuid());assert.equal(lock.daemonId,identity.daemonId);execFileSync(path.join(newPackage,'runtime/owned-stop'),[String(lock.pid),String(lock.pidStart),String(process.getuid())],{stdio:'ignore'});}catch(e){safeCleanup=false;report.cleanup='retained original isolated state; owned stop not confirmed';}
 }
 await delay(200);if(safeCleanup)fs.rmSync(root,{recursive:true,force:true});else report.retainedFixture=root;
 console.log(JSON.stringify(report,null,2));
});
