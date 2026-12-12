import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { isTerminal, isVerificationTask, labels } from "./api";
import { auditBookmarkFor, resolveAuditBookmark, type AuditBookmark } from "./AuditBookmarks";
import type { indexDelegationEvidence } from "./delegation-evidence";
import type { AgentNode, Machine, Snapshot, Task } from "./types";

type Evidence = ReturnType<typeof indexDelegationEvidence>;
type Filter = "all" | "active" | "terminal";
type MachineBoundary = "same" | "distinct";
type RouteFocus = { directory: Snapshot["directory"]; route: string };
type Run = { key: AuditBookmark; delegationId: string; task: Task; accepted: boolean; from: AgentNode; to: AgentNode; fromMachine: Machine; toMachine: Machine; boundary: MachineBoundary };
function unique<T>(rows: readonly T[], key: (row: T) => string) {
  const result = new Map<string, T | null>();
  for (const row of rows) {
    const id = key(row);
    if (id) result.set(id, result.has(id) ? null : row);
  }
  return result;
}

function groupCalls(data: Snapshot, evidence: Evidence) {
  const nodes = unique(data.nodes ?? [], n => n.nodeId);
  const machines = unique(data.machines ?? [], m => m.machineId);
  const records = data.delegations ?? [];
  const receipts = unique(records, r => r.delegationId);
  const allowed = new Set<string>();
  const routes = data.relations ?? (data.collaboration ? [{ ...data.collaboration, enabled: true }] : []);
  for (const route of routes) if (route.enabled && route.leaderId)
    for (const target of route.memberIds) allowed.add(JSON.stringify([route.leaderId, target]));
  const matched = new Map<string, Run | null>();
  let eligibleReceipts = 0;
  for (const receipt of records) {
    // Aggregate only receipts whose public endpoint pair is still authorized.
    if ("callerPrincipalId" in receipt && receipt.callerPrincipalId) continue;
    const from = nodes.get(receipt.leaderId), to = nodes.get(receipt.memberId);
    if (!from || !to || from === to || from.removed || to.removed || from.supersededBy || to.supersededBy) continue;
    const fromMachine = machines.get(from.machineId), toMachine = machines.get(to.machineId);
    if (!fromMachine || !toMachine || fromMachine.removed || toMachine.removed ||
      !allowed.has(JSON.stringify([from.nodeId, to.nodeId]))) continue;
    eligibleReceipts++;
    if (!receipt.delegationId || !receipts.get(receipt.delegationId) || !receipt.requestId) continue;
    const original = evidence.original(receipt);
    if (original?.state !== "matched" || evidence.source(original.task) !== receipt) continue;
    const task = original.task;
    const key = auditBookmarkFor(data.directory, task);
    if (!key || isVerificationTask(task) || task.requestId !== receipt.requestId ||
      task.nodeId !== to.nodeId || task.machineId !== to.machineId ||
      resolveAuditBookmark(key, data.directory, data.tasks) !== task) continue;
    const id = JSON.stringify(key);
    const boundary = fromMachine.machineId === toMachine.machineId ? "same" : "distinct";
    matched.set(id, matched.has(id) ? null : { key, delegationId: receipt.delegationId, task, accepted: receipt.state === "accepted", from, to, fromMachine, toMachine, boundary });
  }
  const calls = [...matched.values()].flatMap(row => row ? [row] : [])
    .sort((a,b) => (b.task.updatedAt || "").localeCompare(a.task.updatedAt || "") || a.task.taskId.localeCompare(b.task.taskId));
  const sameMachineCount = calls.filter(run => run.boundary === "same").length;
  return {calls, excluded: eligibleReceipts - calls.length, sameMachineCount};
}

