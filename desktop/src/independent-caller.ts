import {teamOperationFingerprint} from './team-operation-proof';
export const callerOperations = ['delegate','result','pending','reply','cancel'] as const;
export type CallerOperation = typeof callerOperations[number];
export const callerOperationNames:Record<CallerOperation,string> = {delegate:'委派',result:'原结果与事件',pending:'待处理请求',reply:'回复待处理请求',cancel:'取消原任务'};
export interface CallerAgent {agentId:string;kind:'native'|'mcp';name:string;purpose:string;disabled:boolean;revision:number;bindingStatus:string;endpoint?:{adapter:string;machineId:string;nodeId:string;endpointId:string}|null}
export interface CallerNativeNode {nodeId:string;name:string;machineId:string;machineName?:string;adapter:string}
export interface CallerGrant {agentId:string;endpointId:string;nodeId:string;machineId:string}
export interface IndependentCaller {principalId:string;agentId:string;enabled:boolean;revision:number;operations:CallerOperation[];grants:CallerGrant[]}
export interface CallerContext {principalId:string;contextId:string;enabled:boolean;revision:number}
export interface CallerSnapshot {items:IndependentCaller[];contexts:CallerContext[]}
export interface CallerIntent {method:string;params:Record<string,unknown>&{operationId:string}}
export const independentCallerIntentKey='agentbridge.independent-caller.original.v1';
// Directory-qualified keys never read or migrate the legacy global intent.
export const callerIntentKey=(directory?:string)=>directory===undefined?independentCallerIntentKey:independentCallerIntentKey+':directory:'+encodeURIComponent(directory);
const mutations=['agents.register','agents.confirmEndpoint','callers.create','callers.configure','callers.openContext','callers.closeContext','callers.rotateCredential','callers.revoke'];
export function readCallerIntent(raw:string):CallerIntent {
  const value=JSON.parse(raw);
  if(!value||!mutations.includes(value.method)||!value.params||typeof value.params!=='object'||Array.isArray(value.params)||typeof value.params.operationId!=='string'||!value.params.operationId.trim()||Object.hasOwn(value.params,'method'))throw Error('原操作记录无效');
  return value;
}
export const callerReceiptMethod=(intent:CallerIntent)=>intent.method.startsWith('agents.')?'agents.operation':'callers.operation';
export async function callerReceiptMatches(intent:CallerIntent,result:{operationId?:string;fingerprint?:string;state:string}) {
  return result.state==='confirmed'&&result.operationId===intent.params.operationId&&result.fingerprint===await teamOperationFingerprint(intent.method,intent.params);
}
export function nativeRegistrationTargets(nodes:CallerNativeNode[],agents:CallerAgent[]) {
  const known=new Set(agents.flatMap(agent=>agent.endpoint?[agent.endpoint.nodeId]:[]));
  return nodes.filter(node=>!known.has(node.nodeId));
}
export function availableCallerTargets(agents:CallerAgent[],agentId:string) {
  return agents.filter(a=>a.agentId!==agentId&&!a.disabled&&a.kind==='native'&&a.bindingStatus==='pinned'&&!!a.endpoint);
}
export function callerPolicy(targets:string[],operations:CallerOperation[]) {
  return {allowedAgentIds:[...new Set(targets)],operations:callerOperations.filter(op=>operations.includes(op))};
}
const absoluteFile=(v:unknown):v is string=>typeof v==='string'&&/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(v)&&!/[\u0000-\u001f\u007f]/.test(v);
export function callerHandoff(result:unknown) {
  if(!result||typeof result!=='object')return null;
  const r=result as {callerOperation?:boolean;configurationState?:string;contextId?:string;principalId?:string;revision?:number;configuration?:{command?:unknown;args?:unknown;env?:unknown}};
  const c=r.configuration;
  if(r.callerOperation!==true||r.configurationState!=='prepared'||!r.principalId||!r.contextId||!Number.isSafeInteger(r.revision)||!r.revision||r.revision<1||!c||!absoluteFile(c.command)||!Array.isArray(c.args)||c.args.length!==2||!absoluteFile(c.args[0])||!absoluteFile(c.args[1])||!/[\\/]runtime[\\/]mcp-client\.cjs$/.test(c.args[0])||!/[\\/]bridge-endpoint\.json$/.test(c.args[1])||JSON.stringify(c.env)!=='{"ELECTRON_RUN_AS_NODE":"1"}')return null;
  const descriptorPath=c.args[1];
  // Never display descriptor contents, arbitrary environment variables, or raw result.
  return {principalId:r.principalId,contextId:r.contextId,revision:r.revision,descriptorPath,stdio:{command:c.command,args:[...c.args] as string[],env:{ELECTRON_RUN_AS_NODE:'1'}}};
}

// JSON is also a valid YAML patch fragment. Mirror existing mcp-config nativeEntry; never write host files.
export function callerNativeSnippets(handoff:NonNullable<ReturnType<typeof callerHandoff>>) {
  return {dsh:[{insert:[{id:'agentbridge-mcp',name:'@deepseek-ai/dsh-mcp-client',config:{serverName:'agentbridge',transport:'stdio',...handoff.stdio}}]}],opendesk:{applications:{mcpmgr:{servers:[{id:'agentbridge',name:'AgentBridge',transport:'stdio',enabled:true,...handoff.stdio}]} }},workbench:{descriptorPath:handoff.descriptorPath}};
}

// Accept only a strictly matching export of the user-selected original context.
export function callerExportHandoff(context:CallerContext,principal:IndependentCaller,result:unknown) {
  const h=callerHandoff(result);
  return principal.enabled&&context.enabled&&context.principalId===principal.principalId&&h&&h.principalId===principal.principalId&&h.contextId===context.contextId&&h.revision===context.revision?h:null;
}

/** Shared identity can be disabled independently of its caller record. */
export function callerIdentityEnabled(principal:IndependentCaller,agents:CallerAgent[]) {
  return principal.enabled&&agents.some(a=>a.agentId===principal.agentId&&!a.disabled);
}

export const callerHostPresets = [
  {key:'dsh',label:'DSH 主 Agent',name:'DSH 主入口',externalKey:'dsh-main-local',purpose:'通过明确授权调用指定原生执行 Agent'},
  {key:'opendesk',label:'OpenDesk 主 Agent',name:'OpenDesk 主入口',externalKey:'opendesk-main-local',purpose:'通过明确授权调用指定原生执行 Agent'},
] as const;
export function registeredCallerSelection(intent:CallerIntent,result:unknown,registry:CallerAgent[]) {
  if(intent.method!=='agents.register'||intent.params.kind!=='mcp'||!result||typeof result!=='object')return null;
  const r=result as {agentId?:unknown};
  return typeof r.agentId==='string'&&registry.some(a=>a.agentId===r.agentId&&a.kind==='mcp'&&!a.disabled&&a.name===intent.params.name&&a.purpose===intent.params.purpose)?r.agentId:null;
}

// Registration alone is not a caller grant. Include only MCP identities without
// a caller record, so revoked callers and native execution targets cannot be
// mistaken for newly registered independent main identities.
export function pendingCallerIdentities(agents:CallerAgent[],callers:IndependentCaller[]) {
  const existing=new Set(callers.map(c=>c.agentId));
  return agents.filter(a=>a.kind==='mcp'&&!a.disabled&&!existing.has(a.agentId));
}
