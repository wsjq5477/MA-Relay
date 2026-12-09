import { useId, useState } from "react";
import {
  canCallBridge,
  canExecuteNode,
  canReceiveDelegation,
  connectionCapability,
} from "./connection-capabilities";
import type { AgentNode, Machine } from "./types";
import "./delegation-preflight.css";

type SavedRelation = {
  enabled: boolean;
  leaderId?: string | null;
  memberIds: readonly string[];
};

type ReadState = "current" | "stale" | "authorization-unresolved";

type Props = {
  nodes: readonly AgentNode[];
  allNodes: readonly AgentNode[];
  blocked: (node: AgentNode) => boolean;
  machines: readonly Machine[];
  relations?: readonly SavedRelation[] | null;
  machineFilter: string;
  readState: ReadState;
};

function uniqueById<T>(
  items: readonly T[],
  idFor: (item: T) => string | null | undefined,
) {
  const byId = new Map<string, T | null>();
  for (const item of items) {
    const id = idFor(item);
    if (!id?.trim()) continue;
    byId.set(id, byId.has(id) ? null : item);
  }
  return byId;
}

function blockers(
  props: Props,
  source: AgentNode | undefined,
  target: AgentNode | undefined,
): string[] {
  if (props.readState === "stale") {
    return ["协调端快照当前不可确认。"];
  }
  if (!source || !target) {
    return ["所选 Agent 的节点、所属机器或显示名称无法唯一确认。"];
  }
  if (source.nodeId === target.nodeId) {
    return ["请选择两个不同的 Agent。"];
  }

  const issues: string[] = [];
  if (props.readState !== "current" || !props.relations) {
    issues.push("已保存的授权关系待核对。");
  } else {
    const forward = props.relations.filter(relation =>
      relation.leaderId === source.nodeId && relation.memberIds.includes(target.nodeId),
    );
    if (forward.length > 1) {
      issues.push("此方向匹配多条授权关系，待核对。");
    } else if (forward.length === 1) {
      if (forward[0]?.enabled !== true) issues.push("此方向的已保存授权未启用。");
    } else {
      const reverseEnabled = props.relations.some(relation =>
        relation.enabled === true &&
        relation.leaderId === target.nodeId &&
        relation.memberIds.includes(source.nodeId),
      );
      issues.push(reverseEnabled
        ? "此方向无已保存授权，反向授权已启用。"
        : "此方向无已保存授权。");
    }
  }

  const roles = [
    [source, "主 Agent", canCallBridge, "bridgeMcp", "Bridge MCP 调用能力"],
    [target, "子 Agent", canReceiveDelegation, "delegation", "接收委派能力"],
  ] as const;

  for (const [node, role, gate, capability, capabilityLabel] of roles) {
    if (node.online !== true || node.connected !== true) {
      issues.push(`${role} 当前离线或未接入。`);
    } else if (props.blocked(node)) {
      issues.push(`${role} 的原操作待核对或仍在运行。`);
    } else if (!gate(node)) {
      const executable = canExecuteNode(node);
      const value = connectionCapability(node, executable ? capability : "execution");
      const label = executable ? capabilityLabel : "执行能力";
      issues.push(`${role} 的${label}${value === false ? "当前不可用" : "未确认"}。`);
    }
  }
  return issues;
}

export function DelegationPreflight(props: Props) {
  const titleId = useId();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const scoped = props.nodes.filter(node =>
    props.machineFilter === "all" || node.machineId === props.machineFilter,
  );
  if (scoped.length < 2 && !from && !to) return null;

  const nodes = uniqueById(props.allNodes, node => node.nodeId);
  const machines = uniqueById(props.machines, machine => machine.machineId);
  const choices = scoped.flatMap(node => {
    const machine = machines.get(node.machineId);
    const original = nodes.get(node.nodeId);
    if (!machine || machine.online !== true || !original || original.machineId !== node.machineId) return [];
    return [{
      node,
      value: JSON.stringify([node.machineId, node.nodeId]),
      label: `${node.name?.trim() || "未命名 Agent"} · ${machine.name?.trim() || "未命名机器"}`,
    }];
  });
  const labels = uniqueById(choices, choice => choice.label);
  const selectable = choices.filter(choice => labels.get(choice.label) === choice);

  const source = selectable.find(choice => choice.value === from)?.node;
  const target = selectable.find(choice => choice.value === to)?.node;
  const issues = from && to ? blockers(props, source, target) : undefined;

  const fields = [
    ["主 Agent", from, setFrom],
    ["子 Agent", to, setTo],
  ] as const;

  return (
    <details className="delegation-preflight" aria-labelledby={titleId}>
      <summary id={titleId}>检查委派方向</summary>
      <p>仅核对已保存授权和接入状态，不发起任务，也不验证原生会话是否已加载 MCP。</p>
      <div className="delegation-preflight-fields">
        {fields.map(([label, value, setValue]) => (
          <label key={label}>
            {label}
            <select value={value} onChange={event => setValue(event.currentTarget.value)}>
              <option value="">请选择 Agent</option>
              {value && !selectable.some(choice => choice.value === value) && (
                <option value={value} disabled>原选择已不可用</option>
              )}
              {selectable.map(choice => (
                <option key={choice.value} value={choice.value}>{choice.label}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div role="status">
        {issues ? (
          issues.length ? (
            <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
          ) : (
            <p>当前快照中，此方向已有启用的授权，且双方已接入并具备所需能力。</p>
          )
        ) : selectable.length < 2 ? (
          <p>当前范围内没有两个可唯一识别的 Agent。</p>
        ) : <p>请选择主 Agent 和子 Agent。</p>}
      </div>
    </details>
  );
}
