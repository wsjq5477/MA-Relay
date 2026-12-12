import type { ReactNode } from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { labels } from "./api";
import type { Task } from "./types";
import { formatUtcTimestamp } from "./UtcTimestamp";

type Fact = {
  key: string;
  machineId: string;
  taskId: string;
  requestId: string | null | undefined;
  executionId: string | null | undefined;
  updatedAt: string | null;
  sourceUpdatedAt: Task["updatedAt"];
  status: Task["status"];
  historical: Task["historical"];
};

function identity(task: Task) {
  return task.machineId && task.taskId ? JSON.stringify([task.machineId, task.taskId]) : null;
}

function facts(task: Task, key: string): Fact {
  const { requestId, executionId } = task as Task & {
    requestId?: string | null;
    executionId?: string | null;
  };
  return {
    key,
    machineId: task.machineId!,
    taskId: task.taskId,
    requestId,
    executionId,
    updatedAt: formatUtcTimestamp(task.updatedAt),
    sourceUpdatedAt: task.updatedAt,
    status: task.status,
    historical: task.historical,
  };
}

function same(a: Fact, b: Fact) {
  return a.key === b.key
    && a.requestId === b.requestId
    && a.executionId === b.executionId
    && a.sourceUpdatedAt === b.sourceUpdatedAt
    && a.updatedAt === b.updatedAt
    && a.status === b.status
    && a.historical === b.historical;
}

const slots = [0, 1] as const;
type Slot = (typeof slots)[number];
type SlotFact = Fact & { changed?: true };
type Selection = readonly [SlotFact | null, SlotFact | null];
type Choice = { scope: string; open: boolean; selected: Selection };
const emptySelection: Selection = [null, null];
const idle = (scope: string): Choice => ({ scope, open: false, selected: emptySelection });

type Observations = Map<string, Fact | null>;
type Verification = "verified" | "unverified" | "changed";
type SelectedSlot = {
  slot: Slot;
  item: SlotFact;
  verification: Verification;
  coverage?: string | undefined;
};

function observe(observations: Observations, task: Task) {
  const key = identity(task);
  if (key) observations.set(key, observations.has(key) ? null : facts(task, key));
}

function verify(item: SlotFact, source: Observations, visible: Observations): Verification {
  if (item.changed) return "changed";
  const latest = source.get(item.key);
  if (!latest) return "unverified";
  if (!same(latest, item)) return "changed";
  const shown = visible.get(item.key);
  return shown && same(shown, item) ? "verified" : "unverified";
}

function withSlot(selection: Selection, slot: Slot, item: SlotFact | null): Selection {
  return slot === 0 ? [item, selection[1]] : [selection[0], item];
}

type ComparisonReceipt = { key: string; text: string; updateDeltaMs: number | null };
type ComparisonUnavailable =
  | { available: false; reason: "inactive" | "snapshot-unverified" | "selection-incomplete" }
  | {
    available: false;
    reason: "changed" | "historical" | "source-missing" | "duplicate" | "filtered-out" | "facts-mismatch";
    slot: Slot;
  };
type ComparisonEligibility = { available: true; receipt: ComparisonReceipt } | ComparisonUnavailable;


function comparisonStatus(status: Fact["status"]) {
  return Object.hasOwn(labels, status) ? labels[status] : null;
}

function comparisonResult(a: string | null, b: string | null) {
  return a === null || b === null ? "未知" : a === b ? "相同" : "不同";
}

function comparisonSummaryLine(label: string, a: string | null, b: string | null, unknown = "未知") {
  return `${label}：${comparisonResult(a, b)}（A ${a ?? unknown}，B ${b ?? unknown}）`;
}

