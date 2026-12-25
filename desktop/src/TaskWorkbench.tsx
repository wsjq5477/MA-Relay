import { useEffect, useMemo, useState } from "react";
import { ChevronRight, ArrowRight, ArrowUpRight, CheckCircle2, CircleHelp, Clock3, Monitor, Plus, Search, TriangleAlert, Workflow, Zap } from "lucide-react";
import type { AgentNode, Snapshot, Task } from "./types";
import { call, isTerminal, isVerificationTask, taskLabel } from "./api";
import type { CallerAgent, CallerSnapshot } from "./independent-caller";
import { indexDelegationEvidence } from "./delegation-evidence";
import AgentIcon from "./AgentIcon";
import "./task-workbench.css";

type Lane = "active" | "attention" | "finished";
export function workbenchLane(task: Task): Lane {
  if (isTerminal(task)) return "finished";
  return task.historical || task.status === "unknown" || task.waiting ? "attention" : "active";
}
export function workbenchFeedback(task:Task) {
  if(task.waiting && !isTerminal(task)) return task.waiting.kind==="permission" ? "等待批准原生操作" : task.waiting.kind==="input" ? "等待补充输入" : "等待处理（类型未核对）";
  if(task.status==="unknown")return "结果尚未确认，请核对原任务";
  if(task.status==="failed")return "执行失败，查看原错误";
  if(task.status==="cancelled")return "原任务已取消";
  return task.result?.message || "暂无结果，查看原任务获取反馈";
}
export const taskKey = (task: Task) => JSON.stringify([task.machineId || "", task.taskId, task.requestId || ""]);
export function uniqueTaskRows(tasks: Task[]) {
  const bySource = new Map<string, Task[]>();
  for (const task of tasks) {
    const key = JSON.stringify([task.machineId || "", task.taskId]);
    bySource.set(key, [...(bySource.get(key) ?? []), task]);
  }
  return [...bySource.values()].flatMap(group => group.length === 1 && !isVerificationTask(group[0]!) ? group : []);
}
function observedDuration(task: Task, now: number, current: boolean) {
  const start = Date.parse(task.createdAt), updated = Date.parse(task.updatedAt);
  // Never extrapolate stale, historical, or unconfirmed work.
  const end = current && !task.historical && task.status !== "unknown" && !isTerminal(task) ? now : updated;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return "—";
  const s = Math.floor((end - start) / 1000);
  return s < 60 ? s + " 秒" : s < 3600 ? Math.floor(s / 60) + " 分钟" : Math.floor(s / 3600) + " 小时 " + Math.floor(s % 3600 / 60) + " 分钟";
}
function uniqueNode(nodes: AgentNode[], id?: string, machineId?: string) {
  const matches = nodes.filter(n => n.nodeId === id && (!machineId || n.machineId === machineId));
  return id && matches.length === 1 ? matches[0] : undefined;
}
const laneSpecs = [
  { id: "active", label: "进行中", caption: "排队、已接收或正在执行", Icon: Zap },
  { id: "attention", label: "待处理", caption: "等待你的操作或结果核对", Icon: TriangleAlert },
  { id: "finished", label: "已结束", caption: "包含成功、失败与取消", Icon: CheckCircle2 },
] as const;
function Health({ online, current }: { online: boolean; current: boolean }) {
  return <span className={"bridge-health " + (current && online ? "good" : "")}><i />{current ? online ? "在线" : "离线" : "状态未知"}</span>;
}
export function useIndependentCallerNames(data:Snapshot,current:boolean) {
  // Independent principals are not native nodes. Resolve only the exact
  // recorded principal via existing read-only registry APIs, never infer names.
  const principalKeys = JSON.stringify([...new Set((data.delegations ?? [])
    .flatMap(receipt => receipt.callerPrincipalId ? [receipt.callerPrincipalId] : []))].sort());
  const [callerNames,setCallerNames] = useState<{directory:string;keys:string;names:Map<string,string>}>();
  useEffect(() => {
    if (!current || principalKeys === "[]" || !data.directory) return;
    let live=true;
    void Promise.all([call<{items:CallerAgent[]}>("agents.list"),call<CallerSnapshot>("callers.list")])
      .then(([registry,callers])=>{
        if(!live)return;
        const names = new Map<string,string>();
        for(const id of JSON.parse(principalKeys) as string[]) {
          const principals = callers.items.filter(p=>p.principalId===id);
          if(principals.length!==1)continue;
          const identities=registry.items.filter(a=>a.agentId===principals[0]!.agentId && a.kind==="mcp");
          if(identities.length===1 && identities[0]!.name)names.set(id,identities[0]!.name);
        }
        setCallerNames({directory:data.directory,keys:principalKeys,names});
      }).catch(()=>{if(live)setCallerNames(undefined);});
    return ()=>{live=false;};
  }, [data.directory,principalKeys,current]);
  return callerNames?.directory===data.directory && callerNames.keys===principalKeys ? callerNames.names : undefined;
}
export default function TaskWorkbench({ data, current, ready, onOpen, onConnect, onAudit, onNetwork, callerNames }: {
  data: Snapshot; current: boolean; ready: boolean; callerNames?:Map<string,string>; onOpen: (task: Task) => void; onConnect: () => void; onAudit: () => void; onNetwork: () => void;
}) {
  const [lane, setLane] = useState<"all" | Lane>("all");
  const [query, setQuery] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(12);
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(timer); }, []);
  const tasks = useMemo(() => uniqueTaskRows(data.tasks), [data.tasks]);
  const excluded = data.tasks.filter(t => !isVerificationTask(t)).length - tasks.length;
  const evidence = useMemo(() => indexDelegationEvidence(data.tasks, data.delegations ?? []), [data.tasks, data.delegations]);
  const nodes = data.nodes ?? [];
  const machines = (data.machines ?? []).filter(m => !m.removed);
  const machineName = (id?: string) => { const matched = (data.machines ?? []).filter(m => m.machineId === id); return matched.length === 1 ? matched[0]!.name : "原机器未核对"; };
  function taskRoute(task: Task) {
    const executor = uniqueNode(nodes, task.nodeId, task.machineId);
    const receipt = evidence.source(task);
    const caller = receipt ? uniqueNode(nodes, receipt.leaderId) : undefined;
    const independent = receipt?.callerPrincipalId;
    return { executor, caller, callerLabel: independent ? callerNames?.get(independent) || "独立主身份（名称未核对）" : caller?.name || (receipt ? "主身份未核对" : "来源未记录"), title: receipt?.message?.trim() || task.message || "原任务未记录标题" };
  }
  const filtered = tasks.filter(t => {
    const route = taskRoute(t);
    return (lane === "all" || workbenchLane(t) === lane) && [route.title, workbenchFeedback(t), route.executor?.name, route.callerLabel, machineName(t.machineId)].some(s => s?.toLowerCase().includes(query.trim().toLowerCase()));
  }).sort((a, b) => {
    const order: Record<Lane, number> = { attention: 0, active: 1, finished: 2 };
    return order[workbenchLane(a)] - order[workbenchLane(b)] || (b.updatedAt || "").localeCompare(a.updatedAt || "");
  });
  return <div className="bridge-home">
    <header className="bridge-heading">
      <div><span className="bridge-eyebrow"><Workflow size={14} /> AGENTBRIDGE / 工作空间</span><h1>工作台</h1><p>统一查看来自原生 Agent 的任务、反馈与连接状态。</p></div>
      <button className="bridge-primary" disabled={!ready || !current} onClick={onConnect}><Plus size={17} /> 接入 Agent</button>
    </header>
    <section className="bridge-metrics" aria-label="任务概况">
      {laneSpecs.map(({ id, label, caption, Icon }) => <button key={id} className={"bridge-metric " + id} aria-pressed={lane === id} onClick={() => {setLane(lane === id ? "all" : id); setVisibleLimit(12);}}>
        <span className="bridge-metric-top"><span>{label}</span><Icon size={19} /></span>
        <strong>{!ready ? "—" : tasks.filter(t => workbenchLane(t) === id).length}</strong>
        <small>{current ? caption : ready ? "上次读取 · 当前状态未知" : "等待后台读取"}</small>
      </button>)}
    </section>
    <div className="bridge-home-layout">
      <section className="bridge-panel bridge-tasks" aria-labelledby="bridge-task-heading">
        <div className="bridge-panel-head"><div><h2 id="bridge-task-heading">任务</h2><p>按原执行状态分类，不包含连接验证</p></div><button className="bridge-link" onClick={onAudit}>执行审计 <ArrowUpRight size={14} /></button></div>
        <div className="bridge-toolbar">
          <div className="bridge-tabs" role="group" aria-label="任务筛选">{([{id:"all",label:"全部"},...laneSpecs] as const).map(tab => <button key={tab.id} aria-pressed={lane === tab.id} onClick={() => {setLane(tab.id);setVisibleLimit(12);}}>{tab.label}</button>)}</div>
          <label className="bridge-search"><Search size={16} /><input type="search" aria-label="搜索任务" placeholder="搜索任务…" value={query} onChange={e => {setQuery(e.target.value);setVisibleLimit(12);}} /></label>
        </div>
        {excluded > 0 && <p className="bridge-note" role="status">{excluded} 条记录的原任务标识重复，未计入工作台；请在执行审计核对。</p>}
        {!ready ? <div className="bridge-zero" role="status"><Clock3 size={30}/><h3>等待后台数据</h3><p>后台尚未完成读取。</p></div> : !filtered.length ? <div className="bridge-zero"><div className="bridge-zero-icon"><Workflow size={28}/></div><h3>{tasks.length ? "没有匹配任务" : "当前没有任务"}</h3><p>{tasks.length ? "调整筛选或搜索，查看其他原任务。" : "请从已授权的主 Agent 原生会话发起委派，任务会在这里出现。"}</p>{!tasks.length && <button className="bridge-link" disabled={!current} onClick={onConnect}>接入及验证 <ArrowRight size={15}/></button>}</div> :
          <div className="bridge-task-list">
            {filtered.slice(0, visibleLimit).map(task => { const route = taskRoute(task); const status = workbenchLane(task); return <button className="bridge-task-row" key={taskKey(task)} onClick={() => onOpen(task)}>
              <span className={"bridge-task-icon " + status}>{route.executor ? <AgentIcon adapter={route.executor.adapter} size={22}/> : <CircleHelp size={22}/>}</span>
              <span className="bridge-task-body"><strong>{route.title}</strong><span className="bridge-route">{route.callerLabel} <ArrowRight size={12}/> {route.executor?.name || "执行 Agent 未核对"} <span className="bridge-machine">· {machineName(task.machineId)}</span></span><small>{workbenchFeedback(task)}</small></span>
              <span className="bridge-task-end"><span className={"bridge-status " + (task.status === "failed" ? "failed" : task.status === "succeeded" ? "success" : status)}>{task.historical || !current ? "上次记录：" : ""}{isTerminal(task) ? taskLabel({...task, waiting:undefined}) : taskLabel(task)}</span><small>{observedDuration(task, now, current)}{!isTerminal(task) && current && !task.historical && task.status !== "unknown" ? " · 已历时" : " · 记录跨度"}</small></span>
              <ChevronRight className="bridge-task-arrow" size={17} aria-hidden="true"/>
            </button>; })}
            {filtered.length > visibleLimit && <button className="bridge-more" onClick={() => setVisibleLimit(n=>n+12)}>查看更多（剩余 {filtered.length-visibleLimit} 条）</button>}
          </div>}
      </section>
      <aside className="bridge-home-side">
        <section className="bridge-panel bridge-side-panel" aria-labelledby="bridge-machines-heading">
          <div className="bridge-panel-head"><h2 id="bridge-machines-heading">Agents</h2><button className="bridge-link" onClick={onNetwork}>查看全部 <ArrowUpRight size={14}/></button></div>
          <div className="bridge-network-summary"><div><strong>{ready ? machines.length : "—"}</strong><span>机器</span></div><div><strong>{ready ? nodes.filter(n=>!n.removed && !n.supersededBy && n.connected && machines.some(m=>m.machineId===n.machineId)).length : "—"}</strong><span>已接入 Agent</span></div></div>
          {machines.slice(0,5).map(m=><div className="bridge-machine-mini" key={m.machineId}><Monitor size={19}/><span><strong>{m.name}</strong><small>{nodes.filter(n=>n.machineId===m.machineId && !n.removed && !n.supersededBy && n.connected).length} 个已接入</small></span><Health online={m.online} current={current}/></div>)}
          {ready && !machines.length && <p className="bridge-note">尚未登记机器。</p>}
        </section>
        <section className="bridge-panel bridge-side-panel bridge-guide"><div className="bridge-panel-head"><h2>接入 Agent</h2><Workflow size={18}/></div><p>保持原生会话与模型，由 AgentBridge 负责授权和转发。你仍然在自己的主 Agent 中发出需求。</p><button className="bridge-link" disabled={!ready || !current} onClick={onConnect}>打开 Agents <ArrowRight size={15}/></button></section>
      </aside>
    </div>
  </div>;
}
