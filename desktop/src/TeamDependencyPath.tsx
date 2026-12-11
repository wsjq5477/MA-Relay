import { useMemo, useState } from "react";
import type { TeamWorkItem } from "./team-types";

type Kind = "leaf" | "missing" | "duplicate" | "cycle" | "unknown" | "limit";
type Evidence = {
  path: readonly string[];
  kind: Kind;
  label: string;
  target?: TeamWorkItem;
};
type TraceResult = {
  rows: Evidence[];
  firstUnresolved?: TeamWorkItem;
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

  function walk(id: unknown, parents: readonly string[], path: readonly string[]): boolean {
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
    if (row.state==="completed") return true;
    const next=[...path,row.title];
    if (!Object.hasOwn(states,row.state) || !Array.isArray(row.dependsOn)) {
      rows.push({path:next,kind:"unknown",label:"依赖状态或路径尚未核对。"});return false;
    }
    let allDone=true;
    for (const child of row.dependsOn) {
      if (!walk(child,[...parents,id],next)) allDone=false;
      if (exhausted) break;
    }
    if (allDone) {
      rows.push({ path: next, kind: "leaf", label: states[row.state] ?? "状态未确认", target: row });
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
  const evidence = result?.rows ?? [];
  const firstUnresolved = result?.firstUnresolved;
  if (!Array.isArray(root.dependsOn) || !root.dependsOn.length || root.state==="completed") return null;
  return <details className="team-dependency-path" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>追踪未完成的依赖路径</summary>
    <section aria-label="依赖路径">
      {stale ? <p role="status">当前工作未重新核对，暂不显示依赖路径。</p> : <>
        <p>只追踪记录中的依赖，不判断实际根因。已验收的环节不会继续往下查。</p>
        {firstUnresolved && <p><button type="button" className="text-btn"
          aria-label={`定位首个未验收前置任务：${firstUnresolved.title} · ${firstUnresolved.workItemId}`}
          onClick={onLocate.bind(null, firstUnresolved)}>定位首个未验收前置任务</button></p>}
        {evidence.length ? <ul>{evidence.map((row,i)=><li key={JSON.stringify([row.kind,row.path,i])}>
          {row.path.length>0&&<span>{row.path.join(" → ")} · </span>}<strong>{row.label}</strong>
          {row.target && <button type="button" className="text-btn"
            aria-label={`定位依赖任务：${row.target.title} · ${row.target.workItemId}`}
            onClick={onLocate.bind(null, row.target)}>定位任务</button>}
        </li>)}</ul> : result && <p>已记录的前置任务均已验收；当前任务的状态仍以原记录为准。</p>}
      </>}
    </section>
  </details>;
}
