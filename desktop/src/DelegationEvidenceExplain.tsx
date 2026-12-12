import type { Delegation } from "./types";
import type { DelegationOriginal } from "./delegation-evidence";

export default function DelegationEvidenceExplain({ receipt, original, stale }: {
  receipt: Delegation;
  original?: DelegationOriginal;
  stale?: boolean;
}) {
  if (!stale && original?.state === "matched") return null;
  let reason: string;
  let next: string;
  if (stale) {
    reason = "当前没有新快照。显示的是上次读到的委派记录，不能用来确认当前执行状态。";
    next = "恢复连接后重新读取原记录，不要替换原请求。";
  } else if (original?.state === "ambiguous") {
    reason = "有多条记录符合当前委派证据，无法唯一确认哪一条是原执行。";
    next = "按原请求和来源机器核对，不会自动打开候选记录。";
  } else if (receipt.state === "pending") {
    reason = "已记录待委派状态，尚未看到可唯一对应的原执行。";
    next = "保留原请求，等待读取结果；不要仅因缺少详情就重新派发。";
  } else if (receipt.state === "rejected") {
    reason = "这条委派记录显示未接收，当前也没有可对应的原执行。";
    next = "先核对原请求的状态和来源，不会自动重试。";
  } else {
    reason = original?.state === "missing" && original.reason === "different-identity"
      ? "同一任务号有记录，但现有请求、会话或执行目标不能与这条委派对应。"
      : original?.state === "missing" && original.reason === "no-task-reference"
      ? "当前委派没有记录任务号，无法定位原执行。"
      : "当前快照没有找到可对应的原执行。这不代表执行未发生。";
    next = "从原 Agent 会话或原请求继续核对，不要仅因未读到记录就重发。";
  }
  return <details className="delegation-evidence-explain">
    <summary>{stale ? "原执行读取状态" : "为什么找不到原执行"}</summary>
    {!stale && receipt.state === "accepted" && (
      <p>原委派回执显示已接收，仅凭回执无法确认执行结果。</p>
    )}
    <p>{reason}</p>
    {!stale && <p>只能核对当前快照中可见的记录，无法确认是否覆盖了所有来源。</p>}
    <p>{next}</p>
  </details>;
}
