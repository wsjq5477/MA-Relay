import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {createRequire} from 'node:module'
const {nativeEntry}=createRequire(import.meta.url)('../../../desktop/electron/mcp-config.cjs')

/** Actual DSH RC5 Web host + actual original Bridge stdio transport.
 * Requires an already installed workbench in an explicit isolated test profile.
 * Never starts a real model or prints the ephemeral login credential. */
export async function startDshHost(t,configuration,{entry,home,port=18768}) {
  assert.ok(path.isAbsolute(entry)&&path.isAbsolute(home)&&home.includes('.workbench-test/'),'explicit isolated DSH test profile required')
  const patch=path.join(home,'native-bridge-patch.json')
  const originalEntry=nativeEntry('dsh-web',configuration)
  // Match actual Bridge export and the official host default loading mode.
  originalEntry.config.failOnStartupError=true
  await fs.writeFile(patch,JSON.stringify([
    ...['session-log-deepseek','session-telemetry-otel','desktop-product-telemetry','llm-deepseek-account','llm-deepseek'].map(id=>({id,disabled:true})),
    {id:'llm-pi-ai',config:{providers:{fixture:{api:'openai-completions',baseURL:'http://127.0.0.1:19999/v1',apiKeyEnv:'NATIVE_TEST_KEY',models:[{id:'fixture',contextWindow:32768,maxTokens:4096,reasoningEfforts:false}],retryPolicy:{mode:'normal',maxRetries:0}}}}},
    {id:'agent-default-model',config:{provider:'fixture',model:'fixture'}},
    {insert:[originalEntry]}
  ]))
  const app=spawn(process.execPath,[entry,'--profile','web','--patch',patch,'--no-open','--host','127.0.0.1','--port',String(port)],{env:{...process.env,DSH_HOME:home,HOME:path.join(home,'isolated-home'),XDG_CACHE_HOME:path.join(home,'isolated-cache'),XDG_DATA_HOME:path.join(home,'isolated-data'),XDG_CONFIG_HOME:path.join(home,'isolated-config'),DSH_PERMISSION_MODE:'read-only',NATIVE_TEST_KEY:'synthetic-only'},stdio:['ignore','pipe','pipe']})
  let lines='',exit=null;const finished=new Promise(r=>app.once('close',c=>{exit=c;r()}));
  for(const stream of [app.stdout,app.stderr])stream.on('data',chunk=>{lines=(lines+String(chunk)).slice(-65536)})
  t.after(async()=>{app.kill();await finished;await fs.rm(patch,{force:true})})
  let login
  for(let i=0;i<240;i++){login=lines.match(/^dsh web: (http[^\s]+)$/m)?.[1];if(login)break;if(exit!==null)break;await delay(1000)}
  assert.ok(login,'Actual DSH test host did not become ready')
  const base='http://127.0.0.1:'+port
  assert.equal(new URL(login).origin,base)
  // Browser-owner credential exchange stays in memory. Do not follow unknown origins.
  const res=await fetch(login,{redirect:'manual',signal:AbortSignal.timeout(15000)})
  const cookie=res.headers.getSetCookie().map(x=>x.split(';',1)[0]).join('; ')
  assert.ok(cookie,'DSH isolated owner credential exchange failed')
  let seq=0
  const rpc=async(name,payload,owner=true)=>{
    const r=await fetch(base+'/agentbridge-workbench/'+name,{method:'POST',headers:{'content-type':'application/json',...(owner?{cookie}:{})},body:JSON.stringify({type:'client-request',rpcId:'controlled-'+ ++seq+'-'+randomUUID(),method:name,payload}),signal:AbortSignal.timeout(30000)})
    if(!r.ok)return {ok:false,status:r.status}
    return (await r.json()).result
  }
  return {rpc}
}
