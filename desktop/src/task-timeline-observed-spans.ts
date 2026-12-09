import { formatUtcTimestamp } from "./UtcTimestamp";
import type { Event } from "./types";

type Stage = "accepted" | "started" | "terminal";
type Span = { name: string; millis: number };
const terminal = new Set(["completed", "failed", "cancelled"]);

export function observedTimelineSpans(events: readonly Event[]): Span[] {
  const stages: Record<Stage, Event[]> = { accepted: [], started: [], terminal: [] };
  const counts = new Map<number, number>();
  for (const row of events) {
    counts.set(row.seq, (counts.get(row.seq) ?? 0) + 1);
    const kind = row.event.kind;
    if (kind === "accepted" || kind === "started") stages[kind].push(row);
    else if (terminal.has(kind)) stages.terminal.push(row);
  }
  function evidence(stage: Stage) {
    if (stages[stage].length !== 1) return null;
    const row = stages[stage][0]!;
    if (!Number.isSafeInteger(row.seq) || row.seq < 0 || counts.get(row.seq) !== 1) return null;
    const iso = formatUtcTimestamp(row.timestamp);
    return iso ? { seq: row.seq, ms: Date.parse(iso) } : null;
  }
  const accept = evidence("accepted"), begin = evidence("started"), end = evidence("terminal");
  function interval(name: string, start: typeof accept, stop: typeof accept): Span[] {
    if (!start || !stop || stop.seq <= start.seq || stop.ms < start.ms) return [];
    return [{ name, millis: stop.ms - start.ms }];
  }
  return [
    ...interval("接收到开始", accept, begin),
    ...interval("开始到终态", begin, end),
    ...(!stages.started.length ? interval("接收到终态", accept, end) : []),
  ];
}

export function formatObservedSpan(millis: number) {
  if (millis < 1000) return millis + " 毫秒";
  if (millis < 60_000) return (millis / 1000).toFixed(3).replace(/\.?0+$/, "") + " 秒";
  const seconds = Math.floor(millis / 1000);
  if (seconds < 3600) return Math.floor(seconds / 60) + " 分 " + seconds % 60 + " 秒";
  return Math.floor(seconds / 3600) + " 小时 " + Math.floor(seconds / 60) % 60 + " 分";
}
