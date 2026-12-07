import type { Delegation, Task } from "./types";

export function matchesDelegation(task: Task, delegation: Delegation) {
  return delegation.taskId === task.taskId
    && (!delegation.conversationId || delegation.conversationId === task.conversationId)
    && (!delegation.requestId || delegation.requestId === task.requestId)
    && (task.nodeId ? task.nodeId === delegation.memberId : !!delegation.requestId && delegation.requestId === task.requestId);
}
