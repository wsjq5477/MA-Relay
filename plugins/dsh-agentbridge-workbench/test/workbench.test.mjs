import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readWorkbench,readTaskDetail,extractPayload} from '../lib/workbench.mjs'
const require=createRequire(import.meta.url)
const {taskEventView}=require('../../../desktop/electron/task-event-view.cjs')
const {delegationList}=require('../../../desktop/electron/delegation-list.cjs')
const sig=new AbortController().signal
const owner={requestId:'parent',conversationId:'conv',taskId:null,externalConnectionId:'external'}
const parent={nodeId:'parent-node'}
const owned={leaderId:'parent-node',parentRequestId:'parent',parentConversationId:'conv',parentTaskId:null,externalConnectionId:'external',memberId:'a',delegationId:'d1',taskId:'t1',requestId:'request',conversationId:'target-thread',state:'running',createdAt:'2026-12-24T00:00:00Z'}
const network={nodes:[{nodeId:'a',machineId:'m'}],delegations:[owned,{...owned,delegationId:'other',externalConnectionId:'other',taskId:'private'}]}
const nodes={items:[{nodeId:'a',name:'Codex',machine:'Worker',status:'connected',busy:true,credential:'SECRET'}]}
const mcp=x=>({content:[{type:'text',text:JSON.stringify(x)}]})
const result={status:'running',delegationId:'d1',taskId:'t1',summary:'Running test suite',outcome:{evidence:'original-task'},waiting:{kind:'permission',credentials:'SECRET'},native:{secret:'SECRET'}}
test('actual Bridge ledger projection + execution read, own caller only',async()=>{
 const calls=[]
 const snapshot=await readWorkbench(async(n,a)=>{calls.push([n,a]);if(n==='list_agents')return mcp(nodes);if(n==='list_delegations')return mcp(delegationList(network,parent,owner,a));if(n==='task_result')return mcp(result);throw Error('unexpected')},sig)
 assert.equal(snapshot.tasks.length,1);assert.equal(snapshot.tasks[0].name,'Codex')
 assert.equal(snapshot.tasks[0].live,true);assert.equal(snapshot.tasks[0].waiting,'permission')
 assert.equal(snapshot.tasks[0].summary,'Running test suite');assert(!JSON.stringify(snapshot).includes('SECRET'));assert(!JSON.stringify(snapshot).includes('private'))
 assert.deepEqual(calls.map(x=>x[0]),['list_agents','list_delegations','task_result'])
})
test('read failure does not turn ledger state into live state',async()=>{
 const s=await readWorkbench(async(n,a)=>{if(n==='list_agents')return mcp(nodes);if(n==='list_delegations')return mcp(delegationList(network,parent,owner,a));throw Error('private error')},sig)
 assert.equal(s.tasks[0].ledgerState,'running');assert(!s.tasks[0].live);assert.equal(s.tasks[0].readError,'QUERY_FAILED');assert(!JSON.stringify(s).includes('private error'))
})
test('scope identity mismatch cannot become visible task result',async()=>{
 const s=await readWorkbench(async(n,a)=>n==='list_agents'?nodes:n==='list_delegations'?delegationList(network,parent,owner,a):{...result,taskId:'other-user'},sig)
 assert.equal(s.tasks[0].live,false);assert.equal(s.tasks[0].taskId,'t1')
})
test('native original task event projector, gap and raw payload privacy',async()=>{
 const ev=taskEventView({taskId:'t1',lastSeq:3,events:[{seq:1,event:{kind:'progress',text:'SECRET-command'}},{seq:3,event:{kind:'completed',result:{message:'tests passed'}}}]},{afterSeq:0,limit:30})
 const d=await readTaskDetail(async(n,a)=>{assert.equal(n,'task_result');assert.deepEqual(a,{delegationId:'d1',afterSeq:0,limit:30,waitMs:0});return {...result,status:'succeeded',result:{message:'tests passed',secret:'SECRET'},events:ev}}, {delegationId:'d1'},sig)
 assert.equal(d.cursor,3);assert.equal(d.cursorGap,true);assert.equal(d.events[0].detailsOmitted,true);assert.equal(d.resultMessage,'tests passed');assert(!JSON.stringify(d).includes('SECRET'))
})
test('bad detail cursor, unexpected argument and foreign task refused',async()=>{
 await assert.rejects(()=>readTaskDetail(async()=>result,{delegationId:'d1',nodeId:'other'},sig))
 await assert.rejects(()=>readTaskDetail(async()=>result,{delegationId:'d1',afterSeq:-1},sig))
 await assert.rejects(()=>readTaskDetail(async()=>({...result,delegationId:'other'}),{delegationId:'d1'},sig))
})
test('bounded detail and unsupported events do not falsely advance cursor',async()=>{
 const d=await readTaskDetail(async()=>({...result,events:{supported:false}}),{delegationId:'d1',afterSeq:2},sig);assert.equal(d.cursor,2);assert.equal(d.eventsSupported,false)
})
test('paging and limits are explicit instead of silently claiming all tasks',async()=>{
 let pages=0
 const s=await readWorkbench(async(n,a)=>{if(n==='list_agents')return nodes;if(n==='list_delegations'){pages++;return {items:[],liveTaskStatus:false,total:220,hasMore:true,next:'page'+pages}};throw Error('unexpected')},sig,{maxPages:2,maxRows:5})
 assert.equal(pages,2);assert.equal(s.ledgerTotal,220);assert.equal(s.limited,true)
})
test('malformed and error envelopes never treated as empty successful ledger',async()=>{
 assert.throws(()=>extractPayload({isError:true,structuredContent:{items:[]}}))
 await assert.rejects(()=>readWorkbench(async(n)=>n==='list_agents'?nodes:{items:[],liveTaskStatus:true},sig))
})
test('aborted snapshots do not call Bridge',async()=>{
 const a=new AbortController();a.abort()
 await assert.rejects(()=>readWorkbench(async()=>{throw Error('should not call')},a.signal),{name:'AbortError'})
})
test('operator waiting and failure diagnostics are bounded and source-backed',async()=>{
 const base={...result,status:'failed',waiting:{kind:'input',summary:'x'.repeat(500),requestIds:['PRIVATE']},error:{code:'TEST_FAILURE',message:'secret raw stderr'},outcome:{evidence:'original-task',errorPhase:'execution'}}
 const d=await readTaskDetail(async()=>({...base,events:taskEventView({taskId:'t1',lastSeq:2,events:[{seq:1,event:{kind:'waiting',waiting:{kind:'input',summary:'Check input',requestIds:['PRIVATE']}}},{seq:2,event:{kind:'failed',error:{code:'TEST_FAILURE',message:'secret raw stderr'}}}]},{afterSeq:0})}),{delegationId:'d1'},sig)
 assert.equal(d.waitingSummary.length,400);assert.equal(d.errorCode,'TEST_FAILURE');assert.equal(d.errorPhase,'execution');assert.equal(d.events[0].text,'Check input');assert.equal(d.events[1].errorCode,'TEST_FAILURE');assert(!JSON.stringify(d).includes('PRIVATE'));assert(!JSON.stringify(d).includes('secret raw stderr'))
})

test('known error clues are canonical and never echo raw stderr, URLs or secrets',async()=>{const raw={...result,status:'failed',error:{code:'CODEX_FAILED',message:'failed to initialize in-process app-server client: Read-only file system (os error 30) TOKEN=PRIVATE /private/user/path'},outcome:{evidence:'original-task',errorPhase:'execution'},events:taskEventView({taskId:'t1',lastSeq:1,events:[{seq:1,event:{kind:'failed',error:{code:'CODEX_FAILED',message:'Read-only file system SECRET'}}}]},{afterSeq:0})};const d=await readTaskDetail(async()=>raw,{delegationId:'d1'},sig);assert.equal(d.errorHint,'原生执行环境报告文件系统只读。');assert.equal(d.events[0].errorHint,d.errorHint);assert(!JSON.stringify(d).includes('PRIVATE'));assert(!JSON.stringify(d).includes('SECRET'));assert(!JSON.stringify(d).includes('/private'));const unknown=await readTaskDetail(async()=>({...raw,error:{code:'CODEX_FAILED',message:'SENSITIVE other error'}}),{delegationId:'d1'},sig);assert.equal(unknown.errorHint,undefined);});
