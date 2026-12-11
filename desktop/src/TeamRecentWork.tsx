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

function readFollowUp(key: string): string | null | undefined {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return undefined;
  }
}

function TeamFollowUp({ directory, current, exact, confirmed, onOpen }: RunValidity & {
  directory: string;
  current: boolean;
  onOpen: Props["onOpen"];
}) {
  const key = 'agentbridge.team.follow-up.v1:' + JSON.stringify(directory);
  const [saved, setSaved] = useState(() => directory ? readFollowUp(key) : null);
  const [storageError, setStorageError] = useState<"unavailable" | "changed" | null>(null);
  const [markedId, setMarkedId] = useState<string | null>(null);
  const markedRun = markedId === null ? undefined : exact.get(markedId);
  const savedRun = idOk(saved) ? exact.get(saved) : undefined;

  // A current list can invalidate a reminder. An unavailable list cannot.
  if (current && markedId !== null && !markedRun) {
    setMarkedId(null);
  }

  function savedIsUnchanged() {
    const latest = readFollowUp(key);
    if (latest !== undefined && latest === saved) return true;
    setSaved(latest);
    setStorageError(latest === undefined ? "unavailable" : "changed");
    return false;
  }

  function updateSaved(next: string | null) {
    if (!savedIsUnchanged()) return;
    try {
      if (next === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, next);
      setSaved(next);
      setStorageError(null);
    } catch {
      setStorageError("unavailable");
    }
  }

  if (!current || (!markedRun && confirmed === null && typeof saved !== 'string')) return null;

  return (
    <section className="team-card" aria-label="待回访的工作">
      <header>
        <h3>待回访的工作</h3>
        <small>临时标记仅在本次打开期间保留</small>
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
      {confirmed !== null && markedId === confirmed && saved === null && (
        <button type="button" className="btn small" onClick={() => updateSaved(confirmed)}>
          在此设备保留待回访工作
        </button>
      )}
      {typeof saved === 'string' && (
        <>
          <p className="team-meta">
            {savedRun ? `本机保留 · ${savedRun.name} · ${savedRun.runId}` : '本机保留的工作暂无法确认'}
          </p>
          {savedRun && savedRun.runId !== confirmed && savedRun.runId !== markedRun?.runId && (
            <button type="button" className="btn small" onClick={() => {
              if (savedIsUnchanged()) onOpen(savedRun.runId);
            }}>
              打开本机保留的待回访工作
            </button>
          )}
          <button type="button" className="btn small" onClick={() => updateSaved(null)}>
            移除本机保留
          </button>
        </>
      )}
      {storageError && <p className="team-meta" role="status">{storageError === "changed"
        ? "本机记录已更改，未执行本次操作。请重新核对。" : "无法更新本机保留，请重试。"}</p>}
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
        directory={directory}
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
  const [recent, setRecent] = useState(() => ({
    key, ids: directory ? readRecent(key) : null,
  }));
  useEffect(() => {
    if (!directory || !confirmed) return;
    const before = readRecent(key);
    if (!before) { setRecent({ key, ids: null }); return; }
    if (before[0] === confirmed) {
      setRecent(previous => previous.key === key && previous.ids?.length === before.length
        && previous.ids.every((id, index) => id === before[index]) ? previous : { key, ids: before });
      return;
    }
    const next = [confirmed, ...before.filter(id => id !== confirmed)].slice(0, limit);
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
      setRecent({ key, ids: next });
    } catch {
      setRecent({ key, ids: null });
    }
  }, [confirmed, directory, key]);

  const ids = recent.key === key ? recent.ids : null;
  if (!directory || !ids?.length) return null;
  const matches = current ? ids.flatMap(id => {
    const run = exact.get(id);
    return run ? [run] : [];
  }) : [];
  let status = '当前列表中没有可确认的最近工作。';
  if (!current) {
    status = '工作列表暂不可用。可刷新后重试。';
  } else if (exact.size > 0) {
    status += '可从「当前工作」选择。';
  }
  const label = (run: Run) => runs.filter(item => item.name === run.name).length > 1 ? run.name + ' · ' + run.runId : run.name;
  return <section className="team-card team-recent-work" aria-label="最近打开的工作">
    <header><h3>最近打开的工作</h3><small>只在本机保留</small></header>
    {matches.length ? <ul>
      {matches.map(run => <li key={run.runId}>
        <button type="button" className="btn small" aria-current={selected === run.runId ? 'true' : undefined}
          onClick={() => { if (current && exact.has(run.runId)) onOpen(run.runId); }}>{label(run)}</button>
      </li>)}
    </ul> : null}
    {matches.length < ids.length && <p className="team-meta" role="status">
      {matches.length ? `另有 ${ids.length - matches.length} 项最近工作在当前列表中无法确认。` : status}
    </p>}
  </section>;
}
