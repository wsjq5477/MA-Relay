import type { ReactNode } from "react";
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

function comparisonField<T extends string | null>(
  label: string,
  a: T,
  b: T,
  display: (value: T) => ReactNode = value => value,
) {
  return {
    label,
    result: a === null || b === null ? "未知" : a === b ? "相同" : "不同",
    a: display(a),
    b: display(b),
  };
}

function comparisonTimestamp(value: Fact["updatedAt"]) {
  return value === null ? "未知" : <time dateTime={value}>{value}</time>;
}

const comparisonViews = ["全部", "不同", "相同", "未知"] as const;

function AuditComparisonFields({ a, b }: { a: Fact; b: Fact }) {
  const [view, setView] = useState<(typeof comparisonViews)[number]>("全部");
  const source = (item: Fact) => item.historical ? "历史快照" : "当前审计记录";
  const fields = [
    comparisonField("机器 ID", a.machineId, b.machineId),
    comparisonField("原任务 ID", a.taskId, b.taskId),
    comparisonField("来源", source(a), source(b)),
    comparisonField("状态", Object.hasOwn(labels,a.status) ? labels[a.status] : null, Object.hasOwn(labels,b.status) ? labels[b.status] : null, status => status ?? "未确认"),
    comparisonField("更新（UTC）", a.updatedAt, b.updatedAt, comparisonTimestamp),
  ];
  const visible = view === "全部" ? fields : fields.filter(field => field.result === view);

  return <>
    <div role="group" aria-label="筛选对比字段">
      {comparisonViews.map(option => (
        <button
          key={option}
          type="button"
          className="text-btn"
          aria-pressed={view === option}
          onClick={() => setView(option)}
        >
          {option}
        </button>
      ))}
    </div>
    {visible.length ? (
      <div style={{ overflowX: "auto", overflowWrap: "anywhere" }}>
        <table aria-label="所选记录字段">
          <thead>
            <tr>
              <th scope="col">字段</th>
              <th scope="col">记录 A</th>
              <th scope="col">记录 B</th>
              <th scope="col">对比结果</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(field => (
              <tr key={field.label}>
                <th scope="row">{field.label}</th>
                <td>{field.a}</td>
                <td>{field.b}</td>
                <td>{field.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : <p role="status">没有符合此筛选的字段。</p>}
  </>;
}

export function AuditComparisonPanel({ selected, clear }: { selected: Fact[]; clear: () => void }) {
  const [a, b] = selected;
  return (
    <section className="audit-comparison" aria-label="执行记录对比">
      <div className="audit-comparison-title">
        <p role="status">已选 {selected.length}/2。{selected.length < 2 ? "选两条原任务后查看对比。" : "只显示任务的记录信息。"}</p>
        {selected.length > 0 && <button type="button" className="text-btn" onClick={clear}>清空对比</button>}
      </div>
      {selected.length === 2 && a && b && (
        <AuditComparisonFields key={JSON.stringify([a.key, b.key])} a={a} b={b} />
      )}
    </section>
  );
}
