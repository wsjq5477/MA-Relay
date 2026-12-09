import { useEffect, useMemo, useState } from "react";
import { labels } from "./api";
import type { Task } from "./types";
import { formatUtcTimestamp } from "./UtcTimestamp";

type Fact = {
  key: string;
  machineId: string;
  taskId: string;
  updatedAt: string | null;
  status: Task["status"];
  historical: boolean;
};

function identity(task: Task) {
  return task.machineId && task.taskId ? JSON.stringify([task.machineId, task.taskId]) : null;
}

function facts(task: Task, key: string): Fact {
  return {
    key,
    machineId: task.machineId!,
    taskId: task.taskId,
    updatedAt: formatUtcTimestamp(task.updatedAt),
    status: task.status,
    historical: !!task.historical,
  };
}

function same(a: Fact, b: Fact) {
  return a.status === b.status && a.updatedAt === b.updatedAt && a.historical === b.historical;
}

type Choice = { scope: string; open: boolean; selected: Fact[] };
const emptySelection: Fact[] = [];
const idle = (scope: string): Choice => ({ scope, open: false, selected: emptySelection });

export function useAuditComparison(scope: string, tasks: Task[], filtered: readonly { task: Task }[]) {
  const [state, setState] = useState<Choice>(() => idle(scope));
  const view = state.scope === scope ? state : idle(scope);
  const { open } = view;
  const eligible = useMemo(() => {
    const result = new Map<string, Fact>();
    if (!open) return result;
    const count = new Map<string, number>();
    for (const task of tasks) {
      const key = identity(task);
      if (key) count.set(key, (count.get(key) ?? 0) + 1);
    }
    for (const { task } of filtered) {
      const key = identity(task);
      if (key && count.get(key) === 1) result.set(key, facts(task,key));
    }
    return result;
  }, [open, tasks, filtered]);

  const stillEligible = (item: Fact) => {
    const latest = eligible.get(item.key);
    return !!latest && same(latest,item);
  };
  const selected = view.selected.filter(stillEligible);
  useEffect(() => {
    setState(previous => {
      if (previous.scope !== scope) return idle(scope);
      const remaining = previous.selected.filter(item => {
        const latest = eligible.get(item.key);
        return !!latest && same(latest,item);
      });
      return remaining.length === previous.selected.length ? previous : { ...previous, selected: remaining };
    });
  }, [scope, eligible]);

  function toggle() {
    setState(previous => previous.scope === scope && previous.open ? idle(scope) : { ...idle(scope), open: true });
  }

  function clear() {
    setState(previous => previous.scope === scope ? { ...previous, selected: emptySelection } : previous);
  }

  function select(task: Task) {
    const key = identity(task), next = key ? eligible.get(key) : undefined;
    if (!next) return;
    setState(previous => {
      if (previous.scope !== scope || !previous.open) return previous;
      const active = previous.selected.filter(stillEligible);
      if (active.some(item => item.key === next.key)) return { ...previous, selected: active.filter(item => item.key !== next.key) };
      if (active.length === 2) return previous;
      return { ...previous, selected: [...active,next] };
    });
  }

  function row(task: Task) {
    const key = identity(task), item = key ? eligible.get(key) : undefined;
    if (!item) return null;
    const pressed = selected.some(choice => choice.key === item.key);
    return { pressed, disabled: selected.length >= 2 && !pressed };
  }

  return { open, selected, toggle, clear, select, row };
}

export function AuditComparisonPanel({ selected, clear }: { selected: Fact[]; clear: () => void }) {
  return (
    <section className="audit-comparison" aria-label="执行记录对比">
      <div className="audit-comparison-title">
        <p role="status">已选 {selected.length}/2。{selected.length < 2 ? "选两条原任务后查看对比。" : "只显示任务的记录信息。"}</p>
        {selected.length > 0 && <button type="button" className="text-btn" onClick={clear}>清空对比</button>}
      </div>
      {selected.length === 2 && <div className="audit-comparison-values">
        {selected.map((item, i) => <section key={item.key} aria-label={i === 0 ? "记录 A" : "记录 B"}>
          <h3>{i === 0 ? "记录 A" : "记录 B"}</h3>
          <dl>
            <dt>机器 ID</dt><dd>{item.machineId}</dd>
            <dt>原任务 ID</dt><dd>{item.taskId}</dd>
            <dt>来源</dt><dd>{item.historical ? "历史快照" : "当前审计记录"}</dd>
            <dt>状态</dt><dd>{labels[item.status] || "未确认"}</dd>
            <dt>更新（UTC）</dt><dd>{item.updatedAt ? <time dateTime={item.updatedAt}>{item.updatedAt.slice(0,10)} <span>{item.updatedAt.slice(11,-1)}</span></time> : "不可用"}</dd>
          </dl>
        </section>)}
      </div>}
    </section>
  );
}
