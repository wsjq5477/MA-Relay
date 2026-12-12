import { useId, useMemo, useRef, useState } from "react";
import { toolLabel } from "./agent-tools";
import { connectionCapability, hasReviewedCapabilityAdapter } from "./connection-capabilities";
import type { AgentNode, Machine } from "./types";

const fields = ["调用 Bridge MCP", "接收 Bridge 委派", "支持会话恢复"] as const;
type Fact = boolean | null;
type Facts = [Fact, Fact, Fact];
const evidenceLabels = {
  sourceUnknown: "适配器来源未确认",
  sourceMismatch: "适配器来源不匹配",
  conflict: "记录相互矛盾",
  missing: "缺少能力声明",
  unconfirmed: "声明未给出明确结论",
  unsupported: "已记录不支持",
};
type EvidenceReason = keyof typeof evidenceLabels;
type UnknownReason = Exclude<EvidenceReason, "conflict" | "unsupported">;
type CapabilityProjection = { facts: Facts; reasons: (UnknownReason | null)[] };
type ComparisonRow = {
  nodeId: string; adapter: string; name: string;
  facts: Facts; missingDeclarations: boolean[]; evidence: EvidenceReason[][];
};
type ComparisonGroup = { machine: Machine; rows: ComparisonRow[] };
const label = (value: Fact) => value === true ? "已记录支持" : value === false ? "已记录不支持" : "未确认";
const evidenceFilterFacts = { supported: true, unknown: null, unsupported: false } as const;
type EvidenceFilter = "all" | keyof typeof evidenceFilterFacts;
const pageSize = 30;

function projectCapabilities(node: AgentNode): CapabilityProjection {
  const source = node.capabilitySource;
  const sourceIssue = source?.adapterId && source.adapterId !== node.adapter
    ? "sourceMismatch"
    : source?.kind === "unknown" || !hasReviewedCapabilityAdapter(node) ? "sourceUnknown" : null;
  if (sourceIssue) {
    return { facts: [null, null, null], reasons: [sourceIssue, sourceIssue, sourceIssue] };
  }
  const declarations = node.connectionCapabilities;
  if (!declarations) {
    return { facts: [null, null, null], reasons: ["missing", "missing", "missing"] };
  }
  const execution = connectionCapability(node, "execution");
  const mcp = connectionCapability(node, "bridgeMcp");
  const executionMissing = declarations.execution === undefined;
  const facts: Facts = [
    execution === false || mcp === false ? false : execution === true && mcp === true ? true : null,
    connectionCapability(node, "delegation"),
    connectionCapability(node, "resume"),
  ];
  const missingDeclarations = [
    executionMissing || (declarations.bridgeMcp === undefined && declarations.mcpClient === undefined),
    executionMissing || declarations.delegation === undefined,
    declarations.resume === undefined,
  ];
  return {
    facts,
    reasons: facts.map((value, i) => value === null
      ? (missingDeclarations[i] ? "missing" : "unconfirmed") : null),
  };
}

function compare(machines: Machine[], nodes: AgentNode[], filter: string) {
  const groups = new Map<string, { machine: Machine; removed: boolean; nodes: Map<string, AgentNode[]> }>();
  for (const machine of machines) {
    if (filter !== "all" && filter !== machine.machineId) continue;
    const existing = groups.get(machine.machineId);
    if (existing) existing.removed ||= !!machine.removed;
    else groups.set(machine.machineId, { machine, removed: !!machine.removed, nodes: new Map() });
  }
  for (const node of nodes) {
    const group = groups.get(node.machineId);
    if (!group || group.removed) continue;
    const known = group.nodes.get(node.nodeId);
    if (known) known.push(node);
    else group.nodes.set(node.nodeId, [node]);
  }
  const result: ComparisonGroup[] = [];
  let conflicts = false;
  for (const group of groups.values()) {
    if (group.removed) continue;
    const rows: ComparisonRow[] = [];
    for (const copies of group.nodes.values()) {
      if (copies.some(node => node.removed || node.supersededBy)) continue;
      const first = copies[0]!;
      if (copies.some(node => node.adapter !== first.adapter)) {
        conflicts = true;
        continue;
      }
      const projections = copies.map(projectCapabilities);
      const values = projections[0]!.facts;
      const facts = values.map((value, i) =>
        projections.every(row => row.facts[i] === value) ? value : null
      ) as Facts;
      conflicts ||= values.some((value, i) => projections.some(row => row.facts[i] !== value));
      const missingDeclarations = fields.map((_, i) =>
        projections.every(row => row.reasons[i] === "missing")
      );
      const evidence = facts.map((value, i): EvidenceReason[] => {
        if (value === true) return [];
        if (value === false) return ["unsupported"];
        if (projections.some(row => row.facts[i] === true) &&
            projections.some(row => row.facts[i] === false)) return ["conflict"];
        const reasons = projections.map(row => row.reasons[i]);
        return [...new Set(reasons.filter((reason): reason is UnknownReason => reason != null))];
      });
      rows.push({ nodeId: first.nodeId, adapter: first.adapter, name: first.name, facts, missingDeclarations, evidence });
    }
    if (rows.length) result.push({ machine: group.machine, rows });
  }
  return { result, conflicts };
}

