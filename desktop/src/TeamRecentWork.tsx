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

export default function TeamRecentWork({ directory, runs, selected, verifiedRun, current, onOpen }: {
  directory: string;
  runs: readonly Run[];
  selected: string;
  verifiedRun: string | null;
  current: boolean;
  onOpen: (id: string) => void;
}) {
  const key = keyFor(directory);
  const [ids, setIds] = useState<string[] | null>(() => directory ? readRecent(key) : null);
  const exact = uniqueById(runs);
  const confirmed = current && verifiedRun === selected && exact.has(selected) ? selected : null;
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
