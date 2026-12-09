import { useId, useMemo, useState } from "react";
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
  const [failed, setFailed] = useState(false);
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
  const shown = results.rows.slice(0, 25);
  const locateResult = (recordId: string) => setFailed(!locate(recordId));

  return <details className="conversation-turn-finder">
    <summary>查找本会话轮次</summary>
    <label htmlFor={listId}>搜索当前会话文字</label>
    <input id={listId} type="search" maxLength={120} value={input}
      onChange={event => { setInput(event.currentTarget.value); setFailed(false); }}
      placeholder="问题或回答中的词" />
    <p role="status">{failed ? "原轮次已变化，请重新选择。" : needle
      ? results.rows.length + " 条可定位" + (results.unavailable ? "，" + results.unavailable + " 条缺少唯一标识" : "")
      : "仅搜索当前已显示的会话内容，不隐藏任何轮次。"}
      {shown.length < results.rows.length && "；列表仅显示前 25 条。"}
    </p>
    {results.rows.length > 1 && <div role="group" aria-label="匹配轮次导航">
      <button type="button" className="text-btn" onClick={() => locateResult(results.rows[0]!.id)}>
        定位第一个匹配轮次
      </button>
      <button type="button" className="text-btn" onClick={() => locateResult(results.rows[results.rows.length - 1]!.id)}>
        定位最后一个匹配轮次
      </button>
    </div>}
    {!!shown.length && <ul aria-label="匹配轮次">{shown.map(result => <li key={result.id}>
      <button type="button" className="text-btn" onClick={() => locateResult(result.id)}>
        第 {result.turn} 轮 · 记录 {result.position} · {result.text}
      </button>
    </li>)}</ul>}
  </details>;
}
