import { useEffect, useRef, useState } from "react";
import { executionAuditStatusLabel, isExecutionAuditStatus, type ExecutionAuditStatus } from "./WorkspacePages";
import "./audit-presets.css";

export type AuditPreset = { name: string; taskStatus: ExecutionAuditStatus; machineFilter: string };
const limit = 12;
const nameLimit = 32;
const storageLimit = 8000;
export const auditPresetKey = (directory: string) => "ma-relay:audit-presets:v1:" + JSON.stringify(directory);
const canon = (name: string) => name.normalize("NFC").toLocaleLowerCase();
const validName = (name: unknown): name is string =>
  typeof name === "string" && name.length > 0 && name.length <= nameLimit &&
  name === name.trim() && !/[\x00-\x1f\x7f]/.test(name);

export function parseAuditPresets(raw: string | null): AuditPreset[] | null {
  if (raw === null) return [];
  if (raw.length > storageLimit) return null;
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list) || list.length > limit) return null;
    const seen = new Set<string>();
    const presets: AuditPreset[] = [];
    for (const row of list) {
      if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== 3) return null;
      const {name, taskStatus, machineFilter} = row as Record<string, unknown>;
      if (!validName(name) || seen.has(canon(name)) || !isExecutionAuditStatus(taskStatus)
        || typeof machineFilter !== "string" || machineFilter !== machineFilter.trim()
        || !machineFilter || machineFilter.length > 160 || /[\x00-\x1f\x7f]/.test(machineFilter)) return null;
      seen.add(canon(name));
      presets.push({ name, taskStatus, machineFilter });
    }
    return presets;
  } catch { return null; }
}

type Filters = Pick<AuditPreset, "taskStatus" | "machineFilter">;
type AuditPresetControlsProps = {
  directory: string;
  filters: Filters;
  validScope: (id: string) => boolean;
  scopeLabel: (id: string) => string;
  onApply: (filters: Filters) => void;
};

export function AuditPresetControls(props: AuditPresetControlsProps) {
  return <DirectoryAuditPresetControls key={auditPresetKey(props.directory)} {...props} />;
}

