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

function locate(identity: Identity | null, records: Conversation[], showChecks: boolean): Locate {
  if (!identity) return { message: "定位码格式无效。" };
  const rows = records.filter(row => row.machineId === identity.machineId && row.conversationId === identity.conversationId);
  if (!rows.length) {
    const sourceLoaded = records.some(row =>
      row.machineId === identity.machineId && row.nodeId === identity.nodeId &&
      (showChecks || !isVerificationConversation(row)));
    return { message: sourceLoaded
      ? "已加载列表中有同一机器和 Agent 的记录，无法确认目标会话。"
      : "已加载列表无法确认定位码的机器和 Agent 来源。" };
  }
  if (rows.length !== 1) return { message: "同一机器有多条同 ID 会话，无法唯一定位。" };
  const row = rows[0]!;
  if (row.nodeId !== identity.nodeId) return { message: "当前记录的 Agent 来源与定位码不符。" };
  if (!showChecks && isVerificationConversation(row)) return { message: "该条目是隐藏的连接验证记录。" };
  return { row };
}

function selectedSourceFeedback(identity: Identity, selected: Conversation) {
  if (identity.machineId !== selected.machineId) return "定位码与当前所选记录的机器 ID 不符。";
  if (identity.conversationId !== selected.conversationId) return "定位码与当前所选记录的会话 ID 不符。";
  if (identity.nodeId !== selected.nodeId) return "定位码与当前所选记录的 Agent ID 不符。";
  return "定位码与当前所选记录的机器、会话和 Agent ID 完全一致。";
}

type Props = {
  records: Conversation[]; selected: Conversation | null; showChecks: boolean; blocked: boolean;
  open: (conversation: Conversation) => void;
};

type CopyProps = Pick<Props, "records" | "selected" | "showChecks" | "blocked"> & { compact?: boolean };

export function ConversationReferenceCopy({
  records, selected, showChecks, blocked, compact = false,
}: CopyProps) {
  const draft = !blocked && selected ? encode(selected) : null;
  const code = draft && "row" in locate(decode(draft), records, showChecks) ? draft : null;

  return code ? <CopyReference key={code} code={code} compact={compact} /> : null;
}

function CopyReference({ code, compact }: { code: string; compact: boolean }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const attempt = useRef(0);

  async function copy(trigger: HTMLButtonElement) {
    const current = ++attempt.current;
    setCopied(null);

    let success = true;
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      success = false;
    }

    const field = codeRef.current;
    if (current !== attempt.current || !trigger.isConnected || field?.value !== code) return;

    setCopied(success);
    if (!success && document.activeElement === trigger) {
      field.focus();
      field.select();
    }
  }

  return <div className={compact ? "conversation-inline-locator" : undefined}>
    <label>当前所选定位码 <input ref={codeRef} aria-label={compact ? "原会话定位码" : "当前所选会话定位码"}
      readOnly value={code} /></label>
    <button type="button" className="text-btn"
      onClick={event => void copy(event.currentTarget)}>{compact ? "复制原会话定位码" : "复制会话定位码"}</button>
    <span role="status">{copied === null ? "" : copied
      ? "已复制定位码。"
      : "复制失败，请从定位码字段手动复制。"}</span>
  </div>;
}

export default function ConversationLocator({ records, selected, showChecks, blocked, open }: Props) {
  const [input, setInput] = useState("");
  const value = input.trim();
  const identity = value && !blocked ? decode(value) : null;
  const result = value ? (blocked
    ? { message: "当前会话快照不可确认，请先恢复读取。" }
    : locate(identity, records, showChecks)) : null;
  const openable = result && "row" in result ? result.row : null;
  const sourceFeedback = identity && selected && (showChecks || !isVerificationConversation(selected))
    ? selectedSourceFeedback(identity, selected) : null;

  return <details className="conversation-locator">
    <summary>会话定位码</summary>
    <p>定位码只包含机器、会话和 Agent 的记录 ID，用于再次打开审计详情，不会继续或重发任务。</p>
    <div className="conversation-locator-controls">
      <label>粘贴定位码 <input value={input} onChange={event => setInput(event.currentTarget.value)}
        maxLength={2048} spellCheck={false} aria-label="粘贴会话定位码" /></label>
      <button type="button" className="btn small" disabled={!openable}
        onClick={() => { if (openable) open(openable); }}>打开对应会话审计</button>
      <p role="status">
        {result && ("message" in result ? result.message : "已确认此来源，可打开审计。")}
        {sourceFeedback && <> {sourceFeedback}</>}
      </p>
      <ConversationReferenceCopy records={records} selected={selected}
        showChecks={showChecks} blocked={blocked} />
    </div>
  </details>;
}
