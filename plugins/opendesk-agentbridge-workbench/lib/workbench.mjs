// Caller-owned, read-only Bridge projection, independent of the host UI.
// Never accept an arbitrary MCP tool, mutate delegation state, or infer live state from the ledger.
const plain = x => x && typeof x === 'object' && !Array.isArray(x)
const str = (x,n=512) => typeof x === 'string' ? x.slice(0,n) : undefined
const iso = x => typeof x === 'string' && Number.isFinite(Date.parse(x)) ? x : undefined
const id = x => typeof x === 'string' && x.length > 0 && x.length <= 4096
const states = new Set(['pending','queued','accepted','running','succeeded','failed','cancelled','unknown','rejected'])
const active = x => ['pending','queued','accepted','running','unknown'].includes(x)
const classify = x => states.has(x) ? x : 'unknown'
const required = (x, msg) => { if (!x) throw new Error(msg); return x }
function safeError(x) { return { code: typeof x?.code === 'string' && /^[A-Z0-9_/-]{1,96}$/i.test(x.code) ? x.code : 'QUERY_FAILED' } }
// Project only a closed set of diagnostic clues from authorized original
// error fields. Never expose an arbitrary stderr, file path, URL, or token.
function errorHint(x) {
  const value=[str(x?.code,100),str(x?.message,4000)].filter(Boolean).join(' ')
  if(/read-only file system|\bEROFS\b|只读文件系统/i.test(value))return '原生执行环境报告文件系统只读。'
  if(/rate.?limit|too many requests|quota exceeded|usage limit|额度已用完|用量限制/i.test(value))return '原生服务报告用量或速率限制。'
  if(/authentication failed|invalid api key|not logged in|login required|HTTP 401|账号未登录|认证失败/i.test(value))return '原生服务报告登录或认证失败。'
  if(/permission denied|\bEACCES\b|access is denied|拒绝访问/i.test(value))return '原生执行报告权限拒绝。'
  if(/\bECONNREFUSED\b|\bENOTFOUND\b|network error|connection refused|连接被拒绝/i.test(value))return '原生服务报告连接失败。'
  if(/timed out|\btimeout\b|\bETIMEDOUT\b|超时/i.test(value))return '原生连接或执行报告超时。'
}

