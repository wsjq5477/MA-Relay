import type { AgentNode, Delegation, Snapshot, Task } from './types';
import type { CallerAgent, CallerSnapshot } from './independent-caller';
import { indexDelegationEvidence } from './delegation-evidence';
import { canCallBridge, canReceiveDelegation } from './connection-capabilities';
import { isTerminal, isVerificationTask, labels } from './api';

export const routingMainAdapter=(adapter:string)=>adapter==='opendesk'||adapter==='opendesk-desktop'||['dsh','dsh-next','dsh-acp','dsh-desktop','dsh-web'].includes(adapter);
export const routingTargetAdapter=(adapter:string)=>adapter==='codex'||adapter==='opencode';
export const routingNodeKey=(n:AgentNode)=>JSON.stringify([n.machineId,n.nodeId]);
export const routeTaskKey=(t:Task)=>JSON.stringify([t.machineId,t.nodeId,t.taskId,t.requestId,t.conversationId,t.executionId]);
export type RoutingRow={key:string;routeId:string;receipt:Delegation;task?:Task;reason?:string;status:string;active:boolean;waiting:boolean;current:boolean;eventEligible:boolean};
export type RoutingPolicy={relationId:string;enabled:boolean;leaderId:string|null;memberIds:string[];revision:number;envelope:{revision:number;allowedNodeIds:string[]}};
export type RoutingRoute={id:string;target:AgentNode;targetLabel:string;available:boolean;authorization:'connected'|'preauthorized'|'independent';rows:RoutingRow[]};
export type RoutingMain={id:string;kind:'native'|'independent';name:string;machineLabel:string;status:string;routes:RoutingRoute[];node?:AgentNode;principalId?:string};
export type RoutingProjection={mains:RoutingMain[];history:RoutingRow[];excluded:number};
const unique=<T,>(rows:T[])=>rows.length===1?rows[0]:undefined;
const routable=(node:AgentNode)=>!node.removed&&!node.supersededBy;
export function exactRoutingDetail(original:Task,detail:Task) {
  return !!original.machineId&&!!original.nodeId&&!!original.requestId&&!!original.conversationId&&!!original.executionId&&!!original.targetAgent&&original.targetAgent===detail.targetAgent&&original.machineId===detail.machineId&&original.taskId===detail.taskId&&original.requestId===detail.requestId&&original.conversationId===detail.conversationId&&original.executionId===detail.executionId&&(!detail.nodeId||original.nodeId===detail.nodeId)&&!detail.historical;
}
// The same definitive task/receipt binding is used by the existing audit UI.
// No display name or approximate session identity participates in matching.
export function routingProjection(snapshot:Snapshot,current:boolean,registry:CallerAgent[]=[],callers?:CallerSnapshot,policies?:RoutingPolicy[]):RoutingProjection {
  const nodes=(snapshot.nodes??[]).filter(routable),mains:RoutingMain[]=[],delegations=snapshot.delegations??[];
  const evidence=indexDelegationEvidence(snapshot.tasks,delegations);
  const nodeById=(id:string)=>unique(nodes.filter(n=>n.nodeId===id));
  const machineName=(id:string)=>unique((snapshot.machines??[]).filter(m=>m.machineId===id&&!m.removed))?.name??'原机器未核对';
  const makeRoute=(mainId:string,target:AgentNode):RoutingRoute=>({id:JSON.stringify([mainId,target.machineId,target.nodeId]),target,targetLabel:machineName(target.machineId),authorization:'connected',available:current&&target.online&&target.connected&&canReceiveDelegation(target),rows:[]});
  const relations=snapshot.relations??(snapshot.collaboration?[{...snapshot.collaboration,relationId:'legacy-selected',enabled:true}]:[]);
  for(const n of nodes.filter(n=>routingMainAdapter(n.adapter)&&nodeById(n.nodeId)===n)) {
    const matching=relations.filter(r=>r.enabled&&r.leaderId===n.nodeId),r=unique(matching);
    const id='native:'+routingNodeKey(n),routes:RoutingRoute[]=[];
    if(r){const policy=unique((policies??[]).filter(p=>p.enabled&&p.relationId===r.relationId&&p.leaderId===n.nodeId&&p.revision===r.revision));
      for(const targetId of new Set([...r.memberIds,...(policy?.envelope.allowedNodeIds??[])])){const t=nodeById(targetId);if(t&&routingTargetAdapter(t.adapter)&&t.nodeId!==n.nodeId){const route=makeRoute(id,t);if(!r.memberIds.includes(targetId)){route.authorization='preauthorized';route.available=false;}routes.push(route);}}}
    if(n.connected||r) mains.push({id,kind:'native',name:n.name,machineLabel:machineName(n.machineId),node:n,status:!current?'上次记录 · 未核对':matching.length>1?'原授权存在歧义':!n.connected||!n.online?'离线或未接入':!canCallBridge(n)?'原 MCP 能力未确认':r?'已保存授权':'尚未保存授权',routes});
  }
  // CallerService principals are not native nodes: a declared name is not proof
  // of the actual host. Endpoint and context must be bound exactly; no token lookup.
  if(callers)for(const principal of callers.items) {
    if(unique(callers.items.filter(p=>p.principalId===principal.principalId))!==principal)continue;
    const a=unique(registry.filter(x=>x.agentId===principal.agentId&&x.kind==='mcp'));
    if(!a)continue;
    const id='independent:'+principal.principalId, routes:RoutingRoute[]=[];
    const contexts=callers.contexts.filter(c=>c.principalId===principal.principalId&&c.enabled);
    if(principal.enabled&&!a.disabled&&principal.operations.includes('delegate'))for(const grant of principal.grants){
      const registered=unique(registry.filter(x=>x.agentId===grant.agentId&&x.kind==='native'&&!x.disabled&&x.bindingStatus==='pinned'&&x.endpoint?.endpointId===grant.endpointId&&x.endpoint.nodeId===grant.nodeId&&x.endpoint.machineId===grant.machineId));
      const t=unique(nodes.filter(n=>n.nodeId===grant.nodeId&&n.machineId===grant.machineId));
      if(!registered||!t||registered.endpoint?.adapter!==t.adapter||!routingTargetAdapter(t.adapter))continue;
      if(routes.some(r=>r.target.nodeId===t.nodeId&&r.target.machineId===t.machineId))continue;
      const route=makeRoute(id,t);route.authorization='independent';route.available=route.available&&contexts.length>0;routes.push(route);
    }
    mains.push({id,kind:'independent',name:a.name,machineLabel:'独立 MCP 入口 · 宿主未绑定',principalId:principal.principalId,status:!current?'上次记录 · 未核对':!principal.enabled||a.disabled?'原身份已停用':!principal.operations.includes('delegate')?'未授予委派':!contexts.length?'原授权已读取 · 未开启上下文':'原授权已读取 · 入口连接未验证',routes});
  }
  let excluded=0;const history:RoutingRow[]=[];
  for(const receipt of delegations){
    if(delegations.filter(d=>d.delegationId===receipt.delegationId).length!==1){excluded++;continue;}
    const resolved=evidence.original(receipt);const t=resolved?.state==='matched'&&evidence.source(resolved.task)===receipt?resolved.task:undefined;
    if(t&&isVerificationTask(t))continue;
    const main=receipt.callerPrincipalId?unique(mains.filter(m=>m.principalId===receipt.callerPrincipalId)):unique(mains.filter(m=>m.node?.nodeId===receipt.leaderId));
    const route=main&&unique(main.routes.filter(r=>r.target.nodeId===receipt.memberId));
    if(!main||!route){excluded++;continue;}
    const validContext=main.kind==='native'||!!(receipt.callerContextId&&callers&&unique(callers.contexts.filter(c=>c.principalId===main.principalId&&c.contextId===receipt.callerContextId&&c.enabled)));
    const bound=!!t&&!!t.machineId&&!!t.nodeId&&!!t.requestId&&!!t.executionId&&!!t.conversationId&&t.nodeId===route.target.nodeId&&t.machineId===route.target.machineId;
    const authoritative=!!(bound&&current&&route.target.online&&t&&!t.historical&&validContext&&route.authorization!=='preauthorized');
    const active=!!(authoritative&&t&&!isTerminal(t)&&!t.waiting&&['queued','accepted','running'].includes(t.status));
    const waiting=!!(t&&!isTerminal(t)&&(t.waiting||t.status==='unknown'));
    const status=bound?t!.waiting&&!isTerminal(t!)?'等待处理':labels[t!.status]:receipt.state==='rejected'?'委派未接收':'原任务未核对';
    const row:RoutingRow={key:bound?routeTaskKey(t!):'receipt:'+receipt.delegationId,routeId:route.id,receipt,task:bound?t:undefined,status,active,waiting,current:authoritative,eventEligible:authoritative&&route.available&&validContext,reason:!bound?(resolved?.state==='ambiguous'?'原执行归属不唯一':'原执行标识未完整核对'):!authoritative?'上次记录或当前不可核对':undefined};
    route.rows.push(row);history.push(row);
  }
  const sort=(a:RoutingRow,b:RoutingRow)=>Number(b.active)-Number(a.active)||Number(b.waiting)-Number(a.waiting)||(b.task?.updatedAt??b.receipt.createdAt).localeCompare(a.task?.updatedAt??a.receipt.createdAt);
  for(const main of mains)for(const route of main.routes)route.rows.sort(sort);
  return {mains,history:history.sort(sort),excluded};
}
// A previous reading or unknown task cannot look successful.
export function routingHistoryTone(row:RoutingRow):'active'|'waiting'|'success'|'failed'|'unknown' {
  if(!row.current||!row.task||row.task.status==='unknown')return 'unknown';
  if(row.active)return 'active';
  if(row.waiting)return 'waiting';
  if(row.task.status==='succeeded')return 'success';
  if(row.task.status==='failed'||row.task.status==='cancelled')return 'failed';
  return 'unknown';
}
export type RouteWatch={key:string;routeId:string;seq:number;createdAt:string;task:Task};
export function observedRouteWatches(rows:RoutingRow[]):RouteWatch[]{
  return rows.flatMap(row=>row.eventEligible&&row.task&&Number.isSafeInteger(row.task.lastSeq)&&row.task.lastSeq>=0?[{key:row.key,routeId:row.routeId,seq:row.task.lastSeq,createdAt:row.receipt.createdAt,task:row.task}]:[]);
}
// Only new observation since an uninterrupted current baseline; cold start,
// reconnect, revision changes, historic imports, and duplicate snapshots cannot pulse.
export function routeReadPlan(previous:Map<string,RouteWatch>|null,next:RouteWatch[],previousTime:number):Array<{watch:RouteWatch;after:number}> {
  if(!previous)return [];
  const plan:Array<{watch:RouteWatch;after:number}>=[];
  for(const watch of next){const prior=previous.get(watch.key);if(prior&&prior.routeId===watch.routeId&&watch.seq>prior.seq)plan.push({watch,after:prior.seq});
    else if(!prior&&Number.isFinite(Date.parse(watch.createdAt))&&Date.parse(watch.createdAt)>=previousTime&&watch.seq>0)plan.push({watch,after:0});}
  return plan;
}
export type RoutePulse={key:string;rowKey:string;routeId:string;seq:number;direction:'out'|'in';kind:string};
export function verifiedRoutePulses(watch:RouteWatch,after:number,detail:Task):RoutePulse[] {
  if(!exactRoutingDetail(watch.task,detail)||!Array.isArray(detail.events))return [];
  const counts=new Map<number,number>();for(const e of detail.events)counts.set(e.seq,(counts.get(e.seq)??0)+1);
  const pulses:RoutePulse[]=[];for(const e of detail.events){if(!Number.isSafeInteger(e.seq)||e.seq<=after||e.seq>watch.seq||counts.get(e.seq)!==1||!Number.isFinite(Date.parse(e.timestamp)))continue;
    const kind=e.event?.kind;const direction=kind==='accepted'||kind==='started'?'out':kind==='completed'||kind==='failed'||kind==='cancelled'?'in':null;
    if(direction)pulses.push({key:JSON.stringify([watch.key,e.seq]),rowKey:watch.key,routeId:watch.routeId,seq:e.seq,direction,kind});}
  return pulses.sort((a,b)=>a.seq-b.seq);
}
export function recommendedRoutingTargets(nodes:AgentNode[],leaderId:string){return nodes.filter(n=>n.nodeId!==leaderId&&routingTargetAdapter(n.adapter)&&routable(n)&&n.connected&&n.online&&canReceiveDelegation(n)&&nodes.filter(x=>x.nodeId===n.nodeId).length===1).map(n=>n.nodeId);}
