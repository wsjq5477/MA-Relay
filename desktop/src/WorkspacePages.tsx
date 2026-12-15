import TaskLocatorPanel from "./TaskLocatorPanel";
import { encodeTaskLocator } from "./task-locator";
import { AuditBookmarksPanel, auditBookmarkFor, resolveAuditBookmark, useAuditBookmarks, type AuditBookmark } from "./AuditBookmarks";
import type {DetailRead} from './types';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  Clock3,
  Folder,
  History,
  Inbox,
  LayoutGrid,
  MessageSquare,
  Monitor,
  Plus,
  Search,
  Send,
  ShieldCheck,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  conversationTitle,
  isTerminal,
  isVerificationConversation,
  labels,
  taskLabel,
  time,
} from "./api";
import type {
  AgentNode,
  Conversation,
  Status,
  Task,
} from "./types";
import AgentIcon from "./AgentIcon";
import { AuditComparisonPanel, useAuditComparison } from "./AuditComparison";
import ConversationLocator, { ConversationReferenceCopy } from "./ConversationLocator";
import ConversationTurnFinder, { turnRecordId, renderedTurnAnswer } from "./ConversationTurnFinder";
import { formatUtcTimestamp, UtcTimestamp } from "./UtcTimestamp";
import { downloadExecutionAuditCsv } from "./audit-metadata-csv";

type SourceProps = {
  machineName: (id?: string) => string;
  nodeFor: (item: Task | Conversation) => AgentNode | undefined;
};

