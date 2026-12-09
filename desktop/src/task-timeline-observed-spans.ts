import { formatUtcTimestamp } from "./UtcTimestamp";
import type { Event } from "./types";

type Stage = "accepted" | "started" | "terminal";
type Span = { name: string; millis: number };
const terminal = new Set(["completed", "failed", "cancelled"]);

type EndpointState = "present" | "missing" | "multiple" | "shared-seq" | "invalid";

type Evidence =
  | { kind: "present"; seq: number; ms: number }
  | { kind: Exclude<EndpointState, "present"> };

type IntervalCoverage =
  | (Span & { kind: "observed"; priorSeq: number; laterSeq: number })
  | { name: string; kind: "endpoints"; prior: EndpointState; later: EndpointState }
  | { name: string; kind: "order" };

export function timelineIntervalCoverage(events: readonly Event[]): IntervalCoverage[] {
  const stages: Record<Stage, Event[]> = { accepted: [], started: [], terminal: [] };
  const counts = new Map<number, number>();
  for (const row of events) {
    counts.set(row.seq, (counts.get(row.seq) ?? 0) + 1);
    const kind = row.event.kind;
    if (kind === "accepted" || kind === "started") stages[kind].push(row);
    else if (terminal.has(kind)) stages.terminal.push(row);
  }

  function evidence(stage: Stage): Evidence {
    const rows = stages[stage];
    if (rows.length === 0) return { kind: "missing" };
    if (rows.length > 1) return { kind: "multiple" };
    const row = rows[0]!;
    if (!Number.isSafeInteger(row.seq) || row.seq < 0) return { kind: "invalid" };
    if (counts.get(row.seq) !== 1) return { kind: "shared-seq" };
    const iso = formatUtcTimestamp(row.timestamp);
    const ms = iso ? Date.parse(iso) : NaN;
    return Number.isFinite(ms) ? { kind: "present", seq: row.seq, ms } : { kind: "invalid" };
  }

  function interval(name: string, prior: Evidence, later: Evidence): IntervalCoverage {
    if (prior.kind !== "present" || later.kind !== "present") {
      return { name, kind: "endpoints", prior: prior.kind, later: later.kind };
    }
    if (later.seq <= prior.seq || later.ms < prior.ms) return { name, kind: "order" };
    return { name, kind: "observed", millis: later.ms - prior.ms, priorSeq: prior.seq, laterSeq: later.seq };
  }

  const accept = evidence("accepted");
  const begin = evidence("started");
  const end = evidence("terminal");
  const toStart = interval("接收到开始", accept, begin);
  const toTerminal = interval("开始到终态", begin, end);
  const rows = [toStart, toTerminal];
  if (begin.kind === "missing" || (toStart.kind === "observed" && toTerminal.kind === "observed")) {
    rows.push(interval("接收到终态", accept, end));
  }
  return rows;
}

export function observedTimelineSpans(events: readonly Event[]): Span[] {
  return timelineIntervalCoverage(events).flatMap(row =>
    row.kind === "observed" ? [{ name: row.name, millis: row.millis }] : []
  );
}

export function formatObservedSpan(millis: number) {
  if (millis < 1000) return millis + " 毫秒";
  const secondsLabel = ((millis % 60_000) / 1000).toFixed(3).replace(/\.?0+$/, "") + " 秒";
  const minutes = Math.floor(millis / 60_000);
  if (minutes === 0) return secondsLabel;
  if (minutes < 60) return minutes + " 分 " + secondsLabel;
  return Math.floor(minutes / 60) + " 小时 " + minutes % 60 + " 分 " + secondsLabel;
}
