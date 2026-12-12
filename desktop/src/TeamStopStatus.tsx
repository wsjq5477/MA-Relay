import {useMemo, useRef, useState} from 'react';
import type {TeamContext} from './team-types';

export const cancellationLabel: Record<string, string> = {
  awaiting_original: '等待核对原执行，尚未发送取消',
  pending: '取消请求已记录，正在核对回应',
  unknown: '取消回应待核对，只查询原操作',
  confirmed: '取消操作已确认，仍以原执行终态为准',
  rejected: '取消被拒绝，请到原任务查看原因',
  unsupported: '当前入口无法自动取消，请到原任务停止',
};

type OriginalExecution = 'succeeded' | 'failed' | 'cancelled' | 'unresolved';
type ReviewEvidence = {
  verified: Map<string, {execution: OriginalExecution; cancellation: string | null}>;
  unavailable: Set<string>;
};
type StopReview = {
  checkpoint: ReviewEvidence;
  latest: ReviewEvidence;
};

function originalExecutionEvidence(state: string): OriginalExecution | null {
  switch (state) {
    case 'succeeded':
    case 'failed':
    case 'cancelled': return state;
    case 'dispatching':
    case 'queued':
    case 'accepted':
    case 'running':
    case 'unknown': return 'unresolved';
    default: return null;
  }
}

function executionLabel(state: OriginalExecution) {
  switch (state) {
    case 'succeeded': return '原执行已完成';
    case 'failed': return '原执行失败';
    case 'cancelled': return '原执行已取消';
    case 'unresolved': return '原执行终态待核对';
  }
}

function originalExecutionLabel(state: string) {
  const evidence = originalExecutionEvidence(state);
  if (evidence) return executionLabel(evidence);
  return state === 'rejected' ? '未派发，缺少原执行终态证据' : '缺少可识别的原执行状态';
}

function cancellationStateLabel(state: string | null) {
  return state !== null && Object.hasOwn(cancellationLabel, state) ? cancellationLabel[state] : '停止操作待核对';
}

function reviewExecutionLabel(before: OriginalExecution | undefined, after: OriginalExecution | undefined) {
  if (!after) return '原执行证据不可用或不明确';
  const current = executionLabel(after);
  if (!before) return `新纳入核对 · ${current}`;
  if (after === 'unresolved') return before === 'unresolved' ? '原执行仍待核对终态' : current;
  if (before === after) return `终态未变 · ${current}`;
  return `核实终态变化 · ${executionLabel(before)} → ${current}`;
}

function StopReviewComparison({checkpoint, current}: {
  checkpoint: ReviewEvidence;
  current: ReviewEvidence;
}) {
  const ids = new Set([...checkpoint.verified.keys(), ...checkpoint.unavailable, ...current.verified.keys(), ...current.unavailable]);
  return <section aria-label="停止核对对照">
    <h3>停止核对对照</h3>
    {ids.size ? <ul>
      {[...ids].map(attemptId => {
        const before = checkpoint.verified.get(attemptId);
        const after = current.verified.get(attemptId);
        return <li key={attemptId}>
          <span>{attemptId}</span><span> · {reviewExecutionLabel(before?.execution, after?.execution)}</span>
          {before && after && before.cancellation !== after.cancellation && <span>
            {' · 取消记录变化 · '}{cancellationStateLabel(before.cancellation)} → {cancellationStateLabel(after.cancellation)}
          </span>}
        </li>;
      })}
    </ul> : <p className="team-meta">当前没有可核对的停止记录。</p>}
  </section>;
}

type TeamStopStatusProps = {
  context: TeamContext;
  name: (agentId: string) => string;
  onFocusAttempt: (attemptId: string) => void;
  stale?: boolean;
};

export default function TeamStopStatus(props: TeamStopStatusProps) {
  return <RunStopStatus key={props.context.run.runId} {...props}/>;
}

