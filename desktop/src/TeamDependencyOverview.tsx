import { useState } from "react";
import type { TeamWorkItem } from "./team-types";

export const teamTaskStates: Readonly<Record<string, string>> = {
  waiting: "等待依赖",
  ready: "待接手",
  running: "进行中",
  blocked: "受阻",
  review: "待验收",
  completed: "已验收",
};

function blockerCategory(state: TeamWorkItem["state"]) {
  return state === "blocked" || state === "waiting" || state === "review"
    ? state
    : "other";
}

const issueLabels = {
  missing: "缺少依赖记录",
  duplicate: "任务标识重复",
  cycle: "存在依赖循环",
  unknown: "任务状态或依赖引用无法核对",
  limit: "达到查看上限",
};
type Issue = keyof typeof issueLabels;
type TaskIndex = ReadonlyMap<string, readonly TeamWorkItem[]>;
type Node = {
  task: TeamWorkItem;
  prerequisites: Set<Node>;
  prerequisitesCompleted: boolean;
};
type Projection = {
  blockers: { task: TeamWorkItem; affected: number }[];
  issues: ReadonlySet<Issue>;
  hasCompletedPredecessor: boolean;
  hasUnavailableReference: boolean;
};

const maxTasks = 50;
const maxReferencesPerTask = 50;

function isTaskId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function project(items: readonly TeamWorkItem[], byId: TaskIndex): Projection {
  const issues = new Set<Issue>();
  const nodes = new Map<TeamWorkItem, Node>();
  if (items.length > maxTasks) issues.add("limit");

  for (const task of items.slice(0, maxTasks)) {
    if (task.state === "completed") continue;
    if (!isTaskId(task.workItemId) || !Object.hasOwn(teamTaskStates, task.state)) {
      issues.add("unknown");
      continue;
    }
    const matches = byId.get(task.workItemId);
    if (matches?.length !== 1 || matches[0] !== task) {
      issues.add(matches && matches.length > 1 ? "duplicate" : "unknown");
      continue;
    }
    nodes.set(task, { task, prerequisites: new Set(), prerequisitesCompleted: false });
  }

  function resolve(id: unknown): TeamWorkItem | undefined {
    if (!isTaskId(id)) {
      issues.add("unknown");
      return;
    }
    const matches = byId.get(id);
    if (!matches?.length) {
      issues.add("missing");
      return;
    }
    if (matches.length !== 1) {
      issues.add("duplicate");
      return;
    }
    const task = matches[0];
    if (task?.workItemId !== id || !Object.hasOwn(teamTaskStates, task.state)) {
      issues.add("unknown");
      return;
    }
    return task;
  }

  let hasCompletedPredecessor = false;
  let hasUnavailableReference = false;

  for (const node of nodes.values()) {
    const refs = node.task.dependsOn;
    if (!Array.isArray(refs)) {
      issues.add("unknown");
      continue;
    }
    let completed = refs.length <= maxReferencesPerTask;
    if (!completed) issues.add("limit");
    for (const ref of refs.slice(0, maxReferencesPerTask)) {
      const task = resolve(ref);
      if (task?.state === "completed") {
        hasCompletedPredecessor = true;
        continue;
      }
      completed = false;
      if (!task && isTaskId(ref)) hasUnavailableReference = true;
      const prerequisite = task && nodes.get(task);
      if (prerequisite) node.prerequisites.add(prerequisite);
    }
    node.prerequisitesCompleted = completed;
  }

  const counts = new Map<TeamWorkItem, number>();
  for (const root of nodes.values()) {
    const seen = new Set<Node>();
    const ancestors = new Set<Node>();

    function visit(node: Node) {
      if (ancestors.has(node)) {
        issues.add("cycle");
        return;
      }
      if (seen.has(node)) return;
      seen.add(node);
      if (node !== root && node.prerequisitesCompleted) {
        counts.set(node.task, (counts.get(node.task) ?? 0) + 1);
      }
      ancestors.add(node);
      for (const prerequisite of node.prerequisites) visit(prerequisite);
      ancestors.delete(node);
    }

    visit(root);
  }

  const blockers = [...counts]
    .filter(([, affected]) => affected >= 2)
    .map(([task, affected]) => ({ task, affected }))
    .sort((a, b) => b.affected - a.affected);
  return { blockers, issues, hasCompletedPredecessor, hasUnavailableReference };
}

export default function TeamDependencyOverview({ items, byId, stale, onLocate }: {
  items: readonly TeamWorkItem[];
  byId: TaskIndex;
  stale: boolean;
  onLocate: (target: TeamWorkItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("all");
  const result = open && !stale ? project(items, byId) : null;
  const blockers = result?.blockers ?? [];
  const visibleBlockers = category === "all"
    ? blockers
    : blockers.filter(({ task }) => blockerCategory(task.state) === category);
  return <details className="team-dependency-path"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>当前工作依赖总览</summary>
    <section aria-label="共同阻塞任务">
      {stale && <p role="status">当前工作未重新核对，暂不显示依赖总览。</p>}
      {result && <>
        <p>仅列出阻塞至少两项未验收任务、且前置均已验收的任务。追踪到已验收环节即停止。</p>
        {result.issues.size > 0 && <p role="status">
          覆盖不完整 · {[...result.issues].map(issue => issueLabels[issue]).join("、")}
        </p>}
        {blockers.length > 0 && <label>
          阻塞任务分类{" "}
          <select value={category} onChange={event => setCategory(event.currentTarget.value)}>
            <option value="all">全部</option>
            <option value="blocked">{teamTaskStates.blocked}</option>
            <option value="waiting">{teamTaskStates.waiting}</option>
            <option value="review">{teamTaskStates.review}</option>
            <option value="other">其他</option>
          </select>
        </label>}
        {blockers.length > 0 && visibleBlockers.length === 0 &&
          <p>已核对的范围内，此分类未确认共同阻塞任务。</p>}
        {visibleBlockers.length > 0 && <ul>{visibleBlockers.map(({ task, affected }) =>
          <li key={task.workItemId}>
            <span>{task.title} · {task.workItemId}</span>
            {" · "}<strong>{teamTaskStates[task.state]}</strong>
            {" · "}<span>阻塞 {result.issues.size ? "至少 " : ""}{affected} 项未验收任务</span>
            {" "}<button type="button" className="text-btn"
              aria-label={`定位依赖任务：${task.title} · ${task.workItemId}`}
              onClick={() => onLocate(task)}>定位任务</button>
          </li>
        )}</ul>}
        {blockers.length === 0 && <>
          <p>{result.issues.size
            ? "已核对的范围内未确认共同阻塞任务。"
            : "当前没有共同阻塞任务。"}</p>
          {result.hasCompletedPredecessor && <p>已验收的前置任务可在下游任务的依赖明细中查看。</p>}
          {result.hasUnavailableReference && <p>有前置引用无法核对。可刷新当前工作后再核对。</p>}
        </>}
      </>}
    </section>
  </details>;
}
