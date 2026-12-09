import type {DetailRead} from './types';
import { BrowserSettings } from './BrowserSettings';
import {laneNames,redactedOperation,recoveryKey,type RecoveryRow,type QueryOutcome,type ManagementLane} from './management-recovery';
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {managementLabel, type ManagementRecord} from './operation-recovery';
import {
  ArrowUpRight,
  CheckCheck,
  ChevronRight,
  Circle,
  Clock3,
  Folder,
  History,
  Inbox,
  LayoutGrid,
  MessageSquare,
  Monitor,
  Palette,
  Plus,
  Power,
  RefreshCw,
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
  streamingAnswer,
  taskLabel,
  time,
} from "./api";
import type {
  AgentNode,
  Conversation,
  Journal,
  Machine,
  Preferences,
  RecoveryItem,
  Status,
  Task,
} from "./types";
import AgentIcon from "./AgentIcon";
import { UtcTimestamp } from "./UtcTimestamp";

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
  tasks: Task[];
  scope?: ReactNode;
  onOpen: (task: Task) => void;
  onNew?: () => void;
  auditOnly?: boolean;
  auditControls?: {
    search: string;
    status: ExecutionAuditStatus;
    onSearchChange: (value: string) => void;
    onStatusChange: (value: ExecutionAuditStatus) => void;
  };
}

const auditPageSize = 50;
const auditFilters = [
  { id: "all", label: "全部" },
  { id: "attention", label: "待处理" },
  { id: "active", label: "进行中" },
  { id: "finished", label: "已完成" },
  { id: "stopped", label: "失败或取消" },
] as const;

export type ExecutionAuditStatus = (typeof auditFilters)[number]["id"];

function auditGroup(task: Task): Exclude<ExecutionAuditStatus, "all"> {
  if (task.status === "unknown" || (task.waiting && !isTerminal(task))) return "attention";
  if (task.status === "succeeded") return "finished";
  if (isTerminal(task)) return "stopped";
  return "active";
}

