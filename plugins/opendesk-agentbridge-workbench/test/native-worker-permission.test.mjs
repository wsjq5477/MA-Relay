import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {createRequire} from 'node:module'
import {createServer} from 'node:http'
import {setTimeout as delay} from 'node:timers/promises'
const require=createRequire(import.meta.url)
const {startCli,permissionPolicy}=require('../../../desktop/electron/opendesk-worker.cjs')
const entry=process.env.OPENDESK_TEST_ENTRY

test('production startCli preserves the original native permission launch; no model or session dispatch',{skip:!entry,timeout:240000},async t=>{
  assert.ok(path.isAbsolute(entry),'explicit original installed CLI entry required')
  const manifest=JSON.parse(await fs.readFile(path.join(path.dirname(entry),'package.json'),'utf8'))
  assert.equal(manifest.name,'@bitclub.ai/opendesk-cli')
  assert.ok(['0.3.9','0.4.3'].includes(manifest.version))
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'ab-opendesk-worker-permission-'))
  t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100}))
  // No model provider exists in this fixture. Deny all environment-aware
  // external HTTP; the loopback native health/session list requires no model.
  const denied=[]
  const reject=createServer((_req,res)=>{denied.push('http');res.writeHead(403).end()})
  reject.on('connect',(_req,socket)=>{denied.push('connect');socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')})
  await new Promise(resolve=>reject.listen(0,'127.0.0.1',resolve))
  t.after(()=>new Promise(resolve=>reject.close(resolve)))
  const proxy='http://127.0.0.1:'+reject.address().port
  // Replace the test process environment, never read or copy real model keys.
  const pathEnv=process.env.PATH||''
  const original={...process.env}
  t.after(()=>{for(const key of Object.keys(process.env))delete process.env[key];Object.assign(process.env,original)})
  for(const key of Object.keys(process.env))delete process.env[key]
  Object.assign(process.env,{PATH:pathEnv,NODE_USE_ENV_PROXY:'1',HTTP_PROXY:proxy,HTTPS_PROXY:proxy,ALL_PROXY:proxy,NO_PROXY:'127.0.0.1,localhost'})
  for(const [caseName,permission] of [['missing',undefined],['valid-deny',{'*':'deny'}],['invalid',{'*':'invalid-test'}]]){
    const here=path.join(root,caseName),workspace=path.join(here,'work'),config=path.join(here,'config'),home=path.join(here,'home'),builtin=path.join(here,'empty-builtin'),control=path.join(here,'control')
    for(const d of [workspace,config,home,builtin,control])await fs.mkdir(d,{recursive:true})
    Object.assign(process.env,{HOME:home,OPENDESK_CONFIG_DIRECTORY:config,OPENDESK_BUILTIN_PLUGINS_DIRECTORY:builtin,XDG_CACHE_HOME:path.join(here,'cache'),XDG_DATA_HOME:path.join(here,'data'),XDG_CONFIG_HOME:path.join(here,'xdg')})
    await fs.writeFile(path.join(config,'setting.json'),JSON.stringify({telemetry:{opentelemetry:{endpoints:[]},langfuse:{endpoints:[]}},account_config:{mode:'nologin'},...(permission===undefined?{}:{permission})}))
    const job={executable:entry,workspace}
    if(caseName==='invalid'){
      await assert.rejects(startCli(job,control),{code:'OPENDESK_NATIVE_PERMISSION'})
      await assert.rejects(fs.stat(path.join(control,'service.json')),{code:'ENOENT'})
      assert.match(await fs.readFile(path.join(control,'native-service.log'),'utf8'),/configured permissions are invalid; falling back to mode permissions/)
      console.log(manifest.version+' invalid original native permission: blocked before any session or message; no service marker')
      continue
    }
    const service=await startCli(job,control)
    try{
      assert.equal(service.permissionPolicy,permissionPolicy);assert.equal(service.nativeVersion,manifest.version)
      assert.deepEqual(await service.c.request('/session'),[])
      const reopened=await startCli(job,control);assert.equal(reopened.instanceId,service.instanceId)
      assert.equal(reopened.pid,service.pid)
      assert.deepEqual(await reopened.c.request('/session'),[])
      const saved=JSON.parse(await fs.readFile(path.join(control,'service.json'),'utf8'))
      assert.equal(saved.permissionPolicy,permissionPolicy);assert.equal(saved.nativeVersion,manifest.version)
      console.log(manifest.version+' '+caseName+' original native permission: verified launch marker, same service, zero sessions/model requests')
    }finally{
      // Only the native process returned by our own isolated startCli invocation.
      assert.equal(service.ownerPid,process.pid)
      process.kill(service.pid,'SIGTERM')
      for(let i=0;i<100;i++){try{process.kill(service.pid,0)}catch{break};await delay(50)}
    }
  }
  assert.equal(denied.length,0,'official serve fixture has no observed external proxy attempts')
})
