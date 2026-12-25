// Controlled protocol fixture: no model, no execution or production credentials.
const readline=require('node:readline')
const {taskEventView}=require('../../../desktop/electron/task-event-view.cjs')
const {delegationList}=require('../../../desktop/electron/delegation-list.cjs')
const owner={requestId:'parent',conversationId:'conv',taskId:null,externalConnectionId:'external'}
const record={leaderId:'parent-node',parentRequestId:'parent',parentConversationId:'conv',parentTaskId:null,externalConnectionId:'external',memberId:'a',delegationId:'d1',taskId:'t1',requestId:'request',conversationId:'target-thread',state:'running',createdAt:'2026-12-24T00:00:00Z'}
const done={...record,memberId:'b',delegationId:'d2',taskId:'t2',requestId:'request-2',conversationId:'target-thread-2',state:'succeeded',createdAt:'2026-12-23T00:00:00Z'}
const waiting={...record,memberId:'c',delegationId:'d3',taskId:'t3',requestId:'request-3',conversationId:'target-thread-3',state:'running',createdAt:'2026-12-23T12:00:00Z'}
const network={nodes:[{nodeId:'a',machineId:'m'},{nodeId:'b',machineId:'m2'},{nodeId:'c',machineId:'m3'}],delegations:[record,done,waiting,{...record,externalConnectionId:'foreign',delegationId:'foreign',taskId:'foreign-task'}]}
const object=(properties={})=>({type:'object',properties,additionalProperties:false})
const tools=[{name:'list_agents',description:'List authorized fixture agents',inputSchema:object()},{name:'list_delegations',description:'List own tasks',inputSchema:object({limit:{type:'integer'},after:{type:'string'}})},{name:'task_result',description:'Read authorized task',inputSchema:object({delegationId:{type:'string'},waitMs:{type:'integer'},afterSeq:{type:'integer'},limit:{type:'integer'}})}]
for(const t of tools) t.annotations={readOnlyHint:true}
readline.createInterface({input:process.stdin}).on('line',line=>{
 try{
 const m=JSON.parse(line);if(m.id===undefined)return
 let result
 if(m.method==='initialize') result={protocolVersion:m.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'agentbridge-controlled-fixture',version:'1'}}
 else if(m.method==='tools/list') result={tools}
 else if(m.method==='tools/call'){
  const {name,arguments:a={}}=m.params;let v
  if(name==='list_agents')v={items:[{nodeId:'a',machineId:'m',name:'Codex fixture',machine:'Test worker',status:'connected',busy:true},{nodeId:'b',machineId:'m2',name:'OpenCode fixture',machine:'Build worker',status:'connected',busy:false},{nodeId:'c',machineId:'m3',name:'Claude fixture',machine:'Review worker',status:'connected',busy:true}]}
  else if(name==='list_delegations')v=delegationList(network,{nodeId:'parent-node'},owner,a)
  else if(name==='task_result'&&a.delegationId==='d1')v={taskId:'t1',delegationId:'d1',summary:'Controlled fixture: running test suite',status:'running',outcome:{evidence:'original-task'},...(a.afterSeq!==undefined?{events:taskEventView({taskId:'t1',lastSeq:2,events:[{seq:1,event:{kind:'started'}},{seq:2,event:{kind:'output',text:'Controlled output'}}]},a)}:{})}
  else if(name==='task_result'&&a.delegationId==='d2')v={taskId:'t2',delegationId:'d2',summary:'Controlled fixture: build succeeded',status:'succeeded',outcome:{evidence:'original-task'},result:{message:'Controlled build result'},...(a.afterSeq!==undefined?{events:taskEventView({taskId:'t2',lastSeq:2,events:[{seq:1,event:{kind:'started'}},{seq:2,event:{kind:'completed',result:{message:'Controlled build result'}}}]},a)}:{})}
  else if(name==='task_result'&&a.delegationId==='d3')v={taskId:'t3',delegationId:'d3',summary:'Controlled fixture: awaiting permission',status:'running',outcome:{evidence:'original-task'},waiting:{kind:'permission'},...(a.afterSeq!==undefined?{events:taskEventView({taskId:'t3',lastSeq:1,events:[{seq:1,event:{kind:'started'}}]},a)}:{})}
  else throw Error('unsupported')
  result={content:[{type:'text',text:JSON.stringify(v)}]}
 }else if(m.method==='ping')result={}
 else throw Error('unsupported method')
 process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\n')
 }catch(e){const m=JSON.parse(line);if(m.id!==undefined)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32603,message:'fixture refused'}})+'\n')}
})