function ExecutionAudit({ tasks, scope, machineName, nodeFor, onOpen, auditControls }: TasksPageProps) {
  const [localSearch, setLocalSearch] = useState("");
  const [localFilter, setLocalFilter] = useState<ExecutionAuditStatus>("all");
  const search = auditControls?.search ?? localSearch;
  const filter = auditControls?.status ?? localFilter;
  const setSearch = auditControls?.onSearchChange ?? setLocalSearch;
  const setFilter = auditControls?.onStatusChange ?? setLocalFilter;
  const [limit, setLimit] = useState(auditPageSize);
  const searchInput = useRef<HTMLInputElement>(null);
  const allStatuses = useRef<HTMLButtonElement>(null);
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

  const records = useMemo(() => tasks.map(task => {
    const node = nodeFor(task);
    const machine = machineName(task.machineId);
    const ids = [task.taskId, task.requestId, task.executionId, task.conversationId]
      .map(id => id?.toLocaleLowerCase());
    const fields = [task.message, node?.name || "历史 Agent", machine]
      .map(value => value?.toLocaleLowerCase());
    return {
      task, node, machine, ids, fields, group: auditGroup(task),
      updated: Date.parse(task.updatedAt) || 0,
    };
  }).sort((a, b) => b.updated - a.updated), [tasks, machineName, nodeFor]);

  const matches = useMemo(() => {
    const exact: typeof records = [];
    const partial: typeof records = [];
    const counts = { attention: 0, active: 0, finished: 0, stopped: 0 };
    const exactCounts = { ...counts };
    for (const row of records) {
      const exactId = !!query && row.ids.includes(query);
      if (exactId) {
        exact.push(row);
        exactCounts[row.group]++;
      } else if (!query || row.ids.some(id => id?.includes(query))
          || row.fields.some(field => field?.includes(query))) {
        partial.push(row);
      } else {
        continue;
      }
      counts[row.group]++;
    }
    return { rows: exact.length ? exact.concat(partial) : partial, counts, exactCounts, exactCount: exact.length };
  }, [records, query]);
  const matching = matches.rows;
  const filtered = useMemo(() => filter === "all" ? matching
    : matching.filter(row => row.group === filter), [matching, filter]);
  const shown = filtered.slice(0, limit);
  const remaining = filtered.length - shown.length;
  const hiddenExact = filter === "all" ? 0 : matches.exactCount - matches.exactCounts[filter];
  const hiddenByStatus = filtered.length === 0 && matching.length > 0;
  const searchMiss = !!query && tasks.length > 0 && matching.length === 0;

  return (
    <section className="workspace-page execution-audit">
      <div className="page-heading workspace-page-heading audit-heading">
        <h1>执行审计</h1>
        <SearchField inputRef={searchInput} value={search} onChange={changeSearch} label="搜索任务" placeholder="搜索需求、来源或任务／原请求 ID…" />
      </div>
      <div className="workspace-audit-controls">
        {scope != null && <div className="workspace-scope">{scope}</div>}
        <div className="audit-filters" role="group" aria-label="按任务状态筛选">
          {auditFilters.map(({ id, label }) => (
            <button type="button" key={id} ref={id === "all" ? allStatuses : undefined}
              aria-pressed={filter === id} onClick={() => changeFilter(id)}>
              {label}<span>{id === "all" ? matching.length : matches.counts[id]}</span>
            </button>
          ))}
        </div>
        <div className="workspace-audit-summary">
          <p role="status">
            当前机器范围内显示 {shown.length} 个任务，{remaining > 0 && `符合筛选 ${filtered.length} 个，`}共 {tasks.length} 个。
            {hiddenExact > 0 ? `当前状态隐藏了 ${hiddenExact} 个 ID 完全匹配的任务。`
              : hiddenByStatus && `其他状态有 ${matching.length} 个可显示的任务。`}
          </p>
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
      {shown.length ? (
        <div className="audit-records">
          <div className="audit-record-head" aria-hidden="true">
            <span>任务与最新结果</span><span>执行目标</span><span>状态</span><span>最近更新</span>
          </div>
          <ul id={listId} aria-label="原任务列表">
            {shown.map(({ task, node, machine }, index) => {
              const summary = task.error?.message || task.result?.message || task.waiting?.summary || task.lastSummary;
              return (
                <li key={(task.machineId || "") + ":" + task.taskId}>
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
            {!hiddenByStatus && "请检查关键词和上方机器范围。"}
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

function conversationSourceKey(conversation: Conversation) {
  return JSON.stringify([conversation.machineId || null, conversation.conversationId]);
}

export function ConversationsPage({
  auditHeadingRef,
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
    let exact: Conversation | undefined;
    let hidden = 0, hiddenExact = false;
    for (const [i, { conversation, verification }] of auditRows.rows.entries()) {
      const searchable = auditSearchFields?.[i];
      const exactId = !!query && searchable?.id === query;
      if (query && !exactId && !searchable?.id.includes(query)
          && !searchable?.fields.some(field => field.includes(query))) continue;
      if (!showChecks && verification) {
        hidden++;
        hiddenExact ||= exactId;
      } else if (exactId && !exact) {
        exact = conversation;
      } else {
        rows.push(conversation);
      }
    }
    if (exact) rows.unshift(exact);
    return { rows, hidden, hiddenExact };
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
          <div className="workspace-audit-summary">
            {checksFilter}
            <p role="status">
              当前机器范围内显示 {shown.length} 个会话，{remaining > 0 && `符合筛选 ${visible.length} 个，`}共 {conversations.length} 个。
              {hiddenExactCheck ? "连接验证筛选隐藏了 ID 完全匹配的会话。"
                : revealChecks && `有 ${hiddenChecks} 个匹配会话属于隐藏的连接验证记录。`}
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
                    {auditOnly && (
                      <p className="audit-conversation-id">
                        <span>原会话 ID</span>
                        <code>{selected.conversationId}</code>
                      </p>
                    )}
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
                <div className="workspace-turns turns">
                  {selected.items?.map((task) => {
                    const answer =
                      task.error?.message ||
                      task.result?.message ||
                      streamingAnswer(task, node?.adapter) ||
                      task.lastSummary;
                    return (
                      <article
                        className="workspace-turn turn"
                        key={task.taskId}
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

export interface SettingsPageProps {
  preferences: Preferences;
  preferencesReady?: boolean;
  snapshotReady?: boolean;
  onTheme: (theme: Preferences["theme"]) => void;
  directory: string;
  machines: Machine[];
  nodes: AgentNode[];
  journal: Journal[];
  managementJournal?: ManagementRecord[];
  managementReadError?: string;
  recoveryItems: RecoveryItem[];
  managementRows?:RecoveryRow[];
  managementOutcomes?:Record<string,QueryOutcome>;
  managementSummary?:string;
  managementQuerying?:boolean;
  onQueryManagement?:(lane:ManagementLane)=>void;
  onCleanup?:()=>void;
  machineName: (id?: string) => string;
  busy: boolean;
  managementLocked: boolean;
  managementReason?: (machineId?:string)=>string;
  machineManagementSupported: boolean;
  onRestore: (machine: Machine) => void;
  onCloseWindow: () => void;
  onStop: () => void;
  querying: boolean;
  onQuery: () => void;
}

const operationName = (operation: string) =>
  (
    ({
      verify: "连接验证",
      continue: "继续会话",
      submit: "提交任务",
    }) as Record<string, string>
  )[operation] || operation;

export function SettingsPage({
  preferences,
  preferencesReady = true,
  snapshotReady = true,
  onTheme,
  directory,
  machines,
  nodes,
  journal,
  managementJournal: legacyManagementJournal = [],
  managementReadError = '',
  recoveryItems,
  managementRows=[],managementOutcomes={},managementSummary='',managementQuerying=false,onQueryManagement,
  onCleanup,
  machineName,
  busy,
  managementLocked,
  managementReason,
  machineManagementSupported,
  onRestore,
  onCloseWindow,
  onStop,
  querying,
  onQuery,
}: SettingsPageProps) {
  const managementJournal=legacyManagementJournal.filter(record=>!managementRows.some(row=>row.lane===record.lane&&row.operationId===record.operationId));
  const activeMachines = machines.filter((machine) => !machine.removed);
  const activeNodes = nodes.filter(
    (node) =>
      !node.removed &&
      !machines.find((machine) => machine.machineId === node.machineId)
        ?.removed,
  );
  const removed = machines.filter((machine) => machine.removed);

  return (
    <section className="workspace-page workspace-settings">
      <div className="page-heading workspace-page-heading">
        <div>
          <h1>设置</h1>
        </div>
        {preferences.version && (
          <span className="workspace-version">
            AgentBridge v{preferences.version}
          </span>
        )}
      </div>
      <div className="settings-grid">
        <section
          className="settings-card network-relations"
          aria-labelledby="settings-appearance"
        >
          <div className="settings-card-heading">
            <Palette size={19} aria-hidden="true" />
            <div>
              <h2 id="settings-appearance">外观</h2>
            </div>
          </div>
          <div className="settings-row">
            <div>
              <label htmlFor="workspace-theme">
                <strong>主题</strong>
              </label>
            </div>
            <select
              id="workspace-theme"
              className="settings-theme-select"
              value={preferences.theme}
              disabled={busy || !preferencesReady}
              onChange={(event) =>
                onTheme(event.target.value as Preferences["theme"])
              }
            >
              <option value="system">跟随系统</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </div>
        </section>
        <section
          className="settings-card network-relations"
          aria-labelledby="settings-connections"
        >
          <div className="settings-card-heading">
            <Monitor size={19} aria-hidden="true" />
            <div>
              <h2 id="settings-connections">连接状态</h2>
            </div>
          </div>
          <dl className="settings-facts">
            <div>
              <dt>机器</dt>
              <dd>
                {snapshotReady ? <>
                  {activeMachines.length} 台
                  <span>{activeMachines.filter((machine) => machine.online).length} 台在线</span>
                </> : "待读取"}
              </dd>
            </div>
            <div>
              <dt>Agent 节点</dt>
              <dd>
                {snapshotReady ? <>
                  {activeNodes.length} 个
                  <span>{activeNodes.filter((node) => node.connected).length} 个已接入</span>
                </> : "待读取"}
              </dd>
            </div>
            <div className="settings-fact-wide">
              <dt>桌面数据</dt>
              <dd>
                <code>{directory || "尚未读取到数据目录"}</code>
              </dd>
            </div>
          </dl>
          {snapshotReady && !machineManagementSupported && (
            <div className="workspace-inline-note" role="status">
              <Circle size={15} aria-hidden="true" />
              <span>
                当前后台不支持机器管理。请在“后台运行”停止旧后台并重新打开新版程序。
              </span>
            </div>
          )}
        </section>
        {snapshotReady && <BrowserSettings machines={machines} directory={directory}/>}
        <section
          className="settings-card network-relations"
          aria-labelledby="settings-background"
        >
          <div className="settings-card-heading">
            <Power size={19} aria-hidden="true" />
            <div>
              <h2 id="settings-background">后台运行</h2>
            </div>
          </div>
          <div className="settings-row">
            <div>
              <strong>关闭桌面窗口</strong>
              <span>后台继续管理连接，重新打开程序可查看原任务和历史。</span>
            </div>
            <button className="btn" disabled={busy} onClick={onCloseWindow}>
              仅关闭窗口
            </button>
          </div>
          <div className="settings-row">
            <div>
              <strong>停止后台并退出</strong>
              <span>
                断开本机协调通道。远端已接收的任务继续执行，重开后查询原记录。
              </span>
            </div>
            <button
              className="btn settings-stop-button"
              disabled={busy}
              onClick={onStop}
            >
              停止后台并退出
            </button>
          </div>
          <p className="settings-footnote">
            升级后如仍连接旧后台，停止后台并重新打开新版程序，才会启动新版后台。
          </p>
        </section>
        <section
          className={
            "settings-card settings-recovery" +
            (journal.length || managementJournal.length || managementRows.length ? " pending-operations" : "")
          }
          aria-labelledby="settings-recovery"
        >
          <div className="settings-card-heading">
            <ShieldCheck size={19} aria-hidden="true" />
            <div>
              <h2 id="settings-recovery">未确认操作</h2>
            </div>
            <span className="workspace-count">{snapshotReady ? journal.length + managementJournal.length + managementRows.length : "—"}</span>
          </div>
          {managementReadError && <p role="status">管理台账暂时无法读取：{managementReadError}。现有原操作继续保留。</p>}
          {onCleanup && journal.length + managementJournal.length + managementRows.length > 0 && <div className="settings-card-footer">
            <p>清理会核对原结果，解除确定失败的占位并保留失败历史。执行结果仍未知的操作继续保留，可查看下方原因。</p>
            <button className="btn" disabled={busy || querying || managementQuerying} onClick={onCleanup}>{querying ? '正在核对并清理…' : '清理已失败操作'}</button>
          </div>}
          {!snapshotReady ? <p role="status">后台记录尚未读取。</p> : journal.length + managementJournal.length > 0 ? (
            <>
              <div className="settings-pending-list">
                {managementJournal.map(record => <article className="settings-pending" key={record.lane+':'+record.operationId}>
                  <div className="settings-pending-heading"><strong>{managementLabel(record)}</strong>{record.time && <time dateTime={record.time}>{time(record.time)}</time>}</div>
                  <span className="settings-pending-source">{record.machineId ? machineName(record.machineId) : record.lane==='relation' ? '协作授权' : record.lane==='layout' ? '关系图' : '来源待核对'}{record.nodeId ? ' · '+(nodes.find(node=>node.nodeId===record.nodeId)?.name || '原 Agent') : ''}</span>
                  <p>{record.reason || '正在只读核对原管理操作；不会重新接入、断开或重发任务。'}</p>
                  <code className="settings-recovery-code">{record.operationId}</code>
                </article>)}
                {journal.map((record) => {
                  const item = recoveryItems.find(
                    (recovery) =>
                      recovery.id === record.id &&
                      recovery.machineId === record.machineId,
                  );
                  return (
                    <article
                      className="settings-pending"
                      key={record.machineId + ":" + record.id}
                    >
                      <div className="settings-pending-heading">
                        <strong>{operationName(record.op)}</strong>
                        <time dateTime={record.time}>{time(record.time)}</time>
                      </div>
                      <span className="settings-pending-source">
                        {machineName(record.machineId)}
                      </span>
                      <p>
                        {item
                          ? item.reason
                          : "正在只读核对原请求；不会重复发送。"}
                      </p>
                      {item && (
                        <code className="settings-recovery-code">
                          {item.code}
                        </code>
                      )}
                    </article>
                  );
                })}
              </div>
              <div className="settings-card-footer">
                <p>原回应未知时，执行资源继续保留占位；管理操作单独核对，扫描与查看工具仍可使用。</p>
                <button
                  className="btn"
                  disabled={busy || querying}
                  onClick={onQuery}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  {querying ? "正在查询原请求…" : "查询原请求"}
                </button>
              </div>
            </>
          ) : managementRows.length?null:(
            <div className="settings-clear-state">
              <CheckCheck size={20} aria-hidden="true" />
              <div>
                <strong>{managementReadError ? '执行请求无未确认项，管理状态待读取' : '当前没有未确认操作'}</strong>
              </div>
            </div>
          )}
          {managementRows.length>0&&<div className="settings-pending-list">
            <p>任务 {journal.length} 项 · 节点 {managementRows.filter(r=>r.lane==='node').length} 项 · 机器 {managementRows.filter(r=>r.lane==='machine').length} 项 · 授权 {managementRows.filter(r=>r.lane==='relation').length} 项 · 布局 {managementRows.filter(r=>r.lane==='layout').length} 项</p>
            {managementSummary&&<p role="status">{managementSummary}</p>}
            {managementRows.map(row=>{const result=managementOutcomes[recoveryKey(row)],action=String(row.params.action||row.method||'管理'),safeCode=row.error?.code&&/^[A-Z][A-Z0-9_]{0,63}$/.test(row.error.code)?row.error.code:undefined;return <article className="settings-pending" key={recoveryKey(row)}>
              <div className="settings-pending-heading"><strong>{laneNames[row.lane]} · {({attach:'接入',disconnect:'断开',remove:'移除'} as Record<string,string>)[action]||laneNames[row.lane]}</strong><time>{row.time?time(row.time):'历史时间未记录'}</time></div>
              <span>{machineName(typeof row.params.machineId==='string'?row.params.machineId:machines.find(m=>m.connectionId&&m.connectionId===row.params.connectionId)?.machineId)} · {nodes.find(n=>n.nodeId===row.params.nodeId)?.name||laneNames[row.lane]} · {redactedOperation(row.operationId)}</span>
              {safeCode&&<code>{safeCode}</code>}
              <p>{result?.message||'原回应未确认，记录继续保留；只查询原操作。'}</p>
              {result&&<small>上次查询：{time(result.at)}{result.code?' · '+result.code:''}</small>}
            </article>;})}
            {(['node','machine','relation','layout'] as ManagementLane[]).filter(lane=>managementRows.some(row=>row.lane===lane)).map(lane=><button key={lane} className="btn" disabled={busy||managementQuerying} onClick={()=>onQueryManagement?.(lane)}>{managementQuerying?'正在查询原管理操作…':{node:'查询原节点操作',machine:'查询原机器操作',relation:'查询原授权操作',layout:'查询原布局操作'}[lane]}</button>)}
          </div>}
        </section>
        {removed.length > 0 && (
          <section
            className="settings-card network-relations"
            aria-labelledby="settings-removed"
          >
            <div className="settings-card-heading">
              <History size={19} aria-hidden="true" />
              <div>
                <h2 id="settings-removed">已移除机器</h2>
              </div>
            </div>
            {removed.map((machine) => (
              <div className="settings-row" key={machine.machineId}>
                <div>
                  <strong>{machine.name}</strong>
                  <span>历史保留</span>
                </div>
                <button
                  className="btn"
                  disabled={
                    (managementReason?!!managementReason(machine.machineId):managementLocked) ||
                    !machineManagementSupported ||
                    !machine.connectionId
                  }
                  onClick={() => onRestore(machine)}
                >
                  恢复机器 · {machine.name}
                </button>
              </div>
            ))}
          </section>
        )}
      </div>
    </section>
  );
}