export default function DelegationActivityBoard({ data, evidence, current, onOpen }: {
  data: Snapshot; evidence: Evidence; current: boolean; onOpen: (value: AuditBookmark) => void;
}) {
  const id = useId();
  const routeId = `${id}-route`;
  const boundaryId = `${id}-machine-boundary`;
  const requestIdInput = `${id}-request-id`;
  const [filter, setFilter] = useState<Filter>("all");
  const [boundaryFilter, setBoundaryFilter] = useState<"all" | MachineBoundary>("all");
  const [requestIdQuery, setRequestIdQuery] = useState("");
  const [opened, setOpened] = useState(false);
  const [focus, setFocus] = useState<RouteFocus | null>(null);
  const grouped = useMemo(
    () => opened ? groupCalls(data, evidence) : null,
    [opened, data, evidence],
  );

  const lanes = new Map<string, { label: string; live: boolean; rows: Run[] }>();
  for (const run of grouped?.calls ?? []) {
    const { from, to, fromMachine, toMachine } = run;
    const route = JSON.stringify([from.machineId, from.nodeId, to.machineId, to.nodeId]);
    const lane = lanes.get(route);
    if (lane) {
      lane.rows.push(run);
      continue;
    }
    lanes.set(route, {
      label: `${fromMachine.name} / ${from.name} → ${toMachine.name} / ${to.name}`,
      live: from.connected && from.online && to.connected && to.online &&
        fromMachine.online && toMachine.online,
      rows: [run],
    });
  }

  const options = [...lanes.keys()].sort().map((route, index) => ({
    route,
    value: String(index + 1),
  }));
  const values = new Map(options.map(option => [option.route, option.value] as const));

  const focusedRoute = focus && current && focus.directory === data.directory &&
    lanes.get(focus.route)?.live ? focus.route : null;
  useEffect(() => { if (focus && focusedRoute === null) setFocus(null); }, [focus, focusedRoute]);

  const visibleLanes = [...lanes].flatMap(([route, lane]) => {
    if (focusedRoute !== null && route !== focusedRoute) return [];
    const rows = lane.rows.filter(run =>
      (filter === "all" || isTerminal(run.task) === (filter === "terminal")) &&
      (!current || boundaryFilter === "all" || run.boundary === boundaryFilter) &&
      (requestIdQuery === "" || run.task.requestId === requestIdQuery));
    return rows.length ? [{ route, lane, rows }] : [];
  });

  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const requestField = useRef<HTMLInputElement>(null);
  const focusedAtDetach = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    const button = focusedAtDetach.current;
    focusedAtDetach.current = null;
    // Inline refs also detach on ordinary updates. Keep a surviving control's focus.
    if (!button || (button.isConnected && !button.disabled)) return;
    const input = requestField.current;
    if (!input?.closest("details")?.open) return;
    const { activeElement, body } = input.ownerDocument;
    if (activeElement === body || activeElement === button) input.focus();
  });
  function navigate(event: KeyboardEvent<HTMLButtonElement>) {
    const { key, currentTarget } = event;
    if (!current || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      !["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
    const enabled = visibleLanes.flatMap(({ rows }) => rows)
      .map(run => buttons.current.get(JSON.stringify(run.key)))
      .filter((button): button is HTMLButtonElement => !!button && !button.disabled);
    const index = enabled.indexOf(currentTarget);
    if (index < 0) return;
    event.preventDefault();
    const last = enabled.length - 1;
    const next = key === "Home" ? 0 : key === "End" ? last
      : key === "ArrowDown" ? Math.min(index + 1, last) : Math.max(index - 1, 0);
    enabled[next]?.focus();
  }

  return <details className="delegation-activity-board" onToggle={event=>setOpened(event.currentTarget.open)}>
    <summary>委派活动看板</summary>
    <section aria-label="委派活动看板">
      <p>只显示已保存授权下可唯一核对的原执行，不含未确认或已移除的授权。</p>
      {grouped && <section aria-label="看板证据覆盖">
        {current ? <>
          <p>已核对 {lanes.size} 个方向、{grouped.calls.length} 条原执行（不受筛选影响）。</p>
          <p>当前授权范围内，{grouped.excluded} 条记录未通过原执行核对。</p>
          {grouped.excluded > 0 && <p>可能缺少唯一的原任务或匹配证据；未核对不代表没有执行。</p>}
        </> : <p role="status">当前快照未验证，证据数量未知。保留记录仅供查看。</p>}
      </section>}
      <label htmlFor={id}>执行阶段</label>
      <select id={id} value={filter} onChange={e=>setFilter(e.currentTarget.value as Filter)}>
        <option value="all">全部可核对</option><option value="active">未终态</option><option value="terminal">已终态</option>
      </select>
      {current && grouped && (
        <>
          <label htmlFor={boundaryId}>机器边界</label>
          <select id={boundaryId} value={boundaryFilter} aria-describedby={`${boundaryId}-scope`}
            onChange={event => setBoundaryFilter(event.currentTarget.value as "all" | MachineBoundary)}>
            <option value="all">全部机器边界</option>
            <option value="same">同一登记机器 ID</option>
            <option value="distinct">不同登记机器 ID</option>
          </select>
          <p id={`${boundaryId}-scope`}>同一登记机器 ID {grouped.sameMachineCount} 条，不同登记机器 ID {grouped.calls.length - grouped.sameMachineCount} 条（不受筛选影响）。仅凭不同的登记机器 ID 无法确认端点位于独立物理主机。</p>
        </>
      )}
      {current && (options.length > 1 || focusedRoute !== null) && (
        <>
          <label htmlFor={routeId}>委派方向</label>
          <select
            id={routeId}
            value={focusedRoute === null ? "" : values.get(focusedRoute) ?? ""}
            onChange={event => {
              const value = event.currentTarget.value;
              const option = options.find(entry => entry.value === value);
              setFocus(option && lanes.get(option.route)?.live
                ? { directory: data.directory, route: option.route }
                : null);
            }}
          >
            <option value="">全部方向</option>
            {options.map(({ route, value }) => {
              const lane = lanes.get(route);
              if (!lane) return null;
              return (
                <option key={route} value={value} disabled={!lane.live}>
                  {value}. {lane.label}
                </option>
              );
            })}
          </select>
        </>
      )}
      <label htmlFor={requestIdInput}>原请求 ID</label>
      <input
        ref={requestField}
        id={requestIdInput}
        type="search"
        value={requestIdQuery}
        aria-describedby={`${requestIdInput}-scope`}
        onChange={event => setRequestIdQuery(event.currentTarget.value)}
      />
      <p id={`${requestIdInput}-scope`}>仅在看板记录中精确匹配，沿用当前看板筛选。</p>
      {visibleLanes.map(({ route, lane, rows }) => {
        const { label, live } = lane;
        return <article className="delegation-activity-lane" key={route}>
          <h3>{options.length > 1 ? `${values.get(route)}. ${label}` : label}</h3>
          <ul>{rows.map(run=>{
            const status = run.task.status;
            const waiting = run.task.waiting;
            const liveEvidence = current && live && run.accepted && !run.task.historical;
            const pending = liveEvidence && (status === "running" || status === "accepted") &&
              Array.isArray(waiting?.requestIds) && waiting.requestIds.some(id => typeof id === "string" && id.trim())
              ? waiting.kind : undefined;
            const waitingLabel = pending === "permission" ? "原执行等待许可" : pending === "input" ? "原执行等待输入" : undefined;
            const active = liveEvidence && status === "running" && pending === undefined;
            const terminal = isTerminal(run.task);
            const knownStatus = Object.hasOwn(labels, status);
            let stage = !current || (!live && !terminal) ? "实时状态未确认"
              : knownStatus ? labels[status] : "状态未确认";
            if (current && run.accepted && !run.task.historical) {
              if (waitingLabel) stage = waitingLabel;
              else if (active) stage = "实时执行";
              else if (!terminal && (status === "unknown" || !knownStatus || (!live && status === "running"))) stage = "终态未确认";
            }
            const bookmark = JSON.stringify(run.key);
            return <li key={bookmark} data-observed-running={active?"true":undefined}>
              <span>{run.task.taskId} · {stage}</span>
              <button key={run.delegationId} type="button" className="btn small" aria-label={"打开委派原执行："+run.task.taskId} disabled={!current}
                ref={current ? button => {
                  if (button) buttons.current.set(bookmark, button);
                  else {
                    const previous = buttons.current.get(bookmark);
                    if (previous && previous.ownerDocument.activeElement === previous) focusedAtDetach.current = previous;
                    buttons.current.delete(bookmark);
                  }
                } : null}
                onKeyDown={navigate}
                onClick={()=>{ if(current) onOpen(run.key); }}>打开原执行</button>
            </li>;
          })}</ul>
        </article>;
      })}
      {!visibleLanes.length && <p>{requestIdQuery === ""
        ? "当前没有可在此范围内显示的执行。"
        : "当前范围内没有匹配的原请求 ID。"}</p>}
    </section>
  </details>;
}
