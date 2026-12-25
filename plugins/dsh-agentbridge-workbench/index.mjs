import {randomUUID} from 'node:crypto'
import {readWorkbench,readTaskDetail} from './lib/workbench.mjs'
export const name='agentbridge-workbench'
export const inject=['connection','webServer','tools']
const allowed=new Set(['list_agents','list_delegations','task_result'])
export function apply(ctx,config={}) {
  const serverName=config.serverName||'agentbridge'
  if(!/^[A-Za-z0-9_-]{1,32}$/.test(serverName)) throw Error('Invalid Bridge MCP server name')
  const call=async(raw,args,signal)=>{
    if(!allowed.has(raw)) throw Error('Only read-only workbench tools allowed')
    const name='mcp__'+serverName+'__'+raw
    if(!ctx.tools.get(name)) throw Object.assign(Error('AgentBridge MCP not connected'),{code:'MCP_UNAVAILABLE'})
    const deadline=AbortSignal.timeout(12000)
    signal=signal?AbortSignal.any([signal,deadline]):deadline
    // Use the official DSH execution pipeline, not raw ToolDefinition.execute.
    // No model call and no model-turn logging from a service read. Bridge retains
    // the same configured independent caller credential and authorizes every read.
    const batch=await ctx.tools.execute({calls:[{type:'tool-call',id:randomUUID(),name,arguments:JSON.stringify(args)}],signal})
    const result=batch.results[0]?.result
    if(!result||result.isError) throw Object.assign(Error('AgentBridge rejected read'),{code:'MCP_READ_FAILED'})
    return result.value
  }
  ctx.connection.rpc.handle('/agentbridge-workbench',async(endpoint,payload,signal,peer)=>{
    if(peer?.principal?.kind!=='owner')return {ok:false,error:{code:'FORBIDDEN',message:'Only the owner may view tasks.',details:{}}}
    try{
      if(endpoint==='snapshot'&&payload&&Object.keys(payload).length===0)return {ok:true,value:await readWorkbench(call,signal)}
      if(endpoint==='detail')return {ok:true,value:await readTaskDetail(call,payload,signal)}
      return {ok:false,error:{code:'INVALID_INPUT',message:'Unsupported read operation.',details:{}}}
    }catch(e){return {ok:false,error:{code:e?.code==='MCP_UNAVAILABLE'?'MCP_UNAVAILABLE':'READ_FAILED',message:e?.code==='MCP_UNAVAILABLE'?'请先在 DSH 连接 AgentBridge MCP。':'读取失败，检查 Bridge 连接与原任务权限后重试。',details:{}}}}
  })
}