function SelectedCapabilityEvidence({ rows }: { rows: [ComparisonRow, ComparisonRow] }) {
  const lines = rows.flatMap((row, index) =>
    (Object.keys(evidenceLabels) as EvidenceReason[]).flatMap(reason => {
      const matchingFields = fields.filter((_, i) => row.evidence[i]?.includes(reason));
      return matchingFields.length ? [
        <p key={`${index}-${reason}`}>Agent {index + 1} · {evidenceLabels[reason]}：{matchingFields.join("、")}</p>,
      ] : [];
    })
  );
  return <details>
    <summary>查看能力证据</summary>
    {lines.length ? lines : <p>双方三项能力均有支持记录。</p>}
  </details>;
}

function CompareSelectedAgents({ groups }: { groups: ComparisonGroup[] }) {
  const [selection, setSelection] = useState(["", ""]);
  const options = groups.flatMap(({ machine, rows }) => rows.map(row => ({
    key: JSON.stringify([machine.machineId, row.nodeId]),
    name: `${machine.name} · ${row.name}`,
    row,
  })));
  const selected = selection.map(key => options.find(option => option.key === key));
  const [first, second] = selected;
  const summary = first && second && first.key !== second.key
    ? fields.map((field, i) =>
      `${field} · Agent 1：${label(first.row.facts[i]!)} · Agent 2：${label(second.row.facts[i]!)}`
    ).concat("仅反映已记录的能力，不代表在线、授权或可运行。").join("\n")
    : null;
  if (options.length < 2) return null;

  return (
    <fieldset style={{ minWidth: 0 }}>
      <legend>对比两个 Agent</legend>
      {["Agent 1", "Agent 2"].map((name, i) => <label key={name}>
        {name}
        <select style={{ display: "block", maxWidth: "100%" }} value={selected[i]?.key ?? ""}
          onChange={event => {
            const key = event.currentTarget.value;
            setSelection(current => current.map((value, index) => index === i ? key : value));
          }}>
          <option value="">选择 Agent</option>
          {options.map(option => <option key={option.key} value={option.key}
            disabled={option.key === selected[1 - i]?.key}>{option.name}</option>)}
        </select>
      </label>)}
      {first && second && summary !== null && <dl>{fields.map((field, i) => {
        const left = first.row.facts[i]!;
        const right = second.row.facts[i]!;
        const result = left === null || right === null ? "证据不足" : left === right ? "一致" : "不同";
        return <div key={field}>
          <dt>{field}</dt>
          <dd>{result} · Agent 1：{label(left)} · Agent 2：{label(right)}</dd>
        </div>;
      })}</dl>}
      {first && second && summary !== null && <SelectedCapabilityEvidence
        key={JSON.stringify([first.key, second.key, first.row.adapter, second.row.adapter])}
        rows={[first.row, second.row]} />}
      {first && second && summary !== null && <CopyCapabilitySummary
        key={JSON.stringify([first.key, second.key, first.row.adapter, second.row.adapter, summary])}
        summary={summary} />}
    </fieldset>
  );
}

function CopyCapabilitySummary({ summary }: { summary: string }) {
  const [status, setStatus] = useState<"pending" | "copied" | "manual" | null>(null);
  return (
    <div>
      <button type="button" className="btn" aria-disabled={status === "pending"} onClick={async () => {
        if (status === "pending") return;
        setStatus("pending");
        try {
          await navigator.clipboard.writeText(summary);
          setStatus("copied");
        } catch {
          setStatus("manual");
        }
      }}>复制能力摘要</button>
      <div role="status">
        {status === "copied" && "已复制能力摘要。"}
        {status === "manual" && "无法自动复制，请选中摘要并手动复制。"}
      </div>
      {status === "manual" && <label>
        手动复制能力摘要
        <textarea readOnly value={summary} rows={4} onFocus={event => event.currentTarget.select()}
          style={{ display: "block", width: "100%", boxSizing: "border-box" }} />
      </label>}
    </div>
  );
}

