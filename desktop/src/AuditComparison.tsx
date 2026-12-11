import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { labels } from "./api";
import type { Task } from "./types";
import { formatUtcTimestamp } from "./UtcTimestamp";

type Fact = {
  key: string;
  machineId: string;
  taskId: string;
  updatedAt: string | null;
  sourceUpdatedAt: Task["updatedAt"];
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
    sourceUpdatedAt: task.updatedAt,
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

type ComparisonReceipt = { key: string; text: string; updateDeltaMs: number | null };

function comparisonStatus(status: Fact["status"]) {
  return Object.hasOwn(labels, status) ? labels[status] : null;
}

function comparisonResult(a: string | null, b: string | null) {
  return a === null || b === null ? "未知" : a === b ? "相同" : "不同";
}

function comparisonSummaryLine(label: string, a: string | null, b: string | null, unknown = "未知") {
  return `${label}：${comparisonResult(a, b)}（A ${a ?? unknown}，B ${b ?? unknown}）`;
}

export function buildAuditComparisonReceipt(
  scope: string,
  current: boolean,
  tasks: readonly Task[],
  filtered: readonly { task: Task }[],
  choice: Choice,
): ComparisonReceipt | null {
  if (!current || choice.scope !== scope || !choice.open || choice.selected.length !== 2) {
    return null;
  }

  const [a, b] = choice.selected;
  if (!a || !b || a.key === b.key) return null;

  for (const item of [a, b]) {
    if (item.historical) return null;

    const source = tasks.filter(task => identity(task) === item.key);
    const visible = filtered.filter(({ task }) => identity(task) === item.key);
    if (source.length !== 1 || visible.length !== 1) return null;

    for (const task of [source[0]!, visible[0]!.task]) {
      if (task.updatedAt !== item.sourceUpdatedAt || !same(facts(task, item.key), item)) {
        return null;
      }
    }
  }

  const updateDeltaMs = a.updatedAt === null || b.updatedAt === null
    ? null
    : Date.parse(b.updatedAt) - Date.parse(a.updatedAt);

  return {
    key: JSON.stringify([scope, a.key, b.key]),
    updateDeltaMs,
    text: [
      "执行记录对比收据",
      "新鲜度：已核对两条当前记录",
      comparisonSummaryLine("状态", comparisonStatus(a.status), comparisonStatus(b.status), "未确认"),
      comparisonSummaryLine("更新（UTC）", a.updatedAt, b.updatedAt),
      ...(updateDeltaMs === null ? [] : [
        `记录更新时间差（UTC，B − A，毫秒）：${updateDeltaMs > 0 ? "+" : ""}${updateDeltaMs}`,
      ]),
    ].join("\n"),
  };
}

export function useAuditComparison(scope: string, tasks: Task[], filtered: readonly { task: Task }[], current: boolean) {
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

  return {
    open,
    selected,
    toggle,
    clear,
    select,
    row,
    receipt: buildAuditComparisonReceipt(scope, current, tasks, filtered, state),
  };
}

function comparisonField<T extends string | null>(
  label: string,
  a: T,
  b: T,
  display: (value: T) => ReactNode = value => value,
) {
  return {
    label,
    result: comparisonResult(a, b),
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
    comparisonField("状态", comparisonStatus(a.status), comparisonStatus(b.status), status => status ?? "未确认"),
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

function ComparisonReceiptCopy({ text }: { text: string }) {
  const [feedback, setFeedback] = useState<"copied" | "failed" | null>(null);
  const attempt = useRef(0);
  const copyButton = useRef<HTMLButtonElement>(null);
  const manualCopy = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const button = copyButton.current;
    if (feedback === "failed" && button?.ownerDocument.activeElement === button) {
      manualCopy.current?.focus();
    }
  }, [feedback]);

  return (
    <div>
      <button ref={copyButton} type="button" className="btn small" onClick={async event => {
        const button = event.currentTarget;
        const ticket = ++attempt.current;
        setFeedback(null);

        let result: "copied" | "failed" = "copied";
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          result = "failed";
        }

        if (button.isConnected && ticket === attempt.current) {
          setFeedback(result);
        }
      }}>复制对比收据</button>
      {feedback === "copied" && <p role="status">已复制对比收据。</p>}
      {feedback === "failed" && <>
        <p role="status">复制失败，请从下方字段手动复制。</p>
        <label>
          对比收据
          <textarea
            ref={manualCopy}
            rows={4}
            readOnly
            value={text}
            onFocus={event => event.currentTarget.select()}
          />
        </label>
      </>}
    </div>
  );
}

function observedUpdateDelta(deltaMs: number | null) {
  if (deltaMs === null) return "未知";
  if (deltaMs === 0) return "相同（0 毫秒）";
  return `B ${deltaMs > 0 ? "晚于" : "早于"} A ${Math.abs(deltaMs)} 毫秒`;
}

export function AuditComparisonPanel({ selected, clear, receipt }: {
  selected: Fact[];
  clear: () => void;
  receipt: ComparisonReceipt | null;
}) {
  const [a, b] = selected;
  const updateDeltaMs = receipt?.updateDeltaMs ?? null;
  return (
    <section className="audit-comparison" aria-label="执行记录对比">
      <div className="audit-comparison-title">
        <p role="status">已选 {selected.length}/2。{selected.length < 2 ? "选两条原任务后查看对比。" : "只显示任务的记录信息。"}</p>
        {selected.length > 0 && <button type="button" className="text-btn" onClick={clear}>清空对比</button>}
      </div>
      {selected.length === 2 && a && b && (
        <>
          <AuditComparisonFields key={JSON.stringify([a.key, b.key])} a={a} b={b} />
          <p style={{ overflowWrap: "anywhere" }}>
            记录更新时间差（UTC）：{observedUpdateDelta(updateDeltaMs)}
            {updateDeltaMs !== null && a.machineId !== b.machineId ? "。跨机器时钟可能有偏差。" : null}
          </p>
        </>
      )}
      {receipt ? (
        <ComparisonReceiptCopy key={JSON.stringify([receipt.key, receipt.text])} text={receipt.text}/>
      ) : (
        <div>
          <button type="button" className="btn small" disabled>复制对比收据</button>
          <p>核对当前范围内的两条当前记录后可复制。</p>
        </div>
      )}
    </section>
  );
}
