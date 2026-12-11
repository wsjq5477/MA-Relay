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

type PreflightIssue = {
  message: string;
  action: string;
  authorization?: true;
};

function relationsInDirection(
  relations: readonly SavedRelation[],
  source: AgentNode,
  target: AgentNode,
) {
  return relations.filter(relation =>
    relation.leaderId === source.nodeId && relation.memberIds.includes(target.nodeId),
  );
}

function blockers(
  props: Props,
  source: AgentNode | undefined,
  target: AgentNode | undefined,
): PreflightIssue[] {
  if (props.readState === "stale") {
    return [{
      message: "协调端快照当前不可确认。",
      action: "检查协调端连接，重新读取当前快照后再核对原选择。",
    }];
  }
  if (!source || !target) {
    return [{
      message: "所选 Agent 的节点、所属机器或显示名称无法唯一确认。",
      action: "核对机器筛选、机器在线状态和重名项，再从列表中重新选择。",
    }];
  }
  if (source.nodeId === target.nodeId) {
    return [{
      message: "请选择两个不同的 Agent。",
      action: "在子 Agent 列表中选择另一个节点。",
    }];
  }

  const issues: PreflightIssue[] = [];
  if (props.readState !== "current" || !props.relations) {
    issues.push({
      authorization: true,
      message: props.relations
        ? "已保存的授权关系待核对。"
        : "当前快照未提供已保存的授权关系数据。",
      action: "重新读取已保存的授权，核对主 Agent 与子 Agent 的对应关系。",
    });
  } else {
    const forward = relationsInDirection(props.relations, source, target);
    if (forward.length > 1) {
      issues.push({
        authorization: true,
        message: "此方向匹配多条授权关系，待核对。",
        action: "逐条核对这对节点的同向记录，请授权管理者确认并处理重复项。",
      });
    } else if (forward.length === 1) {
      if (forward[0]?.enabled !== true) {
        issues.push({
          authorization: true,
          message: "此方向的已保存授权未启用。",
          action: "请授权管理者核对并按需启用这条同向记录，保存后复查。",
        });
      }
    } else {
      const reverseEnabled = props.relations.some(relation =>
        relation.enabled === true &&
        relation.leaderId === target.nodeId &&
        relation.memberIds.includes(source.nodeId),
      );
      issues.push({
        authorization: true,
        message: reverseEnabled
          ? "此方向无已保存授权，反向授权已启用。"
          : "此方向无已保存授权。",
        action: reverseEnabled
          ? "核对主、子 Agent 是否选反。若当前方向符合预期，请授权管理者保存该方向的授权。"
          : "请授权管理者核对所选节点，并按需保存从主 Agent 到子 Agent 的授权。",
      });
    }
  }

  const roles = [
    [source, "主 Agent", canCallBridge, "bridgeMcp", "Bridge MCP 调用能力"],
    [target, "子 Agent", canReceiveDelegation, "delegation", "接收委派能力"],
  ] as const;

  for (const [node, role, gate, capability, capabilityLabel] of roles) {
    if (node.online !== true || node.connected !== true) {
      issues.push({
        message: `${role} 当前离线或未接入。`,
        action: `检查${role}所在机器和节点连接，恢复接入后复查。`,
      });
    } else if (props.blocked(node)) {
      issues.push({
        message: `${role} 的原操作待核对或仍在运行。`,
        action: `使用${role}原请求的 requestId 或 operationId 查询状态，确认结果后复查。`,
      });
    } else if (!gate(node)) {
      const executable = canExecuteNode(node);
      const value = connectionCapability(node, executable ? capability : "execution");
      const label = executable ? capabilityLabel : "执行能力";
      issues.push({
        message: `${role} 的${label}${value === false ? "当前不可用" : "未确认"}。`,
        action: value === false
          ? `如需更换${role}，选用已确认具备${label}的节点，并核对新组合的已保存授权。`
          : `检查${role}的接入方式和能力上报，待快照确认${label}后复查。`,
      });
    }
  }
  return issues;
}

type Choice = {
  node: AgentNode;
  value: string;
  label: string;
};

function IssueList({ issues }: { issues: readonly PreflightIssue[] }) {
  return (
    <ul>
      {issues.map(({ message, action }) => (
        <li key={message}>{message} <span>下一步：{action}</span></li>
      ))}
    </ul>
  );
}

function DirectionComparison({ source, target, issues, reverseIssues }: {
  source: Choice;
  target: Choice;
  issues: PreflightIssue[];
  reverseIssues: () => PreflightIssue[];
}) {
  const comparisonId = useId();
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="delegation-preflight-compare">
      <button
        className="btn small"
        type="button"
        aria-expanded={expanded}
        aria-controls={comparisonId}
        onClick={() => setExpanded(open => !open)}
      >
        比较两个方向
      </button>
      <div className="delegation-preflight-comparison" id={comparisonId} hidden={!expanded}>
        {expanded && [
          { from: source, to: target, directionIssues: issues },
          { from: target, to: source, directionIssues: reverseIssues() },
        ].map(({ from, to, directionIssues }) => {
          const label = `${from.label} → ${to.label}`;
          const authorization = directionIssues.find(issue => issue.authorization);
          const endpoints = directionIssues.filter(issue => !issue.authorization);
          return (
            <section key={from.value} aria-label={label}>
              <h4>{label}</h4>
              <p>{authorization?.message ?? "此方向已有启用的授权。"}</p>
              {endpoints.length ? <IssueList issues={endpoints} /> : <p>双方已接入并具备所需能力。</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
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
  const values = uniqueById(choices, choice => choice.value);
  const selectable = choices.filter(choice =>
    labels.get(choice.label) === choice && values.get(choice.value) === choice,
  );

  const source = selectable.find(choice => choice.value === from);
  const target = selectable.find(choice => choice.value === to);
  const issues = from && to ? blockers(props, source?.node, target?.node) : undefined;

  const canSwap = props.readState === "current" && props.relations &&
    source && target && from !== to &&
    relationsInDirection(props.relations, source.node, target.node).length <= 1 &&
    relationsInDirection(props.relations, target.node, source.node).length <= 1;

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
      <button className="btn small" type="button" disabled={!canSwap} onClick={() => {
        setFrom(to);
        setTo(from);
      }}>
        交换方向
      </button>
      <div role="status">
        {source && target && <p>所选方向：{source.label} → {target.label}</p>}
        {issues ? (
          issues.length ? (
            <IssueList issues={issues} />
          ) : (
            <p>当前快照中，此方向已有启用的授权，且双方已接入并具备所需能力。</p>
          )
        ) : selectable.length < 2 ? (
          <p>当前范围内没有两个可唯一识别的 Agent。</p>
        ) : <p>请选择主 Agent 和子 Agent。</p>}
      </div>
      {canSwap && issues && (
        <DirectionComparison
          key={JSON.stringify([source.value, source.label, target.value, target.label])}
          source={source}
          target={target}
          issues={issues}
          reverseIssues={() => blockers(props, target.node, source.node)}
        />
      )}
    </details>
  );
}
