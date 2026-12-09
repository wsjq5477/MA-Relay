import AcpBundlePeek from "./AcpBundlePeek";
import MemoryManifestPreview from "./MemoryManifestPreview";
import MarkdownNotePreview from "./MarkdownNotePreview";
import WorkflowRecipePreview from "./WorkflowRecipePreview";
import { useEffect, useRef } from "react";
import { CheckCheck, Circle, History, Monitor, Palette, Power, RefreshCw, ShieldCheck } from "lucide-react";
import { time } from "./api";
import { BrowserSettings } from "./BrowserSettings";
import { laneNames, redactedOperation, recoveryKey, type RecoveryRow, type QueryOutcome, type ManagementLane } from "./management-recovery";
import { managementLabel, type ManagementRecord } from "./operation-recovery";
import type { AgentNode, Journal, Machine, Preferences, RecoveryItem } from "./types";

export interface SettingsPageProps {
  showRecovery?: boolean;
  onRecoveryShown: () => void;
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

export default function SettingsPage({
  showRecovery = false,
  onRecoveryShown,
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
  const recoverySection = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!showRecovery) return;
    const frame = requestAnimationFrame(() => {
      recoverySection.current?.scrollIntoView({ block: "start" });
      onRecoveryShown();
    });
    return () => cancelAnimationFrame(frame);
  }, [showRecovery, onRecoveryShown]);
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
          ref={recoverySection}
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
        <section className="settings-card" aria-label="本机离线检查">
          <h2>本机离线检查</h2>
          <AcpBundlePeek />
          <WorkflowRecipePreview />
          <MemoryManifestPreview />
          <MarkdownNotePreview />
        </section>
      </div>
    </section>
  );
}
