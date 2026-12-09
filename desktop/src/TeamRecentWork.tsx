import { useEffect, useState } from 'react';
import type { TeamRun } from './team-types';

type Run = Pick<TeamRun, 'runId' | 'name'>;
const limit = 5;
const idOk = (id: unknown): id is string =>
  typeof id === 'string' && id.length > 0 && id.length <= 256 && id.trim() === id;

function keyFor(directory: string) {
  return 'agentbridge.team.recent-work.v1:' + JSON.stringify(directory);
}

function readRecent(key: string): string[] | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return [];
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows) || rows.length > limit || !rows.every(idOk)
      || new Set(rows).size !== rows.length) return null;
    return rows;
  } catch {
    return null;
  }
}

function uniqueById(runs: readonly Run[]): Map<string, Run> {
  const seen = new Map<string, Run>();
  const ambiguous = new Set<string>();
  for (const item of runs) {
    if (!idOk(item.runId)) continue;
    if (seen.has(item.runId)) ambiguous.add(item.runId);
    seen.set(item.runId, item);
  }
  for (const id of ambiguous) seen.delete(id);
  return seen;
}

type Props = {
  directory: string;
  runs: readonly Run[];
  selected: string;
  verifiedRun: string | null;
  current: boolean;
  onOpen: (id: string) => void;
};

type RunValidity = {
  exact: ReadonlyMap<string, Run>;
  confirmed: string | null;
};

function TeamFollowUp({ current, exact, confirmed, onOpen }: RunValidity & {
  current: boolean;
  onOpen: Props["onOpen"];
}) {
  const [markedId, setMarkedId] = useState<string | null>(null);
  const markedRun = markedId === null ? undefined : exact.get(markedId);

  // A current list can invalidate a reminder. An unavailable list cannot.
  if (current && markedId !== null && !markedRun) {
    setMarkedId(null);
  }

  if (!current || (!markedRun && confirmed === null)) return null;

  return (
    <section className="team-card" aria-label="待回访的工作">
      <header>
        <h3>待回访的工作</h3>
        <small>仅在本次打开期间保留</small>
      </header>
      <p className="team-meta" role="status">
        {markedRun ? `${markedRun.name} · ${markedRun.runId}` : '尚未标记'}
      </p>
      {markedRun && markedRun.runId !== confirmed && (
        <button type="button" className="btn small" onClick={() => onOpen(markedRun.runId)}>
          打开待回访工作
        </button>
      )}
      {confirmed !== null && (
        <button
          type="button"
          className="btn small"
          aria-pressed={markedId === confirmed}
          onClick={() => {
            setMarkedId(previous => previous === confirmed ? null : confirmed);
          }}
        >
          标记当前工作为待回访
        </button>
      )}
    </section>
  );
}

export default function TeamRecentWork(props: Props) {
  const { directory, runs, selected, verifiedRun, current } = props;
  const exact = uniqueById(runs);
  const confirmed = current && verifiedRun === selected && exact.has(selected)
    ? selected
    : null;

  return (
    <>
      <RecentWork {...props} exact={exact} confirmed={confirmed} />
      <TeamFollowUp
        key={directory}
        current={current && directory !== ''}
        exact={exact}
        confirmed={confirmed}
        onOpen={props.onOpen}
      />
    </>
  );
}

function RecentWork({
  directory, runs, selected, current, onOpen, exact, confirmed,
}: Props & RunValidity) {
  const key = keyFor(directory);
  const [ids, setIds] = useState<string[] | null>(() => directory ? readRecent(key) : null);
  useEffect(() => {
    if (!directory || !confirmed) return;
    const before = readRecent(key);
    if (!before) { setIds(null); return; }
    if (before[0] === confirmed) {
      setIds(previous => previous?.length === before.length && previous.every((id, index) => id === before[index]) ? previous : before);
      return;
    }
    const next = [confirmed, ...before.filter(id => id !== confirmed)].slice(0, limit);
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
      setIds(next);
    } catch {
      setIds(null);
    }
  }, [confirmed, directory, key]);

  if (!current || !ids?.length) return null;
  const matches = ids.flatMap(id => {
    const run = exact.get(id);
    return run ? [run] : [];
  });
  if (!matches.length) return null;
  const label = (run: Run) => runs.filter(item => item.name === run.name).length > 1 ? run.name + ' · ' + run.runId : run.name;
  return <section className="team-card team-recent-work" aria-label="最近打开的工作">
    <header><h3>最近打开的工作</h3><small>只在本机保留</small></header>
    <ul>
      {matches.map(run => <li key={run.runId}>
        <button type="button" className="btn small" aria-current={selected === run.runId ? 'true' : undefined}
          onClick={() => { if (current && exact.has(run.runId)) onOpen(run.runId); }}>{label(run)}</button>
      </li>)}
    </ul>
  </section>;
}
