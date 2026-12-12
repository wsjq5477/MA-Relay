import { useMemo, useState } from "react";
import type { TeamWorkItem } from "./team-types";

type IncompleteKind = "missing" | "duplicate" | "cycle" | "unknown" | "limit";
type Evidence = {
  path: readonly string[];
  label: string;
} & (
  | { kind: "leaf"; target: TeamWorkItem; branch: TeamWorkItem; via: readonly TeamWorkItem[] }
  | { kind: IncompleteKind; target?: never }
);
type SharedBlocker = {
  target: TeamWorkItem;
  branches: Map<string, TeamWorkItem>;
};
type TraceResult = {
  rows: Evidence[];
  firstUnresolved?: TeamWorkItem;
  sharedBlockers?: SharedBlocker[];
};
const states: Record<string,string> = { waiting:"等待依赖", ready:"待接手", running:"进行中", blocked:"受阻", review:"待验收" };
const maxSteps=64,maxDepth=10;
function trace(root: TeamWorkItem, items: ReadonlyMap<string,TeamWorkItem[]>): TraceResult {
  const rows: Evidence[] = [];
  const result: TraceResult = { rows };
  let budget=maxSteps, exhausted=false;
  const rootRows=items.get(root.workItemId);
  if (rootRows?.length!==1 || rootRows[0]!==root) {
    return { rows: [{path:[],kind:"duplicate",label:"当前任务的标识不能唯一核对。"}] };
  }

  function walk(id: unknown, parents: readonly string[], trail: readonly TeamWorkItem[]): boolean {
    const path = trail.map(step => step.title);
    if (budget===0) {
      rows.push({path,kind:"limit",label:"已达到查看上限，剩余路径未核对。"});
      exhausted=true;
      return false;
    }
    budget--;
    if (path.length>=maxDepth) {
      rows.push({path,kind:"limit",label:"已达到路径深度上限，此分支未核对。"});
      return false;
    }
    if (typeof id!=="string" || !id.trim()) {
      rows.push({path,kind:"unknown",label:"依赖引用无效。"});return false;
    }
    if (parents.includes(id)) {
      rows.push({path:[...path,id],kind:"cycle",label:"依赖循环，无法继续追踪。"});return false;
    }
    const same=items.get(id);
    if (!same?.length) {
      rows.push({path:[...path,id],kind:"missing",label:"依赖未找到。"});return false;
    }
    if (same.length!==1 || !same[0]) {
      rows.push({path:[...path,id],kind:"duplicate",label:"依赖记录重复，不能选定其中一项。"});return false;
    }
    const row=same[0];
    if (row.workItemId !== id) {
      rows.push({path,kind:"unknown",label:"依赖引用无效。"});return false;
    }
    if (row.state==="completed") return true;
    const next=[...path,row.title];
    if (!Object.hasOwn(states,row.state) || !Array.isArray(row.dependsOn)) {
      rows.push({path:next,kind:"unknown",label:"依赖状态或路径尚未核对。"});return false;
    }
    const nextTrail = [...trail, row];
    let allDone=true;
    for (const child of row.dependsOn) {
      if (!walk(child,[...parents,id],nextTrail)) allDone=false;
      if (exhausted) break;
    }
    if (allDone) {
      rows.push({
        path: next, kind: "leaf", label: states[row.state] ?? "状态未确认",
        target: row, branch: trail[0] ?? row, via: trail.slice(1),
      });
    }
    return false;
  }

  if (!Array.isArray(root.dependsOn)) {
    return { rows: [{path:[],kind:"unknown",label:"当前任务没有可读的依赖路径。"}] };
  }
  for (const ref of root.dependsOn.slice(0, maxSteps)) {
    if (typeof ref !== "string" || !ref.trim() || ref === root.workItemId) continue;
    const matches = items.get(ref);
    const predecessor = matches?.[0];
    if (matches?.length === 1 && predecessor?.workItemId === ref && Object.hasOwn(states, predecessor.state)) {
      result.firstUnresolved = predecessor;
      break;
    }
  }
  for (const ref of root.dependsOn) {
    walk(ref,[root.workItemId],[]);
    if (exhausted) break;
  }
  const blockers = new Map<string, SharedBlocker>();
  for (const row of rows) {
    if (row.kind !== "leaf") return result;
    const id = row.target.workItemId;
    let blocker = blockers.get(id);
    if (!blocker) {
      blocker = { target: row.target, branches: new Map() };
      blockers.set(id, blocker);
    }
    blocker.branches.set(row.branch.workItemId, row.branch);
  }
  result.sharedBlockers = [...blockers.values()].filter(blocker => blocker.branches.size > 1);
  return result;
}

