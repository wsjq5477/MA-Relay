import type { AgentNode, Machine, Task } from "./types";
import type { TeamAttempt } from "./team-types";

export function findTeamOriginalTask(
  attempt: Pick<TeamAttempt, "taskId" | "requestId" | "nodeId" | "continuationError">,
  tasks: readonly Task[],
  nodes: readonly AgentNode[],
  machines: readonly Machine[],
): Task | undefined {
  if (attempt.continuationError || !attempt.taskId?.trim() || !attempt.requestId?.trim() || !attempt.nodeId?.trim()) return;
  const owners = nodes.filter(node => node.nodeId === attempt.nodeId);
  const owner = owners.length === 1 ? owners[0] : undefined;
  if (!owner?.machineId || owner.removed || owner.supersededBy) return;
  const sources = machines.filter(machine => machine.machineId === owner.machineId);
  if (sources.length !== 1 || sources[0]?.removed) return;
  const records = tasks.filter(task => task.taskId === attempt.taskId && task.requestId === attempt.requestId);
  const original = records.length === 1 ? records[0] : undefined;
  if (original && tasks.some(row => row !== original && row.taskId === original.taskId
    && (!row.machineId || row.machineId === owner.machineId))) return;
  return original?.nodeId === owner.nodeId && original.machineId === owner.machineId
    ? original
    : undefined;
}
