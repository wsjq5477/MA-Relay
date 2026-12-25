import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  SlidersHorizontal,
  Bot,
  Crown,
  GitBranch,
  Monitor,
  MoreHorizontal,
  Plus,
  Plug,
  Pencil,
  RefreshCw,
  Search,
  Server,
  Terminal,
} from "lucide-react";
import { sshStageLabel, sshTransferSize } from "./AddMachineDialog";
import { time } from "./api";
import AgentIcon from "./AgentIcon";
import AgentCapabilityComparison from "./AgentCapabilityComparison";
import { favoriteKey, useInventoryFavorites } from "./inventory-favorites";
import { LocalAgentAliasEditor, localAgentAliasKey, useLocalAgentAliases } from "./local-agent-alias";
import {sshNodeState} from './ssh-node-state';
import { toolLabel } from "./agent-tools";
import {canExecuteNode,connectionCapabilitySummary,dshServicePendingLabel} from "./connection-capabilities";
import type { NodeAction } from "./node-management";
import type { AgentNode, Collaboration, Machine } from "./types";
import "./unified-agents.css";

type MachineAction =
  | "scan"
  | "disconnect"
  | "reconnect"
  | "details"
  | "edit"
  | "remove"
  | "daemon";
type Tone = "success" | "neutral" | "warning" | "danger";
const transferPhaseNames: Record<string, string> = {
  uploading: "正在上传",
  extracting: "正在解包",
  verifying: "正在校验",
};

interface Props {
  machines: Machine[];
  nodes: AgentNode[];
  relation: Collaboration;
  filter: string;
  directory: string;
  machineScopeUnavailable?: boolean;
  query: string;
  busy: boolean;
  executionLocked?: boolean;
  metadataBusy: boolean;
  stale?: boolean;
  managementReason?: (machineId:string,nodeId?:string)=>string;
  executionReason?: (machineId?:string,nodeId?:string)=>string;
  managementSupported: boolean;
  machineManagementSupported: boolean;
  daemonManagementSupported: boolean;
  blocked: (machineId?: string, nodeId?: string) => boolean;
  start?: (node: AgentNode) => void;
  configurationOnly?: boolean;
  compact?: boolean;
  compactSearch?: ReactNode;
  compactMachineFilters?: ReactNode;
  attach: (id: string, machineId?: string) => void;
  nodeAction: (node: AgentNode, action: NodeAction) => void;
  addAgent: (machine: Machine) => void;
  machineAction: (machine: Machine, action: MachineAction, returnFocus?: HTMLElement) => void;
  openSettings?: () => void;
  openAgentAudit?: (node: AgentNode, machineName: string) => void;
  locatedAgent?: { machineId: string; nodeId: string } | null;
  onClearLocate?: () => void;
  configure?: (node: AgentNode) => void;
}

function machineObservationWarning(machine: Machine) {
  if (machine.kind !== "ssh" || machine.removed) return "";

  const stage = machine.connectionState ?? machine.stage;
  if (machine.online === true && (stage === "disconnected" || stage === "disconnected_manual")) {
    return "在线标记与断开记录不一致";
  }
  if (machine.online === false && stage === "online") {
    return "离线标记与在线阶段不一致";
  }
  return "";
}

const machineKind = (machine: Machine) =>
  machine.kind === "windows"
    ? "Windows 本机"
    : machine.kind === "wsl"
      ? `WSL · ${machine.distribution || "Linux"}`
      : machine.kind === "ssh"
        ? "SSH · Linux"
        : "Linux 本机";

function nodeState(node: AgentNode): {
  label: string;
  tone: Tone;
  needsAttention?: boolean;
} {
  const ssh=sshNodeState(node);if(ssh)return {label:ssh,tone:node.errorCode?'warning':'neutral'};
  if (!node.online) return { label: "机器离线", tone: "neutral" };
  if (node.status === "upgrade_required")
    return { label: "后台需要升级", tone: "warning", needsAttention: true };
  if (node.status === "version_incompatible")
    return { label: "版本不兼容，需要 OpenCode 2.x", tone: "danger", needsAttention: true };
  if (node.status === "needs_check")
    return { label: "需要检查原生 API", tone: "warning", needsAttention: true };
  if (node.status === "configuration_required")
    return { label: dshServicePendingLabel, tone: "neutral", needsAttention: true };
  if (node.status === "tool_error")
    return { label: "工具检查异常", tone: "danger", needsAttention: true };
  if (!canExecuteNode(node))
    return { label: "尚未支持执行", tone: "neutral" };
  if (!node.connected)
    return {
      label: "已发现，待接入",
      tone: "neutral",
      needsAttention: node.status === "discovered",
    };
  if (node.unconfirmed || node.uncertain)
    return { label: "原执行待核对", tone: "warning" };
  if (node.waiting) return { label: "等待你处理", tone: "warning" };
  if (node.busy) return { label: "正在工作", tone: "success" };
  if (node.lastError) return { label: "最近执行失败", tone: "danger" };
  return node.available
    ? { label: "可开始会话", tone: "success" }
    : { label: "暂不可执行", tone: "neutral" };
}

