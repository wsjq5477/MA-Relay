import { formatUtcTimestamp } from "./UtcTimestamp";
import type { Task } from "./types";

const identifierColumns = ["task_id", "request_id", "execution_id", "conversation_id"];
const statusColumns = ["status", "updated_at_utc"];
const statuses = new Set(["queued", "accepted", "running", "succeeded", "failed", "cancelled", "unknown"]);
const rowMax = 50_000;
const totalMax = 16 * 1024 * 1024;
type ExportFields = Pick<Task, "taskId" | "requestId" | "executionId" | "conversationId" | "status" | "updatedAt">;

function id(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.length > 400 || /[\u0000-\u001f\u007f]/.test(value)) return "";
  // Keep IDs literal in spreadsheets. Other values can be recovered by decoding the
  // JSON string after the fixed prefix. No name, source path or description is read.
  return /^[A-Za-z_][A-Za-z0-9_-]*$/.test(value) ? value : "id:" + JSON.stringify(value);
}

function cell(value: string) {
  return "\"" + value.replaceAll("\"", "\"\"") + "\"";
}

export function downloadExecutionAuditCsv(tasks: readonly ExportFields[], format: "full" | "status-only" = "full") {
  if (!tasks.length || tasks.length > rowMax) return false;
  const statusOnly = format === "status-only";
  try {
    const header = (statusOnly ? statusColumns : [...identifierColumns, ...statusColumns]).join(",") + "\r\n";
    const parts = [header];
    const encoder = new TextEncoder();
    let size = header.length;
    for (const task of tasks) {
      const fields = [statuses.has(task.status) ? task.status : "", formatUtcTimestamp(task.updatedAt) ?? ""];
      if (!statusOnly) {
        fields.unshift(id(task.taskId), id(task.requestId), id(task.executionId), id(task.conversationId));
      }
      const line = fields.map(cell).join(",") + "\r\n";
      size += encoder.encode(line).byteLength;
      if (size > totalMax) return false;
      parts.push(line);
    }
    const url = URL.createObjectURL(new Blob(parts, { type: "text/csv;charset=utf-8" }));
    try {
      const anchor = document.createElement("a");
      anchor.hidden = true;
      anchor.href = url;
      anchor.download = statusOnly ? "ma-relay-execution-audit-status-only.csv" : "ma-relay-execution-audit.csv";
      document.body.appendChild(anchor);
      try { anchor.click(); } finally { anchor.remove(); }
      return true;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
  } catch { return false; }
}
