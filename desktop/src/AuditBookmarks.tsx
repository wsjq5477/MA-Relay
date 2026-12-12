import { useRef, useState } from "react";
import type { Task } from "./types";

export type AuditBookmark = readonly [directory: string, machineId: string, nodeId: string, taskId: string, requestId: string, executionId: string, conversationId: string];
const limit = 30;
const keyFor = (directory: string) => "agentbridge.audit-bookmarks.v1:" + JSON.stringify(directory);
const idsValid = (value: unknown): value is AuditBookmark => Array.isArray(value) && value.length === 7
  && value.every(field => typeof field === "string" && field.trim() === field && field.length > 0 && field.length <= 4096);
const identity = (value: AuditBookmark) => JSON.stringify(value);

function auditBookmarkIdentityFor(directory: string, task: Task): AuditBookmark | null {
  const candidate = [directory, task.machineId, task.nodeId, task.taskId, task.requestId, task.executionId, task.conversationId];
  return idsValid(candidate) ? candidate : null;
}

export function auditBookmarkFor(directory: string, task: Task): AuditBookmark | null {
  return task.historical ? null : auditBookmarkIdentityFor(directory, task);
}

function matchesAuditBookmarkIdentity(value: AuditBookmark, directory: string, task: Task): boolean {
  const current = auditBookmarkIdentityFor(directory, task);
  return current !== null && identity(current) === identity(value);
}

export function matchesAuditBookmark(value: AuditBookmark, directory: string, task: Task): boolean {
  return !task.historical && matchesAuditBookmarkIdentity(value, directory, task);
}

type AuditBookmarkMatch =
  | { status: "exact"; task: Task }
  | { status: "historical" | "stale" | "absent" | "noMachineTasks" | "otherDirectory" };

function inspectAuditBookmark(value: AuditBookmark, directory: string, tasks: readonly Task[]): AuditBookmarkMatch {
  if (directory !== value[0]) return { status: "otherDirectory" };
  const matches = tasks.filter(task => task.machineId === value[1] && task.taskId === value[3]);
  const first = matches[0];
  if (!first) {
    return { status: tasks.some(task => task.machineId === value[1]) ? "absent" : "noMachineTasks" };
  }
  if (matches.length !== 1 || !matchesAuditBookmarkIdentity(value, directory, first)) return { status: "stale" };
  return first.historical ? { status: "historical" } : { status: "exact", task: first };
}

export function resolveAuditBookmark(value: AuditBookmark, directory: string, tasks: readonly Task[]): Task | null {
  const match = inspectAuditBookmark(value, directory, tasks);
  return match.status === "exact" ? match.task : null;
}

const auditBookmarkStatusLabel = {
  exact: "原记录已核对",
  historical: "已匹配历史记录，原记录当前不可用",
  stale: "同一机器和任务编号下有记录，原引用无法核对",
  absent: "当前快照有原机器的其他任务，未见该任务",
  noMachineTasks: "当前快照未包含原机器的任务",
  otherDirectory: "收藏不属于当前目录",
};

type AuditBookmarkStatus = AuditBookmarkMatch["status"];

function auditBookmarkComparison(before: AuditBookmarkStatus | undefined, after: AuditBookmarkStatus) {
  if (before === after) return null;
  if (before === undefined) return <span>新增收藏（基线：未收藏） · 当前：</span>;
  let label = "状态变化";
  if (after === "exact") label = "已恢复核对";
  else if (before === "exact") label = "需要复核";
  return <span>{label}（基线：{auditBookmarkStatusLabel[before]}） · 当前：</span>;
}

const auditBookmarkFilter = {
  exact: "verified",
  historical: "review",
  stale: "review",
  absent: "missing",
  noMachineTasks: "missing",
  otherDirectory: null,
} as const;

type AuditBookmarkFilter = "all" | "verified" | "review" | "missing" | "unverified";

function readBookmarks(directory: string): AuditBookmark[] | null {
  if (!directory) return null;
  try {
    const raw = window.localStorage.getItem(keyFor(directory));
    if (raw === null) return [];
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values) || values.length > limit || !values.every(idsValid)
      || values.some(value => value[0] !== directory) || new Set(values.map(identity)).size !== values.length) return null;
    return values;
  } catch {
    return null;
  }
}

export function useAuditBookmarks(directory: string) {
  const [state, setState] = useState(() => ({ directory, items: readBookmarks(directory), open: false }));
  if (state.directory !== directory) setState({ directory, items: readBookmarks(directory), open: false });
  const items = state.directory === directory ? state.items : null;
  const open = state.directory === directory && state.open;
  function save(value: AuditBookmark, adding: boolean) {
    if (!directory || directory !== value[0] || !items) return;
    const current = readBookmarks(directory);
    if (!current) { setState({ directory, items: null, open: true }); return; }
    const remaining = current.filter(item => identity(item) !== identity(value));
    const next = adding ? [value, ...remaining].slice(0, limit) : remaining;
    try {
      window.localStorage.setItem(keyFor(directory), JSON.stringify(next));
      setState({ directory, items: next, open: true });
    } catch {
      setState({ directory, items: null, open: true });
    }
  }
  return { open, items, save,
    contains: (value: AuditBookmark) => items?.some(item => identity(item) === identity(value)) ?? false,
    toggle: () => setState(previous => previous.directory === directory ? { ...previous, open: !previous.open } : previous) };
}

