import type {TeamContext} from './team-types';

export const cancellationLabel: Record<string, string> = {
  awaiting_original: '等待核对原执行，尚未发送取消',
  pending: '取消请求已记录，正在核对回应',
  unknown: '取消回应待核对，只查询原操作',
  confirmed: '取消操作已确认，仍以原执行终态为准',
  rejected: '取消被拒绝，请到原任务查看原因',
  unsupported: '当前入口无法自动取消，请到原任务停止',
};

function originalExecutionLabel(state: string) {
  switch (state) {
    case 'succeeded': return '原执行已完成';
    case 'failed': return '原执行失败';
    case 'cancelled': return '原执行已取消';
    case 'dispatching':
    case 'queued':
    case 'accepted':
    case 'running':
    case 'unknown': return '原执行终态待核对';
    case 'rejected': return '未派发，缺少原执行终态证据';
    default: return '缺少可识别的原执行状态';
  }
}

export default function TeamStopStatus({context, name, onFocusAttempt, stale = false}: {
  context: TeamContext;
  name: (agentId: string) => string;
  onFocusAttempt: (attemptId: string) => void;
  stale?: boolean;
}) {
  const stop = context.stop;
  if (!context.stopSupported) return <p className="team-meta">当前后台尚不支持停止整项工作，请停止旧后台后重开新版程序。</p>;
  if (!stop) return null;

  const sameRun = context.attempts.filter(attempt => attempt.runId === context.run.runId);
  const counts = new Map<string, number>();
  for (const {attemptId} of sameRun) {
    counts.set(attemptId, (counts.get(attemptId) ?? 0) + 1);
  }
  const rows = sameRun.flatMap(attempt => {
    const {attemptId, stop} = attempt;
    return stop && typeof attemptId === 'string' && attemptId.trim() && counts.get(attemptId) === 1
      ? [{attempt, stop}] : [];
  });

  return <section className="team-card" aria-label="工作停止进度" style={{minWidth: 0, overflowWrap: 'anywhere'}}>
    <h2>{context.run.state === 'stopping' ? '正在停止本项工作' : '本项工作已停止并归档'}</h2>
    {stale && <p role="status">上次核对的停止记录，当前未核实。刷新成功后可定位原执行。</p>}
    <p role="status">新调度已停止，成员访问已撤销。{stop.unresolved ? `还有 ${stop.unresolved} 项原生执行待核对终态。` : '停止汇总记录的待核对原生执行为 0 项。'}</p>
    <p className="team-meta">已有消息、文档、任务和结果保留。取消回执不代表原执行已经结束，归档也不代表业务验收通过。</p>
    {stop.externalCount > 0 && <p role="status">本项工作含 {stop.externalCount} 位外部 MCP 成员；Bridge 已撤销本工作访问，它们自身的运行需在原入口停止。</p>}
    {context.run.state === 'stopping' && <p className="team-meta">恢复原机器连接后点击“刷新工作”，继续查询原执行和原取消操作。</p>}
    <h3>当前已读取的停止记录</h3>
    {rows.length ? <ul>
      {rows.map(({attempt, stop}) => <li key={attempt.attemptId}>
        <button type="button" className="text-btn" disabled={stale} style={{maxInlineSize: '100%', textAlign: 'start', whiteSpace: 'normal', overflowWrap: 'anywhere'}}
          onClick={() => onFocusAttempt(attempt.attemptId)}>
          定位原执行 {name(attempt.agentId)} · {attempt.attemptId}
        </button>
        <span> · {attempt.continuationError ? '原会话身份未核对' : originalExecutionLabel(attempt.state)} · {Object.hasOwn(cancellationLabel, stop.state)
          ? cancellationLabel[stop.state] : '停止操作待核对'}</span>
      </li>)}
    </ul> : <p className="team-meta">当前没有可定位的停止记录。</p>}
  </section>;
}
