import { useRef, useState } from "react";
import { isVerificationConversation } from "./api";
import type { Conversation } from "./types";

const version = "ma-relay-audit/v1";
type Identity = { machineId: string; conversationId: string; nodeId: string };
type Locate = { row: Conversation } | { message: string };
const valid = (value: unknown): value is string => typeof value === "string" &&
  value.length <= 480 && value.trim() !== "" && !/[\u0000-\u001f\u007f]/.test(value);

function encode(row: Conversation) {
  const { machineId, conversationId, nodeId } = row;
  return valid(machineId) && valid(conversationId) && valid(nodeId)
    ? JSON.stringify([version, machineId, conversationId, nodeId]) : null;
}

function decode(code: string): Identity | null {
  if (!code || code.length > 2048) return null;
  let value: unknown;
  try { value = JSON.parse(code); } catch { return null; }
  if (!Array.isArray(value) || value.length !== 4 || value[0] !== version) return null;
  const [, machineId, conversationId, nodeId] = value;
  return valid(machineId) && valid(conversationId) && valid(nodeId) ? { machineId, conversationId, nodeId } : null;
}

function locate(code: string, records: Conversation[], showChecks: boolean): Locate {
  const identity = decode(code);
  if (!identity) return { message: "定位码格式无效。" };
  const rows = records.filter(row => row.machineId === identity.machineId && row.conversationId === identity.conversationId);
  if (!rows.length) return { message: "当前机器范围内没有这个会话。" };
  if (rows.length !== 1) return { message: "同一机器有多条同 ID 会话，无法唯一定位。" };
  const row = rows[0]!;
  if (row.nodeId !== identity.nodeId) return { message: "当前记录的 Agent 来源与定位码不符。" };
  if (!showChecks && isVerificationConversation(row)) return { message: "该条目是隐藏的连接验证记录。" };
  return { row };
}

type Props = {
  records: Conversation[]; selected: Conversation | null; showChecks: boolean; blocked: boolean;
  open: (conversation: Conversation) => void;
};

export default function ConversationLocator({ records, selected, showChecks, blocked, open }: Props) {
  const [input, setInput] = useState("");
  const [feedback, setFeedback] = useState<{ code: string; copied: boolean } | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const attempt = useRef(0);
  const draft = !blocked && selected ? encode(selected) : null;
  const code = draft && "row" in locate(draft, records, showChecks) ? draft : null;
  const value = input.trim();
  const result = value ? (blocked ? { message: "当前会话快照不可确认，请先恢复读取。" } : locate(value, records, showChecks)) : null;
  const openable = result && "row" in result ? result.row : null;
  const status = feedback?.code === code ? feedback : null;

  async function copy(trigger: HTMLButtonElement) {
    if (!code) return;
    const current = ++attempt.current;
    setFeedback(null);
    let copied = true;
    try { await navigator.clipboard.writeText(code); } catch { copied = false; }
    if (current !== attempt.current || !trigger.isConnected) return;
    const visibleCode = codeRef.current;
    if (visibleCode?.value !== code) return;
    setFeedback({ code, copied });
    if (!copied && document.activeElement === trigger) {
      visibleCode?.focus();
      visibleCode?.select();
    }
  }

  return <details className="conversation-locator">
    <summary>会话定位码</summary>
    <p>定位码只包含机器、会话和 Agent 的记录 ID，用于再次打开审计详情，不会继续或重发任务。</p>
    <div className="conversation-locator-controls">
      <label>粘贴定位码 <input value={input} onChange={event => setInput(event.currentTarget.value)}
        maxLength={2048} spellCheck={false} aria-label="粘贴会话定位码" /></label>
      <button type="button" className="btn small" disabled={!openable}
        onClick={() => { if (openable) open(openable); }}>打开对应会话审计</button>
      <p role="status">{result && ("message" in result ? result.message : "已确认此来源，可打开审计。")}</p>
      {code && <div>
        <label>当前所选定位码 <input ref={codeRef} aria-label="当前所选会话定位码" readOnly value={code} /></label>
        <button type="button" className="text-btn" onClick={event => void copy(event.currentTarget)}>复制会话定位码</button>
        <span role="status">{status && (status.copied ? "已复制定位码。" : "复制失败，请从定位码字段手动复制。")}</span>
      </div>}
    </div>
  </details>;
}
