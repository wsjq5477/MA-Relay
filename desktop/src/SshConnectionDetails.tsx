import { useLayoutEffect, useRef, useState } from "react";
import { Modal } from "./App";
import { sshStageLabel } from "./AddMachineDialog";
import { formatUtcTimestamp } from "./UtcTimestamp";
import type { Machine, SshConnectionState } from "./types";
import "./ssh-connection-details.css";

export type SshDetailsSelection = { machineId: string; connectionId?: string };
type Projection = { stage: SshConnectionState | undefined; version: string | undefined; synced: string | null };
type SelectionProjection = { selectionKey: string; details: Projection | null };
const stageHandoffFocus: Readonly<Partial<Record<SshConnectionState, string>>> = {
  draft: "接入准备",
  validating_host: "主机身份与信任确认",
  awaiting_host_trust: "主机身份与信任确认",
  authenticating: "SSH 认证与凭据",
  inspecting: "远端环境检查",
  ready: "远端环境检查",
  installing: "后台部署",
  starting: "后台启动与身份确认",
  handshaking: "后台启动与身份确认",
  online: "后台连接状态",
  disconnected: "后台连接中断",
  reconnecting: "后台连接恢复",
  needs_credentials: "SSH 认证与凭据",
  blocked: "连接受阻",
  disconnected_manual: "手动断开记录",
  removed: "连接移除记录",
  maintaining: "连接维护",
};
const knownStages = new Set(Object.keys(stageHandoffFocus));
const nextSetupEvidence: Readonly<Partial<Record<SshConnectionState | "unknown", string>>> = {
  draft: "主机身份与信任确认记录",
  validating_host: "主机身份与信任确认记录",
  awaiting_host_trust: "主机身份与信任确认记录",
  needs_credentials: "SSH 认证结果",
  authenticating: "SSH 认证结果",
  inspecting: "远端环境检查结果",
  ready: "远端后台就绪记录",
  installing: "远端后台就绪记录",
  starting: "远端后台启动结果",
  handshaking: "远端后台身份确认结果",
  online: "当前 Agent 身份与可用性记录",
};
const localSettingToReview: Readonly<Partial<Record<SshConnectionState, string>>> = {
  validating_host: "本机对此连接的主机信任设置",
  awaiting_host_trust: "本机对此连接的主机信任设置",
  authenticating: "本机为此连接选择的 SSH 凭据",
  needs_credentials: "本机为此连接选择的 SSH 凭据",
};
const faultEvidence = "仅凭阶段记录无法确认是否已报告故障。";
const versionPattern = /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[a-z\d]+(?:[.-][a-z\d]+)*)?$/i;

export function selectSshDetails(rows: readonly Machine[] | undefined, selected: SshDetailsSelection): SelectionProjection | null {
  if (!selected.machineId || !selected.connectionId) return null;
  const selectionKey = JSON.stringify([selected.machineId, selected.connectionId]);
  const matches = rows?.filter(row => row.machineId === selected.machineId && row.connectionId === selected.connectionId) ?? [];
  const machine = matches.length === 1 ? matches[0] : undefined;
  if (!machine || machine.kind !== "ssh") return { selectionKey, details: null };
  const rawStage = machine.connectionState ?? machine.stage;
  const version = machine.daemonVersion;
  return {
    selectionKey,
    details: {
      stage: rawStage && knownStages.has(rawStage) ? rawStage : undefined,
      version: typeof version === "string" && version.length <= 46 && versionPattern.test(version) && version === version.trim() ? version : undefined,
      synced: formatUtcTimestamp(machine.lastSyncedAt),
    },
  };
}

export function SshConnectionDetails({ recorded, stale, onClose }: {
  recorded: SelectionProjection | null; stale: boolean; onClose: () => void;
}) {
  return <SshConnectionDetailsModal key={recorded?.selectionKey} recorded={recorded?.details ?? null} stale={stale} onClose={onClose} />;
}

