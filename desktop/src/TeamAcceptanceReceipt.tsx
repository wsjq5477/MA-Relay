import { useRef, useState } from "react";
import type { TeamContext } from "./team-types";

const states = new Set(["waiting", "ready", "running", "blocked", "review", "completed"]);
const isLedgerTaskId = (id: string) => id.length > 0 && id.length <= 128 && !/[^A-Za-z0-9_-]/.test(id);
type LedgerSnapshot = { key: string; text: string };
type ReceiptProps = { text: string; verificationNote?: string; ledger?: LedgerSnapshot | null };

export function teamAcceptanceReceipt(context: TeamContext): string | null {
  return teamAcceptanceReceiptData(context)?.text ?? null;
}

export function teamAcceptanceReceiptData(context: TeamContext): ReceiptProps | null {
  if (!Array.isArray(context.workItems)) return null;
  const items = context.workItems;
  const ids = new Set<string>();
  const counts = {
    completed: { delivery: 0, verification: 0, unknown: 0 },
    review: { delivery: 0, verification: 0, unknown: 0 },
    blocked: { delivery: 0, verification: 0, unknown: 0 },
  };
  const rows = { review: [] as string[], blocked: [] as string[], completed: [] as string[] };
  let rowCount = 0;
  let canShowLedger = true;
  let underway = 0;
  for (const item of items) {
    if (!item || typeof item.workItemId !== "string" || !item.workItemId.trim() || ids.has(item.workItemId) || !states.has(item.state)) return null;
    ids.add(item.workItemId);
    if (item.state === "completed" || item.state === "review" || item.state === "blocked") {
      const kind = item.kind === "delivery" || item.kind === "verification" ? item.kind : "unknown";
      counts[item.state][kind]++;
      if (canShowLedger) {
        rowCount++;
        if (rowCount > 50 || !isLedgerTaskId(item.workItemId)) {
          canShowLedger = false;
        } else {
          rows[item.state].push(`${item.workItemId}\t${kind}\t${item.state}`);
        }
      }
    } else if (item.state === "waiting" || item.state === "ready" || item.state === "running") {
      underway++;
    }
  }
  const overall = context.acceptance;
  if (overall != null && (typeof overall.acceptedBy !== "string" || !overall.acceptedBy.trim()
    || typeof overall.acceptedAt !== "string" || !Number.isFinite(Date.parse(overall.acceptedAt)))) return null;
  const formatCount = ({ delivery, verification, unknown }: typeof counts.completed) =>
    `${delivery + verification + unknown}（交付任务 ${delivery}，独立复验任务 ${verification}，类型未确认 ${unknown}）`;
  const text = [
    "小队工作验收摘要",
    "总任务：" + items.length,
    "已验收：" + formatCount(counts.completed),
    "待验收：" + formatCount(counts.review),
    "受阻：" + formatCount(counts.blocked),
    "等待、就绪或进行中：" + underway,
    "总工作验收记录：" + (overall ? "已记录" : "未记录"),
  ].join("\n");
  const verificationNote = [
    counts.blocked.verification > 0 ? `独立复验任务受阻 ${counts.blocked.verification} 项。` : "",
    counts.completed.verification === 0 ? "未见明确标为独立复验的已验收任务。" : "",
  ].join("");
  if (!canShowLedger || !context.run) return { text, verificationNote, ledger: null };
  const ledgerText = rowCount === 0 ? "" :
    ["任务 ID\t记录类型\t记录状态", ...rows.review, ...rows.blocked, ...rows.completed].join("\n");
  return { text, verificationNote, ledger: { key: JSON.stringify([context.run.runId, context.run.revision, ledgerText]), text: ledgerText } };
}

export default function TeamAcceptanceReceipt(props: ReceiptProps) {
  return <Receipt key={props.text} {...props} />;
}

function Receipt({ text, verificationNote, ledger }: ReceiptProps) {
  const manual = useRef<HTMLDetailsElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const generation = useRef(0);
  const [feedback, setFeedback] = useState("");
  return <div className="team-acceptance-receipt">
    {verificationNote && <p>当前快照：{verificationNote}</p>}
    <button type="button" className="btn small" onClick={async event => {
      const trigger = event.currentTarget, ticket = ++generation.current;
      setFeedback("");
      let ok = true;
      try { await navigator.clipboard.writeText(text); } catch { ok = false; }
      if (!trigger.isConnected || ticket !== generation.current) return;
      setFeedback(ok ? "已复制小队验收摘要。" : "剪贴板不可用，可从摘要字段手动复制。");
      if (!ok && manual.current) {
        manual.current.open = true;
        if (document.activeElement === trigger) { field.current?.focus(); field.current?.select(); }
      }
    }}>复制验收摘要</button>
    <details ref={manual}>
      <summary>预览验收摘要</summary>
      <textarea aria-label="小队验收摘要文本" ref={field} readOnly rows={7} value={text} />
    </details>
    {feedback && <p role="status">{feedback}</p>}
    {ledger && <Ledger key={ledger.key} text={ledger.text} />}
  </div>;
}

