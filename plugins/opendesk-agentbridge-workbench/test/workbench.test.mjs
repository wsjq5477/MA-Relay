import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import plugin from '../index.mjs';
import {createCall} from '../lib/transport.mjs';
const token='synthetic_test_token_012345678901234567890123456789';
const result=(taskId='t')=>({delegationId:'d',taskId,status:'succeeded',outcome:{evidence:'original-task',terminal:true},events:{supported:true,taskId,afterSeq:0,cursor:1,items:[{seq:1,event:{kind:'output',text:'hello'}}]},result:{message:'completed'}});
async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'opendesk-ab-')),descriptor=path.join(dir,'descriptor.json'),calls=[];
 const server=http.createServer(async(req,res)=>{let text='';for await(const c of req)text+=c;const parsed=JSON.parse(text);calls.push(parsed);if(req.headers.authorization!=='Bearer '+token){res.writeHead(403).end();return;}let value;
 switch(parsed.name){case 'list_agents':value={items:[{nodeId:'n',name:'Codex',machine:'PC',status:'connected'}]};break;case 'list_delegations':value={items:[{delegationId:'d',taskId:'t',nodeId:'n',ledgerState:'running'}],liveTaskStatus:false,total:1};break;case 'task_result':value=result();break;default:throw Error('unexpected mutation');}
 res.setHeader('content-type','application/json');res.end(JSON.stringify({result:value}));});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 await fs.writeFile(descriptor,JSON.stringify({url:'http://127.0.0.1:'+server.address().port+'/tools',token,mode:'caller'}));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true})});
 return{descriptor,calls};
}
test('official-shaped native tool and command render results from scoped broker',async t=>{
 const f=await fixture(t),tools=[],commands=[];
 plugin.setup({options:{descriptorPath:f.descriptor},tools:{register:x=>tools.push(x)},commands:{register:x=>commands.push(x)}});
 assert.equal(tools.length,2);assert.equal(commands.length,2);
 const context={abort:new AbortController().signal},overview=await tools[0].execute({},context,{});
 assert.equal(overview.resultObject.tasks[0].status,'succeeded');assert.equal(overview.resultObject.tasks[0].live,true);
 const card=tools[0].render.gui({resultObject:overview.resultObject});assert.equal(card.type,'keyValue');assert.ok(card.items.some(x=>x.label==='Codex'));assert.ok(card.items.some(x=>x.label==='Codex · 完成'));assert.ok(card.items.some(x=>x.label==='原委派 ID'&&x.value==='d'));
 const d=await tools[1].execute({delegationId:'d'},context,{});assert.equal(d.resultObject.events[0].text,'hello');assert.equal(d.resultObject.resultMessage,'completed');assert.ok(tools[1].render.cli({resultObject:d.resultObject}).some(x=>x.includes('completed')));
 const cmd=await commands[0].execute('',context);assert.equal(JSON.parse(cmd.output).readOnly,true);
 assert.ok(f.calls.every(x=>['list_agents','list_delegations','task_result'].includes(x.name)));
 await assert.rejects(createCall(f.descriptor)('delegate',{}),{code:'READ_ONLY'});
});
test('descriptor invalid remote URL rejected and raw token absent',async t=>{const f=await fixture(t);await fs.writeFile(f.descriptor,JSON.stringify({url:'http://example.com:80/tools',token,mode:'caller'}));await assert.rejects(createCall(f.descriptor)('list_agents',{}),{code:'BRIDGE_DESCRIPTOR_INVALID'});assert.equal(f.calls.length,0);});
test('DSH and OpenDesk independently packaged projections stay byte-identical',async()=>{const local=await fs.readFile(new URL('../lib/workbench.mjs',import.meta.url));const dsh=await fs.readFile(new URL('../../dsh-agentbridge-workbench/lib/workbench.mjs',import.meta.url));assert.deepEqual(local,dsh);});
test('missing descriptor fails closed',async()=>{await assert.rejects(createCall(undefined)('list_agents',{}),{code:'BRIDGE_DESCRIPTOR_REQUIRED'});});
test('existing Bridge CollaborationBroker enforces original scope and token', {skip:!process.env.AGENTBRIDGE_REPO},async t=>{
 const {createRequire}=await import('node:module'),require=createRequire(import.meta.url);
 const {CollaborationBroker}=require(path.join(process.env.AGENTBRIDGE_REPO,'desktop/electron/collaboration-broker.cjs'));
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'opendesk-ab-broker-')),actual=[];
 const broker=new CollaborationBroker(dir,async(scope,name,args)=>{actual.push({scope,name,args});return {items:[]}});
 t.after(async()=>{broker.close();broker.server?.closeAllConnections();await fs.rm(dir,{recursive:true,force:true})});
 const scope={principalId:'fixture-owner',callerContextId:'fixture-context',credentialId:'fixture-credential'};
 const config=await broker.configure('fixture-context',scope);
 const d=config.args.at(-1),call=createCall(d);
 assert.deepEqual(await call('list_agents',{}),{structuredContent:{items:[]}});assert.deepEqual(actual[0].scope,scope);
 const old=JSON.parse(await fs.readFile(d,'utf8'));await fs.writeFile(d,JSON.stringify({...old,token:'wrong_token_12345678901234567890123456789'}));
 await assert.rejects(call('list_agents',{}),{code:'BRIDGE_NOT_AUTHORIZED'});assert.equal(actual.length,1);
});

test('owner-selected official export path resolves only the original AgentBridge connection',async t=>{const f=await fixture(t);const source=path.join(path.dirname(f.descriptor),'agentbridge.opendesk.json'),desc=path.join(path.dirname(f.descriptor),'bridge-endpoint.json');await fs.copyFile(f.descriptor,desc);const entry={id:'agentbridge',transport:'stdio',enabled:true,command:'never-execute',args:[path.join(path.dirname(desc),'mcp-client.cjs'),desc]};const write=async servers=>fs.writeFile(source,JSON.stringify({applications:{mcpmgr:{servers}}}));await write([entry]);const call=createCall({connectionFile:source});assert.equal((await call('list_agents')).structuredContent.items[0].name,'Codex');await write([entry,entry]);await assert.rejects(call('list_agents'),{code:'BRIDGE_CONNECTION_FILE_INVALID'});await write([{...entry,enabled:false}]);await assert.rejects(call('list_agents'),{code:'BRIDGE_CONNECTION_FILE_INVALID'});await assert.rejects(createCall({connectionFile:source,descriptorPath:desc})('list_agents'),{code:'BRIDGE_CONNECTION_AMBIGUOUS'});assert.equal(f.calls.length,1);});

test('native tool errors are actionable without leaking private file paths or response details',async()=>{const tools=[];plugin.setup({options:{connectionFile:'/private/wrong.json'},tools:{register:t=>tools.push(t)},commands:{register:()=>{}}});await assert.rejects(tools[0].execute({},{abort:new AbortController().signal}),e=>e.code==='BRIDGE_CONNECTION_FILE_REQUIRED'&&e.message.includes('agentbridge.opendesk.json')&&!e.message.includes('/private/'));});