function SshConnectionDetailsModal({ recorded, stale, onClose }: {
  recorded: Projection | null; stale: boolean; onClose: () => void;
}) {
  const [last, save] = useState<Projection | null>(null);
  useLayoutEffect(() => {
    if (recorded && !stale) save(previous => previous?.stage === recorded.stage
      && previous?.version === recorded.version && previous?.synced === recorded.synced ? previous : recorded);
  }, [recorded, stale]);
  const retained = stale || !recorded;
  const display = retained ? last ?? recorded : recorded;
  const summaryRef = useRef<HTMLTextAreaElement>(null);
  const copyAttempt = useRef(0);
  const [copied, setCopied] = useState<{ value: string; success: boolean } | null>(null);
  const evidence = !display ? "无可显示的记录" : !recorded ? "连接身份无法确认；阶段来自保留记录"
    : stale ? "上次保留的记录" : "最新读取的记录";
  const stage = display?.stage && knownStages.has(display.stage) ? display.stage : "unknown";
  const observation = !retained
    && stage !== "disconnected" && stage !== "disconnected_manual"
    && stage !== "removed" && stage !== "reconnecting" ? recorded : null;
  const canObserve = observation !== null;
  const [baseline, setBaseline] = useState<Pick<Projection, "stage" | "version"> | null>(null);
  useLayoutEffect(() => {
    if (!canObserve) setBaseline(null);
  }, [canObserve]);
  const stageChanged = baseline?.stage !== observation?.stage;
  const versionChanged = baseline?.version !== observation?.version;
  const handoffFocus = stage === "unknown" ? undefined : stageHandoffFocus[stage];
  const localSetting = !retained && stage !== "unknown" ? localSettingToReview[stage] : undefined;
  const nextEvidence = retained
    ? "原连接的最新阶段记录"
    : nextSetupEvidence[stage] ?? "可定位接入进度的阶段记录";
  const stageSource = retained ? "上次保留的连接记录" : "最新读取的连接记录";
  const stageEvidence = !display
    ? "没有可用于交接的原连接记录。"
    : handoffFocus ? `阶段来自${stageSource}。` : `${stageSource}没有可识别的阶段。`;
  const support = ["SSH 连接诊断", "记录来源：" + evidence, "最后记录阶段：" + stage, faultEvidence].join("\n");
  const result = copied?.value === support ? copied : null;
  async function copy(trigger: HTMLButtonElement) {
    const attempt = ++copyAttempt.current;
    setCopied(null);
    let success = true;
    try { await navigator.clipboard.writeText(support); } catch { success = false; }
    if (!trigger.isConnected || copyAttempt.current !== attempt || summaryRef.current?.value !== support) return;
    setCopied({ value: support, success });
    if (!success && document.activeElement === trigger) {
      summaryRef.current?.focus();
      summaryRef.current?.select();
    }
  }
  return (
    <Modal title="SSH 连接详情" onClose={onClose}>
      <div className="ssh-connection-inspector">
        <p>只读查看已接入机器的连接记录。打开或关闭此窗口不会测试、重连或修改连接。</p>
        <p role="status">{!recorded ? "当前快照无法确认所选连接身份。"
          : stale ? "快照已过期，显示所选连接的保留记录。" : "已在最新快照中匹配所选机器和连接。"}</p>
        <section aria-label="端点阶段摘要">
          <h3>端点阶段摘要</h3>
          <p>{stageEvidence}</p>
          <p>{faultEvidence}</p>
          {localSetting ? <p>建议核对{localSetting}。</p>
            : handoffFocus && <p>交接关注{handoffFocus}。</p>}
          <p>建议下一步核对：{nextEvidence}。</p>
        </section>
        {display ? (
          <dl aria-label={retained ? "上次保留的详情" : "已读取的详情"}>
            <dt>最后记录阶段</dt><dd>{display.stage ? sshStageLabel(display.stage) : "未记录"}</dd>
            <dt>远端后台版本</dt><dd>{display.version ?? "未记录"}</dd>
            <dt>机器上次同步（UTC）</dt><dd>{display.synced ?? "未记录"}</dd>
          </dl>
        ) : <p>没有可显示的原连接详情。</p>}
        {observation && (baseline || observation.stage || observation.version) && (
          <section aria-label="本地观察">
            <button type="button" className="btn small" onClick={() => setBaseline(baseline ? null : {
              stage: observation.stage, version: observation.version,
            })}>{baseline ? "清除观察基准" : "固定观察基准"}</button>
            {baseline && (stageChanged || versionChanged ? (
              <dl aria-label="与观察基准的变化">
                {stageChanged && <>
                  <dt>阶段变化</dt>
                  <dd>{baseline.stage ? sshStageLabel(baseline.stage) : "未记录"} → {observation.stage ? sshStageLabel(observation.stage) : "未记录"}</dd>
                </>}
                {versionChanged && <>
                  <dt>版本变化</dt>
                  <dd>{baseline.version ?? "未记录"} → {observation.version ?? "未记录"}</dd>
                </>}
              </dl>
            ) : <p>与观察基准一致。</p>)}
          </section>
        )}
        <details className="ssh-diagnostics">
          <summary>支持诊断摘要</summary>
          <p>只包含连接阶段和记录来源，不包含地址、凭据或本机路径。</p>
          <textarea ref={summaryRef} aria-label="可复制的 SSH 诊断摘要" value={support} readOnly rows={4} />
          <button type="button" className="btn small" onClick={event => void copy(event.currentTarget)}>复制 SSH 诊断摘要</button>
          <p role="status">{result && (result.success ? "已复制 SSH 诊断摘要。" : "复制失败，请从摘要字段手动复制。")}</p>
        </details>
      </div>
    </Modal>
  );
}