function DirectoryAuditPresetControls({directory, filters, validScope, scopeLabel, onApply}: AuditPresetControlsProps) {
  const [name, setName] = useState("");
  const [items, setItems] = useState<AuditPreset[]>([]);
  const [message, setMessage] = useState("");
  const summaryRef = useRef<HTMLElement>(null);
  const key = auditPresetKey(directory);
  const read = () => parseAuditPresets(window.localStorage.getItem(key));
  useEffect(() => {
    try {
      const stored = parseAuditPresets(window.localStorage.getItem(key));
      if (stored) setItems(stored);
      else setMessage("本地预设无法识别，原记录未覆盖。");
    } catch { setMessage("无法读取本地预设。"); }
  }, [key]);

  function save() {
    const trimmed = name.trim();
    if (!validName(trimmed)) { setMessage("请输入有效的预设名称。"); return; }
    if (!validScope(filters.machineFilter)) { setMessage("当前机器范围不可用，未保存。"); return; }
    try {
      const previous = read();
      if (!previous) { setMessage("本地预设无法识别，原记录未覆盖。"); return; }
      if (previous.some(item => canon(item.name) === canon(trimmed))) { setMessage("同名预设已存在，未覆盖。"); return; }
      if (previous.length >= limit) { setMessage("已达 12 个预设，请先移除不用的预设。"); return; }
      const next = [...previous, { name: trimmed, taskStatus: filters.taskStatus, machineFilter: filters.machineFilter }];
      window.localStorage.setItem(key, JSON.stringify(next));
      setItems(next);
      setName("");
      setMessage("已保存本地预设。");
    } catch { setMessage("无法保存本地预设。"); }
  }
  function apply(nameToApply: string) {
    try {
      const item = read()?.find(row => row.name === nameToApply);
      if (!item) { setMessage("预设已删除或无法识别。"); return; }
      if (!validScope(item.machineFilter)) { setMessage("预设中的机器不在当前目录，筛选未改变。"); return; }
      onApply({ taskStatus: item.taskStatus, machineFilter: item.machineFilter });
      setMessage(`已应用预设「${item.name}」。时间范围保留当前选择。相对范围以本机当前时钟为基准。缺少可核验的 UTC 覆盖区间，无法确认记录是否齐全。`);
    } catch { setMessage("无法读取该预设，筛选未改变。"); }
  }
  function remove(nameToRemove: string) {
    try {
      const previous = read();
      if (!previous) { setMessage("本地预设无法识别，未移除。"); return; }
      const next = previous.filter(item => item.name !== nameToRemove);
      window.localStorage.setItem(key, JSON.stringify(next));
      setItems(next);
      setMessage("已移除预设。");
    } catch { setMessage("无法移除本地预设。"); }
  }
  function rename(preset: AuditPreset, proposedName: string) {
    const trimmed = proposedName.trim();
    if (!validName(trimmed)) { setMessage("请输入有效的预设名称。"); return; }
    try {
      const previous = read();
      if (!previous) { setMessage("本地预设无法识别，未重命名。"); return; }
      const index = previous.findIndex(item => item.name === preset.name &&
        item.taskStatus === preset.taskStatus && item.machineFilter === preset.machineFilter);
      if (index < 0) { setMessage("预设已删除或改变，未重命名。"); return; }
      if (trimmed === preset.name) { setMessage("预设名称未改变。"); return; }
      if (previous.some((item, position) => position !== index && canon(item.name) === canon(trimmed))) {
        setMessage("同名预设已存在，未重命名。");
        return;
      }
      const next = previous.map((item, position) => position === index ? { ...item, name: trimmed } : item);
      const raw = JSON.stringify(next);
      if (raw.length > storageLimit) { setMessage("本地预设超出存储限制，未重命名。"); return; }
      window.localStorage.setItem(key, raw);
      setItems(next);
      summaryRef.current?.focus();
      setMessage("已重命名预设。");
    } catch { setMessage("无法重命名本地预设。"); }
  }
  return <details className="audit-presets" aria-label="审计筛选预设">
    <summary ref={summaryRef}>筛选预设{items.length ? " · " + items.length + " 个" : ""}</summary>
    <p>仅在这台电脑为当前目录保存机器范围和任务状态，不保存搜索内容。预设不会自动应用。</p>
    <p>缺少可核验的 UTC 覆盖区间时，无法确认某段时间的审计记录是否齐全。空结果也可能来自当前筛选。</p>
    <div className="audit-preset-actions">
      <label>预设名称 <input value={name} maxLength={nameLimit} onChange={event => setName(event.target.value)} /></label>
      <button className="btn small" type="button" disabled={!name.trim()} onClick={save}>保存当前筛选</button>
    </div>
    {items.length > 0 && <ul>{items.map(item => <li key={item.name}>
      <strong>{item.name}</strong>
      <span>{scopeLabel(item.machineFilter)} · {executionAuditStatusLabel(item.taskStatus)}</span>
      <div className="audit-preset-actions">
        <button className="btn small" type="button" aria-label={"应用预设 " + item.name} onClick={() => apply(item.name)}>应用</button>
        <details>
          <summary aria-label={"重命名预设 " + item.name}>重命名</summary>
          <form className="audit-preset-actions" onSubmit={event => {
            event.preventDefault();
            rename(item, String(new FormData(event.currentTarget).get("name") ?? ""));
          }}>
            <label>新名称 <input name="name" defaultValue={item.name} maxLength={nameLimit} required /></label>
            <button className="btn small" type="submit">保存名称</button>
          </form>
        </details>
        <button className="text-btn" type="button" aria-label={"移除预设 " + item.name} onClick={() => remove(item.name)}>移除</button>
      </div>
    </li>)}</ul>}
    <p role="status">{message}</p>
  </details>;
}
