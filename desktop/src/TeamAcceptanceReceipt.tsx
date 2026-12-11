import { useRef, useState } from "react";
import type { TeamContext } from "./team-types";

const states = new Set(["waiting", "ready", "running", "blocked", "review", "completed"]);
export function teamAcceptanceReceipt(context: TeamContext): string | null {
  if (!Array.isArray(context.workItems)) return null;
  const items = context.workItems;
  const ids = new Set<string>();
  const counts = {
    completed: { delivery: 0, verification: 0, unknown: 0 },
    review: { delivery: 0, verification: 0, unknown: 0 },
    blocked: { delivery: 0, verification: 0, unknown: 0 },
  };
  let underway = 0;
  for (const item of items) {
    if (!item || typeof item.workItemId !== "string" || !item.workItemId.trim() || ids.has(item.workItemId) || !states.has(item.state)) return null;
    ids.add(item.workItemId);
    if (item.state === "completed" || item.state === "review" || item.state === "blocked") {
      const kind = item.kind === "delivery" || item.kind === "verification" ? item.kind : "unknown";
      counts[item.state][kind]++;
    } else if (item.state === "waiting" || item.state === "ready" || item.state === "running") {
      underway++;
    }
  }
  const overall = context.acceptance;
  if (overall != null && (typeof overall.acceptedBy !== "string" || !overall.acceptedBy.trim()
    || typeof overall.acceptedAt !== "string" || !Number.isFinite(Date.parse(overall.acceptedAt)))) return null;
  const formatCount = ({ delivery, verification, unknown }: typeof counts.completed) =>
    `${delivery + verification + unknown}（交付任务 ${delivery}，独立复验任务 ${verification}，类型未确认 ${unknown}）`;
  return [
    "小队工作验收摘要",
    "总任务：" + items.length,
    "已验收：" + formatCount(counts.completed),
    "待验收：" + formatCount(counts.review),
    "受阻：" + formatCount(counts.blocked),
    "等待、就绪或进行中：" + underway,
    "总工作验收记录：" + (overall ? "已记录" : "未记录"),
  ].join("\n");
}

export default function TeamAcceptanceReceipt({ text }: { text: string }) {
  return <Receipt key={text} text={text} />;
}

function Receipt({ text }: { text: string }) {
  const manual = useRef<HTMLDetailsElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const generation = useRef(0);
  const [feedback, setFeedback] = useState("");
  return <div className="team-acceptance-receipt">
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
  </div>;
}
