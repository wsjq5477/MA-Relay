import { useMemo, useState } from "react";
import { toolLabel } from "./agent-tools";
import { connectionCapability } from "./connection-capabilities";
import type { AgentNode, Machine } from "./types";

const fields = ["调用 Bridge MCP", "接收 Bridge 委派", "支持会话恢复"] as const;
type Fact = boolean | null;
type Facts = [Fact, Fact, Fact];
type ComparisonRow = { nodeId: string; adapter: string; name: string; facts: Facts };
type ComparisonGroup = { machine: Machine; rows: ComparisonRow[] };
const label = (value: Fact) => value === true ? "已记录支持" : value === false ? "已记录不支持" : "未确认";
const pageSize = 30;

function factsFor(node: AgentNode): Facts {
  const source = node.capabilitySource;
  if (!node.connectionCapabilities || source?.kind === "unknown" ||
      (source?.adapterId && source.adapterId !== node.adapter)) return [null, null, null];
  const execution = connectionCapability(node, "execution");
  const mcp = connectionCapability(node, "bridgeMcp");
  return [
    execution === false || mcp === false ? false : execution === true && mcp === true ? true : null,
    connectionCapability(node, "delegation"),
    connectionCapability(node, "resume"),
  ];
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
      const projections = copies.map(factsFor);
      const values = projections[0]!;
      const facts = values.map((value, i) => projections.every(row => row[i] === value) ? value : null) as Facts;
      conflicts ||= values.some((_, i) => projections.some(row => row[i] !== values[i]));
      rows.push({ nodeId: first.nodeId, adapter: first.adapter, name: first.name, facts });
    }
    if (rows.length) result.push({ machine: group.machine, rows });
  }
  return { result, conflicts };
}

type Props = { machines: Machine[]; nodes: AgentNode[]; filter: string; unavailable?: boolean; stale?: boolean };
export default function AgentCapabilityComparison({ machines, nodes, filter, unavailable, stale }: Props) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(pageSize);
  const data = useMemo(() => open && !unavailable ? compare(machines, nodes, filter) : null,
    [open, unavailable, machines, nodes, filter]);
  const count = data?.result.reduce((sum, group) => sum + group.rows.length, 0) ?? 0;
  let remaining = limit;
  return (
    <details className="agent-capability-comparison" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Agent 能力对比</summary>
      {open && <div className="agent-capability-body">
        <p>按当前机器范围对比已记录的能力。清单搜索和状态筛选不会影响这里；不代表在线、已授权或当前可运行。</p>
        {unavailable ? <p role="status">当前机器范围不可用，没有可对比的记录。</p> : <>
          {stale && <p role="status">依据上次读取的清单，能力记录可能已变化。</p>}
          {data?.conflicts && <p>有重复的 Agent 记录不一致。冲突项显示为未确认，身份冲突的记录不列出。</p>}
          {!count && <p role="status">当前范围没有可对比的 Agent。</p>}
          {data?.result.map(({ machine, rows }) => {
            if (remaining <= 0) return null;
            const shown = rows.slice(0, remaining);
            remaining -= shown.length;
            return (
              <section className="agent-capability-machine" aria-label={machine.name} key={machine.machineId}>
                <h3>{machine.name}</h3>
                <ul>{shown.map(row => <li key={row.nodeId}>
                  <strong>{row.name} · {toolLabel(row.adapter) || "适配器未知"}</strong>
                  <dl>{fields.map((field, i) => <div key={field}><dt>{field}</dt><dd>{label(row.facts[i]!)}</dd></div>)}</dl>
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
