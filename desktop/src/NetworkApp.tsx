import TaskWorkbench, { uniqueTaskRows, useIndependentCallerNames } from "./TaskWorkbench";
import DelegationActivityBoard from "./DelegationActivityBoard";
import MachinePins from "./MachinePins";
import { matchesAuditBookmark, resolveAuditBookmark, type AuditBookmark } from "./AuditBookmarks";
import { DelegationPreflight } from "./DelegationPreflight";
import DelegationHistory from "./DelegationHistory";
import { AuditPresetControls } from "./AuditPresetControls";
import { findTeamOriginalTask } from "./team-original-task";
import { SshConnectionDetails, selectSshDetails, type SshDetailsSelection } from "./SshConnectionDetails";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { shareUnchanged } from "./poll-state";
import {
  Monitor,
  Plus,
  X,
  ShieldCheck,
  Search,
  ArrowRight,
  Check,
} from "lucide-react";
import { bridge, call, invoke, isVerificationConversation, isVerificationTask, isTerminal } from "./api";
import { TaskDetail } from "./App";
import DaemonDialog, {
  type BlockedOperationResult,
  type MaintenanceBlockers,
} from "./DaemonDialog";
import AddMachineDialog from "./AddMachineDialog";
import CustomRuntimeDialog from "./CustomRuntimeDialog";
import { useMachineManagement, type MachineAction } from "./machine-management";
import AgentGraph from "./AgentGraph";
import ConnectionPolicyPanel from "./ConnectionPolicyPanel";
import CollaborationRoutingPage from "./CollaborationRoutingPage";
import {exactRoutingDetail,routingTargetAdapter} from "./collaboration-routing";
import IndependentCallerPanel from "./IndependentCallerPanel";
import "./team.css";
import RelationConflictPanel from './RelationConflictPanel';
import AppShell, { type Page } from "./AppShell";
import MachineInventory from "./MachineInventory";
import { indexDelegationEvidence } from "./delegation-evidence";
import AgentIcon from "./AgentIcon";
import AgentCapabilityComparison from "./AgentCapabilityComparison";
import { agentTools } from "./agent-tools";
import { TasksPage, ConversationsPage, type ExecutionAuditStatus } from "./WorkspacePages";
import {useGraphRecovery,mergeRecoveryRows,executionRecoveryReason,relationRecoveryReason,querySummaryText,type ManagementLane} from './management-recovery';
import { useNodeManagement, type NodeAction } from "./node-management";
import type {
  Snapshot,
  DetailRead,
  AgentNode,
  Conversation,
  Task,
  Journal,
  Preferences,
  Machine,
  SshConnectionState,
  RecoveryItem,
} from "./types";
import "./network.css";
import {sshNodeState} from './ssh-node-state';
import {canCallBridge,canReceiveDelegation,dshServicePendingLabel} from './connection-capabilities';

const AgentConfigurationDialog = lazy(() =>
  import("./AgentConfigurationDialog").catch(() => ({
    default: function AgentConfigurationLoadError({ onClose }: { onClose: () => void }) {
      return (
        <div className="notice-banner" role="alert">
          <span>无法加载 Agent 配置。请重新打开应用后再试。</span>
          <button className="text-btn" onClick={onClose}>关闭</button>
        </div>
      );
    },
  })),
);

const SettingsPage = lazy(() =>
  import("./SettingsPage").catch(() => ({
    default: function SettingsPageLoadError() {
      return <p className="notice-banner" role="alert">无法加载设置。请重新打开应用后再试。</p>;
    },
  })),
);

const TeamWorkspace = lazy(() =>
  import("./TeamWorkspace").catch(() => ({
    default: function TeamWorkspaceLoadError() {
      return (
        <p className="notice-banner" role="alert">
          无法加载小队设置。请重新打开应用后再试。
        </p>
      );
    },
  })),
);

const empty: Snapshot = {
  configured: false,
  directory: "",
  agents: { items: [], revision: 0, connected: false },
  machines: [],
  nodes: [],
  tasks: [],
  conversations: [],
};
const emptyMachines: Machine[] = [];
const emptyNodes: AgentNode[] = [];
const defaultPreferences: Preferences = { theme: "system", distribution: "", directory: "" };
const privateDirectoryRetryMs = 30_000;
function privateDirectoryStatus(code?: string) {
  if (code === "PRIVATE_DIRECTORY_TIMEOUT") return "私有目录初始化超时";
  if (code === "PRIVATE_DIRECTORY") return "私有目录初始化失败";
}
const nodeStatus = (n: AgentNode) =>
  sshNodeState(n) || (
  n.status === "offline"
    ? "机器离线"
    : n.status === "upgrade_required" ? "后台需要升级"
    : n.status === "version_incompatible" ? "版本不兼容，需要 OpenCode 2.x"
    : n.status === "needs_check" ? "需要检查原生 API"
    : n.status === "configuration_required" ? dshServicePendingLabel
    : n.status === "tool_error"
      ? "工具检查异常"
      : n.status === "unsupported"
        ? "已发现，尚未支持执行"
        : n.status === "discovered"
          ? "已发现，待接入"
          : n.unconfirmed || n.uncertain
            ? "执行待核对"
            : n.waiting
              ? "等待你处理"
              : n.busy
                ? "正在工作"
                : n.lastError
                  ? "最近执行失败"
                  : "已接入");
type DetailSelection = {
  id: string; machineId?: string;
  teamIdentity?: { requestId: string; nodeId: string };
  routingOriginal?: Task;
  locatorIdentity?: { nodeId: string; verification: boolean };
  auditBookmark?: AuditBookmark;
};

type WorkspaceView = {
  directory: string;
  machineFilter: string;
  machineQuery: string;
  taskQuery: string;
  taskStatus: ExecutionAuditStatus;
  conversationQuery: string;
  showChecks: boolean;
};

function initialWorkspaceView(directory: string): WorkspaceView {
  return {
    directory,
    machineFilter: "all",
    machineQuery: "",
    taskQuery: "",
    taskStatus: "all",
    conversationQuery: "",
    showChecks: false,
  };
}

function isVisibleControl(element: HTMLElement | undefined | null): element is HTMLElement {
  return !!element?.isConnected && element.getClientRects().length > 0
    && getComputedStyle(element).visibility === "visible";
}

function visibleModal() {
  const focused = document.activeElement?.closest<HTMLElement>('[role="dialog"][aria-modal="true"]');
  if (isVisibleControl(focused)) return focused;
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'))
    .filter(isVisibleControl).at(-1);
}

const firstDelegationExample = "请通过 Bridge MCP，向已授权的子 Agent 委派一次只读连通测试：只让它回复「委派已收到」，请勿读取或修改文件。接收方不明确时请先问我；授权或连接失败时请说明原因，不要换接收方。结果未知时只查询原请求，不要重新提交。";
function FirstDelegationExample() {
  const [feedback, setFeedback] = useState<"" | "copied" | "failed">("");
  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) { setFeedback("failed"); return; }
      await navigator.clipboard.writeText(firstDelegationExample);
      setFeedback("copied");
    } catch {
      setFeedback("failed");
    }
  }
  return (
    <details className="access-guide-example">
      <summary>查看只读委派示例</summary>
      <p>请在已加载 Bridge MCP 的主 Agent 原生会话中粘贴并发送。复制不会发起任务。</p>
      <label>
        只读委派提示词
        <textarea readOnly rows={4} value={firstDelegationExample} />
      </label>
      <button type="button" className="btn small" onClick={() => void copy()}>复制只读委派提示词</button>
      <p role="status">{feedback === "copied" ? "已复制提示词，尚未发起委派。"
        : feedback === "failed" ? "复制失败，可在提示词框中手动复制。" : ""}</p>
    </details>
  );
}

