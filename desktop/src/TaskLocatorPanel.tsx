import { useEffect, useId, useRef, useState } from "react";
import { resolveAuditBookmark, type AuditBookmark } from "./AuditBookmarks";
import { decodeTaskLocator, encodeTaskLocator, maxTaskLocatorLength } from "./task-locator";
import type { Task } from "./types";

export default function TaskLocatorPanel({ directory, current, tasks, selected, machineName, onOpen, onReviewScope }: {
  directory: string; current: boolean; tasks: readonly Task[];
  selected: AuditBookmark | null; onOpen: (value: AuditBookmark) => void;
  machineName?: (id: string) => string; onReviewScope?: () => void;
}) {
  const [input, setInput] = useState("");
  const [notice, setNotice] = useState("");
  const [unconfirmed, setUnconfirmed] = useState<AuditBookmark | null>(null);
  const [feedback, setFeedback] = useState<{ code: string; good: boolean } | null>(null);
  const [showReturnToEntry, setShowReturnToEntry] = useState(false);
  const entryStatusId = useId();
  const entryField = useRef<HTMLTextAreaElement>(null);
  const copyField = useRef<HTMLTextAreaElement>(null);
  const attempt = useRef(0);
  const code = current && selected && resolveAuditBookmark(selected, directory, tasks) ? encodeTaskLocator(selected) : null;
  const result = feedback?.code === code ? feedback : null;
  const sourceMissing = current && unconfirmed && !resolveAuditBookmark(unconfirmed, directory, tasks);
  const sourceMachineId = unconfirmed?.[1];
  const machineInScope = sourceMissing && tasks.some(task => task.machineId === sourceMachineId);
  const sourceMachine = sourceMachineId && (machineName?.(sourceMachineId) || sourceMachineId);
  const status = !current ? "当前快照未验证。请刷新数据后重试。"
    : sourceMissing ? !machineInScope && onReviewScope
      ? `当前列表未确认原机器 ${sourceMachine}。请检查原机器是否在当前范围内。若已在范围内，请刷新数据后重试。`
      : `尚未在原机器 ${sourceMachine} 找到可唯一核对的原任务。请刷新数据后重试。`
    : unconfirmed ? "已核对原任务，可以打开任务审计。" : notice;
  const previousSelected = useRef<AuditBookmark | null>(null);
  useEffect(() => {
    if (selected === previousSelected.current) return;
    previousSelected.current = selected;
    if (selected && code) copyField.current?.focus();
  }, [selected, code]);
  return <section className="task-locator-panel" aria-label="任务定位码">
    <p>只含当前任务的机器、节点、任务、请求、执行和会话 ID，不含目录、提示词或结果。在有权读取原记录的工作区中使用，不会重新派发任务。</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (!current) return;
      const identity = decodeTaskLocator(input, directory);
      if (!identity) {
        setNotice("任务定位码格式无效。");
        entryField.current?.focus();
        return;
      }
      if (!resolveAuditBookmark(identity, directory, tasks)) {
        setNotice("");
        setUnconfirmed(identity);
        entryField.current?.focus();
        return;
      }
      setNotice("");
      setUnconfirmed(null);
      setShowReturnToEntry(true);
      onOpen(identity);
    }}>
      <label>粘贴任务定位码<textarea rows={2} ref={entryField} value={input} spellCheck={false}
        aria-describedby={entryStatusId} aria-invalid={current && Boolean(notice)} onChange={event => {
        const value = event.currentTarget.value;
        const tooLong = value.length > maxTaskLocatorLength;
        setInput(tooLong ? "" : value);
        setNotice(tooLong ? "任务定位码过长。" : "");
        setUnconfirmed(null);
        setShowReturnToEntry(false);
      }}/></label>
      <button className="btn small" type="submit" disabled={!current || !input.trim()}>打开任务审计</button>
      {showReturnToEntry && <button type="button" className="btn small" onClick={() => {
        entryField.current?.focus();
        entryField.current?.select();
        setShowReturnToEntry(false);
      }}>返回定位码输入</button>}
    </form>
    <p id={entryStatusId} role="status">{status}</p>
    {sourceMissing && !machineInScope && onReviewScope &&
      <button type="button" className="btn small" onClick={onReviewScope}>检查机器范围</button>}
    {code && (notice || sourceMissing || result?.good === false) && <button type="button" className="btn small" onClick={() => {
      setInput(code);
      setNotice("");
      setUnconfirmed(null);
      setFeedback(null);
      setShowReturnToEntry(false);
      entryField.current?.focus();
    }}>填入当前任务定位码</button>}
    {code ? <div>
      <label>当前任务定位码<textarea rows={2} ref={copyField} readOnly value={code}/></label>
      <button type="button" className="btn small" onClick={async event => {
        const node = event.currentTarget, ticket = ++attempt.current;
        setFeedback(null);
        let good = true;
        try { await navigator.clipboard.writeText(code); } catch { good = false; }
        if (!node.isConnected || ticket !== attempt.current || copyField.current?.value !== code) return;
        setFeedback({ code, good });
        if (!good && document.activeElement === node) { copyField.current.focus(); copyField.current.select(); }
      }}>复制任务定位码</button>
      {result && <p role="status">{result.good ? "已复制任务定位码。" : "复制失败，请从定位码字段手动复制。"}</p>}
    </div> : <p>可从下方已核对的任务生成定位码。</p>}
  </section>;
}