function Ledger({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>查看验收条目清单</summary>
    {open && <>
      <p>当前工作快照，依次列出待验收、受阻和已验收任务，组内保留原顺序。未识别的类型记为 unknown。</p>
      {text ? <LedgerContents text={text} /> : <p>当前没有符合条件的任务。</p>}
    </>}
  </details>;
}

function LedgerContents({ text }: { text: string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const generation = useRef(0);
  const [feedback, setFeedback] = useState("");
  const [taskId, setTaskId] = useState("");
  const [locationFeedback, setLocationFeedback] = useState("");
  const [status, setStatus] = useState("all");
  const [verificationOnly, setVerificationOnly] = useState(false);
  function changeFilters(nextStatus: string, nextVerificationOnly: boolean) {
    generation.current++;
    setStatus(nextStatus);
    setVerificationOnly(nextVerificationOnly);
    setFeedback("");
    setLocationFeedback("");
  }
  const filters = <>
    <p>清单只含任务 ID、记录类型和记录状态。可选中文本或复制到本机剪贴板。</p>
    <label>记录状态 <select value={status} onChange={event => changeFilters(event.currentTarget.value, verificationOnly)}>
      <option value="all">全部</option>
      <option value="review">待验收</option>
      <option value="blocked">受阻</option>
      <option value="completed">已验收</option>
    </select></label>
    <label><input type="checkbox" checked={verificationOnly}
      onChange={event => changeFilters(status, event.currentTarget.checked)} />仅看独立复验任务</label>
  </>;
  const [header, ...entries] = text.split("\n");
  const rows = entries.filter(row => {
    const [, kind, state] = row.split("\t");
    return (status === "all" || state === status) && (!verificationOnly || kind === "verification");
  });
  if (!rows.length) return <>{filters}<p role="status">当前筛选下没有验收条目。</p></>;
  const visibleText = [header, ...rows].join("\n");
  return <>
    {filters}
    <form autoComplete="off" onSubmit={event => {
      event.preventDefault();
      const box = field.current;
      if (!box) return;
      const valid = isLedgerTaskId(taskId);
      const rowPrefix = `\n${taskId}\t`;
      const match = valid ? visibleText.indexOf(rowPrefix) : -1;
      if (match === -1) {
        box.setSelectionRange(0, 0);
        setLocationFeedback(!valid
          ? "任务 ID 须为 1–128 个英文字母、数字、下划线或连字符。"
          : text.includes(rowPrefix)
            ? (verificationOnly ? "此任务 ID 在当前筛选下不可见。" : "此任务 ID 在当前状态筛选下不可见。")
            : "当前验收条目清单中没有此任务 ID。");
        return;
      }
      const start = match + 1;
      const end = visibleText.indexOf("\n", start);
      const row = visibleText.slice(0, start).split("\n").length - 1;
      box.focus();
      box.setSelectionRange(start, end === -1 ? visibleText.length : end);
      box.scrollTop = row * Number.parseFloat(getComputedStyle(box).lineHeight);
      box.scrollLeft = 0;
      setLocationFeedback("已定位当前清单中的任务。");
    }}>
      <label>任务 ID <input value={taskId} maxLength={129} spellCheck={false} autoCapitalize="none" onChange={event => {
        setTaskId(event.currentTarget.value);
        setLocationFeedback("");
      }} /></label>
      <button type="submit" className="btn small">定位条目</button>
      <div role="status">{locationFeedback}</div>
    </form>
    <button type="button" className="btn small" onClick={async event => {
      const trigger = event.currentTarget, ticket = ++generation.current;
      setFeedback("");
      let ok = true;
      try { await navigator.clipboard.writeText(visibleText); } catch { ok = false; }
      if (!trigger.isConnected || ticket !== generation.current) return;
      setFeedback(ok ? "已复制验收条目元数据。" : "剪贴板不可用，可从清单字段手动复制。");
      if (!ok && document.activeElement === trigger) {
        field.current?.focus();
        field.current?.select();
      }
    }}>复制条目元数据</button>
    <textarea key={`${status}-${verificationOnly}`} aria-label="验收条目元数据文本" ref={field} readOnly rows={7} value={visibleText} style={{ whiteSpace: "pre", lineHeight: 1.5 }} />
    {feedback && <p role="status">{feedback}</p>}
  </>;
}
