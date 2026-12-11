import { useMemo, useRef, useState } from 'react';
import type { TeamRun } from './team-types';
import './team-run-picker.css';

type RunOption = Pick<TeamRun, 'runId' | 'name' | 'state' | 'paused'>;
const statusLabels = {
  active: '进行中',
  paused: '已暂停',
  stopped: '已停止',
  accepted: '已验收',
  archived: '已归档',
};
type RunStatus = keyof typeof statusLabels;
type StatusFilter = RunStatus | 'all';

function runStatus(state: string, paused: RunOption['paused']): RunStatus | 'unknown' {
  switch (state) {
    case 'active': return paused ? 'paused' : 'active';
    case 'stopping':
    case 'stopped': return 'stopped';
    case 'completed': return 'accepted';
    case 'closed': return 'archived';
    default: return 'unknown';
  }
}

function runLabel(run: RunOption) {
  const status = runStatus(run.state, run.paused);
  const label = run.state === 'stopping' ? '停止中'
    : status === 'unknown' ? '状态待核对' : statusLabels[status];
  return `${run.name} · ${label}`;
}

export default function TeamRunPicker({ runs, runId, onSelectRun, onRefresh, refreshingDisabled, exactSourceCurrent }: {
  runs: readonly RunOption[];
  runId: string;
  onSelectRun: (runId: string) => void;
  onRefresh: () => void;
  refreshingDisabled: boolean;
  exactSourceCurrent: boolean;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const workSelect = useRef<HTMLSelectElement>(null);
  const exactId = query.trim();
  const search = exactId.toLowerCase();
  const { unique, counts } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const run of runs) counts.set(run.runId, (counts.get(run.runId) ?? 0) + 1);
    return { unique: runs.filter(run => run.runId && counts.get(run.runId) === 1), counts };
  }, [runs]);
  const exactCount = exactId ? counts.get(exactId) ?? 0 : 0;
  const exactRun = exactCount === 1 ? unique.find(run => run.runId === exactId) : undefined;
  const exactOutsideFilter = exactRun !== undefined && filter !== 'all' &&
    runStatus(exactRun.state, exactRun.paused) !== filter;
  const matches = useMemo(() => unique.filter(run =>
    (filter === 'all' || runStatus(run.state, run.paused) === filter) &&
    (run.runId === exactId || run.name.toLowerCase().includes(search))
  ), [unique, filter, exactId, search]);
  const canOpenExact = exactSourceCurrent && !refreshingDisabled && exactId !== runId &&
    matches.some(run => run.runId === exactId);
  const pinned = runId !== '' && !matches.some(run => run.runId === runId);
  const pinnedRun = pinned ? unique.find(run => run.runId === runId) : undefined;
  const labels = new Map<string, number>();
  for (const run of unique) labels.set(runLabel(run), (labels.get(runLabel(run)) ?? 0) + 1);
  const display = (run: RunOption) => (labels.get(runLabel(run)) ?? 0) > 1 ? runLabel(run) + " · " + run.runId : runLabel(run);

  return <section className="team-card team-work-chooser" aria-label="选择小队工作">
    <div className="team-work-chooser-fields">
      <label>搜索工作名称或完整 ID
        <input type="search" value={query} onChange={e => setQuery(e.target.value)}/>
      </label>
      <label>工作状态
        <select value={filter} onChange={e => setFilter(e.target.value as StatusFilter)}>
          <option value="all">全部状态</option>
          {Object.entries(statusLabels).map(([value, label]) =>
            <option key={value} value={value}>{value === 'stopped' ? '停止中或已停止' : label}</option>
          )}
        </select>
      </label>
    </div>
    <label>当前工作
      <select ref={workSelect} value={runId} onChange={e => onSelectRun(e.target.value)}>
        <option value="">选择工作，或在下方新建</option>
        {pinned && <option value={runId}>
          {pinnedRun ? `${display(pinnedRun)} · 筛选范围外` : '当前工作暂不在列表中'}
        </option>}
        {matches.map(run => <option key={run.runId} value={run.runId}>{display(run)}</option>)}
      </select>
    </label>
    <p className="team-meta team-work-chooser-summary" role="status">
      {exactCount > 1 ? '完整 ID 对应多项工作，无法唯一匹配。'
        : exactOutsideFilter ? '完整 ID 匹配的工作不在当前状态筛选范围内。'
        : matches.length ? `匹配 ${matches.length} / ${runs.length} 项工作。` : '没有符合条件的工作。'}
      {pinned && ' 当前工作已保留。'}
    </p>
    <div className="team-work-chooser-actions">
      {canOpenExact && <button type="button" className="btn" onClick={() => {
        onSelectRun(exactId);
        workSelect.current?.focus();
      }}>
        打开精确匹配的工作
      </button>}
      {exactOutsideFilter && <button type="button" className="btn" onClick={() => {
        setFilter('all');
        workSelect.current?.focus();
      }}>
        清除状态筛选
      </button>}
      <button type="button" className="btn" disabled={!query && filter === 'all'} onClick={() => {
        setQuery('');
        setFilter('all');
      }}>清除筛选</button>
      <button type="button" className="btn" disabled={refreshingDisabled} onClick={onRefresh}>刷新工作</button>
    </div>
  </section>;
}