type Props = { machines: Machine[]; nodes: AgentNode[]; filter: string; unavailable?: boolean; stale?: boolean };
export default function AgentCapabilityComparison({ machines, nodes, filter, unavailable, stale }: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const [goal, setGoal] = useState<0 | 1 | 2 | null>(null);
  const [evidenceFilter, setEvidenceFilter] = useState<EvidenceFilter>("all");
  const evidenceSelect = useRef<HTMLSelectElement>(null);
  const [limit, setLimit] = useState(pageSize);
  const data = useMemo(() => open && !unavailable ? compare(machines, nodes, filter) : null,
    [open, unavailable, machines, nodes, filter]);
  const goalCounts = goal === null || stale || !data ? null : data.result.reduce<[number, number, number, number]>((counts, group) => {
    for (const row of group.rows) {
      const value = row.facts[goal];
      counts[value === true ? 0 : value === false ? 1 : 2]++;
      if (value === null && row.missingDeclarations[goal]) counts[3]++;
    }
    return counts;
  }, [0, 0, 0, 0]);
  const zeroSupport = goalCounts && evidenceFilter === "supported" && goalCounts[0] === 0 && goalCounts[1] + goalCounts[2] > 0
    ? "当前能力目标没有已记录支持的 Agent。已记录不支持 " + goalCounts[1] + " · 未确认 " + goalCounts[2] +
      (goalCounts[3] > 0 ? "（其中缺少能力声明 " + goalCounts[3] + "）" : "")
    : null;
  const filtered = data?.result.map(group => ({ ...group,
    rows: goal !== null && !stale && evidenceFilter !== "all"
      ? group.rows.filter(row => row.facts[goal] === evidenceFilterFacts[evidenceFilter])
      : group.rows
  })).filter(group=>group.rows.length);
  const count = filtered?.reduce((sum, group)=>sum+group.rows.length,0) ?? 0;
  const hiddenCount = goalCounts ? goalCounts[0] + goalCounts[1] + goalCounts[2] - count : 0;
  let remaining = limit;
  return (
    <details className="agent-capability-comparison" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Agent 能力对比</summary>
      {open && <div className="agent-capability-body">
        <p>按当前机器范围对比已记录的能力。清单搜索和状态筛选不会影响这里；不代表在线、已授权或当前可运行。</p>
        {unavailable ? <p role="status">当前机器范围不可用，没有可对比的记录。</p> : <>
          {stale && <p role="status">依据上次读取的清单，能力记录可能已变化。</p>}
          <section aria-label="按能力目标筛选">
            <label htmlFor={id}>能力目标</label>
            <select id={id} value={goal ?? ""} onChange={event=>{
              const answer = event.currentTarget.value;
              setGoal(answer === "0" ? 0 : answer === "1" ? 1 : answer === "2" ? 2 : null);
              setEvidenceFilter("all");
              setLimit(pageSize);
            }}>
              <option value="">显示所有能力</option>
              {fields.map((field,index)=><option key={field} value={index}>{field}</option>)}
            </select>
            {goalCounts && <p role="status">已记录支持 {goalCounts[0]} · 已记录不支持 {goalCounts[1]} · 未确认 {goalCounts[2]}</p>}
            {goalCounts && <label>
              能力证据状态
              <select ref={evidenceSelect} value={evidenceFilter} onChange={event => {
                setEvidenceFilter(event.currentTarget.value as EvidenceFilter);
                setLimit(pageSize);
              }}>
                <option value="all">全部</option>
                <option value="supported">已记录支持</option>
                <option value="unknown">未确认</option>
                <option value="unsupported">已记录不支持</option>
              </select>
            </label>}
            {hiddenCount > 0 && <button type="button" className="btn" onClick={() => {
              setEvidenceFilter("all");
              evidenceSelect.current?.focus();
            }}>清除证据状态筛选（已隐藏 {hiddenCount} 个 Agent）</button>}
            {zeroSupport && <p role="status">{zeroSupport}</p>}
            {stale && goal !== null && <p>清单未刷新，不按旧能力筛选。</p>}
          </section>
          {data?.conflicts && <p>有重复的 Agent 记录不一致。冲突项显示为未确认，身份冲突的记录不列出。</p>}
          {!stale && data && <CompareSelectedAgents key={filter} groups={data.result} />}
          {!count && !(zeroSupport && evidenceFilter === "supported") && <p role="status">{
            goalCounts?.some(value => value > 0)
              ? "当前能力目标没有符合所选证据状态的 Agent。"
              : "当前范围没有可对比的 Agent。"
          }</p>}
          {filtered?.map(({ machine, rows }) => {
            if (remaining <= 0) return null;
            const shown = rows.slice(0, remaining);
            remaining -= shown.length;
            return (
              <section className="agent-capability-machine" aria-label={machine.name} key={machine.machineId}>
                <h3>{machine.name}</h3>
                <ul>{shown.map(row => <li key={row.nodeId}>
                  <strong>{row.name} · {toolLabel(row.adapter) || "适配器未知"}</strong>
                  <dl>{fields.map((field, i) => <div key={field}>
                    <dt>{field}</dt>
                    <dd>{label(row.facts[i]!)}{goal === i && !stale && row.facts[i] === null &&
                      row.evidence[i]!.length > 0
                      ? `（${row.evidence[i]!.map(reason => evidenceLabels[reason]).join("、")}）`
                      : ""}</dd>
                  </div>)}</dl>
                </li>)}</ul>
              </section>
            );
          })}
          {count > pageSize && <p>{Math.min(count, limit)} / {count} 个 Agent</p>}
          {count > pageSize && <button type="button" className="btn" onClick={() => setLimit(n => n < count ? n + pageSize : pageSize)}>{limit < count ? "显示更多能力" : "收起更多能力"}</button>}
        </>}
      </div>}
    </details>
  );
}