export default function TeamDependencyPath({ root, items, stale, onLocate }: {
  root: TeamWorkItem;
  items: ReadonlyMap<string, TeamWorkItem[]>;
  stale?: boolean;
  onLocate: (target: TeamWorkItem) => void;
}) {
  const [open,setOpen]=useState(false);
  const result=useMemo(()=>open&&!stale?trace(root,items):null,[open,stale,root,items]);
  const firstUnresolved = result?.firstUnresolved;
  const sharedBlockers = result?.sharedBlockers ?? [];
  if (!Array.isArray(root.dependsOn) || !root.dependsOn.length || root.state==="completed") return null;
  return <details className="team-dependency-path" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>追踪未完成的依赖路径</summary>
    <section aria-label="依赖路径">
      {stale ? <p role="status">当前工作未重新核对，暂不显示依赖路径。</p> : <>
        <p>只追踪记录中的依赖，不判断实际根因。已验收的环节不会继续往下查。</p>
        {sharedBlockers.length > 0 && <section aria-label="本地记录中的共同阻塞">
          <h4>本地记录中的共同阻塞</h4>
          <ul>{sharedBlockers.map(({target, branches})=><li key={target.workItemId}>
            <strong>{target.title} · {target.workItemId}</strong>
            <span> · {branches.size} 项直接依赖（{[...branches.values()].map((branch,index)=>
              <span key={branch.workItemId}>
                {index>0&&"、"}
                <button type="button" className="text-btn"
                  aria-label={`定位直接依赖任务：${branch.title} · ${branch.workItemId}`}
                  onClick={()=>onLocate(branch)}>{branch.title} · {branch.workItemId}</button>
              </span>
            )}）</span>
            <button type="button" className="text-btn"
              aria-label={`定位共同阻塞任务：${target.title} · ${target.workItemId}`}
              onClick={onLocate.bind(null, target)}>定位任务</button>
          </li>)}</ul>
        </section>}
        {firstUnresolved && <p><button type="button" className="text-btn"
          aria-label={`定位首个未验收前置任务：${firstUnresolved.title} · ${firstUnresolved.workItemId}`}
          onClick={onLocate.bind(null, firstUnresolved)}>定位首个未验收前置任务</button></p>}
        {result && <DependencyEvidenceRows key={root.workItemId} evidence={result.rows} onLocate={onLocate} />}
      </>}
    </section>
  </details>;
}

type EvidenceFilter = "all" | "unresolved" | "gaps";

function DependencyEvidenceRows({ evidence, onLocate }: {
  evidence: readonly Evidence[];
  onLocate: (target: TeamWorkItem) => void;
}) {
  const [filter, setFilter] = useState<EvidenceFilter>("all");
  if (!evidence.length) {
    return <p>已记录的前置任务均已验收；当前任务的状态仍以原记录为准。</p>;
  }
  const visibleRows = filter === "all" ? evidence : evidence.filter(row =>
    filter === "unresolved" ? row.kind === "leaf" : row.kind !== "leaf");
  return <>
    <label>筛选依赖证据
      <select value={filter} onChange={event => setFilter(event.currentTarget.value as EvidenceFilter)}>
        <option value="all">全部</option>
        <option value="unresolved">未验收任务</option>
        <option value="gaps">证据缺口</option>
      </select>
    </label>
    {visibleRows.length ? <ul>{visibleRows.map((row,i)=><li key={JSON.stringify([row.kind,row.path,i])}>
      {row.path.length>0&&<span>{row.kind === "leaf" && row.via.length > 0 ? <>
        {row.branch.title}
        {row.via.map((step, index) => <span key={step.workItemId}>
          {" → "}<button type="button" className="text-btn"
            aria-label={`定位第 ${index + 2} 级依赖：${step.title}`}
            onClick={() => onLocate(step)}>{step.title}</button>
        </span>)}
        {" → "}{row.target.title}
      </> : row.path.join(" → ")} · </span>}<strong>{row.label}</strong>
      {row.target && <button type="button" className="text-btn"
        aria-label={`定位依赖任务：${row.target.title} · ${row.target.workItemId}`}
        onClick={onLocate.bind(null, row.target)}>定位任务</button>}
    </li>)}</ul> : <p role="status">没有符合筛选条件的依赖证据。</p>}
  </>;
}

