import { labels } from "./api";
import { formatUtcTimestamp } from "./UtcTimestamp";
import type { DetailRead, Task } from "./types";

const receiptRequestIdPattern =
  /^(?:(?:team-)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|(?:req|request)[_-]\d{1,20})$/i;

export function formatExecutionAuditReceipt(
  task: Pick<Task, "machineId" | "taskId" | "requestId" | "status" | "createdAt">,
  readState: DetailRead | null | undefined,
  workbenchSync: "interrupted" | "restoring" | undefined,
): string {
  const requestId = task.requestId;
  const safeRequestId =
    typeof requestId === "string" &&
    requestId === requestId.trim() &&
    receiptRequestIdPattern.test(requestId)
      ? requestId
      : typeof requestId === "string" && requestId ? "格式不适合分享（已省略）" : "未记录";
  const status =
    typeof task.status === "string" &&
    Object.prototype.hasOwnProperty.call(labels, task.status)
      ? labels[task.status]
      : "未记录";
  const currentRead =
    task.machineId &&
    readState &&
    readState.machineId === task.machineId &&
    readState.id === task.taskId
      ? readState
      : null;

  let freshness = "未确认";
  if (!task.machineId || workbenchSync || (currentRead && currentRead.status !== "ready")) {
    freshness = "保留记录";
  } else if (currentRead?.status === "ready") {
    freshness = "已从来源读取";
  }

  return [
    `原请求 ID：${safeRequestId}`,
    `任务状态：${status}`,
    `任务创建时间（UTC）：${formatUtcTimestamp(task.createdAt) ?? "未记录"}`,
    `详情新鲜度：${freshness}`,
    `来源机器：${task.machineId ? "已记录（标识已省略）" : "来源机器未记录"}`,
  ].join("\n");
}
