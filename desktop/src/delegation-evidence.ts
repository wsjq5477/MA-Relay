import type { Delegation, Task } from "./types";

export function matchesDelegation(task: Task, delegation: Delegation) {
  return delegation.taskId === task.taskId
    && (!delegation.conversationId || delegation.conversationId === task.conversationId)
    && (!delegation.requestId || delegation.requestId === task.requestId)
    && (task.nodeId ? task.nodeId === delegation.memberId : !!delegation.requestId && delegation.requestId === task.requestId);
}

export type DelegationOriginal = { state: "matched"; task: Task } | { state: "ambiguous" }
  | { state: "missing"; reason: "no-task-reference" | "no-same-task" | "different-identity" };
const taskIdentity = (task: Task) => JSON.stringify([task.machineId ?? "", task.taskId, task.requestId ?? ""]);

// Match against the full snapshot before status, verification, or machine filters.
export function indexDelegationEvidence(tasks: Task[], delegations: Delegation[]) {
  const byTaskId = new Map<string, Task[]>();
  if (delegations.length) for (const task of tasks) {
    const bucket = byTaskId.get(task.taskId);
    if (bucket) bucket.push(task);
    else byTaskId.set(task.taskId, [task]);
  }
  const receipts = new Map<Delegation, DelegationOriginal>();
  const taskSources = new Map<string, Delegation | null>();
  const matchedTasks = new Set<Task>();
  for (const delegation of delegations) {
    let match: Task | undefined;
    let ambiguous = false;
    for (const task of (delegation.taskId ? byTaskId.get(delegation.taskId) : undefined) ?? []) {
      if (!matchesDelegation(task, delegation)) continue;
      if (match) { ambiguous = true; break; }
      match = task;
    }
    if (ambiguous || !match) {
      receipts.set(delegation, ambiguous ? { state: "ambiguous" } : {
        state: "missing", reason: !delegation.taskId ? "no-task-reference" : byTaskId.has(delegation.taskId) ? "different-identity" : "no-same-task",
      });
      continue;
    }
    receipts.set(delegation, { state: "matched", task: match });
    matchedTasks.add(match);
    const key = taskIdentity(match);
    taskSources.set(key, taskSources.has(key) ? null : delegation);
  }
  return {
    original: (delegation: Delegation) => receipts.get(delegation),
    hasOriginal: (task: Task) => matchedTasks.has(task),
    source: (task: Task) => {
      const receipt = taskSources.get(taskIdentity(task));
      return receipt && matchesDelegation(task, receipt) ? receipt : undefined;
    },
  };
}
