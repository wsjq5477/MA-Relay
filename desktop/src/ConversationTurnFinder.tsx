import { useEffect, useId, useMemo, useRef, useState } from "react";
import { streamingAnswer } from "./api";
import type { Task, ToolKind } from "./types";

export function renderedTurnAnswer(task: Task, adapter?: ToolKind) {
  return task.error?.message || task.result?.message || streamingAnswer(task, adapter) || task.lastSummary;
}

export function turnRecordId(task: Task): string | null {
  const parts = [task.taskId, task.requestId, task.executionId].map(value => value ?? "");
  const valid = (value: string) => value.length <= 480 && !/[\x00-\x1f\x7f]/.test(value);
  return parts.every(value => typeof value === "string" && valid(value)) && parts[0]!.trim() && (parts[1]!.trim() || parts[2]!.trim())
    ? JSON.stringify(parts) : null;
}

export default function ConversationTurnFinder({ records, adapter, locate }: {
  records: Task[];
  adapter?: ToolKind;
  locate: (recordId: string) => boolean;
}) {
  const listId = useId();
  const [input, setInput] = useState("");
  const [page, setPage] = useState(0);
  const [failed, setFailed] = useState(false);
  const returnPoint = useRef<{ button: HTMLButtonElement; recordId: string; turn: HTMLElement | null } | null>(null);

  useEffect(() => {
    const trackFocus = (event: FocusEvent) => {
      const jump = returnPoint.current;
      if (!jump) return;
      const target = event.target;
      if (!jump.turn && target instanceof HTMLElement && target.matches(".workspace-turns .workspace-turn") && target.dataset.turnRecord === jump.recordId) {
        jump.turn = target;
      } else if (target !== jump.turn) {
        returnPoint.current = null;
      }
    };
    const returnToResult = (event: KeyboardEvent) => {
      const jump = returnPoint.current;
      if (!jump?.turn || event.target !== jump.turn || event.key !== "Escape" || event.defaultPrevented ||
          event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
      returnPoint.current = null;
      if (!jump.button.isConnected || !jump.button.closest("details")?.open) return;
      event.preventDefault();
      jump.button.focus();
    };
    document.addEventListener("focusin", trackFocus);
    document.addEventListener("keydown", returnToResult);
    return () => {
      document.removeEventListener("focusin", trackFocus);
      document.removeEventListener("keydown", returnToResult);
    };
  }, []);

  const needle = input.trim().toLocaleLowerCase();
  const results = useMemo(() => {
    if (!needle) return { rows: [], unavailable: 0 };
    const ids = records.map(turnRecordId);
    const count = new Map<string, number>();
    for (const id of ids) if (id) count.set(id, (count.get(id) ?? 0) + 1);
    const rows: Array<{ id: string; position: number; turn: number; text: string }> = [];
    let unavailable = 0;
    records.forEach((task, index) => {
      const question = (task.message ?? "").toLocaleLowerCase().includes(needle);
      const answer = (renderedTurnAnswer(task, adapter) ?? "").toLocaleLowerCase().includes(needle);
      if (!question && !answer) return;
      const id = ids[index];
      if (!id || count.get(id) !== 1) { unavailable++; return; }
      rows.push({ id, position: index + 1, turn: task.turn || 1,
        text: question && answer ? "问题与回答" : question ? "问题" : "回答" });
    });
    return { rows, unavailable };
  }, [records, adapter, needle]);
  const pageSize = 25;
  const lastPage = Math.max(0, Math.ceil(results.rows.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  const start = currentPage * pageSize;
  const shown = results.rows.slice(start, start + pageSize);
  const locateResult = (recordId: string, button: HTMLButtonElement) => {
    returnPoint.current = { button, recordId, turn: null };
    const located = locate(recordId);
    if (!located) returnPoint.current = null;
    setFailed(!located);
  };
  const changePage = (nextPage: number) => {
    if (nextPage < 0 || nextPage > lastPage) return;
    returnPoint.current = null;
    setPage(nextPage);
    setFailed(false);
  };

  return <details className="conversation-turn-finder">
    <summary>查找本会话轮次</summary>
    <label htmlFor={listId}>搜索当前会话文字</label>
    <input id={listId} type="search" maxLength={120} value={input}
      onChange={event => {
        returnPoint.current = null;
        setInput(event.currentTarget.value);
        setPage(0);
        setFailed(false);
      }}
      placeholder="问题或回答中的词" />
    <p role="status">
      {!needle && "仅搜索当前已显示的会话内容，不隐藏任何轮次。"}
      {needle && (results.rows.length || results.unavailable
        ? `已加载内容中 ${results.rows.length} 条可定位`
        : "已加载内容中没有匹配。")}
      {results.unavailable > 0 && `，${results.unavailable} 条匹配无法唯一定位`}
      {lastPage > 0 && `；当前显示第 ${start + 1} 至 ${start + shown.length} 条可定位结果。`}
      {failed && " 原轮次已变化，请重新选择。"}
      {shown.length > 0 && " 定位后按 Esc 返回该搜索结果。"}
    </p>
    {lastPage > 0 && <div role="group" aria-label="匹配轮次分页">
      <button type="button" className="text-btn" aria-disabled={currentPage === 0}
        onClick={() => changePage(currentPage - 1)}>
        上一页
      </button>
      <button type="button" className="text-btn" aria-disabled={currentPage === lastPage}
        onClick={() => changePage(currentPage + 1)}>
        下一页
      </button>
    </div>}
    {!!shown.length && <ul aria-label="匹配轮次">{shown.map(result => <li key={result.id}>
      <button type="button" className="text-btn" onClick={event => locateResult(result.id, event.currentTarget)}>
        第 {result.turn} 轮 · 记录 {result.position} · {result.text}
      </button>
    </li>)}</ul>}
  </details>;
}
