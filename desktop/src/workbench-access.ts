import type { AgentNode, McpStatus } from './types';

export type WorkbenchAccess =
  | { kind: 'opendesk'; state: 'ready'; connectionFile: string }
  | { kind: 'dsh'; state: 'ready'; serverName: 'agentbridge' }
  | { kind: 'opendesk' | 'dsh'; state: 'unavailable'; reason: string };

// Only project existing source-bound, explicitly valid authorization. This is
// a configuration handoff, not a native handshake or a new permission grant.
export function workbenchAccess(node: Pick<AgentNode, 'nodeId' | 'adapter' | 'online'>, status: McpStatus | null): WorkbenchAccess | null {
  const kind = ['opendesk','opendesk-desktop'].includes(node.adapter) ? 'opendesk' :
    ['dsh-web','dsh-desktop','dsh-next'].includes(node.adapter) ? 'dsh' : null;
  if (!kind) return null;
  if (!node.online || !status || status.nodeId !== node.nodeId || status.adapter !== node.adapter)
    return {kind, state:'unavailable', reason:'先刷新此 Agent 的原连接配置。'};
  if (!status.enabled || status.conflict || status.nativeTargetChanged || status.facts?.authorization !== 'valid' || status.facts?.ownership !== 'bridge' || status.facts?.config !== 'present')
    return {kind, state:'unavailable', reason:'当前原连接授权或配置未核对有效；先按接入状态完成配置。'};
  if (kind === 'dsh') return {kind,state:'ready',serverName:'agentbridge'};
  const connectionFile = status.files?.opendesk;
  // Only a concrete exported file path supplied by the existing backend. Do
  // not search for, parse, display, or copy the private endpoint descriptor.
  if (typeof connectionFile !== 'string' || !/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(connectionFile) || !/[\\/]agentbridge\.opendesk\.json$/i.test(connectionFile) || /[\u0000-\u001f\u007f]/.test(connectionFile))
    return {kind,state:'unavailable',reason:'请在更多操作中生成此 Agent 的独立配置文件。'};
  return {kind,state:'ready',connectionFile};
}