function RunStopStatus({context, name, onFocusAttempt, stale = false}: TeamStopStatusProps) {
  const stop = context.stop;
  const [review, setReview] = useState<StopReview | null>(null);
  const checkpointButton = useRef<HTMLButtonElement>(null);
  const data = useMemo(() => {
    if (!context.stopSupported || !stop) return null;
    const sameRun = context.attempts.filter(attempt => attempt.runId === context.run.runId);
    const counts = new Map<string, number>();
    for (const {attemptId} of sameRun) {
      counts.set(attemptId, (counts.get(attemptId) ?? 0) + 1);
    }
    const rows = [];
    const verified: ReviewEvidence['verified'] = new Map();
    const unavailable = new Set<string>();
    for (const attempt of sameRun) {
      const {attemptId, stop} = attempt;
      if (!stop || typeof attemptId !== 'string' || !attemptId.trim()) continue;
      if (counts.get(attemptId) !== 1) {
        unavailable.add(attemptId);
        continue;
      }
      rows.push({attempt, stop});
      const execution = originalExecutionEvidence(attempt.state);
      if (attempt.continuationError || !execution) {
        unavailable.add(attemptId);
        continue;
      }
      verified.set(attemptId, {
        execution,
        cancellation: Object.hasOwn(cancellationLabel, stop.state) ? stop.state : null,
      });
    }
    return {rows, evidence: {verified, unavailable}};
  }, [context.attempts, context.run.runId, context.stopSupported, stop]);

  if (!context.stopSupported) return <p className="team-meta">当前后台尚不支持停止整项工作，请停止旧后台后重开新版程序。</p>;
  if (!data || !stop) return null;
  const {rows, evidence} = data;
  if (review && !stale && review.latest !== evidence) {
    setReview({...review, latest: evidence});
  }

  return <section className="team-card" aria-label="工作停止进度" style={{minWidth: 0, overflowWrap: 'anywhere'}}>
    <h2>{context.run.state === 'stopping' ? '正在停止本项工作' : '本项工作已停止并归档'}</h2>
    {stale && <p role="status">上次核对的停止记录，当前未核实。刷新成功后可定位原执行。</p>}
    <p role="status">新调度已停止，成员访问已撤销。{stop.unresolved ? `还有 ${stop.unresolved} 项原生执行待核对终态。` : '停止汇总记录的待核对原生执行为 0 项。'}</p>
    <p className="team-meta">已有消息、文档、任务和结果保留。取消回执不代表原执行已经结束，归档也不代表业务验收通过。</p>
    {stop.externalCount > 0 && <p role="status">本项工作含 {stop.externalCount} 位外部 MCP 成员；Bridge 已撤销本工作访问，它们自身的运行需在原入口停止。</p>}
    {context.run.state === 'stopping' && <p className="team-meta">恢复原机器连接后点击“刷新工作”，继续查询原执行和原取消操作。</p>}
    <button ref={checkpointButton} type="button" className="text-btn" disabled={stale}
      onClick={() => setReview({checkpoint: evidence, latest: evidence})}>
      {review ? '更新停止核对检查点' : '记录停止核对检查点'}
    </button>
    {review && <>
      <button type="button" className="text-btn" onClick={() => {
        setReview(null);
        checkpointButton.current?.focus();
      }}>清除停止核对检查点</button>
      <StopReviewComparison checkpoint={review.checkpoint} current={stale ? review.latest : evidence}/>
    </>}
    <h3>当前已读取的停止记录</h3>
    {rows.length ? <ul aria-label="当前已读取的停止记录">
      {rows.map(({attempt, stop}) => <li key={attempt.attemptId}>
        <button type="button" className="text-btn" disabled={stale} style={{maxInlineSize: '100%', textAlign: 'start', whiteSpace: 'normal', overflowWrap: 'anywhere'}}
          onClick={() => onFocusAttempt(attempt.attemptId)}>
          定位原执行 {name(attempt.agentId)} · {attempt.attemptId}
        </button>
        <span> · {attempt.continuationError ? '原会话身份未核对' : originalExecutionLabel(attempt.state)} · {cancellationStateLabel(stop.state)}</span>
      </li>)}
    </ul> : <p className="team-meta">当前没有可定位的停止记录。</p>}
  </section>;
}
