import { useId, useMemo, useState } from "react";
import { isTerminal, isVerificationTask, labels } from "./api";
import { auditBookmarkFor, resolveAuditBookmark, type AuditBookmark } from "./AuditBookmarks";
import type { indexDelegationEvidence } from "./delegation-evidence";
import type { AgentNode, Machine, Snapshot, Task } from "./types";

type Evidence = ReturnType<typeof indexDelegationEvidence>;
type Filter = "all" | "active" | "terminal";
type Run = { key: AuditBookmark; task: Task; from: AgentNode; to: AgentNode; fromMachine: Machine; toMachine: Machine };
function unique<T>(rows: readonly T[], key: (row: T) => string) {
  const result = new Map<string, T | null>();
  for (const row of rows) {
    const id = key(row);
    if (id) result.set(id, result.has(id) ? null : row);
  }
  return result;
}

function groupCalls(data: Snapshot, evidence: Evidence) {
  const nodes = unique(data.nodes ?? [], n => n.nodeId);
  const machines = unique(data.machines ?? [], m => m.machineId);
  const records = data.delegations ?? [];
  const receipts = unique(records, r => r.delegationId);
  const allowed = new Set<string>();
  const routes = data.relations ?? (data.collaboration ? [{ ...data.collaboration, enabled: true }] : []);
  for (const route of routes) if (route.enabled && route.leaderId)
    for (const target of route.memberIds) allowed.add(JSON.stringify([route.leaderId, target]));
  const matched = new Map<string, Run | null>();
  for (const receipt of records) {
    if (!receipt.delegationId || !receipts.get(receipt.delegationId) || !receipt.requestId ||
      ("callerPrincipalId" in receipt && receipt.callerPrincipalId)) continue;
    const original = evidence.original(receipt);
    if (original?.state !== "matched" || evidence.source(original.task) !== receipt) continue;
    const task = original.task;
    const key = auditBookmarkFor(data.directory, task);
    const from = nodes.get(receipt.leaderId), to = nodes.get(receipt.memberId);
    if (!key || isVerificationTask(task) || !from || !to || from === to || from.removed || to.removed ||
      from.supersededBy || to.supersededBy || task.requestId !== receipt.requestId || task.nodeId !== to.nodeId ||
      task.machineId !== to.machineId || resolveAuditBookmark(key, data.directory, data.tasks) !== task) continue;
    const fromMachine = machines.get(from.machineId), toMachine = machines.get(to.machineId);
    if (!fromMachine || !toMachine || fromMachine.removed || toMachine.removed ||
      !allowed.has(JSON.stringify([from.nodeId, to.nodeId]))) continue;
    const id = JSON.stringify(key);
    matched.set(id, matched.has(id) ? null : { key, task, from, to, fromMachine, toMachine });
  }
  return [...matched.values()].flatMap(row => row ? [row] : [])
    .sort((a,b) => (b.task.updatedAt || "").localeCompare(a.task.updatedAt || "") || a.task.taskId.localeCompare(b.task.taskId));
}

export default function DelegationActivityBoard({ data, evidence, current, onOpen }: {
  data: Snapshot; evidence: Evidence; current: boolean; onOpen: (value: AuditBookmark) => void;
}) {
  const id=useId();
  const [filter, setFilter] = useState<Filter>("all");
  const [opened, setOpened] = useState(false);
  const calls=useMemo(()=>opened ? groupCalls(data,evidence) : [],[opened,data,evidence]);
  const groups=new Map<string,Run[]>();
  for(const run of calls){
    const terminal=isTerminal(run.task);
    if ((filter==="terminal"&&!terminal)||(filter==="active"&&terminal)) continue;
    const route=JSON.stringify([run.from.machineId,run.from.nodeId,run.to.machineId,run.to.nodeId]);
    const group=groups.get(route)??[];
    group.push(run); groups.set(route,group);
  }
  return <details className="delegation-activity-board" onToggle={event=>setOpened(event.currentTarget.open)}>
    <summary>委派活动看板</summary>
    <section aria-label="委派活动看板">
      <p>只显示已保存授权下可唯一核对的原执行，不含未确认或已移除的授权。</p>
      {!current && <p role="status">当前快照未验证，保留记录仅供查看。</p>}
      <label htmlFor={id}>执行阶段</label>
      <select id={id} value={filter} onChange={e=>setFilter(e.currentTarget.value as Filter)}>
        <option value="all">全部可核对</option><option value="active">未终态</option><option value="terminal">已终态</option>
      </select>
      {[...groups.entries()].map(([route, rows])=>{
        const first=rows[0];
        if (!first) return null;
        const live=first.from.connected&&first.from.online&&first.to.connected&&first.to.online&&first.fromMachine.online&&first.toMachine.online;
        return <article className="delegation-activity-lane" key={route}>
          <h3>{first.fromMachine.name} / {first.from.name} → {first.toMachine.name} / {first.to.name}</h3>
          <ul>{rows.map(run=>{
            const active=current && live && run.task.status==="running";
            const stage=!current||(!live&&!isTerminal(run.task))?"实时状态未确认"
              : (Object.hasOwn(labels,run.task.status)?labels[run.task.status]:"状态未确认");
            return <li key={JSON.stringify(run.key)} data-observed-running={active?"true":undefined}>
              <span>{run.task.taskId} · {stage}</span>
              <button type="button" className="btn small" aria-label={"打开委派原执行："+run.task.taskId} disabled={!current}
                onClick={()=>{ if(current) onOpen(run.key); }}>打开原执行</button>
            </li>;
          })}</ul>
        </article>;
      })}
      {!groups.size && <p>当前没有可在此范围内显示的执行。</p>}
    </section>
  </details>;
}