export default function NetworkApp() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null),
    [page, setPage] = useState<Page>("machines"),
    [error, setError] = useState<{ code?: string; message: string; lastSuccessAt: number | null } | null>(null),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const [preferences, setPreferences] = useState<Preferences | null>(null),
    [preferencesFailed, setPreferencesFailed] = useState(false),
    [journal, setJournal] = useState<Journal[]>([]);
  const data = snapshot ?? empty;
  const [storedView, setWorkspaceView] = useState(() => initialWorkspaceView(data.directory));
  const view = storedView.directory === data.directory
    ? storedView
    : initialWorkspaceView(data.directory);
  if (view !== storedView) setWorkspaceView(view);
  const { machineFilter, machineQuery, showChecks } = view;
  const liveMachineFilter = useRef(machineFilter);
  liveMachineFilter.current = machineFilter;
  const [agentAudit, setAgentAudit] = useState<{ directory: string; machineId: string; nodeId: string; label: string } | null>(null);
  const agentScope = page === "board" && agentAudit?.directory === data.directory ? agentAudit : null;
  const taskAuditHeading = useRef<HTMLHeadingElement>(null);
  const [locatedAgent, setLocatedAgent] = useState<{ directory: string; machineId: string; nodeId: string } | null>(null);
  useEffect(() => {
    if (agentAudit && (page !== "board" || agentAudit.directory !== data.directory)) setAgentAudit(null);
  }, [agentAudit, page, data.directory]);
  useEffect(() => {
    if (agentScope) taskAuditHeading.current?.focus();
  }, [agentScope]);
  function updateWorkspaceView(controls: Partial<Omit<WorkspaceView, "directory">>) {
    if (controls.machineFilter !== undefined) liveMachineFilter.current = controls.machineFilter;
    setWorkspaceView(previous => previous.directory === data.directory
      ? { ...previous, ...controls }
      : previous);
  }
  const setMachineFilter = (value: string) => { setLocatedAgent(null); updateWorkspaceView({ machineFilter: value }); };
  const setMachineQuery = (value: string) => { setLocatedAgent(null); updateWorkspaceView({ machineQuery: value }); };
  const snapshotReady = snapshot !== null;
  const prefs = preferences ?? defaultPreferences;
  const privateDirectoryFailure = privateDirectoryStatus(error?.code);
  const [conversation, setConversation] = useState<Conversation | null>(null),
    [task, setTask] = useState<Task | null>(null);
  const [conversationRead,setConversationRead]=useState<DetailRead|null>(null),
    [taskRead,setTaskRead]=useState<DetailRead|null>(null);
  const detailJobs = useRef(new WeakSet<DetailSelection>());
  const syncFailureGeneration = useRef(0);
  const [taskDetailNeedsRefresh, setTaskDetailNeedsRefresh] = useState(false);
  const latestSnapshot = useRef<Snapshot>(empty);
  const [stopDialog, setStopDialog] = useState(false);
  const [recoveryItems, setRecoveryItems] = useState<RecoveryItem[]>([]),
    [querying, setQuerying] = useState(false);
  const [settingsSection, setSettingsSection] = useState<'recovery'|null>(null);
  const clearSettingsSection = useCallback(() => setSettingsSection(null), []);
  const [configuration, setConfiguration] = useState<{node:AgentNode;machine:Machine}|null>(null);
  function showSettings(section:'recovery') { setSettingsSection(section); setPage('settings'); }
  function configureAgent(node:AgentNode) {
    const machine=(data.machines || []).find(item=>item.machineId===node.machineId);
    if(machine)setConfiguration({node,machine});
  }
  useEffect(() => {
    if (page !== "settings") clearSettingsSection();
  }, [page, clearSettingsSection]);
  const stopping = useRef(false);
  const [graphExecutionLocked, setGraphExecutionLocked] = useState(true);
  const executionLocked = busy || !!error || loading || graphExecutionLocked;
  const machineSearch = useRef<HTMLInputElement>(null);
  const [customRuntimeOpen, setCustomRuntimeOpen] = useState(false);
  const [addAgentType, setAddAgentType] = useState<string>("all");
  const [addAgent, setAddAgent] = useState<Machine | null>(null),
    [nodeDialog, setNodeDialog] = useState<{
      node: AgentNode;
      action: NodeAction;
    } | null>(null);
  const [daemonDialog, setDaemonDialog] = useState<Machine | null>(null);
  const [sshDetails, setSshDetails] = useState<(SshDetailsSelection & { returnFocus?: HTMLElement }) | null>(null);
  const [sshDialog, setSshDialog] = useState<{
    machine?: Machine;
    editing?: boolean;
  } | null>(null);
  useEffect(()=>setAddAgentType("all"),[addAgent?.machineId]);
  const liveAddMachine = addAgent ? (data.machines ?? []).find(m=>m.machineId===addAgent.machineId && !m.removed) : undefined;
  const updating = useRef<Promise<void> | null>(null),
    lastSuccessAt = useRef<number | null>(null),
    nextAclRead = useRef(0),
    preferencesRequest = useRef<"idle" | "reading" | "ready">("idle"),
    alive = useRef(true),
    conversationSelection = useRef<DetailSelection | null>(null),
    taskSelection = useRef<DetailSelection | null>(null);
  const conversationAuditHeading = useRef<HTMLHeadingElement>(null);
  const pendingAuditHeadingFocus = useRef<DetailSelection | null>(null);
  const taskDetailOpen = task !== null;
  useEffect(() => {
    const selection = pendingAuditHeadingFocus.current;
    if (!selection || taskDetailOpen) return;
    pendingAuditHeadingFocus.current = null;
    // TaskDetail restores its opener during passive unmount cleanup.
    if (page === "conversations" && conversationSelection.current === selection) {
      conversationAuditHeading.current?.focus();
    }
  }, [page, taskDetailOpen]);
  const allMachines = data.machines ?? emptyMachines,
    machines = useMemo(() => allMachines.filter((m) => !m.removed), [allMachines]);
  const machineScopeUnavailable = machineFilter !== "all" && !machines.some(m => m.machineId === machineFilter);
  const allNodes = data.nodes ?? emptyNodes,
    nodes = useMemo(() => allNodes.filter(
      (n) =>
        !n.removed &&
        !n.supersededBy &&
        !allMachines.find((m) => m.machineId === n.machineId)?.removed,
    ), [allNodes, allMachines]),
    relationship = data.collaboration || {
      leaderId: null,
      memberIds: [],
      revision: 0,
    };
  const [policyOpen,setPolicyOpen]=useState(false);
  const [callerOpen,setCallerOpen]=useState(false);
  const [routingAdvanced,setRoutingAdvanced]=useState(false);
  const [routingLeaderId,setRoutingLeaderId]=useState<string>();
  const routingCallerArea=useRef<HTMLDivElement>(null);
  const routingAdvancedArea=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(page!=="relations")setRoutingAdvanced(false);},[page]);
  useEffect(()=>{if(callerOpen)routingCallerArea.current?.scrollIntoView({block:"start"});},[callerOpen]);
  useEffect(()=>{if(routingAdvanced)routingAdvancedArea.current?.scrollIntoView({block:"start"});},[routingAdvanced]);
  useEffect(()=>setCallerOpen(false),[page,data.directory]);
  const machineName = useCallback((id?: string) =>
    allMachines.find((m) => m.machineId === id)?.name || "原机器", [allMachines]);
  const nodeName = (id?: string) =>
    allNodes.find((n) => n.nodeId === id)?.name || "历史 Agent";
  const auditNodesBySource = useMemo(() => {
    const index = new Map<string, AgentNode | null>();
    for (const node of allNodes) {
      const source = JSON.stringify([node.machineId, node.nodeId]);
      index.set(source, index.has(source) ? null : node);
    }
    return index;
  }, [allNodes]);
  const nodeFor = useCallback((t: Task | Conversation) => t.machineId && t.nodeId
    ? auditNodesBySource.get(JSON.stringify([t.machineId, t.nodeId])) ?? undefined
    : undefined, [auditNodesBySource]);
  async function refreshDetail(kind: "conversation" | "task") {
    const selected = kind === "conversation" ? conversationSelection : taskSelection;
    const selection = selected.current;
    if (!selection?.id || detailJobs.current.has(selection)) return;
    const { id } = selection;
    const source = selection.machineId || undefined;
    const inScope = () => kind !== "conversation" || liveMachineFilter.current === "all" || source === liveMachineFilter.current;
    if (!inScope()) return;
    detailJobs.current.add(selection);
    const readGeneration = syncFailureGeneration.current;
    const current = () => alive.current && selected.current === selection && inScope();
    try {
      if (!source) {
        if (current()) {
          const label = kind === "conversation" ? "会话" : "任务";
          const state: DetailRead = { id, status: "error", message: "原"+label+"未记录来源机器，只显示已保留的记录。" };
          if (kind === "conversation") setConversationRead(previous => shareUnchanged(previous, state));
          else setTaskRead(previous => shareUnchanged(previous, state));
        }
        return;
      }
      if (selection.auditBookmark && !resolveAuditBookmark(selection.auditBookmark, latestSnapshot.current.directory, latestSnapshot.current.tasks))
        throw Object.assign(Error("收藏的原任务身份不能核对。"), { code: "BOOKMARK_SOURCE_MISMATCH" });
      const value=await invoke<Conversation|Task>(kind,{[kind==='conversation'?'conversationId':'taskId']:id,machineId:source});
      if((kind==='conversation'?(value as Conversation)?.conversationId:(value as Task)?.taskId)!==id||value.machineId!==source)
        throw Object.assign(Error('原记录身份不匹配。'),{code:'RECEIPT_MISMATCH'});
      if(!current())return;
      const snapshot = latestSnapshot.current;
      if(kind==='conversation'){
        const candidates = snapshot.conversations.filter(c => c.conversationId === id && c.machineId === source);
        const meta = candidates[0];
        const identity = selection.locatorIdentity;
        const reply = value as Conversation;
        if (identity && (candidates.length !== 1 || !meta || meta.nodeId !== identity.nodeId || reply.nodeId !== identity.nodeId
          || isVerificationConversation(meta) !== identity.verification || isVerificationConversation(reply) !== identity.verification)) {
          throw Object.assign(Error("原会话定位码来源未核对。"), { code: "LOCATOR_SOURCE_MISMATCH" });
        }
        setConversation(previous=>shareUnchanged(previous,{...value as Conversation,machineId:source,nodeId:meta?.nodeId??value.nodeId,workspace:meta?.workspace??value.workspace}));
        const verifiedConversationNodeId = candidates.length === 1 && meta?.nodeId && reply.nodeId === meta.nodeId
          && isVerificationConversation(meta) === isVerificationConversation(reply) ? meta.nodeId : undefined;
        setConversationRead(previous=>shareUnchanged(previous,{id,machineId:source,status:'ready',verifiedConversationNodeId}));
      }else{
        const bookmark = selection.auditBookmark;
        const teamIdentity=selection.teamIdentity;
        const reply=value as Task;
        const savedTask = bookmark ? resolveAuditBookmark(bookmark, snapshot.directory, snapshot.tasks) : null;
        if (bookmark && (!savedTask || !matchesAuditBookmark(bookmark, snapshot.directory, reply)
          || readGeneration !== syncFailureGeneration.current)) {
          throw Object.assign(Error("收藏的原任务身份不能核对。"), { code: "BOOKMARK_SOURCE_MISMATCH" });
        }
        const meta=savedTask ?? (teamIdentity
          ? findTeamOriginalTask({taskId:id,...teamIdentity},snapshot.tasks,snapshot.nodes??[],snapshot.machines??[])
          : snapshot.tasks.find(t=>t.taskId===id&&t.machineId===source));
        if(selection.routingOriginal&&(!meta||!exactRoutingDetail(selection.routingOriginal,reply)||!exactRoutingDetail(selection.routingOriginal,meta)||readGeneration!==syncFailureGeneration.current))
          throw Object.assign(Error("原路由执行身份待核对。"),{code:"RECEIPT_MISMATCH"});
        if(teamIdentity&&(!meta||meta.machineId!==source||reply.requestId!==teamIdentity.requestId
          ||(reply.nodeId&&reply.nodeId!==teamIdentity.nodeId)))
          throw Object.assign(Error("原任务身份待核对。"),{code:"RECEIPT_MISMATCH"});
        setTask(previous=>shareUnchanged(previous,{...value as Task,machineId:source,nodeId:meta?.nodeId??value.nodeId,workspace:meta?.workspace??value.workspace}));
        setTaskRead(previous=>shareUnchanged(previous,{id,machineId:source,status:'ready'}));
        if (readGeneration === syncFailureGeneration.current) setTaskDetailNeedsRefresh(false);
      }
    }catch(error){
      if(!current())return;
      const missing=['NOT_FOUND','CONVERSATION_NOT_FOUND','TASK_NOT_FOUND'].includes((error as {code?:string}).code||'');
      const label=kind==='conversation'?'会话':'任务';
      const state:DetailRead={id,machineId:source,status:missing?'missing':'error',message:(error as {code?:string}).code==='BOOKMARK_SOURCE_MISMATCH'?'返回记录与本机收藏不一致，未打开替代记录。':(error as {code?:string}).code==='LOCATOR_SOURCE_MISMATCH'?'详情来源与定位码不一致，未打开返回的详情。':(error as {code?:string}).code==='DAEMON_UPGRADE_REQUIRED'?'来源机器后台需要升级；请在该机器的后台维护中升级后重新读取原记录。':missing?'原后台和保留历史中未找到这条'+label+'，其他会话仍可使用。':'来源后台暂时无法读取这条'+label+'的详情；请稍后重新读取原记录。'};
      if(kind==='conversation')setConversationRead(previous=>shareUnchanged(previous,state));else setTaskRead(previous=>shareUnchanged(previous,state));
    } finally {
      detailJobs.current.delete(selection);
    }
  }
  async function refreshPreferences() {
    if (preferencesRequest.current !== "idle") return;
    preferencesRequest.current = "reading";
    try {
      const value = await bridge().preferences();
      if (!alive.current) return;
      setPreferences(value);
      preferencesRequest.current = "ready";
    } catch {
      if (alive.current) setPreferencesFailed(true);
    } finally {
      if (preferencesRequest.current === "reading") preferencesRequest.current = "idle";
    }
  }
  async function refreshSnapshot(reconnect: boolean) {
    try {
      const api = bridge();
      if (reconnect) {
        setLoading(true);
        // The subsequent snapshot exposes structured startup failures across IPC.
        await api.reconnect?.().catch(() => {});
      }
      void refreshPreferences();
      const [snapshotRead, pendingRead] = await Promise.allSettled([
        call<Snapshot>("snapshot"),
        api.pending(),
      ]);
      if (snapshotRead.status === "rejected") throw snapshotRead.reason;
      if (pendingRead.status === "rejected") throw pendingRead.reason;
      if (!alive.current) return;
      const snapshot = snapshotRead.value;
      if (snapshot.directory !== latestSnapshot.current.directory) {
        conversationSelection.current = null;
        taskSelection.current = null;
        setConversation(null);
        setTask(null);
        setConversationRead(null);
        setTaskRead(null);
        setSshDetails(null);
      }
      latestSnapshot.current = snapshot;
      lastSuccessAt.current = Date.now();
      setSnapshot(previous=>shareUnchanged(previous,snapshot));
      setJournal(previous=>shareUnchanged(previous,pendingRead.value));
      nextAclRead.current = 0;
      setError(null);
    } catch (e) {
      const failure = e as Error & { code?: string };
      nextAclRead.current = privateDirectoryStatus(failure?.code) ? Date.now() + privateDirectoryRetryMs : 0;
      if (alive.current) {
        syncFailureGeneration.current += 1;
        setTaskDetailNeedsRefresh(true);
        setError(previous => shareUnchanged(previous, {
          code: failure?.code,
          message: failure?.message || "无法读取后台数据。",
          lastSuccessAt: lastSuccessAt.current,
        }));
      }
      return;
    } finally {
      if (alive.current) setLoading(false);
    }
    // Detail reads have independent lifetimes and errors. A slow/missing object
    // cannot interrupt machine snapshots or an unrelated selected object.
    void refreshDetail("conversation");
    void refreshDetail("task");
  }
  async function refresh(reconnect = false, afterManagement = false) {
    if (!reconnect && Date.now() < nextAclRead.current) return;
    if (updating.current) {
      if (!reconnect && !afterManagement) return;
      await updating.current;
    }
    if (updating.current || stopping.current || !alive.current) return;
    if (!reconnect && Date.now() < nextAclRead.current) return;
    updating.current = refreshSnapshot(reconnect);
    try {
      await updating.current;
    } finally {
      updating.current = null;
    }
  }
  useEffect(() => {
    alive.current = true;
    void refresh();
    const timer = setInterval(() => void refresh(), 1500);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (!/^(布局已保存。|协作授权已保存。|扫描完成。)$/.test(notice)) return;
    const timer = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        prefs.theme === "system"
          ? media.matches
            ? "dark"
            : "light"
          : prefs.theme;
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [prefs.theme]);
  function changeTheme(theme: Preferences["theme"]) {
    if (!preferences) return;
    void act("theme", async () => {
      setPreferences(await bridge().savePreferences({ ...preferences, theme }));
    });
  }
  const blocked = (machineId?: string, nodeId?: string, chosenWorkspace?:string) =>
    journal.some((r) =>
      nodeId && r.blockedNodeIds
        ? r.blockedNodeIds.includes(nodeId)
        : !r.machineId || r.machineId === machineId,
    ) ||
    !!executionReason(machineId,nodeId,chosenWorkspace);
  const pendingKey = journal.map((r) => r.id + ":" + r.state).join("|");
  useEffect(() => {
    if (!pendingKey || privateDirectoryFailure || !bridge().recoverPending) return;
    let done = false,
      running = false;
    const recover = async () => {
      if (running) return;
      running = true;
      try {
        const r = await bridge().recoverPending!();
        if (!done) setRecoveryItems(r.items || []);
        if (!done && r.resolved) {
          setJournal(await bridge().pending());
          setNotice("已核对原请求，记录已更新。");
        }
      } catch {
        /* Keep original uncertainty. */
      } finally {
        running = false;
      }
    };
    void recover();
    const timer = setInterval(() => void recover(), 10000);
    return () => {
      done = true;
      clearInterval(timer);
    };
  }, [pendingKey, privateDirectoryFailure]);
  async function act(
    _key: string,
    work: () => Promise<unknown>,
    success?: string,
  ) {
    if (busy) return false;
    setBusy(true);
    setNotice("");
    try {
      await work();
      if (success) setNotice(success);
      await refresh();
      return true;
    } catch (e) {
      setNotice((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function queryOriginals(cleanup = false) {
    if (busy || querying) return;
    setQuerying(true);
    try {
      await act("recover", async () => {
        const summaries = [];
        if(managementRows.some(row=>row.lane==='node'))summaries.push(await management.query());
        if(managementRows.some(row=>row.lane==='machine'))summaries.push(await machineManagement.query());
        const otherRows=managementRows.filter(row=>row.lane==='relation'||row.lane==='layout');
        if(otherRows.length)summaries.push(await graphRecovery.query(otherRows));
        const api = bridge();
        if (!api.recoverPending)
          throw Error(
            "当前后台不支持原请求核对，请停止旧后台后重新打开新版程序。",
          );
        const result = await api.recoverPending();
        const pending = await api.pending();
        setJournal(pending);
        setRecoveryItems(result.items || []);
        if (cleanup) {
          const rejected = summaries.reduce((total, summary) => total + (summary?.rejected || 0), 0);
          const confirmed = summaries.reduce((total, summary) => total + (summary?.confirmed || 0), 0);
          const remaining = managementRows.length - rejected - confirmed + pending.length;
          setNotice(`清理完成：已解除 ${rejected} 项已失败管理操作的占位，另核对 ${confirmed} 项管理结果、${result.resolved} 项执行请求；仍有 ${remaining} 项待确认。原 ID 与失败历史保留；无法确认的操作继续保留，请查看查询原因。`);
          return;
        }
        setNotice(
          pending.length
            ? `查询完成，已核对 ${result.resolved} 项，仍有 ${pending.length} 项待确认。${result.items?.length ? "请查看下方查询原因。" : "当前后台未提供具体原因，请在设置中停止旧后台后重新打开新版程序。"}`
            : managementRows.length ? `执行请求已核对 ${result.resolved} 项；原管理操作已查询，请查看下方结果。` : `查询完成，已核对 ${result.resolved} 项，没有未确认操作。`,
        );
      });
    } finally {
      setQuerying(false);
    }
  }
  const graphRecovery=useGraphRecovery(data.directory);
  const management = useNodeManagement(data.directory, setNotice, refresh,graphRecovery);
  const machineManagement = useMachineManagement(
    data.directory,
    setNotice,
    // A periodic read may have started before the management receipt arrived.
    () => refresh(false, true),
    graphRecovery,
  );
  const [machineDialog, setMachineDialog] = useState<{
    machine: Machine;
    action: MachineAction;
    returnFocus?: HTMLElement;
  } | null>(null);
  const machineModal = useRef<HTMLElement>(null);
  const machineReturn = useRef<HTMLButtonElement>(null);
  const machineFocus = useRef<{
    dialog: NonNullable<typeof machineDialog>;
    page: Page;
    directory: string;
    moved: boolean;
    ownsFocus: boolean;
  } | null>(null);
  useLayoutEffect(() => {
    const previous = machineFocus.current;
    if (machineDialog) {
      if (previous?.dialog !== machineDialog) {
        machineFocus.current = { dialog: machineDialog, page, directory: data.directory, moved: false, ownsFocus: false };
        if (visibleModal() === machineModal.current) machineReturn.current?.focus();
      } else if (previous.page !== page || previous.directory !== data.directory) {
        previous.moved = true;
      }
      if (machineModal.current?.contains(document.activeElement)) machineFocus.current!.ownsFocus = true;
      return;
    }
    machineFocus.current = null;
    if (!previous?.ownsFocus || previous.moved || previous.page !== page || previous.directory !== data.directory
      || visibleModal() || document.activeElement !== document.body) return;
    const destinations = [
      previous.dialog.returnFocus, machineSearch.current,
      document.querySelector<HTMLElement>('.nav-item[aria-current="page"]'),
    ];
    for (const target of destinations) {
      if (!isVisibleControl(target)) continue;
      target.focus();
      if (document.activeElement === target) break;
    }
  }, [machineDialog, page, data.directory]);
  useLayoutEffect(() => {
    const modal = machineModal.current;
    if (!machineDialog || !modal) return;
    if (machineManagement.working && visibleModal() === modal) modal.focus();
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || visibleModal() !== modal) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!machineManagement.working) setMachineDialog(null);
      } else if (event.key === "Tab" && modal) {
        const controls = Array.from(modal.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"))
          .filter(isVisibleControl);
        const index = controls.indexOf(document.activeElement as HTMLButtonElement);
        if (index < 0 || index === (event.shiftKey ? 0 : controls.length - 1)) {
          event.preventDefault();
          (controls[event.shiftKey ? controls.length - 1 : 0] ?? modal).focus();
        }
      }
    }
    function onFocus(event: FocusEvent) {
      if (event.target === document.body || !(event.target instanceof Node)) return;
      const current = machineFocus.current;
      if (current?.dialog === machineDialog) current.ownsFocus = !!modal?.contains(event.target);
    }
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocus, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocus, true);
    };
  }, [machineDialog, machineManagement.working]);
  const managementLocked =
    busy ||
    management.working ||
    !!management.pending ||
    machineManagement.working ||
    !!machineManagement.pending;
  const managementRows=mergeRecoveryRows(graphRecovery.rows,management.pendingItems.map(management.asRow),machineManagement.pendingItems.map(machineManagement.asRow));
  const managementSummary=querySummaryText(graphRecovery.summary);
  const relationReason=!graphRecovery.loaded||graphRecovery.error||management.storageError||machineManagement.storageError?'原管理台账尚未安全读取，请在设置中核对后再编辑授权。':relationRecoveryReason(managementRows,allNodes,allMachines);
  function executionReason(machineId?:string,nodeId?:string,chosenWorkspace?:string){
    if(!graphRecovery.loaded||graphRecovery.error||management.storageError||machineManagement.storageError)return '原管理台账尚未安全读取，请保留原记录。';
    return executionRecoveryReason(managementRows,machineId,nodeId,allNodes,allMachines,data.instances,chosenWorkspace);
  }
  function queryManagement(lane:ManagementLane){
    if(lane==='node')return management.query();if(lane==='machine')return machineManagement.query();
    return graphRecovery.query(managementRows.filter(row=>row.lane===lane));
  }
  function managementReason(machineId?:string,nodeId?:string){
    const machine=allMachines.find(m=>m.machineId===machineId);
    const reason=management.blockReason(machineId,machine?.connectionId,nodeId)||machineManagement.blockReason(machineId,machine?.connectionId,nodeId);
    return reason?(machine?.name||'来源机器')+'：'+reason:'';
  }
  function nodeAction(node: AgentNode, action: NodeAction) {
    setNodeDialog({ node, action });
  }
  async function stopBackground() {
    if (stopping.current) return;
    stopping.current = true;
    setBusy(true);
    setNotice("");
    try {
      await bridge().window("quit-background");
    } catch (e) {
      stopping.current = false;
      setBusy(false);
      setNotice((e as Error).message);
      setStopDialog(false);
      void refresh();
    }
  }
  async function openConversation(c: Conversation, fromTaskDetail = false, fromLocator = false) {
    if (data.directory !== latestSnapshot.current.directory) return;
    const selection: DetailSelection = { id: c.conversationId, machineId: c.machineId };
    if (fromLocator) {
      if (error || !c.machineId || !c.nodeId || (machineFilter !== "all" && c.machineId !== machineFilter)) return;
      const matches = latestSnapshot.current.conversations.filter(row => row.machineId === c.machineId && row.conversationId === c.conversationId);
      const original = matches[0];
      if (matches.length !== 1 || !original || original.nodeId !== c.nodeId || (!showChecks && isVerificationConversation(original))) return;
      selection.locatorIdentity = { nodeId: c.nodeId, verification: isVerificationConversation(original) };
      c = original;
    }
    conversationSelection.current = selection;
    if (
      fromTaskDetail &&
      (machineFilter === "all" || c.machineId === machineFilter) &&
      (showChecks || !isVerificationConversation(c))
    ) {
      pendingAuditHeadingFocus.current = selection;
    }
    setConversationRead({id:c.conversationId,status:"loading"});
    setConversation(c);
    setPage("conversations");
    await refresh();
  }
  async function openTask(t: Task, fromTeam = false, auditBookmark?: AuditBookmark, routing = false) {
    if (data.directory !== latestSnapshot.current.directory) return;
    if (fromTeam && (!t.nodeId || !t.machineId || !t.requestId)) return;
    taskSelection.current = { id: t.taskId, machineId: t.machineId, auditBookmark,
      teamIdentity: fromTeam && t.nodeId ? { requestId: t.requestId, nodeId: t.nodeId } : undefined, routingOriginal: routing?t:undefined };
    setTaskRead({id:t.taskId,machineId:t.machineId,status:"loading"});
    setTask(t);
    await refresh();
  }
  function openBookmarkedTask(value: AuditBookmark) {
    if (error || loading || data.directory !== latestSnapshot.current.directory) return;
    const task = resolveAuditBookmark(value, data.directory, latestSnapshot.current.tasks);
    if (task) void openTask(task, false, value);
  }
  async function reconnectMachine(machine: Machine) {
    if (
      data.machineManagement &&
      machine.connectionId &&
      machine.connectionState !== "needs_credentials"
    ) {
      await machineManagement.run(
        machine.connectionId,
        machine.machineId,
        machine.revision || 1,
        "reconnect",
      );
      return;
    }
    if (machine.connectionState === "needs_credentials") {
      setSshDialog({ machine });
      return;
    }
    await act("reconnect", async () => {
      try {
        const result = await call<{
          status?: SshConnectionState;
          connectionState?: SshConnectionState;
        }>("machine.reconnect", { machineId: machine.machineId });
        if ((result.status || result.connectionState) === "needs_credentials")
          setSshDialog({ machine });
      } catch (failure) {
        if (
          /CREDENTIAL|AUTH_REQUIRED/.test(
            (failure as Error & { code?: string }).code || "",
          )
        ) {
          setSshDialog({ machine });
          return;
        }
        throw failure;
      }
    });
  }
  const scopedConversations = useMemo(() => machineFilter === "all" ? data.conversations
    : data.conversations.filter(c => c.machineId === machineFilter), [data.conversations, machineFilter]);
  const visibleTasks = useMemo(() => data.tasks.filter(
    (t) =>
      !t.verification &&
      (machineFilter === "all" || t.machineId === machineFilter),
  ), [data.tasks, machineFilter]);
  const auditTasks = useMemo(() => agentScope ? visibleTasks.filter(task =>
    task.machineId === agentScope.machineId && task.nodeId === agentScope.nodeId
  ) : visibleTasks, [visibleTasks, agentScope]);
  const running = data.tasks.filter(
    (t) =>
      !t.verification && ["queued", "accepted", "running"].includes(t.status),
  ).length;
  const connected = nodes.filter(node => node.connected);
  const callers = new Set(connected.filter(canCallBridge).map(node => node.nodeId));
  const recipients = new Set(connected.filter(canReceiveDelegation).map(node => node.nodeId));
  const hasCompatiblePair = callers.size > 0 && recipients.size > 0
    && (callers.size > 1 || recipients.size > 1 || !recipients.has(callers.values().next().value!));
  const hasCompatibleRelation = (data.relations ?? [{ ...relationship, enabled: true }]).some(
    relation => relation.enabled && !!relation.leaderId && callers.has(relation.leaderId)
      && relation.memberIds.some(id => id !== relation.leaderId && recipients.has(id)),
  );
  const delegationEvidence = useMemo(
    () => indexDelegationEvidence(data.tasks, data.delegations ?? []),
    [data.tasks, data.delegations],
  );
  const firstSuccessfulDelegation = useMemo(() => data.delegations?.length
    ? data.tasks.find(item => item.status === "succeeded" && !isVerificationTask(item)
      && delegationEvidence.hasOriginal(item))
    : undefined,
  [data.tasks, data.delegations, delegationEvidence]);
  const successfulDelegation = page === "relations" ? firstSuccessfulDelegation : undefined;
  const firstUse = successfulDelegation ? 3 : hasCompatibleRelation ? 2 : hasCompatiblePair ? 1 : 0;
  const firstUseConnectionHint = !connected.length
    ? "先接入至少两个 Agent：一个可调用 Bridge MCP，另一个可接收委派。可在机器列表添加，或扫描本机已安装的工具。"
    : connected.length === 1
      ? "再接入一个 Agent；主 Agent 要能调用 Bridge MCP，子 Agent 要能接收委派。"
      : !callers.size
        ? "已接入的 Agent 没有确认能调用 Bridge MCP 的节点。接入或核对一个可作为主 Agent 的节点。"
        : !recipients.size
          ? "已接入的 Agent 没有确认能接收委派的节点。接入或核对一个可作为子 Agent 的节点。"
          : "当前只有同一个节点可以担任这两个角色。请再接入一个可调用 Bridge MCP 或可接收委派的 Agent。";
  function originalAgentLocation(identity: { machineId?: string; nodeId?: string }): { reason: string } | { machineId: string; nodeId: string } {
    const { machineId, nodeId } = identity;
    if (!machineId || !nodeId) return { reason: "原任务缺少完整的 Agent 安装标识。" } as const;
    if (machineFilter !== "all" && machineFilter !== machineId) return { reason: "原 Agent 不在当前机器范围内。" } as const;
    if (!snapshotReady || error) return { reason: "当前机器清单不可确认，请先恢复读取。" } as const;
    const node = auditNodesBySource.get(JSON.stringify([machineId, nodeId]));
    const owner = allMachines.filter(machine => machine.machineId === machineId);
    if (!node || owner.length !== 1) return { reason: "当前清单中没有可唯一确认的原 Agent。" } as const;
    if (node.removed || node.supersededBy || owner[0]?.removed) return { reason: "原 Agent 仅保留历史记录。" } as const;
    return { machineId, nodeId } as const;
  }
  const callerNames = useIndependentCallerNames(data, snapshotReady && !loading && !error);
  const taskAgent = task ? originalAgentLocation(task) : null;
  const taskAgentNode = task ? nodeFor(task) : undefined;
  const liveLocator = locatedAgent && page === "machines" && locatedAgent.directory === data.directory
    && !("reason" in originalAgentLocation(locatedAgent)) ? locatedAgent : null;
  useEffect(() => {
    if (locatedAgent && !liveLocator) setLocatedAgent(null);
  }, [locatedAgent, liveLocator]);
  const source = task && delegationEvidence.source(task);
  const originalConversations = task?.conversationId ? data.conversations.filter(c =>
    c.conversationId === task.conversationId && (c.machineId || undefined) === (task.machineId || undefined),
  ) : [];
  const originalConversation = originalConversations.length === 1
    && (!!task?.machineId || data.conversations.filter(c=>c.conversationId===task?.conversationId).length === 1)
      ? originalConversations[0] : undefined;
  const originalConversationUnavailable = !originalConversation ? "当前快照中没有可确认归属的原会话。"
    : machineFilter !== "all" && originalConversation.machineId !== machineFilter
      ? "原会话不在当前机器范围内。"
      : !showChecks && isVerificationConversation(originalConversation)
        ? "原会话属于隐藏的连接验证记录。"
        : undefined;
  function machineAction(
    m: Machine,
    action:
      | "scan"
      | "disconnect"
      | "reconnect"
      | "details"
      | "edit"
      | "remove"
      | "daemon",
    returnFocus?: HTMLElement,
  ) {
    if (action === "reconnect") void reconnectMachine(m);
    else if (action === "details") setSshDetails({ machineId: m.machineId, connectionId: m.connectionId,
      returnFocus: returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : undefined),
    });
    else if (action === "daemon") setDaemonDialog(m);
    else if (action === "edit") setSshDialog({ machine: m, editing: true });
    else if (action === "remove" || action === "disconnect")
      setMachineDialog({ machine: m, action, returnFocus });
    else if (action === "scan")
      void act(
        "scan",
        () => call("discover", { machineId: m.machineId }),
        "扫描完成。",
      );
  }
  const filters = (
    <><div className="machine-tabs" aria-label="机器筛选">
      <button
        aria-pressed={machineFilter === "all"}
        className={machineFilter === "all" ? "active" : ""}
        onClick={() => setMachineFilter("all")}
      >
        全部机器
      </button>
      {machines.map((m) => (
        <button
          aria-pressed={machineFilter === m.machineId}
          className={machineFilter === m.machineId ? "active" : ""}
          key={m.machineId}
          onClick={() => setMachineFilter(m.machineId)}
        >
          {m.name}
        </button>
      ))}
      {snapshotReady && machineScopeUnavailable && (
        <p className="machine-scope-notice" role="status">
          所选机器已不在最近一次读取的清单中。仍保留当前范围；如需查看其他机器，请选“全部机器”。
        </p>
      )}
    </div>
    {data.directory && <MachinePins key={data.directory} directory={data.directory} machines={machines}
      ready={snapshotReady && !error && !loading} machineFilter={machineFilter} onSelect={setMachineFilter} />}
    </>
  );
  return (
    <AppShell
      page={page}
      onPage={setPage}
      preferences={preferences}
      preferencesFailed={preferencesFailed}
      onlineCount={machines.filter((m) => m.online).length}
      loading={loading}
      error={error}
      connectionError={privateDirectoryFailure}
      counts={{
        machines: machines.length,
        home: uniqueTaskRows(data.tasks).filter(task=>!isTerminal(task)).length,
        board: running,
        conversations: data.conversations.filter(
          (c) => c.kind !== "verification",
        ).length,
      }}
      onTheme={() => changeTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark")}
      onRefresh={() => void refresh(!!error)}
      onWindow={(action) => void bridge().window(action)}
    >
      {error && !privateDirectoryFailure && <RelationConflictPanel onRecovered={message=>{setNotice(message);void refresh();}}/>}
      {journal.length > 0 && (
        <div className="notice-banner">
          <ShieldCheck size={17} />
          <span>
            {journal.length}{" "}
            个操作的回应尚未确认。原执行资源保留占位，独立节点仍可使用。请查询原请求。
          </span>
          <button className="text-btn" onClick={() => showSettings('recovery')}>
            查看操作
          </button>
        </div>
      )}
      {notice && (
        <div className="network-notice" role="status">
          {notice}
          <button aria-label="关闭提示" onClick={() => setNotice("")}>
            <X size={14} />
          </button>
        </div>
      )}
      {managementRows.some(row=>row.lane==='machine') && (
        <div className="notice-banner" role="status">
          原机器管理操作待核对，相关机器的执行、管理及新增授权继续受保护；已有授权可单独撤销。
          <button
            className="text-btn"
            disabled={graphRecovery.querying} onClick={() => void queryManagement('machine')}
          >
            {graphRecovery.querying?'正在查询原管理操作…':'查询原机器操作'}
          </button>
        </div>
      )}
      {managementRows.some(row=>row.lane==='node') && (
        <div className="notice-banner" role="status">
          原节点管理操作待核对，冲突节点的执行、管理及新增授权继续受保护；独立节点仍可使用，已有授权可单独撤销。
          <button className="text-btn" disabled={graphRecovery.querying} onClick={() => void queryManagement('node')}>
            {graphRecovery.querying?'正在查询原管理操作…':'查询原节点操作'}
          </button>
        </div>
      )}
      {(['relation','layout'] as const).filter(lane=>managementRows.some(row=>row.lane===lane)).map(lane=><div key={lane} className="notice-banner" role="status">
        {lane==='relation'?'原协作授权操作待核对，执行与授权保护保留。':'原布局操作待核对，独立执行仍可使用。'}
        <button className="text-btn" disabled={graphRecovery.querying} onClick={()=>void queryManagement(lane)}>{graphRecovery.querying?'正在查询原管理操作…':lane==='relation'?'查询原授权操作':'查询原布局操作'}</button>
      </div>)}
      {managementSummary&&<div className="notice-banner" role="status">{managementSummary}</div>}
      {graphRecovery.error&&<div className="notice-banner" role="status">管理台账读取失败，原未知记录与保护保留；请稍后查询原操作。</div>}
      {page === "home" && (
        <TaskWorkbench data={data} callerNames={callerNames} ready={snapshotReady} current={snapshotReady && !loading && !error}
          onOpen={task => { if (machineFilter !== "all") setMachineFilter("all"); void openTask(task); }}
          onConnect={() => { setMachineFilter("all"); setPage("machines"); }}
          onNetwork={() => { setMachineFilter("all"); setPage("machines"); }} onAudit={() => { setMachineFilter("all"); setPage("board"); }} />
      )}
      {!snapshotReady && (page === "teams" || page === "board" || page === "conversations") && (
        <p className="notice-banner" role="status">
          {loading ? "正在读取后台数据" : "后台数据尚未读取"}
        </p>
      )}
      {snapshotReady && page === "teams" &&
        (data.teamSpaceSupported ? (
          <Suspense fallback={
            <p className="notice-banner" role="status">正在加载小队设置…</p>
          }>
            <TeamWorkspace key={data.directory} nodes={nodes} directory={data.directory} settingsOnly
              findOriginalTask={attempt => {
                const snapshot = latestSnapshot.current;
                return snapshot.directory === data.directory
                  ? findTeamOriginalTask(attempt, snapshot.tasks, snapshot.nodes ?? [], snapshot.machines ?? [])
                  : undefined;
              }}
              onOpenOriginalTask={task => void openTask(task, true)}
            />
          </Suspense>
        ) : (
          <div className="notice-banner">
            当前后台尚不支持小队协作。请在“设置”中停止后台并退出，再重新打开新版程序。
          </div>
        ))}
      {page === "machines" && (
        <>
          <div className="agents-intro">
            <h1 className="sr-only">Agents</h1>
            <p>打开接入开关，连接本机已安装的 Agent。原账号、模型和会话保留。</p>
            <button className="agents-add-machine" disabled={!snapshotReady || !!error || loading || busy} onClick={() => setSshDialog({})}><Plus size={14}/>添加远端机器</button>
          </div>
          {!snapshotReady ? (
            <div className="ui-empty" role="status">
              <Monitor size={24} aria-hidden="true" />
              <h3>{loading ? "正在读取机器与 Agent" : "机器与 Agent 尚未读取"}</h3>
            </div>
          ) : (
            <>
                <MachineInventory
                  directory={data.directory}
                  openSettings={() => showSettings('recovery')}
                  configure={configureAgent}
                  locatedAgent={liveLocator}
                  onClearLocate={() => { setLocatedAgent(null); machineSearch.current?.focus(); }}
                  machines={machines}
                  nodes={nodes}
                  relation={relationship}
                  filter={machineFilter}
                  machineScopeUnavailable={machineScopeUnavailable}
                  query={machineQuery}
                  stale={!!error || loading}
                  executionLocked={executionLocked}
                  busy={busy}
                  metadataBusy={managementLocked}
                  managementReason={managementReason}
                  executionReason={executionReason}
                  managementSupported={!!data.nodeManagement}
                  machineManagementSupported={!!data.machineManagement}
                  daemonManagementSupported={!!data.daemonManagement}
                  blocked={blocked}
                  configurationOnly
                  compact
                  compactSearch={<label className="ui-search">
                  <Search size={15} />
                  <input
                    ref={machineSearch}
                    type="search"
                    aria-label="搜索机器与 Agent"
                    placeholder="搜索机器、Agent 或安装位置…"
                    value={machineQuery}
                    onChange={(e) => setMachineQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && machineQuery) {
                        e.preventDefault();
                        setMachineQuery("");
                      }
                    }}
                  />
                  {machineQuery && (
                    <button
                      className="icon-btn"
                      aria-label="清空机器搜索"
                      onClick={() => {
                        setMachineQuery("");
                        machineSearch.current?.focus();
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </label>}
                  compactMachineFilters={filters}
                  attach={(id, machineId) => {
                    const matching = nodes.filter(n => n.nodeId === id && n.machineId === machineId);
                    if (matching.length === 1) void management.run(id, machineId!, "attach");
                  }}
                  nodeAction={nodeAction}
                  addAgent={setAddAgent}
                  machineAction={machineAction}
                />
            </>
          )}
        </>
      )}
      {page === "relations" && (
        <>
          <CollaborationRoutingPage key={data.directory||"routing-pending"} data={data} ready={snapshotReady} current={!error&&!loading&&snapshotReady}
            authorizationLocked={!!relationReason||graphExecutionLocked||busy}
            onOpen={t=>void openTask(t,true,undefined,true)} onAudit={()=>setPage("board")}
            onNativeAuthorization={m=>{setRoutingLeaderId(m?.node?.nodeId);setPolicyOpen(true);}}
            onIndependentAuthorization={()=>setCallerOpen(v=>!v)} onAdvanced={()=>setRoutingAdvanced(v=>!v)}/>
          {callerOpen&&data.directory&&<div ref={routingCallerArea} className="routing-advanced-wrap"><div className="routing-panel-head"><h2>独立主身份 · 原授权</h2><button className="routing-btn" onClick={()=>setCallerOpen(false)}>关闭</button></div>
            <div className="team-workspace"><IndependentCallerPanel key={data.directory} directory={data.directory} routingMode online={!error&&!loading} nativeNodes={nodes.filter(n=>n.connected&&n.online&&canReceiveDelegation(n)&&routingTargetAdapter(n.adapter)).map(n=>({nodeId:n.nodeId,name:n.name,machineId:n.machineId,machineName:machineName(n.machineId),adapter:n.adapter}))}/></div></div>}
          {routingAdvanced&&<div className="routing-advanced-wrap" ref={routingAdvancedArea}><div className="routing-panel-head"><h2>高级 · 原关系与操作核对</h2><button className="routing-btn" onClick={()=>setRoutingAdvanced(false)}>收起高级</button></div></div>}
          {snapshotReady && routingAdvanced && !callerOpen && (
            <section className="access-guide" aria-labelledby="access-guide-title">
              <div className="access-guide-main">
                <h2 id="access-guide-title">首次委派</h2>
                <ol>
                  {["发现并接入", "连接与授权", "验证原任务"].map((step, index) => (
                    <li key={step} aria-current={index === firstUse ? "step" : undefined}>
                      <span className="access-step-mark" aria-hidden="true">
                        {index < firstUse ? <Check size={12} /> : index + 1}
                      </span>
                      {step}
                      {index < firstUse && <span className="sr-only">，已完成</span>}
                    </li>
                  ))}
                </ol>
                <p>{[
                  firstUseConnectionHint,
                  "为能调用 Bridge MCP 的主 Agent 与能接收委派的子 Agent 保存授权，再检查主 Agent 的 MCP 加载。",
                  "在主 Agent 的原生会话中发起一次只读连通测试，再到执行审计查看原任务。",
                  "已记录一条成功的委派。",
                ][firstUse]}</p>
                {firstUse === 2 && <FirstDelegationExample />}
              </div>
              <button className="btn small" disabled={!snapshotReady || !data.directory} onClick={() => setCallerOpen(true)}>接入独立主 Agent <ArrowRight size={14} /></button>
              {firstUse === 1 && <button className="btn small" onClick={() => setPolicyOpen(true)}>
                设置授权 <ArrowRight size={14} />
              </button>}
              {firstUse === 2 && <button className="btn small" onClick={() => setPage("board")}>
                查看执行审计 <ArrowRight size={14} />
              </button>}
              {successfulDelegation && <button className="btn small" onClick={() => {
                setPage("board");
                void openTask(successfulDelegation);
              }}>查看原任务 <ArrowRight size={14} /></button>}
            </section>
          )}
          {snapshotReady && routingAdvanced && !callerOpen && (
            <DelegationPreflight
              key={JSON.stringify([data.directory, machineFilter])}
              nodes={nodes}
              allNodes={allNodes}
              machines={allMachines}
              machineFilter={machineFilter}
              relations={data.relations}
              readState={error || loading ? "stale"
                : graphExecutionLocked || relationReason ? "authorization-unresolved" : "current"}
              blocked={node => node.busy || !!executionReason(node.machineId, node.nodeId)
                || !!managementReason(node.machineId, node.nodeId)}
            />
          )}
        </>
      )}
      {policyOpen&&data.directory&&<ConnectionPolicyPanel directory={data.directory} nodes={nodes} machineName={machineName} online={!error&&!loading} routingMode={page==="relations"&&!routingAdvanced} preferredLeaderId={routingLeaderId} onClose={()=>setPolicyOpen(false)}/>}
      {data.directory && (
        <AgentGraph
          key={data.directory}
          directory={data.directory}
          machines={machines}
          nodes={nodes}
          relation={relationship}
          relationReason={relationReason}
          onExecutionLockChange={setGraphExecutionLocked}
          hidden={page !== "relations" || !routingAdvanced || callerOpen}
          filter={machineFilter}
          online={!error && !loading}
          busy={busy}
                  managementReason={managementReason}
                  executionReason={executionReason}
          notify={setNotice}
          configurationOnly
          blocked={blocked}
          daemonManagementSupported={!!data.daemonManagement}
          machineManagementSupported={!!data.machineManagement}
          managementSupported={!!data.nodeManagement}
          nodeAction={nodeAction}
          addAgent={setAddAgent}
          attach={(id) => {
            const n = nodes.find((n) => n.nodeId === id);
            if (n) void management.run(n.nodeId, n.machineId, "attach");
          }}
          machineAction={machineAction}
          configure={configureAgent}
        />
      )}
      {snapshotReady && page === "relations" && routingAdvanced && !!data.delegations?.length && data.directory && (
        <DelegationActivityBoard key={"delegation-activity:" + data.directory} data={data} evidence={delegationEvidence}
          current={!error && !loading} onOpen={openBookmarkedTask} />
      )}
      {snapshotReady && page === "relations" && routingAdvanced && !!data.delegations?.length && (
        <DelegationHistory key={"delegation-history:" + data.directory} delegations={data.delegations} evidence={delegationEvidence}
          nodeName={nodeName} stale={!!error}
          open={(original) => { setPage("board"); void openTask(original); }} />
      )}
      {snapshotReady && page === "board" && (
        <TasksPage
          auditHeadingRef={taskAuditHeading}
          scope={<>{filters}<label className="inventory-adapter-filter">执行 Agent
            <select aria-label="执行 Agent" value={agentScope ? JSON.stringify([agentScope.machineId,agentScope.nodeId]) : ""} onChange={event=>{
              const node=nodes.find(n=>JSON.stringify([n.machineId,n.nodeId])===event.target.value);
              if(node && nodes.filter(n=>n.machineId===node.machineId&&n.nodeId===node.nodeId).length===1)
                setAgentAudit({directory:data.directory,machineId:node.machineId,nodeId:node.nodeId,label:machineName(node.machineId)+" / "+node.name});
              else setAgentAudit(null);
            }}><option value="">全部 Agent</option>{nodes.filter(n=>nodes.filter(other=>other.machineId===n.machineId&&other.nodeId===n.nodeId).length===1).map(n=><option key={JSON.stringify([n.machineId,n.nodeId])} value={JSON.stringify([n.machineId,n.nodeId])}>{machineName(n.machineId)} / {n.name}</option>)}</select>
          </label>{agentScope && <div className="audit-agent-scope">
            <span>仅查看此 Agent：{agentScope.label}</span>
            <button className="text-btn" type="button" onClick={() => {
              setAgentAudit(null);
              taskAuditHeading.current?.focus();
            }}>移除 Agent 筛选</button>
          </div>}</>}
          tasks={auditTasks}
          machineName={machineName}
          nodeFor={nodeFor}
          onOpen={(t) => void openTask(t)}
          auditOnly
          auditControls={{
            directory: data.directory,
            exportCurrent: !error && !loading && !!data.directory,
            onOpenBookmark: openBookmarkedTask,
            compareScope: JSON.stringify([data.directory, machineFilter, agentScope?.machineId, agentScope?.nodeId]),
            presets: data.directory && !agentScope ? (
              <AuditPresetControls
                key={data.directory}
                directory={data.directory}
                filters={{ machineFilter: view.machineFilter, taskStatus: view.taskStatus }}
                validScope={id => id === "all" || (!error && !loading && machines.filter(machine => machine.machineId === id).length === 1)}
                scopeLabel={id => id === "all" ? "全部机器" : machines.find(machine => machine.machineId === id)?.name ?? "机器不可用"}
                onApply={value => updateWorkspaceView(value)}
              />
            ) : undefined,
            search: view.taskQuery,
            status: view.taskStatus,
            onSearchChange: value => updateWorkspaceView({ taskQuery: value }),
            onStatusChange: value => updateWorkspaceView({ taskStatus: value }),
          }}
        />
      )}
      {snapshotReady && page === "conversations" && (
        <ConversationsPage
          auditHeadingRef={conversationAuditHeading}
          auditDirectory={data.directory}
          auditSnapshotStale={!!error}
          onLocateAudit={(c) => void openConversation(c, false, true)}
          scope={filters}
          executionLocked={executionLocked}
          conversations={scopedConversations}
          selected={conversation}
          detailRead={conversationRead}
          onReload={()=>void refresh()}
          showChecks={showChecks}
          onShowChecks={value => updateWorkspaceView({ showChecks: value })}
          searchControl={{
            value: view.conversationQuery,
            onChange: value => updateWorkspaceView({ conversationQuery: value }),
          }}
          machineName={machineName}
          nodeFor={nodeFor}
          onOpen={(c) => void openConversation(c)}
          onTask={(t) => void openTask(t)}
          auditOnly
          busy={busy}
          blocked={blocked}
        />
      )}
      {snapshotReady && page === "settings" && <section className="product-capability-settings"><AgentCapabilityComparison key={data.directory} machines={machines} nodes={nodes} filter="all" stale={!!error || loading}/></section>}
      {page === "settings" && (
        <Suspense fallback={<p className="notice-banner" role="status">正在加载设置…</p>}>
          <SettingsPage
            showRecovery={settingsSection === "recovery"}
            onRecoveryShown={clearSettingsSection}
            preferences={prefs}
            onTheme={changeTheme}
            preferencesReady={preferences !== null}
            snapshotReady={snapshotReady}
            directory={data.directory}
            machines={allMachines}
            nodes={nodes}
            journal={journal}
            recoveryItems={recoveryItems}
            managementRows={managementRows}
            managementOutcomes={graphRecovery.outcomes}
            managementSummary={managementSummary}
            managementQuerying={graphRecovery.querying}
            onQueryManagement={lane=>void queryManagement(lane)}
            onCleanup={()=>void queryOriginals(true)}
            machineName={machineName}
            busy={busy}
            managementLocked={managementLocked}
            managementReason={managementReason}
            machineManagementSupported={!!data.machineManagement}
            onRestore={(m) =>
              void machineManagement.run(
                m.connectionId!,
                m.machineId,
                m.revision || 1,
                "restore",
              )
            }
            onCloseWindow={() => void bridge().window("close")}
            onStop={() => setStopDialog(true)}
            querying={querying}
            onQuery={() => void queryOriginals()}
          />
        </Suspense>
      )}
      {configuration && (
        <Suspense fallback={
          <p className="notice-banner" role="status">正在加载 Agent 配置…</p>
        }>
          <AgentConfigurationDialog
            key={configuration.node.machineId+':'+configuration.node.nodeId}
            node={allNodes.find(node=>node.nodeId===configuration.node.nodeId&&node.machineId===configuration.node.machineId)||configuration.node}
            machine={allMachines.find(machine=>machine.machineId===configuration.machine.machineId)||configuration.machine}
            unavailable={!nodes.some(node=>node.nodeId===configuration.node.nodeId&&node.machineId===configuration.node.machineId)||!machines.some(machine=>machine.machineId===configuration.machine.machineId)}
            onClose={()=>setConfiguration(null)}
          />
        </Suspense>
      )}
      {addAgent && (customRuntimeOpen ? (
        <CustomRuntimeDialog machine={addAgent} onClose={() => setCustomRuntimeOpen(false)} onCreated={async () => {
          await refresh();
          setCustomRuntimeOpen(false);
          setNotice("运行时已创建，可以添加并接入。");
        }} />
      ) : (
        <div className="modal-overlay">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="添加 Agent"
          >
            <div className="modal-head">
              <h2>添加 Agent · {addAgent.name}</h2>
              <button
                className="icon-btn"
                aria-label="关闭添加 Agent"
                onClick={() => setAddAgent(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {!data.nodeManagement && (
                <p role="alert">
                  当前后台不支持节点管理。请在“设置 →
                  后台运行”停止旧后台并重新打开新版程序。
                </p>
              )}
              <button
                className="btn"
                disabled={
                  busy || !!error || loading || !liveAddMachine?.online
                }
                onClick={() =>
                  void act(
                    "scan",
                    () => call("discover", { machineId: addAgent.machineId }),
                    "扫描完成。",
                  )
                }
              >
                重新扫描 Agent
              </button>
              {data.nodeManagement && (
                <button type="button" className="btn" disabled={busy || !!error || loading || !liveAddMachine?.online || blocked(addAgent.machineId)} onClick={() => setCustomRuntimeOpen(true)}>
                  手动添加 Agent
                </button>
              )}
              <label className="agent-picker-type">Agent 类型
                <select aria-label="添加 Agent 类型" value={addAgentType} onChange={event=>setAddAgentType(event.target.value)}>
                  <option value="all">全部已发现的 Agent</option>
                  {Object.entries(agentTools).map(([kind,tool])=><option key={kind} value={kind}>{tool.fullName}{allNodes.some(n=>!n.supersededBy && n.machineId===addAgent.machineId && n.adapter===kind) ? " · 已发现" : " · 未发现"}</option>)}
                </select>
              </label>
              <p className="runtime-help">类型目录不代表所选机器已安装或已验证。若未自动发现，可手动添加受支持的 Agent。</p>
              <div className="node-picker">
                {allNodes
                  .filter((n) => !n.supersededBy && n.machineId === addAgent.machineId && (addAgentType === "all" || n.adapter===addAgentType))
                  .map((n) => (
                    <div className="agent-candidate" key={n.nodeId}>
                      <strong>
                        <AgentIcon adapter={n.adapter} size={22} /> {n.name} · {n.version || "版本未知"}
                      </strong>
                      <small>
                        {n.removed ? "已移除，可重新接入" : nodeStatus(n)}
                      </small>
                      {n.executable?.startsWith("custom-runtime:") ? <small>自定义运行时</small> : <code>{n.executable}</code>}
                      <button
                        className="btn"
                        disabled={
                          !!managementReason(n.machineId,n.nodeId) || busy ||
                          graphExecutionLocked ||
                          !data.nodeManagement ||
                          !!error || loading || !liveAddMachine?.online ||
                          !n.online ||
                          !n.healthy ||
                          !n.executionSupported ||
                          n.busy ||
                          blocked(n.machineId) ||
                          (n.connected && !n.removed)
                        }
                        onClick={() =>
                          void management
                            .run(n.nodeId, n.machineId, "attach")
                            .then((ok) => {
                              if (ok) setAddAgent(null);
                            })
                        }
                      >
                        {n.connected && !n.removed
                          ? "已接入"
                          : n.removed
                            ? "重新添加"
                            : "添加并接入"}
                      </button>
                    </div>
                  ))}
              </div>
              {!allNodes.some((n) => !n.supersededBy && n.machineId === addAgent.machineId && (addAgentType==="all" || n.adapter===addAgentType)) && (
                <p>
                  当前未发现所选类型的 Agent。请在目标机器安装并登录，再重新扫描。
                </p>
              )}
            </div>
          </section>
        </div>
      ))}
      {nodeDialog && (
        <div className="modal-overlay">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={
              nodeDialog.action === "remove" ? "移除 Agent" : "断开 Agent"
            }
          >
            <div className="modal-head">
              <h2>
                {nodeDialog.action === "remove" ? "移除" : "断开"}{" "}
                {nodeDialog.node.name}？
              </h2>
              <button
                className="icon-btn"
                aria-label="关闭节点操作确认"
                disabled={management.working}
                onClick={() => setNodeDialog(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p>
                {machineName(nodeDialog.node.machineId)} /{" "}
                {nodeDialog.node.name}
              </p>
              <p>
                {nodeDialog.action === "remove"
                  ? "从机器图中移除，之后可在原机器的“添加 Agent”中恢复。"
                  : "停止通过 AgentBridge 接收新需求，保留节点，之后可重新接入。"}
                任务、会话和原生安装配置保留。
              </p>
              <p>
                与此节点有关的协作授权会同时撤销；若它是主
                Agent，会清除当前主节点及子授权。正在执行、等待处理或回应未知的节点无法操作。
              </p>
              <button
                className="btn"
                disabled={management.working}
                onClick={() => setNodeDialog(null)}
              >
                返回
              </button>{" "}
              <button
                className="btn primary"
                disabled={
                  !!managementReason(nodeDialog.node.machineId,nodeDialog.node.nodeId) || busy ||
                  graphExecutionLocked ||
                  !data.nodeManagement ||
                  !nodeDialog.node.online ||
                  nodeDialog.node.busy ||
                  blocked(nodeDialog.node.machineId)
                }
                onClick={() =>
                  void management
                    .run(
                      nodeDialog.node.nodeId,
                      nodeDialog.node.machineId,
                      nodeDialog.action,
                    )
                    .then((ok) => {
                      if (ok) setNodeDialog(null);
                    })
                }
              >
                确认{nodeDialog.action === "remove" ? "移除" : "断开"}
              </button>
            </div>
          </section>
        </div>
      )}
      {machineDialog && (
        <div className="modal-overlay">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="机器操作确认"
            ref={machineModal}
            tabIndex={-1}
          >
            <div className="modal-head">
              <h2>
                {machineDialog.action === "remove" ? "移除机器" : "断开机器"} ·{" "}
                {machineDialog.machine.name}
              </h2>
              <button
                className="icon-btn"
                aria-label="关闭机器操作确认"
                disabled={machineManagement.working}
                onClick={() => setMachineDialog(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p>
                {machineDialog.action === "remove"
                  ? "从机器图移除，并撤销该机器相关的协作授权；可在设置中恢复原机器。"
                  : "断开 SSH 通道并暂停自动重连；之后可手动重新连接。"}
                任务与会话历史、远端后台和原生安装保留。运行、等待或结果未知时请先核对原执行。
              </p>
              {!data.machineManagement && (
                <p role="alert">
                  当前后台不支持机器管理。请在设置中停止旧后台并重新打开新版程序。
                </p>
              )}
              <button
                className="btn"
                ref={machineReturn}
                disabled={machineManagement.working}
                onClick={() => setMachineDialog(null)}
              >
                返回
              </button>{" "}
              <button
                className="btn primary"
                disabled={machineManagement.working || busy || !!managementReason(machineDialog.machine.machineId) || !data.machineManagement}
                onClick={() =>
                  void machineManagement
                    .run(
                      machineDialog.machine.connectionId!,
                      machineDialog.machine.machineId,
                      machineDialog.machine.revision || 1,
                      machineDialog.action,
                    )
                    .then((ok) => {
                      if (ok) {
                        setMachineDialog(current => current === machineDialog ? null : current);
                      }
                    })
                }
              >
                确认
                {machineDialog.action === "remove" ? "移除机器" : "断开机器"}
              </button>
            </div>
          </section>
        </div>
      )}
      {stopDialog && (
        <div className="modal-overlay">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="停止后台"
          >
            <div className="modal-head">
              <h2>停止后台并退出？</h2>
              <button
                className="icon-btn"
                aria-label="关闭后台退出确认"
                disabled={busy}
                onClick={() => setStopDialog(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p>
                机器连接与主从协作将暂停。已接收的远端任务不会被取消，任务和会话记录保留。
              </p>
              <p>若只想关闭界面，请选择“仅关闭窗口”。</p>
              <button
                className="btn"
                disabled={busy}
                onClick={() => setStopDialog(false)}
              >
                继续使用
              </button>{" "}
              <button
                className="btn primary"
                disabled={busy}
                onClick={() => void stopBackground()}
              >
                {busy ? "正在停止后台…" : "确认停止并退出"}
              </button>
            </div>
          </section>
        </div>
      )}
      {daemonDialog && (
        <DaemonDialog
          machine={
            allMachines.find((m) => m.machineId === daemonDialog.machineId) ??
            daemonDialog
          }
          pending={machineManagement.pendingItems.some(i=>i.connectionId===daemonDialog.connectionId&&i.action==='maintainDaemon')||allMachines.find(m=>m.machineId===daemonDialog.machineId)?.daemonMaintenance?.state==='unknown'}
          blockedReason={managementReason(daemonDialog.machineId)||executionReason(daemonDialog.machineId)||(allMachines.find(m=>m.machineId===daemonDialog.machineId)?.busy||(data.nodes||[]).some(n=>n.machineId===daemonDialog.machineId&&n.busy)?'来源机器仍有运行、等待或待核对的任务。':'')||(!data.daemonManagement?'当前中央后台未提供维护能力，请在设置中停止旧后台并打开新版。':'')}
          onClose={() => setDaemonDialog(null)}
          onOpenOperations={() => {setDaemonDialog(null);showSettings('recovery');}}
          confirmNotRun={async()=>{
            const machine=allMachines.find(m=>m.machineId===daemonDialog.machineId)??daemonDialog;
            const operationId=machine.daemonMaintenance?.operationId;
            if(!operationId||!machine.connectionId)throw Error('原维护或连接不可用，请重新核对。');
            await call('machine.confirmMaintenanceNotRun',{operationId,connectionId:machine.connectionId,machineId:machine.machineId,confirmNotRun:true});
            const intent=machineManagement.pendingItems.find(i=>i.operationId===operationId);
            if(intent)await machineManagement.query(intent,false);
            await graphRecovery.reload();await refresh();
          }}
          poll={async () => {
            const intent = machineManagement.pendingItems.find(
              (i) => i.connectionId === daemonDialog.connectionId && i.action === 'maintainDaemon',
            );
            if (intent) await machineManagement.query(intent, false);
          }}
          blockers={() =>
            call<MaintenanceBlockers>("machine.maintenanceBlockers", {
              connectionId: daemonDialog.connectionId,
              machineId: daemonDialog.machineId,
            })
          }
          queryBlocked={(key, op) =>
            call<BlockedOperationResult>("machine.queryBlockedOperation", {
              connectionId: daemonDialog.connectionId,
              machineId: daemonDialog.machineId,
              key,
              op,
            })
          }
          run={(config) =>
            machineManagement.run(
              daemonDialog.connectionId!,
              daemonDialog.machineId,
              allMachines.find((m) => m.machineId === daemonDialog.machineId)
                ?.revision ||
                daemonDialog.revision ||
                1,
              "maintainDaemon",
              config,
            )
          }
        />
      )}
      {sshDetails && (
        <SshConnectionDetails
          key={JSON.stringify([data.directory, sshDetails.machineId, sshDetails.connectionId])}
          recorded={selectSshDetails(snapshot?.machines, sshDetails)}
          stale={!!error || loading}
          onClose={() => {
            const opener = sshDetails.returnFocus;
            setSshDetails(null);
            requestAnimationFrame(() => {
              if (visibleModal()) return;
              const target = isVisibleControl(opener) ? opener : machineSearch.current;
              if (isVisibleControl(target)) target?.focus({ preventScroll: true });
            });
          }}
        />
      )}
      {sshDialog && (
        <AddMachineDialog
          machine={sshDialog.machine}
          editing={sshDialog.editing}
          managementPending={!!managementReason(sshDialog.machine?.machineId)}
          updateConnection={(config) =>
            machineManagement.run(
              sshDialog.machine!.connectionId!,
              sshDialog.machine!.machineId,
              allMachines.find(
                (m) => m.machineId === sshDialog.machine!.machineId,
              )?.revision ||
                sshDialog.machine!.revision ||
                1,
              "updateSsh",
              config,
            )
          }
          platform={prefs.platform}
          onClose={() => {
            setSshDialog(null);
            void refresh();
          }}
          onConnected={() => {
            setSshDialog(null);
            setNotice("Linux 机器已连接，已有 Agent 已自动发现。");
            void refresh();
          }}
        />
      )}
      {task && (
        <TaskDetail
          key={JSON.stringify([task.machineId,task.taskId,taskSelection.current?.teamIdentity?.requestId,taskSelection.current?.auditBookmark])}
          auditOnly
          allowAuditRecovery={(!taskSelection.current?.teamIdentity && !taskSelection.current?.auditBookmark)||!!(taskSelection.current?.routingOriginal&&taskRead?.status==="ready"&&!error&&!loading&&!task.historical&&taskRead.id===task.taskId&&taskRead.machineId===task.machineId&&exactRoutingDetail(taskSelection.current.routingOriginal,task))}
          task={task}
          displayTitle={source?.message}
          auditRoute={{
            caller: source?.callerPrincipalId ? callerNames?.get(source.callerPrincipalId) ?? "独立主身份（名称未核对）" : source && allNodes.filter(node => node.nodeId === source.leaderId).length === 1 ? allNodes.find(node => node.nodeId === source.leaderId)?.name : undefined,
            target: task.machineId && task.nodeId
              ? machineName(task.machineId) + " / " + (taskAgentNode?.name ?? task.nodeId)
              : task.targetAgent,
          }}
          readState={taskRead}
          workbenchSync={error ? "interrupted" : taskDetailNeedsRefresh ? "restoring" : undefined}
          name={taskAgentNode?.name || "历史 Agent"}
          adapter={taskAgentNode?.adapter}
          modelOverride={false}
          busy={
            busy ||
            blocked(task.machineId, taskAgentNode?.nodeId) ||
            !!task.historical ||
            (taskRead?.id===task.taskId&&taskRead.status!=="ready")
          }
          onClose={() => {
            taskSelection.current = null;
            setTask(null);
          }}
          act={act}
          notify={(text) => setNotice(text)}
          conversationUnavailable={originalConversationUnavailable}
          agentLocation={taskAgent ? "reason" in taskAgent ? { reason: taskAgent.reason } : { locate: () => {
            const resolved = originalAgentLocation(task);
            if ("reason" in resolved) return;
            setLocatedAgent({ ...resolved, directory: data.directory });
            taskSelection.current = null;
            setTask(null);
            setPage("machines");
          } } : undefined}
          onConversation={() => {
            if (!originalConversation || originalConversationUnavailable) return;
            taskSelection.current = null;
            setTask(null);
            void openConversation(originalConversation, true);
          }}
        />
      )}
    </AppShell>
  );
}
