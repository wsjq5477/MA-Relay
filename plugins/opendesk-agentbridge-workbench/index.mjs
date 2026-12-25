import {z} from 'zod';
import {createCall} from './lib/transport.mjs';
import {readWorkbench,readTaskDetail} from './lib/workbench.mjs';
const detail=z.object({delegationId:z.string().min(1).max(128),afterSeq:z.number().int().nonnegative().optional()}).strict();
function safe(s){return String(s??'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,240)}
const statusLabels={queued:'排队',accepted:'已接收',running:'运行中',succeeded:'完成',failed:'失败',cancelled:'取消',rejected:'拒绝',unknown:'待核对',pending:'待关联'};
const status=t=>t.live?(t.waiting==='permission'?'等待授权':t.waiting==='input'?'等待输入':statusLabels[t.status]||'待核对'):'待核对 · '+(statusLabels[t.ledgerState]||'台账');
function overviewRows(data){
 const active=data.tasks.filter(t=>t.live&&['queued','accepted','running'].includes(t.status)).length;
 const waiting=data.tasks.filter(t=>t.live&&t.waiting).length;
 return [
  {label:'获准 Agent',value:String(data.agents.length)},{label:'已核验在途 / 等待',value:active+' / '+waiting},
  {label:'原委派记录',value:'已读取 '+data.tasks.length+' / 台账 '+data.ledgerTotal+(data.limited?'（部分显示）':'')},
  ...data.agents.map(a=>({label:safe(a.name),value:safe(a.machine)+' · '+safe(a.busy?'忙碌':a.state==='connected'?'在线':a.state)})),
  ...data.tasks.flatMap(t=>[{label:safe(t.name)+' · '+safe(status(t)),value:safe(t.machine)+(t.summary?' · '+safe(t.summary):'')},{label:'原委派 ID',value:safe(t.delegationId)},...(t.waitingSummary?[{label:'等待原因',value:safe(t.waitingSummary)}]:[]),...(t.errorCode?[{label:'原错误码',value:safe(t.errorCode)+(t.errorHint?' · '+safe(t.errorHint):'')}]:[])])
 ];
}
function detailRows(d){return [{label:'任务状态',value:status(d)},{label:'业务验收',value:'尚未判断'},{label:'事件游标',value:String(d.cursor)+(d.cursorGap?' · 缺口':'')+(d.hasMore?' · 有下一页':'')},...(d.waitingSummary?[{label:'等待原因',value:safe(d.waitingSummary)}]:[]),...(d.errorCode?[{label:'原错误码',value:safe(d.errorCode)+(d.errorPhase?' · '+safe(d.errorPhase):'')+(d.errorHint?' · '+safe(d.errorHint):'')}]:[]),...d.events.map(e=>({label:'#'+e.seq+' '+safe(e.kind),value:safe(e.text||[e.errorCode,e.errorHint].filter(Boolean).join(' · '))})),...(d.resultMessage?[{label:'执行结果（摘要）',value:safe(d.resultMessage)}]:[])];}
const render=rows=>({gui:ctx=>({type:'keyValue',items:ctx.resultObject?rows(ctx.resultObject):[{label:'AgentBridge',value:'等待读取原记录'}]}),cli:ctx=>ctx.resultObject?rows(ctx.resultObject).map(x=>x.label+'  '+x.value):['AgentBridge: 等待读取原记录']});
const format=data=>JSON.stringify(data,null,2);
const help={
 BRIDGE_DESCRIPTOR_REQUIRED:'请先选择原 AgentBridge 连接配置。',
 BRIDGE_CONNECTION_FILE_REQUIRED:'请在 AgentBridge 的 OpenDesk 接入配置复制 agentbridge.opendesk.json 的绝对路径，填入插件 connectionFile。',
 BRIDGE_CONNECTION_FILE_INVALID:'导出配置文件无法读取，或不是已启用的 AgentBridge 原连接；请重新复制对应 Agent 的导出路径。',
 BRIDGE_CONNECTION_AMBIGUOUS:'connectionFile 和 descriptorPath 只需选择一个，请保留当前原连接。',
 BRIDGE_DESCRIPTOR_INVALID:'原连接描述文件不符合受保护本机 Bridge 的格式；请重新核对配置，不要复制 Token。',
 BRIDGE_UNAVAILABLE:'无法连接本机 AgentBridge；请确认后台正在运行，再读取原任务。',
 BRIDGE_NOT_AUTHORIZED:'当前连接授权已失效或被拒绝；请在 AgentBridge 核对原连接授权，不要换身份接管旧任务。',
 BRIDGE_READ_REJECTED:'AgentBridge 拒绝读取原记录；请核对该原委派 ID 和当前授权。',
 BRIDGE_RESPONSE_INVALID:'原任务返回格式无法核对，请保留原记录并检查 Bridge 版本。',
 READ_ONLY:'工作台只允许读取，不会提交或控制任务。'
};
const query=async fn=>{try{return await fn()}catch(e){const code=typeof e?.code==='string'&&Object.hasOwn(help,e.code)?e.code:'WORKBENCH_READ_FAILED';const detail=e?.bridgeCode&&['CALLER_REVOKED','COLLABORATION_FORBIDDEN','CALLER_CONTEXT','NOT_FOUND'].includes(e.bridgeCode)?'（原状态 '+e.bridgeCode+'）':'';throw Object.assign(Error((help[code]||'无法核对原任务；请检查连接、原委派 ID 和事件游标。')+detail+' ['+code+']'),{code})}};
export default {id:'agentbridge-workbench',configSchema:z.object({descriptorPath:z.string().optional(),connectionFile:z.string().optional()}).strict(),setup(ctx){
 const call=createCall(ctx.options);
 const overview=async signal=>query(()=>readWorkbench(call,signal));
 const task=async(args,signal)=>query(()=>readTaskDetail(call,detail.parse(args),signal));
 ctx.tools.register({name:'agentbridge_workbench',description:'只读查看当前 AgentBridge 授权目标与原委派任务状态，不代表业务验收。',parameters:z.object({}).strict(),serialExecution:true,execute:async(_,context)=>{const data=await overview(context.abort);return {output:format(data),resultObject:data};},render:render(overviewRows)});
 ctx.tools.register({name:'agentbridge_task_detail',description:'只读原 delegationId 对应的事件与执行结果。afterSeq 用于原游标续读。',parameters:detail,serialExecution:true,execute:async(args,context)=>{const data=await task(args,context.abort);return {output:format(data),resultObject:data};},render:render(detailRows)});
 ctx.commands.register({name:'bridge-workbench',description:'打开一次 AgentBridge 原记录快照（只读）',execute:async(args,context)=>{if(args.trim())throw Error('No arguments required');return {title:'AgentBridge 协作工作台',output:format(await overview(context.abort))};}});
 ctx.commands.register({name:'bridge-task',description:'读取原委派详情：DELEGATION_ID [AFTER_SEQ]',execute:async(args,context)=>{const [delegationId,seq,...extra]=args.trim().split(/\s+/);if(extra.length)throw Error('Use DELEGATION_ID [AFTER_SEQ]');const data=await task({delegationId,...(seq!==undefined?{afterSeq:Number(seq)}:{})},context.abort);return {title:'AgentBridge 原任务',output:format(data)};}});
}};
