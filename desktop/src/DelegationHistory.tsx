import DelegationEvidenceExplain from "./DelegationEvidenceExplain";
import { useId, useMemo, useRef, useState } from "react";
import { labels } from "./api";
import type { indexDelegationEvidence } from "./delegation-evidence";
import type { Delegation, Task } from "./types";

const scopes = [
  ["all", "全部"], ["execution", "已找到原执行"], ["execution-failed", "原执行失败"],
  ["pending", "待委派"], ["rejected", "委派未接收"],
  ["ambiguous", "归属有歧义"], ["missing", "无原执行记录"],
] as const;
type Scope = typeof scopes[number][0];
type Props = {
  delegations: Delegation[];
  evidence: ReturnType<typeof indexDelegationEvidence>;
  nodeName: (id?: string) => string;
  open: (task: Task) => void;
  stale?: boolean;
};

export default function DelegationHistory({ delegations, evidence, nodeName, open, stale }: Props) {
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const input = useRef<HTMLInputElement>(null);
  const resultsId = useId();
  const query = search.trim().toLocaleLowerCase();
  const rows = useMemo(() => delegations.slice().reverse().map(delegation => {
    const resolved = evidence.original(delegation);
    const original = resolved?.state === "matched" ? resolved.task : undefined;
    const category = original ? "execution" : resolved?.state === "ambiguous" ? "ambiguous"
      : delegation.state === "pending" ? "pending" : delegation.state === "rejected" ? "rejected" : "missing";
    const status = original ? labels[original.status]
      : resolved?.state === "ambiguous" ? "无法确认原任务归属"
        : category === "pending" ? "待委派" : category === "rejected" ? "委派未接收" : "原任务未读取";
    const ids = [delegation.delegationId, delegation.requestId, delegation.parentRequestId,
      delegation.parentTaskId, delegation.taskId, delegation.conversationId, original?.requestId, original?.executionId]
      .flatMap(id => id ? [id.toLocaleLowerCase()] : []);
    return { delegation, original, resolved, category, status, ids };
  }), [delegations, evidence]);
  const matches = rows.filter(row => (!query || row.ids.some(id => id.includes(query)) ||
    row.delegation.message?.toLocaleLowerCase().includes(query)));
  const inScope = (row: (typeof rows)[number]) => scope === "all" ||
    (scope === "execution-failed" ? row.original?.status === "failed" : row.category === scope);
  const scoped = matches.filter(inScope);
  const visible = query ? [...scoped.filter(row => row.ids.includes(query)), ...scoped.filter(row => !row.ids.includes(query))] : scoped;
  const hiddenExact = query && scope !== "all" && matches.some(row => !inScope(row) && row.ids.includes(query));
  const clear = () => { setSearch(""); setScope("all"); input.current?.focus(); };

  return <section className="network-topology delegation-history" aria-label="最近委派">
    <h2>最近委派</h2>
    <div className="delegation-history-controls">
      <label>搜索最近委派
        <input type="search" ref={input} aria-label="搜索最近委派" placeholder="关键词、原请求 ID 或委派 ID"
          value={search} aria-controls={resultsId} onChange={event => setSearch(event.target.value)}
          onKeyDown={event => { if (event.key === "Escape" && search) { event.stopPropagation(); setSearch(""); } }} />
      </label>
      <label>记录状态
        <select aria-label="委派记录状态" value={scope} onChange={event => setScope(event.target.value as Scope)}>
          {scopes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <p role="status">显示 {visible.length} / {rows.length} 条委派记录。{stale && "依据上次读取的快照。"}{hiddenExact && "当前状态筛选隐藏了 ID 完全匹配的记录。"}</p>
      {(query || scope !== "all") && <button className="text-btn" type="button" onClick={clear}>清除委派筛选</button>}
    </div>
    <div id={resultsId}>
      {visible.length === 0 && <p>没有匹配的委派记录。</p>}
      {visible.map(({delegation, original, resolved, status}) => <div className="delegation-history-entry" key={delegation.delegationId}>
        <button className="network-delegation" type="button" disabled={!original} onClick={() => { if (original) open(original); }}>
        <strong>{nodeName(delegation.leaderId)} → {nodeName(delegation.memberId)}</strong>
        <span>{delegation.message}</span>
        <small>{stale ? "上次读取：" : ""}{status}</small>
        </button>
        {(!original || stale) && <DelegationEvidenceExplain receipt={delegation} original={resolved} stale={stale} />}
      </div>)}
    </div>
  </section>;
}
