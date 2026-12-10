import { useEffect, useId, useRef, useState } from "react";

type Identity = { machineId: string; nodeId: string };
type AliasRow = Identity & { label: string };
type AliasState = { scope: string; rows: AliasRow[]; readable: boolean };
const cap = 160;
const maxLabel = 48;
const keyFor = (scope: string) => "agentbridge.inventory.aliases.v1:" + JSON.stringify(scope);

export const localAgentAliasKey = ({ machineId, nodeId }: Identity) => JSON.stringify([machineId, nodeId]);
const id = (value: unknown): value is string => typeof value === "string" &&
  value.length <= 400 && !!value.trim() && !/[\x00-\x1f\x7f]/.test(value);
const labelOk = (value: unknown): value is string => typeof value === "string" &&
  !!value && value === value.trim() && value.length <= maxLabel && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
const unavailable = (scope: string): AliasState => ({ scope, rows: [], readable: false });

function load(scope: string): AliasState {
  if (!scope) return unavailable(scope);
  try {
    const raw = localStorage.getItem(keyFor(scope));
    if (raw === null) return { scope, rows: [], readable: true };
    if (raw.length > 170_000) return unavailable(scope);
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data) || data.length > cap) return unavailable(scope);
    const seen = new Set<string>(), rows: AliasRow[] = [];
    for (const item of data) {
      if (!Array.isArray(item) || item.length !== 3 || !id(item[0]) || !id(item[1]) || !labelOk(item[2]))
        return unavailable(scope);
      const row = {machineId: item[0], nodeId: item[1], label: item[2]};
      const key = localAgentAliasKey(row);
      if (seen.has(key)) return unavailable(scope);
      seen.add(key); rows.push(row);
    }
    return { scope, rows, readable: true };
  } catch { return unavailable(scope); }
}

export function useLocalAgentAliases(scope: string) {
  const [state, setState] = useState(() => load(scope));
  useEffect(() => {
    setState(load(scope));
    const sync = (event: StorageEvent) => { if (event.key === keyFor(scope) || event.key === null) setState(load(scope)); };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [scope]);
  const value = state.scope === scope ? state : unavailable(scope);
  const labels = new Map(value.rows.map(row => [localAgentAliasKey(row), row.label]));
  function save(origin: Identity, input: string): string {
    const label = input.trim();
    if (!scope || !id(origin.machineId) || !id(origin.nodeId)) return "此 Agent 的身份尚未确认。";
    if (label && !labelOk(label)) return "请输入 48 字以内的单行别名。";
    const latest = load(scope);
    if (!latest.readable) { setState(latest); return "无法安全读取别名，原记录未修改。"; }
    const key = localAgentAliasKey(origin);
    const rows = latest.rows.filter(row => localAgentAliasKey(row) !== key);
    if (label && rows.length >= cap) return "别名数量已满，请先清除一项。";
    if (label) rows.push({ machineId: origin.machineId, nodeId: origin.nodeId, label });
    try {
      localStorage.setItem(keyFor(scope), JSON.stringify(rows.map(row => [row.machineId, row.nodeId, row.label])));
      setState({scope, rows, readable: true});
      return label ? "已保存本机别名。" : "已清除本机别名。";
    } catch { return "无法写入本机，别名未保存。"; }
  }
  return { labels, readable: value.readable, save };
}

export function LocalAgentAliasEditor({ label, disabled, save }: {
  label: string; disabled: boolean; save: (input: string) => string;
}) {
  const control = useId();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(label);
  const [saved, setSaved] = useState(label);
  const [notice, setNotice] = useState("");
  if (saved !== label) {
    setSaved(label); setDraft(label);
  }
  function submit(text: string) {
    input.current?.focus();
    setNotice(save(text));
  }
  return <details className="inventory-alias-editor">
    <summary>本机别名</summary>
    <label htmlFor={control}>只在此工作区显示</label>
    <input ref={input} id={control} value={draft} type="text" maxLength={maxLabel} readOnly={disabled}
      onChange={event => {setDraft(event.currentTarget.value);setNotice("");}} />
    <button type="button" disabled={disabled || !draft.trim() || draft.trim() === label} onClick={() => submit(draft)}>
      保存别名
    </button>
    {label && <button type="button" disabled={disabled} onClick={() => submit("")}>
      清除别名
    </button>}
    {notice && <p role="status">{notice}</p>}
  </details>;
}