const routineCardsPerBatch = 12;

type AdapterOption = {
  value: string;
  label: string;
  id?: string;
};

const allAdapters: AdapterOption = {
  value: "all",
  label: "全部适配器",
};

const unknownAdapter: AdapterOption = {
  value: "unknown",
  label: "适配器未知",
};

function inventoryAdapter(node: AgentNode): AdapterOption {
  const id = node.adapter;
  if (typeof id !== "string" || !id.trim()) return unknownAdapter;

  const label = toolLabel(id);
  return {
    value: `adapter:${id}`,
    label: typeof label === "string" && label.trim() ? label : id,
    id,
  };
}

export default function MachineInventory(props: Props) {
  const located = props.locatedAgent;
  const favorites = useInventoryFavorites(props.directory);
  const aliases = useLocalAgentAliases(props.directory);
  const favoriteButton = useRef<HTMLButtonElement>(null);
  const [favoriteView, setFavoriteView] = useState({ directory: props.directory, filtered: false });
  useEffect(() => {
    if (favoriteView.directory !== props.directory) setFavoriteView({ directory: props.directory, filtered: false });
  }, [favoriteView.directory, props.directory]);
  const onlyFavorites = !located && !favorites.unavailable && favoriteView.directory === props.directory && favoriteView.filtered;
  const favoriteKeys = new Set(favorites.favorites.map(favoriteKey));
  const pairCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of props.nodes) {
      const key = favoriteKey(node);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [props.nodes]);
  function aliasFor(node: AgentNode) {
    return !node.supersededBy && pairCounts.get(favoriteKey(node)) === 1
      ? aliases.labels.get(localAgentAliasKey(node)) || "" : "";
  }
  function showAliasEditor(node: AgentNode) {
    return !located && aliases.readable && !node.supersededBy &&
      pairCounts.get(favoriteKey(node)) === 1;
  }
  const [aliasEditMatch, setAliasEditMatch] = useState<{ scope: string; key: string } | null>(null);
  const locationRef = useRef<HTMLElement>(null);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const effectiveAttention = !located && attentionOnly;
  useEffect(() => {
    if (!located) return;
    const tick = requestAnimationFrame(() => {
      locationRef.current?.focus({ preventScroll: true });
      locationRef.current?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(tick);
  }, [located]);
  const [adapterFilter, setAdapterFilter] = useState<AdapterOption>(allAdapters);
  const adapterSelect = useRef<HTMLSelectElement>(null);
  const adapterActive = adapterFilter.value !== allAdapters.value;
  const revealKey = JSON.stringify([
    props.directory,
    props.filter,
    adapterFilter.value,
    onlyFavorites,
  ]);
  const [reveal, setReveal] = useState(() => ({key: revealKey, limits: new Map<string, number>()}));
  const [focusedCardId, setFocusedCardId] = useState<string | null>(null);
  useEffect(() => {
    setReveal(previous => previous.key === revealKey ? previous : {key: revealKey, limits: new Map()});
  }, [revealKey]);
  const menuRoot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      for (const menu of menuRoot.current?.querySelectorAll<HTMLDetailsElement>(
        ".inventory-menu[open]",
      ) || []) {
        if (!menu.contains(event.target as Node)) menu.open = false;
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const menus = Array.from(
        menuRoot.current?.querySelectorAll<HTMLDetailsElement>(
          ".inventory-menu[open]",
        ) || [],
      );
      if (!menus.length) return;
      event.preventDefault();
      event.stopPropagation();
      const focused =
        menus.find((menu) => menu.contains(document.activeElement)) ||
        menus.at(-1)!;
      for (const menu of menus) menu.open = false;
      focused.querySelector<HTMLElement>("summary")?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);
  const search = located ? "" : props.query.trim();
  const query = search.toLocaleLowerCase();
  const [, identifierPrefix, identifier] = /^(machine-id|agent-id):\s*(.*)$/i.exec(search) ?? [];
  const identifierKind = identifierPrefix?.toLowerCase();
  const aliasEditScope = JSON.stringify([revealKey, query, effectiveAttention]);
  useEffect(() => { setAliasEditMatch(null); }, [aliasEditScope]);
  const machines = useMemo(
    () => props.machines.filter((machine) => !machine.removed),
    [props.machines],
  );
  const ownedByMachine = useMemo(() => {
    const index = new Map<string, AgentNode[]>();
    for (const node of props.nodes) {
      if (node.removed) continue;
      const owned = index.get(node.machineId);
      if (owned) owned.push(node);
      else index.set(node.machineId, [node]);
    }
    return index;
  }, [props.nodes]);
  const adapterOptions = useMemo(() => {
    const options = new Map<string, AdapterOption>();
    for (const machine of machines) {
      for (const node of ownedByMachine.get(machine.machineId) ?? []) {
        const option = inventoryAdapter(node);
        options.set(option.value, option);
      }
    }

    const labelCounts = new Map<string, number>();
    const named = [...options.values()].filter(
      (option) => option.id !== undefined,
    );
    for (const { label } of named) {
      labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
    }
    const namedOptions = named
      .map((option) =>
        (labelCounts.get(option.label) ?? 0) > 1
          ? { ...option, label: `${option.label} (${option.id})` }
          : option,
      )
      .sort(
        (left, right) =>
          left.label.localeCompare(right.label) ||
          left.value.localeCompare(right.value),
      );

    return [
      allAdapters,
      ...namedOptions,
      ...(options.has(unknownAdapter.value) ? [unknownAdapter] : []),
    ];
  }, [machines, ownedByMachine]);

  const selectedAdapterMissing = !adapterOptions.some(
    (option) => option.value === adapterFilter.value,
  );

  const scopedMachines = machines.filter(
    (machine) =>
      (!located || machine.machineId === located.machineId) &&
      (props.filter === "all" || machine.machineId === props.filter),
  );
  const scopedGroups = scopedMachines
    .map((machine) => {
      const owned = ownedByMachine.get(machine.machineId) ?? [];
      const matchesMachine =
        identifierKind === "machine-id"
          ? machine.machineId === identifier
          : !identifierKind &&
            (!query ||
              [
                machine.name,
                machineKind(machine),
                machine.platform,
                machine.host,
                machine.distribution,
              ].some((value) => value?.toLocaleLowerCase().includes(query)));
      const scoped = owned
        .filter((node) => {
          if (located) return node.machineId === located.machineId && node.nodeId === located.nodeId;
          if (onlyFavorites && (!favoriteKeys.has(favoriteKey(node)) || node.supersededBy || pairCounts.get(favoriteKey(node)) !== 1)) return false;
          const adapter = inventoryAdapter(node);
          if (adapterActive && adapter.value !== adapterFilter.value) {
            return false;
          }

          if (matchesMachine) return true;
          if (identifierKind) {
            return identifierKind === "agent-id" && node.nodeId === identifier;
          }
          if (aliasEditMatch?.scope === aliasEditScope &&
              aliasEditMatch.key === localAgentAliasKey(node) && showAliasEditor(node)) return true;
          return [node.name, aliasFor(node), adapter.id, adapter.label, node.version, node.executable]
            .some((value) => value?.toLocaleLowerCase().includes(query));
        })
        .map((node) => ({ node, state: nodeState(node) }));
      const sshState = machine.connectionState || machine.stage;
      const recordedOnline = machine.online &&
        (machine.kind !== "ssh" || !sshState || sshState === "online");
      const attention = recordedOnline
        ? scoped.filter(({ node, state }) =>
            state.needsAttention &&
            node.online &&
            node.status !== "offline" &&
            (!node.connectionState || node.connectionState === "online"),
          )
        : [];
      return {
        machine,
        owned,
        scoped,
        attention,
        matches: onlyFavorites ? scoped.length > 0 : matchesMachine || scoped.length > 0,
      };
    })
    .filter((group) => group.matches);

  const scopeCount = scopedGroups.reduce((count, group) => count + group.scoped.length, 0);
  const attentionCount = scopedGroups.reduce((count, group) => count + group.attention.length, 0);
  const roles = new Set(props.relation.memberIds);
  if (props.relation.leaderId) roles.add(props.relation.leaderId);
  const groups = (effectiveAttention ? scopedGroups.filter(group => group.attention.length > 0) : scopedGroups).map(group => {
    const matching = effectiveAttention ? group.attention : group.scoped;
    const limit = (reveal.key === revealKey ? reveal.limits.get(group.machine.machineId) : undefined) ?? routineCardsPerBatch;
    let regular = 0;
    const visible = props.compact || query || attentionOnly || props.stale || matching.length <= limit ? matching : matching.filter(({node, state}) => {
      const needsImmediateView = !node.online || !node.connected || !node.available || !node.healthy ||
        state.needsAttention || state.tone !== "success" || node.busy || node.waiting || node.unconfirmed ||
        node.uncertain || !!node.activeTasks || !!node.error || !!node.errorCode || !!node.lastError || roles.has(node.nodeId) ||
        node.nodeId === focusedCardId || !!props.managementReason?.(node.machineId, node.nodeId) || props.blocked(node.machineId, node.nodeId);
      if (needsImmediateView) return true;
      return regular++ < limit;
    });
    const unrevealed = matching.length - visible.length;
    return {...group, visible, unrevealed, showReveal: !props.compact && !query && !attentionOnly && !props.stale && (unrevealed > 0 || limit > routineCardsPerBatch)};
  });
  const mountedCount = groups.reduce((count, group) => count + group.visible.length, 0);
  const matchingCount = attentionOnly ? attentionCount : scopeCount;
  const noSearchMatches = query.length > 0 && scopedGroups.length === 0;
  const adapterEmpty = !located && adapterActive && scopeCount === 0;
  const canClearAgentFilters =
    !located && !props.machineScopeUnavailable && mountedCount === 0 &&
    (adapterActive || effectiveAttention || onlyFavorites) &&
    identifierKind === "agent-id" && !!identifier &&
    scopedMachines.some((machine) =>
      ownedByMachine.get(machine.machineId)?.some((node) => node.nodeId === identifier),
    );
  const showDefaultEmpty = !props.machineScopeUnavailable && !canClearAgentFilters;

  useLayoutEffect(() => {
    const select = adapterSelect.current;
    if (!adapterActive || !focusedCardId || !select) return;

    const document = select.ownerDocument;
    if (!document.hasFocus() || document.activeElement !== document.body) return;

    const focusedCardStillVisible = groups.some((group) =>
      group.visible.some(({ node }) => node.nodeId === focusedCardId),
    );
    if (!focusedCardStillVisible) select.focus({ preventScroll: true });
  }, [adapterActive, focusedCardId, groups]);

  return (
    <div
      ref={menuRoot}
      className={"inventory-list" + (props.compact ? " unified-agents" : "")}
      aria-label="机器与 Agent 列表"
      onFocusCapture={event => setFocusedCardId(event.target.closest<HTMLElement>("[data-inventory-node-id]")?.dataset.inventoryNodeId ?? null)}
      onBlurCapture={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) setFocusedCardId(null); }}
      onClick={(event) => {
        const summary = (event.target as Element).closest('summary');
        const menu = summary?.parentElement;
        if(menu instanceof HTMLDetailsElement && menu.classList.contains('inventory-menu')) {
          event.preventDefault();
          const open = !menu.open;
          for(const other of menuRoot.current?.querySelectorAll<HTMLDetailsElement>('.inventory-menu[open]')||[]) other.open = false;
          menu.open = open;
          return;
        }
        const button = (event.target as Element).closest("button");
        if (button && !button.disabled && !button.closest(".inventory-alias-editor"))
          button.closest("details.inventory-menu")?.removeAttribute("open");
      }}
    >
      {props.compact && <div className="compact-inventory-search"><span>{located ? "正在定位原 Agent" : scopeCount+" 个 Agent"}{props.stale ? " · 上次记录" : ""}</span>{props.compactSearch}</div>}
      {located ? <div className="inventory-status-filter">
        <p role="status">仅显示原 Agent，清单筛选未改变。</p>
        <button className="text-btn" type="button" onClick={props.onClearLocate}>返回清单筛选结果</button>
      </div> : (() => {
        const FiltersContainer = props.compact ? "details" : Fragment;
        return <FiltersContainer>{props.compact && <summary className="compact-filter-trigger"><SlidersHorizontal size={13}/> 筛选{adapterActive || attentionOnly || onlyFavorites || props.filter!=="all" ? " · 已筛选" : ""}</summary>}
        {props.compact && props.compactMachineFilters}
        <div className="inventory-status-filter">
        <label className="inventory-adapter-filter">
          Agent 类型{" "}
          <select aria-label="Agent 类型"
            ref={adapterSelect}
            value={adapterFilter.value}
            onChange={(event) => {
              const value = event.currentTarget.value;
              const option = adapterOptions.find((item) => item.value === value);
              if (option) setAdapterFilter(option);
            }}
          >
            {adapterOptions.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
            {selectedAdapterMissing && (
              <option key={adapterFilter.value} value={adapterFilter.value}>
                {adapterFilter.label}（清单中暂无记录）
              </option>
            )}
          </select>
        </label>
        <div className="ui-segmented inventory-status-options" role="group" aria-label="Agent 状态筛选">
          <button type="button" aria-pressed={!attentionOnly} onClick={() => setAttentionOnly(false)}>
            全部状态
          </button>
          <button type="button" aria-pressed={attentionOnly} onClick={() => setAttentionOnly(true)}>
            待设置或异常
          </button>
        </div>
        <button type="button" className="btn small" ref={favoriteButton} aria-pressed={onlyFavorites}
          disabled={favorites.unavailable} onClick={() => setFavoriteView({directory: props.directory, filtered: !onlyFavorites})}>仅显示收藏</button>
        {favorites.message && <p role="status">{favorites.message}</p>}
        {props.directory && favorites.unavailable && <p>本机收藏不可读，未修改原记录。</p>}
        <p role="status">
          显示 {mountedCount} / {scopeCount} 个 Agent，
          {mountedCount < matchingCount && <>匹配 {matchingCount} 个，</>}
          {attentionCount} 个有待设置或异常记录。
        </p>
        <p className="inventory-status-source">
          “待设置或异常”仅匹配清单中在线的机器与 Agent。
          {props.stale && "依据上次读取的清单，当前状态可能已变化。"}
        </p>
      </div></FiltersContainer>;
      })()}
      {!located && !props.compact && <AgentCapabilityComparison key={JSON.stringify([props.directory, props.filter])} machines={props.machines} nodes={props.nodes} filter={props.filter} unavailable={props.machineScopeUnavailable} stale={props.stale} />}
      {canClearAgentFilters && (
        <div className="inventory-status-source">
          <p role="status">当前类型、状态或收藏筛选隐藏了按 ID 找到的 Agent。</p>
          <button className="text-btn" type="button" onClick={() => {
            setAdapterFilter(allAdapters);
            setAttentionOnly(false);
            setFavoriteView({ directory: props.directory, filtered: false });
            adapterSelect.current?.focus();
          }}>
            清除 Agent 筛选
          </button>
        </div>
      )}
      {showDefaultEmpty && adapterEmpty && (
        <p className="inventory-status-source" role="status">当前类型筛选没有匹配的 Agent。选择「全部适配器」可查看其他类型。</p>
      )}
      {onlyFavorites && showDefaultEmpty && !adapterEmpty && !groups.length && <p role="status">当前机器范围和筛选下没有收藏的 Agent。</p>}
      {!onlyFavorites && showDefaultEmpty && !adapterEmpty && !groups.length && (
        <div className="ui-empty inventory-empty" role={attentionOnly ? undefined : "status"}>
          {attentionOnly || query ? <Search size={26} /> : <Monitor size={26} />}
          <h2>
            {noSearchMatches
              ? "没有匹配的机器或 Agent"
              : attentionOnly ? "没有匹配的待设置或异常记录" : "从一台机器开始"}
          </h2>
          <p>
            {noSearchMatches
              ? <><span>试试机器名称、Agent 名称或安装位置。</span> 按 ID 查找时，在 ID 前加 <code>machine-id:</code> 或 <code>agent-id:</code>。</>
              : attentionOnly
                ? "选择“全部状态”可清除状态筛选。"
                : "本机工具会在扫描后出现在这里，也可以添加一台 Linux 机器。"}
          </p>
        </div>
      )}
      {groups.map(({ machine, owned, visible, unrevealed, showReveal }) => {
        const metadataReason=props.managementReason?.(machine.machineId)??(props.metadataBusy?"原管理操作进行中或待核对。":"");
        const MachineIcon =
          machine.kind === "windows"
            ? Monitor
            : machine.kind === "wsl"
              ? Terminal
              : Server;
        const machineEditLocked =
          props.busy ||
          props.executionLocked ||
          !!metadataReason ||
          !props.machineManagementSupported ||
          !machine.online ||
          !!machine.busy ||
          props.blocked(machine.machineId) ||
          owned.some((node) => node.busy);
        const machineStatus = machine.online
          ? "在线"
          : machine.kind === "ssh"
            ? sshStageLabel(machine.connectionState || machine.stage)
            : "离线";
        const maintenance = machine.daemonMaintenance;
        const observationWarning = machineObservationWarning(machine);
        const upgradeReceipt =
          machine.kind === "ssh" &&
          (maintenance?.action === "upgrade" || maintenance?.action === "replace")
            ? maintenance
            : undefined;
        let maintenanceLabel = maintenance?.state === "unknown" ? "原操作待核对" : "";
        if (upgradeReceipt) {
          const action = upgradeReceipt.action === "replace" ? "替换" : "升级";
          if (upgradeReceipt.state === "rejected") {
            maintenanceLabel = upgradeReceipt.error?.code === "DAEMON_BUSY"
              ? `上次${action}因忙碌未执行`
              : `上次${action}未完成`;
          } else if (upgradeReceipt.state === "confirmed") {
            const online = !props.stale && machine.online &&
              (machine.connectionState ?? machine.stage) === "online";
            maintenanceLabel = `${action}已确认，${online ? "当前在线" : "重连未确认"}`;
          } else {
            maintenanceLabel = `${action}待核对`;
          }
        }

        return (
          <section
            className="inventory-machine"
            key={machine.machineId}
            aria-label={machine.name}
          >
            <header className="inventory-machine-head">
              <div className="inventory-machine-icon">
                <MachineIcon size={20} />
              </div>
              <div className="inventory-machine-title">
                <div className="inventory-machine-name">
                  <h2>{machine.name}</h2>
                  <span
                    className="ui-status"
                    data-tone={
                      props.stale ? "neutral" : props.compact && observationWarning ? "warning" : machine.online
                        ? "success"
                        : machine.error
                          ? "danger"
                          : "neutral"
                    }
                  >
                    {props.stale ? "状态待刷新" : props.compact && observationWarning ? "连接待核对" : machineStatus}
                  </span>
                </div>
                <div className="inventory-machine-meta">
                  <span>{machineKind(machine)}</span>
                  {observationWarning && (
                    <span className="ui-status" data-tone="warning">
                      {props.stale ? `上次记录：${observationWarning}` : observationWarning}
                    </span>
                  )}
                  <span>
                    {visible.length === owned.length
                      ? `${owned.length} 个 Agent`
                      : `${visible.length} / ${owned.length} 个 Agent`}
                  </span>
                  {machine.kind === "wsl" && machine.parentMachineId && (
                    <span>
                      宿主{" "}
                      {machines.find(
                        (item) => item.machineId === machine.parentMachineId,
                      )?.name || "Windows"}
                    </span>
                  )}
                </div>
                {maintenanceLabel && (
                  <button
                    className="text-btn"
                    type="button"
                    style={{ maxWidth: "100%", whiteSpace: "normal", overflowWrap: "anywhere" }}
                    onClick={() => props.machineAction(machine, "daemon")}
                  >
                    {maintenanceLabel} · 查看
                  </button>
                )}
              </div>
              <div className="inventory-machine-actions">
                <button
                  className="btn small"
                  title="只检查已安装工具，不重发原请求"
                  disabled={props.busy || !machine.online || (props.compact && props.stale)}
                  onClick={() => props.machineAction(machine, "scan")}
                  aria-label={`重新扫描 · ${machine.name}`}
                >
                  <RefreshCw size={14} />
                  扫描
                </button>
                <button
                  className="btn small"
                  title="查看可添加的工具；待核对操作仍限制实际接入"
                  disabled={props.busy}
                  onClick={() => props.addAgent(machine)}
                  aria-label={`添加 Agent · ${machine.name}`}
                >
                  <Plus size={14} />
                  添加 Agent
                </button>
                {props.compact && machine.kind === "ssh" && !machine.online && <button className="btn small" disabled={props.busy || !!metadataReason || props.stale} title={metadataReason || "重新连接原机器"} onClick={event => props.machineAction(machine, "reconnect", event.currentTarget)}>重连</button>}
                {(!props.compact || machine.kind==="ssh") && <details className="inventory-menu">
                  <summary aria-label={`${machine.name} 的更多操作`}>
                    <MoreHorizontal size={18} />
                  </summary>
                  <div className="inventory-menu-content">
                    <p className="inventory-menu-caption">
                      {machine.platform}
                      {machine.lastSyncedAt
                        ? ` · 同步于 ${time(machine.lastSyncedAt)}`
                        : ""}
                    </p>
                    {machine.kind === "ssh" && (
                      <>
                        <button
                          disabled={props.busy}
                          onClick={(event) => props.machineAction(
                            machine, "details",
                            event.currentTarget.closest("details")?.querySelector("summary") ?? undefined,
                          )}
                        >
                          连接详情
                        </button>
                        {(!props.compact || machine.online) && <button
                          title={metadataReason}
                          disabled={
                            props.busy ||
                            !!metadataReason ||
                            (machine.online && !!machine.busy)
                          }
                          onClick={(event) =>
                            props.machineAction(
                              machine,
                              machine.online ? "disconnect" : "reconnect",
                              event.currentTarget.closest("details")?.querySelector("summary") ?? undefined,
                            )
                          }
                        >
                          {machine.online
                            ? "断开连接"
                            : machine.connectionState === "needs_credentials"
                              ? "输入凭据"
                              : "重新连接"}
                        </button>}
                        <button
                          title={metadataReason || (machineEditLocked?"来源机器仍有未结束或待核对的原执行。":"")}
                          disabled={machineEditLocked}
                          onClick={() => props.machineAction(machine, "edit")}
                        >
                          编辑连接
                        </button>
                        <button
                          onClick={() => props.machineAction(machine, "daemon")}
                          title="查看后台版本、阻塞原因和原操作；确认后才执行维护。"
                        >
                          后台维护
                        </button>
                        <button
                          className="inventory-danger"
                          title={metadataReason || (machineEditLocked?"来源机器仍有未结束或待核对的原执行。":"")}
                          disabled={machineEditLocked}
                          onClick={(event) => props.machineAction(
                            machine, "remove",
                            event.currentTarget.closest("details")?.querySelector("summary") ?? undefined,
                          )}
                        >
                          移除机器
                        </button>
                      </>
                    )}
                  </div>
                </details>}
              </div>
            </header>
            <div className="inventory-machine-body">
              {machine.installProgress && (
                <p className="ui-status" data-tone="info" role="status">
                  {transferPhaseNames[machine.installProgress.phase] || "正在上传"}{" "}
                  {sshTransferSize(machine.installProgress.completedBytes)} /{" "}
                  {sshTransferSize(machine.installProgress.totalBytes)}
                </p>
              )}
              {machine.progressWarning && <p className="inventory-machine-error" role="status">{machine.progressWarning.message}</p>}
              {machine.error && (
                <p className="inventory-machine-error" role="status">
                  {machine.error}
                </p>
              )}
              {!machine.online && machine.daemonMaintenance?.state === "rejected" && (
                <p className="inventory-machine-error" role="status">
                  {machine.daemonMaintenance.error?.message ||
                    "后台维护未执行；原版本与历史保留。"}
                  可重新连接核对远端后台版本。
                </p>
              )}
              <div className="inventory-nodes">
                {visible.map(({ node, state }) => {
                  const role =
                    node.nodeId === props.relation.leaderId
                      ? "主 Agent"
                      : props.relation.memberIds.includes(node.nodeId)
                        ? "子 Agent"
                        : "";
                  const stateLabel = props.compact && props.stale ? "连接状态待刷新" : props.configurationOnly && state.label === "可开始会话"
                    ? "已接入"
                    : state.label;
                  const resourceBlocked = props.blocked(
                    node.machineId,
                    node.nodeId,
                  );
                  const nodeManagementReason=props.managementReason?.(machine.machineId,node.nodeId)??metadataReason;
                  const nodeManagementLocked = props.busy||props.executionLocked||!!nodeManagementReason||!props.managementSupported||!machine.online||!node.online||node.busy||resourceBlocked;
                  const switchLocked = !!props.stale || nodeManagementLocked || !!node.unconfirmed || !!node.waiting || !!node.uncertain || pairCounts.get(favoriteKey(node)) !== 1;
                  const needsAttach = !node.connected || node.status === "needs_check";
                  const canAttach = needsAttach && !nodeManagementLocked && node.healthy
                    && (canExecuteNode(node) || node.status === "needs_check");
                  const showConfigure = !canAttach && (props.configurationOnly || needsAttach);
                  const attachLabel = node.status === "needs_check" ? "检查" : "接入";
                  const canStart =
                    !props.busy &&
                    !props.executionLocked &&
                    machine.online &&
                    node.online &&
                    node.connected &&
                    canExecuteNode(node) &&
                    node.healthy &&
                    node.available &&
                    !node.busy &&
                    !node.waiting &&
                    !node.unconfirmed &&
                    !node.uncertain &&
                    !resourceBlocked;

                  const alias = aliasFor(node);
                  const aliasKey = localAgentAliasKey(node);
                  return (
                    <article
                      className="inventory-node"
                      data-inventory-node-id={node.nodeId}
                      ref={located ? locationRef : undefined}
                      tabIndex={located ? -1 : undefined}
                      key={node.nodeId}
                      onBlur={event => {
                        if (aliasEditMatch?.key === aliasKey && !event.currentTarget.contains(event.relatedTarget)) {
                          setAliasEditMatch(null);
                        }
                      }}
                      aria-label={`${node.name} · ${props.compact ? "Agent" : role || "Agent"} · ${stateLabel}`}
                    >
                      <div
                        className="inventory-node-icon"
                        data-adapter={node.adapter}
                      >
                        <AgentIcon adapter={node.adapter} size={28} />
                      </div>
                      <div className="inventory-node-body">
                        {props.compact ? <div className="compact-agent-row">
                          <div className="compact-agent-name"><h3>{node.name}</h3>{alias && <span className="inventory-agent-alias" title="本机别名">{alias}</span>}</div>
                          <div className="compact-agent-metadata"><span className="compact-agent-state" data-tone={props.stale ? "neutral" : state.tone}><i aria-hidden="true"/>{stateLabel}</span><span aria-hidden="true">·</span><span className="compact-agent-version">{node.version || "版本未知"}</span></div>
                        </div> : <><div className="inventory-node-name">
                          <h3>{node.name}</h3>
                          {alias && <span className="inventory-agent-alias" title="本机别名">别名：{alias}</span>}
                          {role && (
                            <span className="inventory-role">
                              {role === "主 Agent" ? (
                                <Crown size={12} />
                              ) : (
                                <GitBranch size={12} />
                              )}
                              {role}
                            </span>
                          )}
                          <span className="ui-status" data-tone={state.tone}>
                            {stateLabel}
                          </span>
                        </div>
                        <div className="inventory-node-info">
                          <div className="inventory-node-meta">
                            {toolLabel(node.adapter)!==node.name&&<span>{toolLabel(node.adapter)}</span>}
                            <span>{node.version || "版本未知"}</span>
                          </div>
                          <details className="inventory-node-details">
                            <summary>接入详情</summary>
                            <p>{node.connected ? "已接入" : "未接入"} · {connectionCapabilitySummary(node)}</p>
                            <code>{node.executable || "未提供安装位置"}</code>
                          </details>
                        </div></>}
                        {!props.compact && (node.error || (!sshNodeState(node) && node.lastError)) && (
                          <p className="inventory-node-error" role="status">
                            {node.error || node.lastError?.message}
                          </p>
                        )}
                        {resourceBlocked && (
                          <button
                            className="text-btn"
                            title={
                              props.executionReason?.(node.machineId, node.nodeId) ||
                              metadataReason ||
                              "查看原操作与查询结果"
                            }
                            onClick={() =>
                              machine.daemonMaintenance?.state === "unknown"
                                ? props.machineAction(machine, "daemon")
                                : props.openSettings?.()
                            }
                          >
                            原操作待核对 · 查看
                          </button>
                        )}
                      </div>
                      <div className="inventory-node-actions">
                        {props.compact ? <>
                          {node.status === "needs_check" && <button className="btn small" disabled={!canAttach || switchLocked} onClick={() => props.attach(node.nodeId,node.machineId)}>验证接入</button>}
                          <button type="button" role="switch" className="agent-connection-switch" aria-label={`接入 ${machine.name} / ${node.name}`} aria-checked={node.connected} disabled={switchLocked || (!node.connected && !canAttach)} title={switchLocked ? nodeManagementReason || "当前状态或原操作限制接入变更" : node.connected ? "断开已接入 Agent（需确认）" : canAttach ? "接入已发现的 Agent" : "此入口尚不可接入，请检查配置"}
                            onClick={() => node.connected ? props.nodeAction(node,"disconnect") : props.attach(node.nodeId,node.machineId)}><span aria-hidden="true" /></button>
                        </> : canAttach ? (
                          <button className="btn small primary" onClick={() => props.attach(node.nodeId,node.machineId)}>
                            <Plug size={14} />{attachLabel}
                          </button>
                        ) : showConfigure ? (
                          <button className="btn small inventory-configure"
                            aria-label={`配置 ${machine.name} / ${node.name}`}
                            disabled={!props.configure}
                            onClick={() => props.configure?.(node)}
                          >
                            <Pencil size={14} />配置
                          </button>
                        ) : (
                          <button className="btn small inventory-start"
                            title={props.executionReason?.(node.machineId, node.nodeId)}
                            disabled={!canStart}
                            onClick={() => props.start?.(node)}
                          >
                            开始会话 <ArrowUpRight size={14} />
                          </button>
                        )}
                        <details className="inventory-menu">
                          <summary
                            aria-label={`${machine.name} / ${node.name} 的更多操作`}
                          >
                            {props.compact ? <ChevronRight size={15}/> : <MoreHorizontal size={18} />}
                          </summary>
                          <div className="inventory-menu-content">
                            {props.compact && <><div className="compact-agent-details"><strong>接入详情</strong><p>{node.connected ? "已登记接入" : "未接入"} · {connectionCapabilitySummary(node)}</p><code>{node.executable || "未提供安装位置"}</code>{(node.error || node.lastError) && <p>{node.error || node.lastError?.message}</p>}</div><button aria-label={`配置 ${machine.name} / ${node.name}`} disabled={!props.configure || props.stale} onClick={()=>props.configure?.(node)}><Pencil size={14}/>配置</button></>}
                            {showAliasEditor(node) && <LocalAgentAliasEditor
                              key={JSON.stringify([props.directory, node.machineId, node.nodeId])}
                              label={alias} disabled={props.stale === true}
                              save={text => {
                                if (query && !identifierKind && alias.toLocaleLowerCase().includes(query)) {
                                  setAliasEditMatch({ scope: aliasEditScope, key: aliasKey });
                                }
                                return aliases.save(node, text);
                              }} />}
                            {!favorites.unavailable && !node.supersededBy && pairCounts.get(favoriteKey(node)) === 1 && <button
                              type="button" disabled={props.stale} aria-pressed={favoriteKeys.has(favoriteKey(node))}
                              onClick={() => {
                                const wasFavorite=favoriteKeys.has(favoriteKey(node));
                                if(favorites.toggle(node) && wasFavorite && onlyFavorites) favoriteButton.current?.focus();
                              }}>{favoriteKeys.has(favoriteKey(node)) ? "取消收藏 Agent" : "收藏 Agent"}</button>}
                            {props.openAgentAudit && node.machineId && node.nodeId && <button
                              type="button" onClick={() => props.openAgentAudit?.(node, machine.name)}>
                              查看该 Agent 的执行审计
                            </button>}
                            {!props.compact && !showConfigure && props.configure && (
                              <button onClick={() => props.configure?.(node)}><Pencil size={14} />配置</button>
                            )}
                            {!props.compact && needsAttach && !canAttach && (
                              <button disabled title={nodeManagementReason || "请查看 Agent 的配置和检查结果。"}>
                                <Plug size={14} />{attachLabel}
                              </button>
                            )}
                            {!props.compact && node.connected && (
                              <button
                                title={nodeManagementReason} disabled={nodeManagementLocked || (props.compact && props.stale)}
                                onClick={() =>
                                  props.nodeAction(node, "disconnect")
                                }
                              >
                                断开 Agent
                              </button>
                            )}
                            <button
                              className="inventory-danger"
                              title={nodeManagementReason} disabled={nodeManagementLocked || (props.compact && props.stale)}
                              onClick={() => props.nodeAction(node, "remove")}
                            >
                              移除 Agent
                            </button>
                          </div>
                        </details>
                      </div>
                    </article>
                  );
                })}
                {showReveal && (
                  <button className="btn small inventory-reveal" type="button"
                    aria-label={machine.name + "：" + (unrevealed ? "再显示 " + Math.min(routineCardsPerBatch, unrevealed) + " 个 Agent" : "已显示全部 Agent")}
                    aria-disabled={!unrevealed}
                    onClick={() => {
                      if (!unrevealed) return;
                      setReveal(previous => {
                        const limits = previous.key === revealKey ? new Map(previous.limits) : new Map<string, number>();
                        limits.set(machine.machineId, (limits.get(machine.machineId) ?? routineCardsPerBatch) + routineCardsPerBatch);
                        return {key: revealKey, limits};
                      });
                    }}>
                    {unrevealed ? "再显示 " + Math.min(routineCardsPerBatch, unrevealed) + " 个 Agent" : "已显示全部 Agent"}
                  </button>
                )}
                {!owned.length && (
                  <div className="ui-empty inventory-empty inventory-empty-machine">
                    <Bot size={24} />
                    <h3>这台机器还没有 Agent</h3>
                    <p>
                      {machine.online
                        ? "扫描这台机器已安装的工具。"
                        : "连接这台机器后，扫描已安装的原生工具。"}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