function EmptyState({
  icon: Icon,
  title,
  children,
  compact = false,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={"ui-empty" + (compact ? " ui-empty-compact" : "")}>
      <div className="ui-empty-icon">
        <Icon size={22} aria-hidden="true" />
      </div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}

function SearchField({
  value,
  onChange,
  label,
  placeholder,
  inputRef,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const localInput = useRef<HTMLInputElement>(null);
  const input = inputRef ?? localInput;
  function clear() {
    onChange("");
    input.current?.focus();
  }
  return (
    <div
      className="workspace-search"
      onKeyDown={(event) => {
        if (event.key === "Escape" && value) {
          event.preventDefault();
          event.stopPropagation();
          clear();
        }
      }}
    >
      <Search size={16} aria-hidden="true" />
      <input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <button
          type="button"
          className="icon-btn"
          aria-label={"清空" + label}
          onClick={clear}
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

const taskColumns: {
  title: string;
  statuses: Status[];
  empty: string;
  tone: string;
}[] = [
  {
    title: "进行中",
    statuses: ["queued", "accepted", "running"],
    empty: "暂无进行中的任务",
    tone: "active",
  },
  {
    title: "待处理",
    statuses: ["unknown"],
    empty: "暂无结果待核对的任务",
    tone: "warning",
  },
  {
    title: "已完成",
    statuses: ["succeeded"],
    empty: "暂无已完成的任务",
    tone: "success",
  },
  {
    title: "执行异常",
    statuses: ["failed", "cancelled"],
    empty: "暂无失败或取消的任务",
    tone: "danger",
  },
];

function TaskStatus({ task }: { task: Task }) {
  return (
    <span className={"ui-status ui-status-" + task.status}>
      <i aria-hidden="true" />
      {labels[task.status]}
    </span>
  );
}

export interface TasksPageProps extends SourceProps {
  auditHeadingRef?: RefObject<HTMLHeadingElement | null>;
  tasks: Task[];
  scope?: ReactNode;
  onOpen: (task: Task) => void;
  onNew?: () => void;
  auditOnly?: boolean;
  auditControls?: {
    directory?: string;
    compareScope?: string;
    exportCurrent?: boolean;
    onOpenBookmark?: (value: AuditBookmark) => void;
    presets?: ReactNode;
    search: string;
    status: ExecutionAuditStatus;
    onSearchChange: (value: string) => void;
    onStatusChange: (value: ExecutionAuditStatus) => void;
  };
}

const auditPageSize = 50;
const auditTimeWindows = { "24h": 86_400_000, "7d": 604_800_000 } as const;
type AuditTimeRange = "all" | keyof typeof auditTimeWindows;
const auditFilters = [
  { id: "all", label: "全部" },
  { id: "attention", label: "待处理" },
  { id: "active", label: "进行中" },
  { id: "finished", label: "已完成" },
  { id: "stopped", label: "失败或取消" },
] as const;

export type ExecutionAuditStatus = (typeof auditFilters)[number]["id"];
export function isExecutionAuditStatus(value: unknown): value is ExecutionAuditStatus {
  return auditFilters.some(option => option.id === value);
}
export function executionAuditStatusLabel(value: ExecutionAuditStatus): string {
  return auditFilters.find(option => option.id === value)?.label ?? "未确认";
}

function auditGroup(task: Task): Exclude<ExecutionAuditStatus, "all"> {
  if (task.status === "unknown" || (task.waiting && !isTerminal(task))) return "attention";
  if (task.status === "succeeded") return "finished";
  if (isTerminal(task)) return "stopped";
  return "active";
}

function ExecutionAudit({ tasks, scope, machineName, nodeFor, onOpen, auditControls, auditHeadingRef }: TasksPageProps) {
  const [localSearch, setLocalSearch] = useState("");
  const [localFilter, setLocalFilter] = useState<ExecutionAuditStatus>("all");
  const directory = auditControls?.directory ?? "";
  const [timeView, setTimeView] = useState<{ directory: string; range: AuditTimeRange }>(() => ({ directory, range: "all" }));
  const range = timeView.directory === directory ? timeView.range : "all";
  if (timeView.directory !== directory) setTimeView({ directory, range: "all" });
  const [rangeNow, setRangeNow] = useState(() => Date.now());
  useEffect(() => {
    if (range === "all") return;
    const timer = window.setInterval(() => setRangeNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [range]);
  const search = auditControls?.search ?? localSearch;
  const filter = auditControls?.status ?? localFilter;
  const setSearch = auditControls?.onSearchChange ?? setLocalSearch;
  const setFilter = auditControls?.onStatusChange ?? setLocalFilter;
  const [limit, setLimit] = useState(auditPageSize);
  const searchInput = useRef<HTMLInputElement>(null);
  const allStatuses = useRef<HTMLButtonElement>(null);
  const timeSelect = useRef<HTMLSelectElement>(null);
  const firstNewRow = useRef<HTMLButtonElement>(null);
  const focusNewRow = useRef(false);
  const listId = useId();
  const query = search.trim().toLocaleLowerCase();

  useLayoutEffect(() => {
    if (!focusNewRow.current) return;
    focusNewRow.current = false;
    (firstNewRow.current ?? allStatuses.current)?.focus();
  }, [limit]);

  function changeSearch(value: string) {
    setSearch(value);
    if (value.trim().toLocaleLowerCase() !== query) setLimit(auditPageSize);
  }

  function changeFilter(value: typeof filter) {
    if (value === filter) return;
    setFilter(value);
    setLimit(auditPageSize);
  }

  function changeTimeRange(value: string) {
    if (value !== "all" && value !== "24h" && value !== "7d") return;
    setRangeNow(Date.now());
    setTimeView({ directory, range: value });
    setLimit(auditPageSize);
  }
  const titleCache = useRef({ directory, values: new Map<string, string>() });
  const records = useMemo(() => {
    const occurrences = new Map<string, number>();
    const previous = titleCache.current.directory === directory ? titleCache.current.values : new Map<string, string>();
    const values = new Map<string, string>();
    const list = tasks.map(task => {
      const tuple = JSON.stringify([task.machineId || null, task.taskId]);
      const occurrence = occurrences.get(tuple) ?? 0;
      occurrences.set(tuple, occurrence + 1);
      const node = nodeFor(task);
      const machine = machineName(task.machineId);
      const ids = [task.taskId, task.requestId, task.executionId, task.conversationId]
        .map(id => id?.toLocaleLowerCase());
      const title = values.get(task.message) ?? previous.get(task.message) ?? task.message?.toLocaleLowerCase();
      if (typeof task.message === "string" && title !== undefined) values.set(task.message, title);
      const fields = [title, (node?.name || "历史 Agent").toLocaleLowerCase(), machine?.toLocaleLowerCase()];
      return {
        task, node, machine, ids, fields, renderKey: tuple + ":" + occurrence, group: auditGroup(task),
        updated: (() => { const time = formatUtcTimestamp(task.updatedAt); return time ? Date.parse(time) : null; })(),
      };
    }).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0));
    // A poll may update task summaries or source metadata without changing any titles.
    // Keep only titles from this current scope so removed entries never accumulate.
    titleCache.current = { directory, values };
    return list;
  }, [tasks, machineName, nodeFor, directory]);

  const matches = useMemo(() => {
    const exact: typeof records = [];
    const partial: typeof records = [];
    const counts = { attention: 0, active: 0, finished: 0, stopped: 0 };
    const exactCounts = { ...counts };
    let hiddenExactByTime = 0, hiddenByTime = 0;
    const since = range === "all" ? null : rangeNow - auditTimeWindows[range];
    for (const row of records) {
      const exactId = !!query && row.ids.includes(query);
      const partialMatch = !query || row.ids.some(id => id?.includes(query)) || row.fields.some(field => field?.includes(query));
      if (!exactId && !partialMatch) continue;
      if (since !== null && (row.updated === null || row.updated < since || row.updated > rangeNow)) {
        hiddenByTime++;
        if (exactId) hiddenExactByTime++;
        continue;
      }
      if (exactId) {
        exact.push(row);
        exactCounts[row.group]++;
      } else {
        partial.push(row);
      }
      counts[row.group]++;
    }
    return { rows: exact.length ? exact.concat(partial) : partial, counts, exactCounts, exactCount: exact.length, hiddenExactByTime, hiddenByTime };
  }, [records, query, range, rangeNow]);
  const matching = matches.rows;
  const filtered = useMemo(() => filter === "all" ? matching
    : matching.filter(row => row.group === filter), [matching, filter]);
  const comparison = useAuditComparison(auditControls?.compareScope ?? directory, tasks, filtered, auditControls?.exportCurrent === true);
  const bookmarks = useAuditBookmarks(directory);
  const canUseBookmarks = !!directory && !!auditControls?.onOpenBookmark;
  const currentBookmarks = auditControls?.exportCurrent === true;
  const [locator, setLocator] = useState<{ directory: string; open: boolean; selected: AuditBookmark | null }>({ directory, open: false, selected: null });
  if (locator.directory !== directory) setLocator({ directory, open: false, selected: null });
  const locatorOn = canUseBookmarks && locator.directory === directory && locator.open;
  const scopeControl = useRef<HTMLDivElement>(null);
  const compareToggle = useRef<HTMLButtonElement>(null);
  const exportFormat = useRef<HTMLSelectElement>(null);
  const [downloadNotice, setDownloadNotice] = useState("");
  const exportScope = JSON.stringify([auditControls?.compareScope, search, filter, range]);
  const [downloadScope, setDownloadScope] = useState("");
  const shown = filtered.slice(0, limit);
  const remaining = filtered.length - shown.length;
  const hiddenExact = filter === "all" ? 0 : matches.exactCount - matches.exactCounts[filter];
  const hiddenByStatus = filtered.length === 0 && matching.length > 0;
  const searchMiss = !!query && tasks.length > 0 && matching.length === 0 && matches.hiddenByTime === 0;

  return (
    <section className="workspace-page execution-audit">
      <div className="page-heading workspace-page-heading audit-heading">
        <h1 ref={auditHeadingRef} tabIndex={auditHeadingRef ? -1 : undefined}>执行审计</h1>
        <SearchField inputRef={searchInput} value={search} onChange={changeSearch} label="搜索任务" placeholder="搜索需求、来源或任务／原请求 ID…" />
      </div>
      <div className="workspace-audit-controls">
        {scope != null && <div className="workspace-scope" ref={scopeControl} tabIndex={-1} role="group" aria-label="机器范围">{scope}</div>}
        {auditControls?.presets}
        <div className="audit-filter-row">
          <div className="audit-filters" role="group" aria-label="按任务状态筛选">
            {auditFilters.map(({ id, label }) => (
              <button type="button" key={id} ref={id === "all" ? allStatuses : undefined}
                aria-pressed={filter === id} onClick={() => changeFilter(id)}>
                {label}<span>{id === "all" ? matching.length : matches.counts[id]}</span>
              </button>
            ))}
          </div>
          <label className="audit-time-range">时间范围 <select ref={timeSelect} aria-label="时间范围"
            aria-describedby={range !== "all" ? listId + "-time-hint" : undefined} value={range}
            onChange={event => changeTimeRange(event.currentTarget.value)}>
            <option value="all">不限时间</option><option value="24h">过去 24 小时</option><option value="7d">过去 7 天</option>
          </select></label>
        </div>
        {range !== "all" && <p className="workspace-meta audit-time-hint" id={listId + "-time-hint"}>按任务最近更新时间筛选，缺失或无效时间不计入。</p>}
        <div className="workspace-audit-summary">
          <p role="status">
            当前机器范围内显示 {shown.length} 个任务，{remaining > 0 && `符合筛选 ${filtered.length} 个，`}共 {tasks.length} 个。
            {matches.hiddenExactByTime > 0 && ("时间范围隐藏了 " + matches.hiddenExactByTime + " 个 ID 完全匹配的任务。")}
            {hiddenExact > 0 ? `当前状态隐藏了 ${hiddenExact} 个 ID 完全匹配的任务。`
              : hiddenByStatus && `其他状态有 ${matching.length} 个可显示的任务。`}
          </p>
          {matches.hiddenByTime > 0 && (matches.hiddenExactByTime > 0 || matching.length === 0) && (
            <button type="button" className="text-btn" onClick={() => { changeTimeRange("all"); timeSelect.current?.focus(); }}>
              查看不限时间
            </button>
          )}
          {(hiddenExact > 0 || hiddenByStatus) && (
            <button type="button" className="text-btn" onClick={() => {
              changeFilter("all");
              allStatuses.current?.focus();
            }}>
              查看范围内全部状态
            </button>
          )}
          {searchMiss && (
            <button type="button" className="text-btn" onClick={() => {
              changeSearch("");
              changeFilter("all");
              searchInput.current?.focus();
            }}>
              清除搜索和状态筛选
            </button>
          )}
        </div>
      </div>
      <div className="audit-tools" role="group" aria-label="审计工具">
        <button type="button" className="btn small" ref={compareToggle}
          aria-pressed={comparison.open} onClick={() => comparison.toggle()}>对比审计记录</button>
        {canUseBookmarks && <>
          <button type="button" className="btn small" aria-expanded={bookmarks.open} onClick={bookmarks.toggle}>本机收藏</button>
          <button type="button" className="btn small" aria-expanded={locatorOn} onClick={() => setLocator({ directory, open: !locatorOn, selected: null })}>任务定位码</button>
        </>}
        {auditControls?.exportCurrent !== undefined && <details className="audit-export">
          <summary>导出 CSV</summary>
          <div className="audit-metadata-download">
            <label>CSV 内容 <select ref={exportFormat} defaultValue="full" onChange={() => setDownloadScope("")}>
              <option value="full">完整元数据（含任务／请求／执行／会话 ID）</option>
              <option value="status-only">分享版（仅状态和更新时间）</option>
            </select></label>
            <button className="btn small" type="button" disabled={!auditControls.exportCurrent || filtered.length === 0}
              onClick={() => {
                const format = exportFormat.current?.value;
                if (!auditControls.exportCurrent || !filtered.length || (format !== "full" && format !== "status-only")) return;
                setDownloadScope(exportScope);
                const saved = downloadExecutionAuditCsv(filtered.map(row => row.task), format);
                setDownloadNotice(saved ? `已生成 ${filtered.length} 条任务的 CSV。` : "未生成 CSV，请缩小筛选范围后重试。");
              }}>导出任务元数据 CSV</button>
            <span className="workspace-meta">{!auditControls.exportCurrent ? "当前快照未验证，恢复连接后才能导出。" : "本机下载当前筛选结果，时间为 UTC。"}</span>
            {auditControls.exportCurrent && downloadScope === exportScope && <span className="workspace-meta" role="status">{downloadNotice}</span>}
          </div>
        </details>}
      </div>
      {comparison.open && <AuditComparisonPanel selected={comparison.selected} receipt={comparison.receipt} unavailable={comparison.unavailable} clear={slot => {
        comparison.clear(slot);
        compareToggle.current?.focus();
      }} />}
      {canUseBookmarks && <>
        {locatorOn && <TaskLocatorPanel key={directory} directory={directory} current={currentBookmarks} tasks={tasks}
          selected={locator.selected} machineName={machineName} onOpen={value => auditControls?.onOpenBookmark?.(value)}
          onReviewScope={scope != null ? () => scopeControl.current?.focus() : undefined} />}
        {bookmarks.open && <AuditBookmarksPanel directory={directory} tasks={tasks} items={bookmarks.items}
          current={currentBookmarks} onOpen={value => auditControls?.onOpenBookmark?.(value)}
          onRemove={value => bookmarks.save(value, false)} />}
      </>}
      {shown.length ? (
        <div className="audit-records">
          <div className="audit-record-head" aria-hidden="true">
            <span>任务与最新结果</span><span>执行目标</span><span>状态</span><span>最近更新</span>
          </div>
          <ul id={listId} aria-label="原任务列表">
            {shown.map(({ task, node, machine, renderKey }, index) => {
              const summary = task.error?.message || task.result?.message || task.waiting?.summary || task.lastSummary;
              const compare = comparison.open ? comparison.row(task) : null;
              const bookmark = canUseBookmarks && bookmarks.open ? auditBookmarkFor(directory, task) : null;
              const canSave = !!bookmark && !!bookmarks.items && currentBookmarks && resolveAuditBookmark(bookmark, directory, tasks) === task;
              return (
                <li key={renderKey}>
                  <button type="button" className="workspace-task audit-record"
                    ref={index === limit - auditPageSize ? firstNewRow : undefined}
                    onClick={() => onOpen(task)}>
                    <span className="audit-record-body">
                      <strong>{task.message}</strong>
                      {summary && <span className="audit-record-summary">{summary}</span>}
                      {task.historical && <small className="audit-history"><History size={12} aria-hidden="true" />历史快照</small>}
                    </span>
                    <span className="audit-record-target">
                      <AgentIcon adapter={node?.adapter} size={20} />
                      <span><strong>{node?.name || "历史 Agent"}</strong><small>{machine}</small></span>
                    </span>
                    <span className="audit-record-state">
                      <TaskStatus task={task} />
                      {task.waiting && !isTerminal(task) && <small>等待你处理</small>}
                    </span>
                    <time dateTime={task.updatedAt}>{time(task.updatedAt)}</time>
                    <ChevronRight className="audit-record-open" size={16} aria-hidden="true" />
                  </button>
                  {locatorOn && currentBookmarks && (() => {
                    const value = auditBookmarkFor(directory, task);
                    return value && encodeTaskLocator(value) && resolveAuditBookmark(value, directory, tasks) === task
                      ? <button type="button" className="text-btn audit-comparison-row" aria-label={"生成定位码：" + value[1] + " / " + value[3]}
                          onClick={() => setLocator({ directory, open: true, selected: value })}>生成定位码</button> : null;
                  })()}
                  {bookmark && <button type="button" className="text-btn audit-comparison-row" disabled={!canSave}
                    aria-pressed={bookmarks.contains(bookmark)} aria-label={"收藏记录：" + bookmark[1] + " / " + bookmark[3]}
                    onClick={() => { if (canSave) bookmarks.save(bookmark, !bookmarks.contains(bookmark)); }}>
                    {bookmarks.contains(bookmark) ? "已收藏" : "收藏记录"}
                  </button>}
                  {compare && <button type="button" className="text-btn audit-comparison-row"
                    aria-label={"选入对比：" + task.machineId + " / " + task.taskId}
                    aria-pressed={compare.pressed} disabled={compare.disabled}
                    onClick={() => comparison.select(task)}>{compare.pressed ? "已选入对比" : "选入对比"}</button>}
                </li>
              );
            })}
          </ul>
          {remaining > 0 && (
            <div className="audit-more">
              <button type="button" className="btn" aria-controls={listId} onClick={() => {
                focusNewRow.current = true;
                setLimit(limit + auditPageSize);
              }}>
                再显示 {Math.min(remaining, auditPageSize)} 个任务
              </button>
            </div>
          )}
        </div>
      ) : tasks.length ? (
        <div className="audit-empty">
          <EmptyState icon={Search} title={hiddenByStatus ? "当前状态下没有匹配的任务" : "没有匹配的任务"} compact>
            {!hiddenByStatus && (matches.hiddenByTime > 0 ? "部分记录不在所选时间范围，或没有有效时间。" : "请检查关键词和上方机器范围。")}
          </EmptyState>
        </div>
      ) : (
        <EmptyState icon={Inbox} title="当前机器范围内还没有任务">原生 Agent 经已授权 MCP 发起的执行会显示在这里。</EmptyState>
      )}
    </section>
  );
}

export function TasksPage(props: TasksPageProps) {
  return props.auditOnly ? <ExecutionAudit {...props} /> : <TaskBoard {...props} />;
}

function TaskBoard({
  tasks,
  scope,
  machineName,
  nodeFor,
  onOpen,
  onNew,
}: TasksPageProps) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase();
  const visible = tasks.filter(
    (task) =>
      !query ||
      [
        task.message,
        machineName(task.machineId),
        nodeFor(task)?.name || "历史 Agent",
      ].some((value) => value.toLocaleLowerCase().includes(query)),
  );
  const waiting = tasks.filter((task) => task.waiting).length;

  return (
    <section className="workspace-page workspace-tasks">
      <div className="page-heading workspace-page-heading">
        <div>
          <h1>任务看板</h1>
        </div>
        {onNew&&<button className="btn primary" onClick={onNew}>
          <Plus size={16} aria-hidden="true" />
          新建任务
        </button>}
      </div>
      {scope != null && <div className="workspace-scope">{scope}</div>}
      <div className="workspace-toolbar">
        <div className="workspace-toolbar-summary">
          <LayoutGrid size={16} aria-hidden="true" />
          <span>{tasks.length} 个任务</span>
          {waiting > 0 && (
            <span className="ui-status ui-status-waiting">
              {waiting} 个等待你处理
            </span>
          )}
        </div>
        <SearchField
          value={search}
          onChange={setSearch}
          label="搜索任务"
          placeholder="搜索需求、机器或 Agent…"
        />
      </div>
      {query && (
        <p className="workspace-filter-result" role="status">
          找到 {visible.length} 个匹配任务
        </p>
      )}
      {tasks.length === 0 ? (
        <EmptyState icon={LayoutGrid} title="还没有任务">
          新建任务，选择已接入的 Agent，开始第一项工作。
        </EmptyState>
      ) : (
        <div className="workspace-board network-board">
          {taskColumns.map((column) => {
            const items = visible.filter((task) =>
              column.statuses.includes(task.status),
            );
            return (
              <section
                className={
                  "workspace-column network-column workspace-column-" +
                  column.tone
                }
                key={column.title}
                aria-label={column.title}
              >
                <div className="workspace-column-heading">
                  <h2>
                    <i aria-hidden="true" />
                    {column.title}
                  </h2>
                  <span className="workspace-count">{items.length}</span>
                </div>
                <div className="workspace-column-items">
                  {items.map((task) => (
                    <button
                      className="workspace-task network-task"
                      key={task.taskId}
                      onClick={() => onOpen(task)}
                    >
                      <div className="workspace-task-source">
                        <AgentIcon adapter={nodeFor(task)?.adapter} size={18} />
                        <span>
                          {machineName(task.machineId)} /{" "}
                          {nodeFor(task)?.name || "历史 Agent"}
                        </span>
                        <ArrowUpRight size={14} aria-hidden="true" />
                      </div>
                      <strong className="workspace-task-title">
                        {task.message}
                      </strong>
                      {(task.error?.message ||
                        task.result?.message ||
                        task.lastSummary) && (
                        <p className="workspace-task-summary">
                          {task.error?.message ||
                            task.result?.message ||
                            task.lastSummary}
                        </p>
                      )}
                      <div className="workspace-task-footer">
                        <TaskStatus task={task} />
                        <time dateTime={task.updatedAt}>
                          {time(task.updatedAt)}
                        </time>
                      </div>
                      {task.waiting && (
                        <div className="workspace-task-waiting">
                          <Clock3 size={13} aria-hidden="true" />
                          等待你处理
                        </div>
                      )}
                      {task.historical && (
                        <span className="workspace-history-label">
                          <History size={12} aria-hidden="true" />
                          历史快照
                        </span>
                      )}
                    </button>
                  ))}
                  {items.length === 0 && (
                    <div className="workspace-column-empty">
                      <Inbox size={18} aria-hidden="true" />
                      <p>{query ? "没有匹配的任务" : column.empty}</p>
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}

export interface ConversationsPageProps extends SourceProps {
  auditDirectory?: string;
  auditSnapshotStale?: boolean;
  onLocateAudit?: (conversation: Conversation) => void;
  auditHeadingRef?: RefObject<HTMLHeadingElement | null>;
  detailRead?: DetailRead | null;
  onReload?: () => void;
  conversations: Conversation[];
  scope?: ReactNode;
  searchControl?: { value: string; onChange: (value: string) => void };
  selected: Conversation | null;
  showChecks: boolean;
  onShowChecks: (value: boolean) => void;
  onOpen: (conversation: Conversation) => void;
  onTask: (task: Task) => void;
  onNew?: () => void;
  auditOnly?: boolean;
  followup?: string;
  onFollowup?: (value: string) => void;
  onSend?: () => void;
  busy: boolean;
  executionLocked?: boolean;
  blocked: (machineId?: string, nodeId?: string) => boolean;
}

function AuditConversationReference({ id }: { id: string }) {
  const [status, setStatus] = useState<"copied" | "failed" | null>(null);
  const value = useRef<HTMLElement>(null);
  const attempt = useRef(0);
  async function copy(trigger: HTMLButtonElement) {
    const current = ++attempt.current;
    setStatus(null);
    let result: "copied" | "failed" = "copied";
    try { await navigator.clipboard.writeText(id); } catch { result = "failed"; }
    if (current !== attempt.current || !trigger.isConnected) return;
    setStatus(result);
    if (result === "failed" && document.activeElement === trigger && value.current) {
      value.current.focus();
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(value.current);
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }
  return <div className="audit-conversation-reference">
    <p className="audit-conversation-id">
      <span>原会话 ID</span>
      <code ref={value} tabIndex={-1}>{id}</code>
      <button type="button" className="text-btn" onClick={event => void copy(event.currentTarget)}>复制原会话 ID</button>
    </p>
    <span className="audit-conversation-copy-status" role="status">
      {status === "copied" && "已复制原会话 ID。"}
      {status === "failed" && "复制失败，请选中原会话 ID 手动复制。"}
    </span>
  </div>;
}

function conversationSourceKey(conversation: Conversation) {
  return JSON.stringify([conversation.machineId || null, conversation.conversationId]);
}

export function ConversationsPage({
  auditHeadingRef,
  auditDirectory,
  auditSnapshotStale = false,
  onLocateAudit,
  conversations,
  detailRead,
  onReload,
  scope,
  searchControl,
  selected: requested,
  showChecks,
  onShowChecks,
  machineName,
  nodeFor,
  onOpen,
  onTask,
  onNew,
  auditOnly = false,
  followup = "",
  onFollowup,
  onSend,
  busy,
  executionLocked = false,
  blocked,
}: ConversationsPageProps) {
  const [localSearch, setLocalSearch] = useState("");
  const search = searchControl?.value ?? localSearch;
  const setSearch = searchControl?.onChange ?? setLocalSearch;
  const [limit, setLimit] = useState(auditPageSize);
  const searchInput = useRef<HTMLInputElement>(null);
  const checksInput = useRef<HTMLInputElement>(null);
  const firstNewRow = useRef<HTMLButtonElement>(null);
  const focusNewRow = useRef(false);
  const choicesId = useId();
  const composerId = useId();
  const renderedTurns = useRef<HTMLDivElement>(null);
  const query = search.trim().toLocaleLowerCase();

  useLayoutEffect(() => {
    if (!focusNewRow.current) return;
    focusNewRow.current = false;
    (firstNewRow.current ?? searchInput.current)?.focus();
  }, [limit]);

  function changeSearch(value: string) {
    setSearch(value);
    if (auditOnly && value.trim().toLocaleLowerCase() !== query) setLimit(auditPageSize);
  }

  function changeChecks(value: boolean) {
    onShowChecks(value);
    if (auditOnly && value !== showChecks) setLimit(auditPageSize);
  }

  const searchActive = !!query;
  const auditRows = useMemo(() => {
    if (!auditOnly) return null;
    const rows = conversations.map(conversation => ({
      conversation, verification: isVerificationConversation(conversation),
    }));
    const membership = new Map<string, boolean>();
    for (const { conversation, verification } of rows) {
      const key = conversationSourceKey(conversation);
      membership.set(key, !verification || membership.get(key) === true);
    }
    return { rows, membership };
  }, [auditOnly, conversations]);
  const auditSearchFields = useMemo(() => searchActive ? auditRows?.rows.map(({ conversation }) => ({
    id: conversation.conversationId.toLocaleLowerCase(),
    fields: [conversationTitle(conversation), machineName(conversation.machineId), nodeFor(conversation)?.name || "历史 Agent"]
      .map(label => label.toLocaleLowerCase()),
  })) : undefined, [auditRows, machineName, nodeFor, searchActive]);
  const auditMatches = useMemo(() => {
    if (!auditRows) return null;
    const rows: Conversation[] = [];
    const exact: Conversation[] = [];
    let hidden = 0, hiddenExact = false;
    for (const [i, { conversation, verification }] of auditRows.rows.entries()) {
      const searchable = auditSearchFields?.[i];
      const exactId = !!query && searchable?.id === query;
      if (query && !exactId && !searchable?.id.includes(query)
          && !searchable?.fields.some(field => field.includes(query))) continue;
      if (!showChecks && verification) {
        hidden++;
        hiddenExact ||= exactId;
      } else if (exactId) {
        exact.push(conversation);
      } else {
        rows.push(conversation);
      }
    }
    const exactSources = new Set(exact.map(conversation => conversation.machineId || null)).size;
    return { rows: [...exact, ...rows], hidden, hiddenExact, exactSources };
  }, [auditRows, auditSearchFields, query, showChecks]);
  const normal = auditRows ? [] : conversations.filter(
    conversation => showChecks || !isVerificationConversation(conversation),
  );
  const selected = requested && (showChecks || !isVerificationConversation(requested))
    && (auditRows ? showChecks ? auditRows.membership.has(conversationSourceKey(requested))
      : auditRows.membership.get(conversationSourceKey(requested)) === true
      : normal.some(conversation => conversationSourceKey(conversation) === conversationSourceKey(requested)))
    ? requested : null;
  const visible = auditMatches?.rows ?? normal.filter(conversation =>
    !query || [conversationTitle(conversation), machineName(conversation.machineId), nodeFor(conversation)?.name || "历史 Agent"]
      .some(value => value.toLocaleLowerCase().includes(query)),
  );
  const shown = auditOnly ? visible.slice(0, limit) : visible;
  const remaining = visible.length - shown.length;
  const hiddenChecks = auditMatches?.hidden ?? 0;
  const hiddenExactCheck = auditMatches?.hiddenExact ?? false;
  const revealChecks = hiddenChecks > 0 && (!visible.length || hiddenExactCheck);
  const searchMiss = !!query && conversations.length > 0 && visible.length + hiddenChecks === 0;
  const node = selected ? nodeFor(selected) : undefined;
  const verification = selected ? isVerificationConversation(selected) : false;
  const isBlocked = !!selected && blocked(selected.machineId, node?.nodeId);
  const read=detailRead?.id===selected?.conversationId?detailRead:undefined;
  const detailUnavailable=!!read&&read.status!=="ready";
  const latest = selected?.items?.at(-1);
  const canSend =
    !auditOnly && !!onSend &&
    !!selected &&
    !verification &&
    !selected.historical &&
    !detailUnavailable &&
    !busy &&
    !executionLocked &&
    !!followup.trim() &&
    !isBlocked &&
    !!node?.connected &&
    node.online &&
    !node.removed &&
    !!selected.canContinue &&
    !!latest &&
    isTerminal(latest);
  const continuationHint = !selected
    ? ""
    : detailUnavailable
      ? read?.message || "正在读取原会话，核对完成后才能继续。"
    : isBlocked
      ? "当前 Agent 有未确认操作，请查询原请求；可选择其他可用 Agent 开始独立会话。"
      : executionLocked
        ? "请先恢复后台连接或核对原授权保存，再继续当前会话。"
        : selected.historical
          ? "这是保留的历史快照。来源后台暂未提供实时详情；仅可查看已保存的轮次，不能继续会话。"
          : !node?.connected || node.removed
            ? "来源 Agent 尚未接入，恢复连接后才能继续当前会话。"
            : !node.online
              ? "来源机器离线，恢复连接后才能继续当前会话。"
              : !latest
                ? "正在等待原会话的执行记录，核对完成后才能继续。"
                : !isTerminal(latest)
                  ? "请先等待本轮结束；结果待核对时，请查询原请求。"
                  : !selected.canContinue
                    ? selected.continuationReason ||
                      "当前原生上下文不支持继续会话，请新建会话。"
                    : "";

  const searchField = (
    <SearchField inputRef={searchInput} value={search} onChange={changeSearch} label="搜索会话"
      placeholder={auditOnly ? "搜索会话、来源或原会话 ID…" : "搜索会话或来源…"} />
  );
  const checksFilter = (
    <label className="workspace-check network-checks">
      <input ref={checksInput} type="checkbox" checked={showChecks}
        onChange={(event) => changeChecks(event.target.checked)} />
      显示连接验证记录
    </label>
  );

  return (
    <section className="workspace-page workspace-conversations">
      <div className={"page-heading workspace-page-heading" + (auditOnly ? " audit-heading" : "")}>
        <div>
          <h1 ref={auditHeadingRef} tabIndex={auditHeadingRef ? -1 : undefined}>
            {auditOnly?"会话审计":"会话"}
          </h1>
        </div>
        {auditOnly && searchField}
        {!auditOnly&&onNew&&<button className="btn primary" onClick={onNew}>
          <Plus size={16} aria-hidden="true" />
          新建会话
        </button>}
      </div>
      {auditOnly ? (
        <div className="workspace-audit-controls">
          {scope != null && <div className="workspace-scope">{scope}</div>}
          {onLocateAudit && <ConversationLocator key={auditDirectory} records={conversations} selected={selected}
            showChecks={showChecks} blocked={auditSnapshotStale} open={onLocateAudit} />}
          <div className="workspace-audit-summary">
            {checksFilter}
            <p role="status">
              当前机器范围内显示 {shown.length} 个会话，{remaining > 0 && `符合筛选 ${visible.length} 个，`}共 {conversations.length} 个。
              {hiddenExactCheck ? "连接验证筛选隐藏了 ID 完全匹配的会话。"
                : revealChecks && `有 ${hiddenChecks} 个匹配会话属于隐藏的连接验证记录。`}
              {(auditMatches?.exactSources ?? 0) > 1 && "有多个机器来源匹配该 ID，请按来源选择。"}
            </p>
            {revealChecks && (
              <button type="button" className="text-btn" onClick={() => {
                changeChecks(true);
                checksInput.current?.focus();
              }}>
                显示匹配的连接验证记录
              </button>
            )}
            {searchMiss && (
              <button type="button" className="text-btn" onClick={() => {
                changeSearch("");
                searchInput.current?.focus();
              }}>
                清除搜索
              </button>
            )}
          </div>
        </div>
      ) : scope != null && <div className="workspace-scope">{scope}</div>}
      <div className="workspace-conversation-layout conversation-layout">
        <aside className="workspace-conversation-list" aria-label="会话列表">
          {!auditOnly && (
            <div className="workspace-conversation-tools">
              <div className="workspace-section-heading">
                <h2>全部会话</h2>
                <span className="workspace-count">{normal.length}</span>
              </div>
              {searchField}
              {checksFilter}
            </div>
          )}
          <div className="workspace-conversation-choices" id={auditOnly ? choicesId : undefined}>
            {shown.map((conversation, index) => (
              <button
                ref={auditOnly && index === limit - auditPageSize ? firstNewRow : undefined}
                className={
                  "workspace-conversation-choice conversation-choice" +
                  (selected?.conversationId === conversation.conversationId && (selected.machineId || undefined) === (conversation.machineId || undefined)
                    ? " chosen"
                    : "")
                }
                aria-current={
                  selected?.conversationId === conversation.conversationId && (selected.machineId || undefined) === (conversation.machineId || undefined)
                    ? "true"
                    : undefined
                }
                key={conversationSourceKey(conversation)}
                onClick={() => onOpen(conversation)}
              >
                <div className="workspace-conversation-choice-icon">
                  {isVerificationConversation(conversation) ? (
                    <ShieldCheck size={17} aria-hidden="true" />
                  ) : (
                    <AgentIcon adapter={nodeFor(conversation)?.adapter} size={22} />
                  )}
                </div>
                <div className="workspace-conversation-choice-body">
                  <strong>{conversationTitle(conversation)}</strong>
                  <span>
                    {machineName(conversation.machineId)} /{" "}
                    {nodeFor(conversation)?.name || "历史 Agent"}
                  </span>
                  <small>
                    {conversation.turns} 轮 · {time(conversation.updatedAt)}
                    {conversation.historical ? " · 历史快照" : ""}
                  </small>
                </div>
              </button>
            ))}
            {remaining > 0 && (
              <div className="audit-more">
                <button type="button" className="btn" aria-controls={choicesId} onClick={() => {
                  focusNewRow.current = true;
                  setLimit(limit + auditPageSize);
                }}>
                  再显示 {Math.min(remaining, auditPageSize)} 个会话
                </button>
              </div>
            )}
            {visible.length === 0 && (auditOnly ? (
              <EmptyState compact icon={conversations.length ? Search : Inbox}
                title={!conversations.length ? "当前机器范围内还没有会话"
                  : revealChecks ? "连接验证记录已隐藏" : "没有匹配的会话"}>
                {!conversations.length ? "原生 Agent 通过 Bridge 委派的会话会显示在这里。"
                  : !revealChecks && "请检查关键词和上方机器范围。"}
              </EmptyState>
            ) : (
              <EmptyState
                compact
                icon={Search}
                title={query ? "没有匹配的会话" : "还没有会话"}
              >
                {query
                  ? "试试其他关键词。"
                  : "新建会话后，执行记录会保存在这里。"}
              </EmptyState>
            ))}
          </div>
        </aside>
        <div className="workspace-conversation-reading conversation-reading">
          {selected ? (
            <>
              <div className="workspace-conversation-content">
                <div className="workspace-conversation-heading conversation-title">
                  <div>
                    <h2>{conversationTitle(selected)}</h2>
                    <p>
                      <Monitor size={13} aria-hidden="true" />
                      {machineName(selected.machineId)}
                      <span aria-hidden="true">/</span>
                      {node?.name || "历史 Agent"}
                    </p>
                    <p>最近更新（UTC） <UtcTimestamp value={selected.updatedAt} /></p>
                    {auditOnly && <AuditConversationReference key={conversationSourceKey(selected)} id={selected.conversationId} />}
                    {auditOnly && !verification && onLocateAudit && read?.status === "ready" && read.machineId === selected.machineId && !!read.verifiedConversationNodeId && read.verifiedConversationNodeId === selected.nodeId
                      && <ConversationReferenceCopy compact records={conversations} selected={selected} showChecks={false}
                        blocked={auditSnapshotStale} />}
                  </div>
                  {verification ? (
                    <span className="ui-status ui-status-neutral">
                      <ShieldCheck size={13} aria-hidden="true" />
                      连接验证
                    </span>
                  ) : (
                    latest && <TaskStatus task={latest} />
                  )}
                </div>
                {selected.workspace && (
                  <div className="workspace-conversation-directory">
                    <Folder size={14} aria-hidden="true" />
                    <span>{selected.workspace}</span>
                  </div>
                )}
                {detailUnavailable && <div className="workspace-inline-note" role="status">
                  <div><strong>{read?.status==='loading'?'正在读取原会话':read?.status==='missing'?'未找到原会话':'会话详情暂不可用'}</strong><p>{read?.message||'只读取原会话，不会重新发送需求。'}</p></div>
                  {onReload&&read?.status!=='loading'&&<button className="text-btn" onClick={onReload}>重新读取原会话</button>}
                </div>}
                {selected.historical && (
                  <div className="workspace-inline-note" role="status">
                    <History size={16} aria-hidden="true" />
                    <span>
                      这是保留的历史快照。来源后台暂未提供实时详情；仅可查看已保存的轮次，不能继续会话。
                    </span>
                  </div>
                )}
                {verification && (
                  <div className="workspace-inline-note">
                    <ShieldCheck size={16} aria-hidden="true" />
                    <span>{auditOnly?"这是保留的连接验证记录，不代表当前任务执行。":"这是连接验证记录。请新建会话发送实际需求。"}</span>
                  </div>
                )}
                {auditOnly && !verification && !!selected.items?.length && <ConversationTurnFinder
                  key={JSON.stringify([auditDirectory, conversationSourceKey(selected), selected.nodeId])}
                  records={selected.items} adapter={node?.adapter}
                  source={selected.machineId && selected.nodeId ? {machineId:selected.machineId, conversationId:selected.conversationId, nodeId:selected.nodeId} : null}
                  locate={recordId => {
                    const targets = Array.from(renderedTurns.current?.querySelectorAll<HTMLElement>("[data-turn-record]") ?? [])
                      .filter(element => element.dataset.turnRecord === recordId);
                    if (targets.length !== 1) return false;
                    targets[0]!.focus();
                    targets[0]!.scrollIntoView({ block: "nearest" });
                    return true;
                  }} />}
                <div className="workspace-turns turns" ref={renderedTurns}>
                  {selected.items?.map((task) => {
                    const answer = renderedTurnAnswer(task, node?.adapter);
                    const recordId = auditOnly ? turnRecordId(task) : null;
                    return (
                      <article
                        className="workspace-turn turn"
                        key={task.taskId}
                        data-turn-record={recordId ?? undefined}
                        tabIndex={recordId ? -1 : undefined}
                      >
                        <div className="workspace-question user-question">
                          <div className="workspace-turn-label">
                            <span>{verification ? "系统验证" : "你"}</span>
                            <span>第 {task.turn || 1} 轮</span>
                          </div>
                          <p>
                            {verification ? "检查真实回复。" : task.message}
                          </p>
                        </div>
                        <div className="workspace-answer assistant-answer">
                          <div className="workspace-answer-meta answer-meta">
                            <AgentIcon adapter={node?.adapter} size={20} />
                            <strong>{node?.name || "Agent"}</strong>
                            <span
                              className={
                                "workspace-answer-state ui-status ui-status-" +
                                (task.waiting ? "waiting" : task.status)
                              }
                            >
                              {taskLabel(task)}
                            </span>
                            <button
                              className="text-btn"
                              onClick={() =>
                                onTask({
                                  ...task,
                                  nodeId: selected.nodeId || task.nodeId,
                                })
                              }
                            >
                              查看过程
                              <ArrowUpRight size={12} aria-hidden="true" />
                            </button>
                          </div>
                          {answer ? (
                            <pre className="workspace-answer-text network-answer">
                              {answer}
                            </pre>
                          ) : (
                            <p className="workspace-answer-placeholder">
                              {isTerminal(task)
                                ? "本轮没有可展示的回答，请查看执行过程。"
                                : "暂未收到本轮回答。"}
                            </p>
                          )}
                          {task.result?.truncated && (
                            <p className="workspace-answer-placeholder">
                              结果已截断，完整记录请查看原生 Agent。
                            </p>
                          )}
                        </div>
                      </article>
                    );
                  })}
                  {!selected.items?.length && !detailUnavailable && (
                    <EmptyState
                      compact
                      icon={MessageSquare}
                      title={selected.historical?"保留快照暂无轮次记录":"本会话尚无轮次记录"}
                    >
                      来源后台未提供可展示的轮次；可稍后重新读取原会话。
                    </EmptyState>
                  )}
                </div>
              </div>
              {!auditOnly && !verification && (
                <form
                  className="workspace-followup network-followup"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (canSend) onSend?.();
                  }}
                >
                  <label
                    className="workspace-composer-label"
                    htmlFor={composerId}
                  >
                    继续会话
                  </label>
                  <textarea
                    id={composerId}
                    aria-label="继续会话"
                    aria-describedby={
                      continuationHint ? composerId + "-hint" : undefined
                    }
                    placeholder="继续当前会话…"
                    value={followup}
                    onChange={(event) => onFollowup?.(event.target.value)}
                    rows={3}
                  />
                  <div className="workspace-composer-footer">
                    <p
                      id={composerId + "-hint"}
                      role={continuationHint ? "status" : undefined}
                    >
                      {continuationHint || "沿用当前 Agent 和原生会话上下文。"}
                    </p>
                    <button className="btn primary" disabled={!canSend}>
                      <Send size={15} aria-hidden="true" />
                      发送
                    </button>
                  </div>
                </form>
              )}
            </>
          ) : (
            <EmptyState icon={MessageSquare} title={auditOnly?"选择原会话查看审计":"选择或新建一个会话"}>
              {auditOnly?"这里保留已有会话和原生 Session 归属，不发起或续发需求。":"从左侧继续之前的工作，或新建会话发送需求。"}
            </EmptyState>
          )}
        </div>
      </div>
    </section>
  );
}
