import { useId, useState } from "react";

const storagePrefix = "agentbridge.team.handoff-draft.v1:";
const limit = 4000;
export const handoffDraftScope = (directory: string, runId: string) => JSON.stringify([directory, runId]);

function read(key: string): { text: string; readable: boolean } {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return { text: "", readable: true };
    const record: unknown = JSON.parse(raw);
    if (!record || typeof record !== "object" || Array.isArray(record)) return { text: "", readable: false };
    const { version, text } = record as {version?: unknown; text?: unknown};
    return version === 1 && typeof text === "string" && text.length <= limit
      ? { text, readable: true } : { text: "", readable: false };
  } catch { return { text: "", readable: false }; }
}

export default function TeamHandoffDraft({ scope, verified }: { scope: string; verified: boolean }) {
  // Each mounted editor owns one exact scope; the caller keys it by that scope.
  const storageKey = storagePrefix + scope;
  const [initial] = useState(() => read(storageKey));
  const [saved, setSaved] = useState(initial.text);
  const [text, setText] = useState(initial.text);
  const [notice, setNotice] = useState("");
  const id = useId();
  const writable = verified && initial.readable;
  function persist(next: string) {
    if (!writable) return;
    try {
      if (next) localStorage.setItem(storageKey, JSON.stringify({version: 1, text: next}));
      else localStorage.removeItem(storageKey);
      setSaved(next);
      setText(next);
      setNotice(next ? "已保存到本机。" : "已清除本机草稿。");
    } catch { setNotice("未能写入本机。当前编辑内容仍在，可重试。"); }
  }

  return <details className="team-card team-local-handoff">
    <summary>交接备注草稿</summary>
    <p>只保存在此设备，不会发给队员。</p>
    <label htmlFor={id}>本机交接备注</label>
    <textarea id={id} value={text} rows={4} maxLength={limit} readOnly={!writable}
      onChange={event => { setText(event.currentTarget.value); setNotice(""); }} />
    <div className="team-actions">
      <button type="button" className="btn small" disabled={!writable || text === saved} onClick={() => persist(text)}>保存到本机</button>
      <button type="button" className="btn small" disabled={!writable || (!text && !saved)} onClick={() => persist("")}>清除本机草稿</button>
    </div>
    <p role="status">{!initial.readable ? "无法安全读取草稿，原有数据未改动。"
      : !verified ? "当前小队工作无法核验，草稿暂时只读。"
      : notice || (text !== saved ? "尚未保存。" : "")}</p>
  </details>;
}