function downstreamImpact(root: TeamWorkItem, items: ReadonlyMap<string, TeamWorkItem[]>) {
  const rootId = root.workItemId;
  let remainingItems = 64;
  let remainingRefs = 4096;
  if (items.get(rootId)?.[0] !== root || items.size > remainingItems) return null;

  const reverse = new Map<string, Set<string>>();
  for (const [id, matches] of items) {
    remainingItems -= matches.length;
    if (remainingItems < 0 || typeof id !== "string" || !id.trim()) return null;
    for (const item of matches) {
      if (item.workItemId !== id || !Array.isArray(item.dependsOn)) return null;
      remainingRefs -= item.dependsOn.length;
      if (remainingRefs < 0) return null;
      for (const ref of item.dependsOn) {
        if (typeof ref !== "string" || !ref.trim()) return null;
        let dependents = reverse.get(ref);
        if (!dependents) {
          dependents = new Set<string>();
          reverse.set(ref, dependents);
        }
        dependents.add(id);
      }
    }
  }

  const visiting = new Set<string>();
  const checked = new Map<string, TeamWorkItem>();
  function visit(id: string): boolean {
    if (visiting.has(id)) return false;
    if (checked.has(id)) return true;
    const matches = items.get(id);
    const candidate = matches?.[0];
    if (matches?.length !== 1 || !candidate || candidate.dependsOn.some(ref => items.get(ref)?.length !== 1)) return false;

    visiting.add(id);
    for (const dependent of reverse.get(id) ?? []) {
      if (!visit(dependent)) return false;
    }
    visiting.delete(id);
    checked.set(id, candidate);
    return true;
  }

  if (!visit(rootId)) return null;
  checked.delete(rootId);
  const direct = reverse.get(rootId);
  return [...checked.values()].map(target => ({
    target, direct: direct?.has(target.workItemId) ?? false,
  })).sort((left, right) => Number(right.direct) - Number(left.direct));
}

export function TeamDownstreamImpact({ root, items, stale, onLocate }: Parameters<typeof TeamDependencyPath>[0]) {
  const [open, setOpen] = useState(false);
  const impact = useMemo(() => open && !stale ? downstreamImpact(root, items) : null, [open, stale, root, items]);
  return <details className="team-dependency-path" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>查看下游影响</summary>
    {open && <section aria-label="下游影响">
      {stale ? <p role="status">当前工作未重新核对，暂不显示下游影响。</p>
        : impact === null ? <p role="status">依赖记录无法完整核对或超出查看上限，暂无法核对下游任务。</p>
        : <>
          <p>仅核对当前工作记录中的依赖关系。</p>
          {impact.length === 0 ? <p>当前工作没有记录依赖此项的任务。</p>
            : <ul>{impact.map(({ target, direct }) => <li key={target.workItemId}>
              <strong>{direct ? "直接依赖" : "间接依赖"}</strong> · {target.title} · {target.workItemId}
              <button type="button" className="text-btn"
                aria-label={`定位下游任务：${target.title} · ${target.workItemId}`}
                onClick={() => onLocate(target)}>定位任务</button>
            </li>)}</ul>}
        </>}
    </section>}
  </details>;
}