function evaluateAuditComparisonReceipt(
  scope: string,
  current: boolean,
  tasks: readonly Task[],
  filtered: readonly { task: Task }[],
  choice: Choice,
): ComparisonEligibility {
  if (choice.scope !== scope || !choice.open) return { available: false, reason: "inactive" };
  if (!current) return { available: false, reason: "snapshot-unverified" };

  const [a, b] = choice.selected;
  if (choice.selected.length !== 2 || !a || !b || a.key === b.key) {
    return { available: false, reason: "selection-incomplete" };
  }

  const pair = [a, b] as const;
  const changed = slots.find(slot => pair[slot].changed);
  if (changed !== undefined) return { available: false, reason: "changed", slot: changed };

  const historical = slots.find(slot => pair[slot].historical);
  if (historical !== undefined) return { available: false, reason: "historical", slot: historical };

  const matches = slots.map(slot => ({
    slot,
    source: tasks.filter(task => identity(task) === pair[slot].key),
    visible: filtered.filter(({ task }) => identity(task) === pair[slot].key),
  }));

  const missing = matches.find(({ source }) => source.length === 0);
  if (missing) return { available: false, reason: "source-missing", slot: missing.slot };

  const duplicate = matches.find(({ source, visible }) => source.length > 1 || visible.length > 1);
  if (duplicate) return { available: false, reason: "duplicate", slot: duplicate.slot };

  const hidden = matches.find(({ visible }) => visible.length === 0);
  if (hidden) return { available: false, reason: "filtered-out", slot: hidden.slot };

  const mismatch = matches.find(({ slot, source, visible }) => {
    const item = pair[slot];
    return !same(facts(source[0]!, item.key), item) || !same(facts(visible[0]!.task, item.key), item);
  });
  if (mismatch) return { available: false, reason: "facts-mismatch", slot: mismatch.slot };

  const updateDeltaMs = a.updatedAt === null || b.updatedAt === null
    ? null
    : Date.parse(b.updatedAt) - Date.parse(a.updatedAt);

  const receipt: ComparisonReceipt = {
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
  return { available: true, receipt };
}

export function buildAuditComparisonReceipt(
  scope: string,
  current: boolean,
  tasks: readonly Task[],
  filtered: readonly { task: Task }[],
  choice: Choice,
): ComparisonReceipt | null {
  const comparison = evaluateAuditComparisonReceipt(scope, current, tasks, filtered, choice);
  return comparison.available ? comparison.receipt : null;
}

export function useAuditComparison(scope: string, tasks: Task[], filtered: readonly { task: Task }[], current: boolean) {
  const [state, setState] = useState<Choice>(() => idle(scope));
  const view = state.scope === scope ? state : idle(scope);
  const { open } = view;
  const { source, visible } = useMemo(() => {
    const source: Observations = new Map();
    const visible: Observations = new Map();
    if (open && current) {
      for (const task of tasks) observe(source, task);
      for (const { task } of filtered) observe(visible, task);
    }
    return { source, visible };
  }, [open, current, tasks, filtered]);

  const comparison = evaluateAuditComparisonReceipt(scope, current, tasks, filtered, state);
  const selected: SelectedSlot[] = [];

  for (const slot of slots) {
    const item = view.selected[slot];
    if (!item) continue;

    const verification = verify(item, source, visible);
    let coverage: string | undefined;
    if (open && current && !item.historical && verification === "unverified") {
      const hidden = !visible.has(item.key);
      if (source.get(item.key) === null) {
        coverage = "已加载的多条记录指向同一任务，已暂停核对";
      } else if (hidden && source.has(item.key)) {
        coverage = "已加载，当前筛选未显示";
      } else if (hidden) {
        coverage = tasks.some(task => task.machineId === item.machineId)
          ? "该机器已有任务，已加载记录中未见此项"
          : "已加载记录未覆盖该机器";
      }
    }
    selected.push({ slot, item, verification, coverage });
  }

  useEffect(() => {
    setState(previous => {
      if (previous.scope !== scope) return idle(scope);
      const markChanged = (item: SlotFact | null): SlotFact | null =>
        item && !item.changed && verify(item, source, visible) === "changed" ? { ...item, changed: true } : item;
      const [a, b] = previous.selected;
      const nextA = markChanged(a);
      const nextB = markChanged(b);
      return nextA === a && nextB === b ? previous : { ...previous, selected: [nextA, nextB] };
    });
  }, [scope, source, visible]);

  function toggle() {
    setState(previous => previous.scope === scope && previous.open ? idle(scope) : { ...idle(scope), open: true });
  }

  function clear(slot?: Slot) {
    setState(previous => previous.scope === scope
      ? { ...previous, selected: slot === undefined ? emptySelection : withSlot(previous.selected, slot, null) }
      : previous);
  }

  function eligible(task: Task) {
    const key = identity(task);
    const item = key ? visible.get(key) : null;
    return item && same(facts(task, item.key), item) && verify(item, source, visible) === "verified" ? item : null;
  }

  function select(task: Task) {
    const next = eligible(task);
    if (!next) return;
    setState(previous => {
      if (previous.scope !== scope || !previous.open) return previous;
      const slot = slots.find(slot => previous.selected[slot]?.key === next.key);
      if (slot !== undefined) {
        const item = previous.selected[slot]!;
        return !item.changed && same(item, next)
          ? { ...previous, selected: withSlot(previous.selected, slot, null) }
          : previous;
      }
      const free = slots.find(slot => previous.selected[slot] === null);
      return free === undefined ? previous : { ...previous, selected: withSlot(previous.selected, free, next) };
    });
  }

  function row(task: Task) {
    const item = eligible(task);
    if (!item) return null;
    const reserved = selected.find(choice => choice.item.key === item.key);
    const pressed = reserved?.verification === "verified";
    return { pressed, disabled: !pressed && (!!reserved || selected.length === 2) };
  }

  return {
    open,
    selected,
    toggle,
    clear,
    select,
    row,
    receipt: comparison.available ? comparison.receipt : null,
    unavailable: comparison.available ? undefined : comparison,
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

const recordLabel = (slot: Slot) => slot === 0 ? "记录 A" : "记录 B";

function comparisonUnavailableText(unavailable?: ComparisonUnavailable) {
  if (!unavailable) return "核对当前范围内的两条当前记录后可复制。";
  if (!("slot" in unavailable)) {
    switch (unavailable.reason) {
      case "inactive": return "";
      case "snapshot-unverified": return "当前快照未验证";
      case "selection-incomplete": return "请选择两条不同的原任务";
    }
  }
  const record = recordLabel(unavailable.slot);
  switch (unavailable.reason) {
    case "changed": return `${record} 已变化，请移除后重新选择`;
    case "historical": return `${record} 为历史快照，无法生成当前收据`;
    case "source-missing": return `当前快照未包含${record}`;
    case "duplicate": return `${record} 存在重复匹配，无法唯一核对`;
    case "filtered-out": return `${record} 不在当前筛选结果中`;
    case "facts-mismatch": return `${record} 与所选记录不一致`;
  }
}

export function AuditComparisonPanel({ selected, clear, receipt, unavailable }: {
  selected: SelectedSlot[];
  unavailable?: ComparisonUnavailable;
  clear: (slot?: Slot) => void;
  receipt: ComparisonReceipt | null;
}) {
  const reasonId = useId();
  const blockedRecord = useRef<HTMLDivElement>(null);
  const blockedSlot = !receipt && unavailable && "slot" in unavailable ? unavailable.slot : undefined;

  if (unavailable?.reason === "inactive") return null;

  const a = selected.find(item => item.slot === 0 && item.verification === "verified")?.item;
  const b = selected.find(item => item.slot === 1 && item.verification === "verified")?.item;
  const updateDeltaMs = receipt?.updateDeltaMs ?? null;
  return (
    <section className="audit-comparison" aria-label="执行记录对比">
      <div className="audit-comparison-title">
        <p role="status">已选 {selected.length}/2。{selected.length < 2 ? "选两条原任务后查看对比。" : null}</p>
        {selected.length > 0 && <button type="button" className="text-btn" onClick={() => clear()}>清空对比</button>}
      </div>
      {selected.map(({ slot, verification, coverage }) => (
        <div
          key={slot}
          role="group"
          aria-label={recordLabel(slot)}
          aria-describedby={slot === blockedSlot ? reasonId : undefined}
          ref={slot === blockedSlot ? blockedRecord : null}
          tabIndex={-1}
        >
          {coverage && <p role="status">{coverage}</p>}
          {verification !== "verified" && (
            <p role="status">{recordLabel(slot)}：{verification === "changed" ? "记录已变化" : "暂无法核对"}</p>
          )}
          <button type="button" className="text-btn" onClick={() => clear(slot)}>移除{recordLabel(slot)}</button>
        </div>
      ))}
      {a && b && (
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
        <button type="button" className="btn small" aria-describedby={reasonId} disabled>复制对比收据</button>
      )}
      <div id={reasonId} role="status" style={{ overflowWrap: "anywhere" }}>
        {receipt ? null : comparisonUnavailableText(unavailable)}
      </div>
      {blockedSlot !== undefined && (
        <button type="button" className="text-btn" aria-describedby={reasonId} onClick={() => blockedRecord.current?.focus()}>
          定位{recordLabel(blockedSlot)}
        </button>
      )}
    </section>
  );
}