export function AuditBookmarksPanel({ directory, tasks, current, items, onOpen, onRemove }: {
  directory: string;
  tasks: readonly Task[];
  current: boolean;
  items: AuditBookmark[] | null;
  onOpen: (bookmark: AuditBookmark) => void;
  onRemove: (bookmark: AuditBookmark) => void;
}) {
  const initialView: {
    directory: string; query: string; filter: AuditBookmarkFilter; focused: string | null;
    baseline: ReadonlyMap<string, AuditBookmarkStatus> | null;
  } = { directory, query: "", filter: "all", focused: null, baseline: null };
  const [view, setView] = useState(initialView);
  const searchInput = useRef<HTMLInputElement>(null);
  const openButtons = useRef(new Map<string, HTMLButtonElement>());
  if (view.directory !== directory) setView(initialView);
  const { query, filter, focused, baseline } = view.directory === directory ? view : initialView;
  const normalizedQuery = query.trim().toLowerCase();
  const bookmarks = items?.map(bookmark => ({
    bookmark,
    key: identity(bookmark),
    label: bookmark[1] + " / " + bookmark[3],
    match: current ? inspectAuditBookmark(bookmark, directory, tasks) : null,
  })) ?? [];
  if (baseline) {
    if (!items) {
      setView({ ...view, baseline: null });
    } else {
      const retained = new Map<string, AuditBookmarkStatus>();
      for (const { key } of bookmarks) {
        const status = baseline.get(key);
        if (status !== undefined) retained.set(key, status);
      }
      if (retained.size !== baseline.size) setView({ ...view, baseline: retained });
    }
  }
  const visibleBookmarks = bookmarks.filter(({ label, match }) => label.toLowerCase().includes(normalizedQuery)
    && (filter === "all" || filter === (match ? auditBookmarkFilter[match.status] : "unverified")));
  const exactBookmarks = visibleBookmarks.filter(({ match }) => match?.status === "exact");
  const focusedIndex = exactBookmarks.findIndex(({ key }) => key === focused);
  const previous = exactBookmarks[focusedIndex < 0 ? exactBookmarks.length - 1 : focusedIndex - 1]?.key;
  const next = exactBookmarks[focusedIndex + 1]?.key;

  function focusBookmark(key: string | undefined) {
    if (key) openButtons.current.get(key)?.focus();
  }

  function captureBaseline() {
    if (!current || !items) return;
    const statuses = new Map<string, AuditBookmarkStatus>();
    for (const { key, match } of bookmarks) {
      if (match) statuses.set(key, match.status);
    }
    setView({ ...view, baseline: statuses });
  }

  return <section className="audit-bookmarks" aria-label="已保存的执行记录">
    {items && <div role="group" aria-label="核对基线">
      <button type="button" className="text-btn" disabled={!current} onClick={captureBaseline}>设为核对基线</button>{" "}
      <button type="button" className="text-btn" disabled={!baseline}
        onClick={() => setView({ ...view, baseline: null })}>清除基线</button>
    </div>}
    {!items ? <p role="status">无法读取本机收藏；未改动已有记录。</p>
      : items.length === 0 ? <p>尚未收藏。可在下方任务列表中收藏已核对的记录。</p>
      : <>
        <label>
          查找收藏
          <input ref={searchInput} type="search" maxLength={256} value={query}
            onChange={event => setView({ ...view, query: event.target.value, focused: null })} />
        </label>
        <button type="button" className="text-btn" disabled={query.length === 0} onClick={() => {
          setView({ ...view, query: "", focused: null });
          searchInput.current?.focus();
        }}>清除搜索</button>
        <label>
          核对状态
          <select value={filter}
            onChange={event => setView({ ...view, filter: event.target.value as AuditBookmarkFilter, focused: null })}>
            <option value="all">全部状态</option>
            <option value="verified">已核对</option>
            <option value="review">待复核</option>
            <option value="missing">不在当前快照</option>
            <option value="unverified">快照未验证</option>
          </select>
        </label>
        <div role="group" aria-label="定位已核对收藏">
          <button type="button" className="text-btn" disabled={!previous}
            onClick={() => focusBookmark(previous)}>定位上一条已核对</button>{" "}
          <button type="button" className="text-btn" disabled={!next}
            onClick={() => focusBookmark(next)}>定位下一条已核对</button>
        </div>
        <p role="status">显示 {visibleBookmarks.length} / {items.length} 条收藏</p>
        {visibleBookmarks.length === 0 ? <p>没有匹配的收藏。</p>
          : <ul>{visibleBookmarks.map(({ bookmark, key, label, match }) =>
            <li key={key}>
              <span>{label}</span>
              <button type="button" className="btn small" disabled={match?.status !== "exact"} aria-label={"打开收藏：" + label}
                ref={button => {
                  if (button) openButtons.current.set(key, button);
                  else openButtons.current.delete(key);
                }}
                onFocus={() => setView(view => view.focused === key ? view : { ...view, focused: key })}
                aria-keyshortcuts="ArrowUp ArrowDown"
                onKeyDown={event => {
                  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                  event.preventDefault();
                  focusBookmark(event.key === "ArrowUp" ? previous : next);
                }}
                onClick={() => { if (current && resolveAuditBookmark(bookmark, directory, tasks)) onOpen(bookmark); }}>打开原记录</button>
              <button type="button" className="text-btn" aria-label={"移除收藏：" + label} onClick={() => onRemove(bookmark)}>移除</button>
              <small>
                {baseline && match && auditBookmarkComparison(baseline.get(key), match.status)}
                <span>{match ? auditBookmarkStatusLabel[match.status] : "当前快照未验证"}</span>
              </small>
            </li>)}</ul>}
      </>}
  </section>;
}
