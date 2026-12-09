import { useLayoutEffect, useState } from "react";
import { Modal } from "./App";
import { sshStageLabel } from "./AddMachineDialog";
import { formatUtcTimestamp } from "./UtcTimestamp";
import type { Machine, SshConnectionState } from "./types";
import "./ssh-connection-details.css";

export type SshDetailsSelection = { machineId: string; connectionId?: string };
type Projection = { stage: SshConnectionState | undefined; version: string | undefined; synced: string | null };
const knownStages = new Set<SshConnectionState>([
  "draft", "validating_host", "awaiting_host_trust", "authenticating", "inspecting", "ready",
  "installing", "starting", "handshaking", "online", "disconnected", "reconnecting",
  "needs_credentials", "blocked", "disconnected_manual", "removed", "maintaining",
]);
const versionPattern = /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[a-z\d]+(?:[.-][a-z\d]+)*)?$/i;

export function selectSshDetails(rows: readonly Machine[] | undefined, selected: SshDetailsSelection): Projection | null {
  if (!selected.machineId || !selected.connectionId) return null;
  const matches = rows?.filter(row => row.machineId === selected.machineId && row.connectionId === selected.connectionId) ?? [];
  const machine = matches.length === 1 ? matches[0] : undefined;
  if (!machine || machine.kind !== "ssh") return null;
  const rawStage = machine.connectionState ?? machine.stage;
  const version = machine.daemonVersion;
  return {
    stage: rawStage && knownStages.has(rawStage) ? rawStage : undefined,
    version: typeof version === "string" && version.length <= 46 && versionPattern.test(version) && version === version.trim() ? version : undefined,
    synced: formatUtcTimestamp(machine.lastSyncedAt),
  };
}

export function SshConnectionDetails({ recorded, stale, onClose }: {
  recorded: Projection | null; stale: boolean; onClose: () => void;
}) {
  const [last, save] = useState<Projection | null>(recorded);
  useLayoutEffect(() => {
    if (recorded && !stale) save(previous => previous?.stage === recorded.stage
      && previous?.version === recorded.version && previous?.synced === recorded.synced ? previous : recorded);
  }, [recorded, stale]);
  const display = recorded ?? last;
  const retained = stale || !recorded;
  return (
    <Modal title="SSH 连接详情" onClose={onClose}>
      <div className="ssh-connection-inspector">
        <p>只读查看已接入机器的连接记录。打开或关闭此窗口不会测试、重连或修改连接。</p>
        <p role="status">{!recorded ? "当前快照无法确认所选连接身份。"
          : stale ? "只显示上次保留的连接记录。" : "显示最新读取的连接记录。"}</p>
        {display ? (
          <dl aria-label={retained ? "上次保留的详情" : "已读取的详情"}>
            <dt>连接阶段</dt><dd>{display.stage ? sshStageLabel(display.stage) : "未记录"}</dd>
            <dt>远端后台版本</dt><dd>{display.version ?? "未记录"}</dd>
            <dt>机器上次同步（UTC）</dt><dd>{display.synced ?? "未记录"}</dd>
          </dl>
        ) : <p>没有可显示的原连接详情。</p>}
      </div>
    </Modal>
  );
}