export function extractPayload(raw) {
  required(plain(raw),'Bridge returned no result')
  required(raw.isError !== true,'Bridge rejected the read')
  if (plain(raw.structuredContent)) return raw.structuredContent
  if (Array.isArray(raw.content)) {
    const text=raw.content.filter(x=>x?.type==='text'&&typeof x.text==='string').map(x=>x.text).join('\n')
    return required(JSON.parse(text),'Bridge returned empty JSON')
  }
  if (Array.isArray(raw.items) || typeof raw.status === 'string') return raw
  throw Error('Bridge response is not a recognized JSON result')
}
function agentView(x) {
  if (!plain(x) || !id(x.nodeId)) return null
  return {nodeId:x.nodeId,name:str(x.name)||'Agent',machine:str(x.machine)||str(x.machineId)||'Unknown machine',
    adapter:str(x.adapter),state:str(x.status)||'unknown',busy:x.busy===true}
}
function ledgerView(x, agents) {
  if (!plain(x)||!id(x.delegationId)||!id(x.nodeId)) return null
  const a=agents.get(x.nodeId)
  return {delegationId:x.delegationId,taskId:id(x.taskId)?x.taskId:undefined,nodeId:x.nodeId,
    name:a?.name||'Unknown target',machine:a?.machine||str(x.machineId)||'Unknown machine',
    createdAt:iso(x.createdAt),ledgerState:classify(x.ledgerState),errorCode:typeof x.errorCode==='string'?safeError({code:x.errorCode}).code:undefined,live:false}
}
export function projectResult(raw, expected) {
  required(plain(raw),'Invalid task response')
  required(raw.delegationId===expected.delegationId,'Original delegation mismatch')
  if (expected.taskId) required(raw.taskId===expected.taskId,'Original task mismatch')
  return {taskId:id(raw.taskId)?raw.taskId:expected.taskId,
    status:classify(raw.status),live:raw.outcome?.evidence==='original-task',
    waiting:['permission','input'].includes(raw.waiting?.kind)?raw.waiting.kind:undefined,
    waitingSummary:['permission','input'].includes(raw.waiting?.kind)?str(raw.waiting?.summary,400):undefined,
    errorPhase:['before_execution','execution'].includes(raw.outcome?.errorPhase)?raw.outcome.errorPhase:undefined,
    summary:str(raw.summary,400),canContinue:raw.canContinue===true,
    errorCode:safeError(raw.error).code === 'QUERY_FAILED' && !raw.error ? undefined : safeError(raw.error).code,
    errorHint:raw.outcome?.evidence==='original-task'?errorHint(raw.error):undefined,
    businessAcceptance:'not-evaluated'}
}
function eventView(row) {
  if (!plain(row)||!Number.isSafeInteger(row.seq)||row.seq<1||!plain(row.event)) return null
  const ev=row.event
  return {seq:row.seq,timestamp:iso(row.timestamp),kind:str(ev.kind,50)||'unmapped',
    // The Bridge intentionally omits progress command arguments. Never reconstruct them.
    detailsOmitted:ev.detailsOmitted===true,
    waiting:['permission','input'].includes(ev.waiting?.kind)?ev.waiting.kind:undefined,
    ...(ev.kind==='output'?{text:str(ev.text,2000)}:{}),
    ...(ev.kind==='waiting'?{text:str(ev.waiting?.summary,400)}:{}),
    ...(ev.kind==='failed'?{errorCode:safeError(ev.error).code,errorHint:errorHint(ev.error)}:{}),
    ...(ev.kind==='completed'?{text:str(ev.result?.message,2000)}:{}),
    truncated:row.truncated===true||ev.truncated===true||ev.result?.truncated===true}
}
export async function readWorkbench(call, signal, opts={}) {
  const maxPages=Math.min(5,Math.max(1,opts.maxPages||4))
  const maxRows=Math.min(24,Math.max(1,opts.maxRows||12))
  signal?.throwIfAborted()
  const a=extractPayload(await call('list_agents',{},signal))
  required(Array.isArray(a.items),'Connection response has no items array')
  const agents=a.items.map(agentView).filter(Boolean)
  const byId=new Map(agents.map(x=>[x.nodeId,x]))
  let after, more=false, total=0, rows=[], page=0
  const seen=new Set()
  do {
    signal?.throwIfAborted()
    const l=extractPayload(await call('list_delegations',{limit:50,...(after?{after}:{})},signal))
    required(Array.isArray(l.items)&&l.liveTaskStatus===false,'Unrecognized delegation-ledger response')
    total=Number.isSafeInteger(l.total)?l.total:rows.length+l.items.length
    for(const item of l.items) {
      const row=ledgerView(item,byId)
      if(row&&!seen.has(row.delegationId)){seen.add(row.delegationId);rows.push(row)}
    }
    more=l.hasMore===true
    if(more) required(id(l.next)&&l.next!==after,'Invalid ledger cursor')
    after=l.next
    page++
  } while(more&&page<maxPages)
  rows.sort((x,y)=>Number(active(y.ledgerState))-Number(active(x.ledgerState))||String(y.createdAt||'').localeCompare(String(x.createdAt||'')))
  const selected=rows.slice(0,maxRows)
  // Limit parallel query fan-out so a workbench cannot overwhelm the coordinator.
  for(let i=0;i<selected.length;i+=3) {
    signal?.throwIfAborted()
    await Promise.all(selected.slice(i,i+3).map(async row=>{
      try {
        const v=extractPayload(await call('task_result',{delegationId:row.delegationId,waitMs:0},signal))
        Object.assign(row,projectResult(v,row))
      } catch(e) { row.readError=safeError(e).code; row.live=false }
    }))
  }
  return {agents,tasks:selected,ledgerTotal:total,scanned:rows.length,limited:more||rows.length>selected.length,
    fetchedAt:new Date().toISOString(),readOnly:true}
}
export async function readTaskDetail(call, params, signal) {
  required(plain(params)&&Object.keys(params).every(x=>['delegationId','afterSeq'].includes(x))&&id(params.delegationId),'Invalid task detail request')
  const afterSeq=params.afterSeq??0
  required(Number.isSafeInteger(afterSeq)&&afterSeq>=0,'Invalid event cursor')
  const raw=extractPayload(await call('task_result',{delegationId:params.delegationId,afterSeq,limit:30,waitMs:0},signal))
  const result=projectResult(raw,params)
  const e=raw.events
  if (e?.supported===true) {
    required(e.taskId===result.taskId&&e.afterSeq===afterSeq&&Number.isSafeInteger(e.cursor)&&e.cursor>=afterSeq&&Array.isArray(e.items),'Original event cursor mismatch')
    let prev=afterSeq
    const events=e.items.map(row=>{const v=eventView(row);required(v&&v.seq>prev&&v.seq<=e.cursor,'Invalid event sequence');prev=v.seq;return v})
    return {...result,events,cursor:e.cursor,hasMore:e.hasMore===true,
      cursorGap:e.cursorGap===true||Boolean(e.missingSeqRanges?.length),eventsSupported:true,
      resultMessage:result.live?str(raw.result?.message,10000):undefined}
  }
  return {...result,events:[],eventsSupported:false,cursor:afterSeq,hasMore:false,resultMessage:result.live?str(raw.result?.message,10000):undefined}
}
