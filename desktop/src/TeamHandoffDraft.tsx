import { useDeferredValue, useId, useMemo, useState } from "react";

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

function reviewUnits(text: string): string[] {
  return text
    .split(/\r\n?|\n|(?<=[。！？!?…])(?![。！？!?…])|(?<=\.)(?=\s|$)/u)
    .map(unit => unit.trim().replace(/\s+/gu, " "))
    .filter(unit => unit.length > 0);
}

function compareDrafts(saved: string, edited: string) {
  const savedUnits = reviewUnits(saved);
  const editedUnits = reviewUnits(edited);
  // Track the longest ordered match, including repeated units.
  const matches = new Uint16Array(editedUnits.length + 1);
  for (const savedUnit of savedUnits) {
    let diagonal = 0;
    for (let column = 1; column < matches.length; column += 1) {
      const above = matches[column] ?? 0;
      matches[column] = savedUnit === editedUnits[column - 1]
        ? diagonal + 1
        : Math.max(above, matches[column - 1] ?? 0);
      diagonal = above;
    }
  }
  const matched = matches[editedUnits.length] ?? 0;
  return { matched, removed: savedUnits.length - matched, added: editedUnits.length - matched };
}

export default function TeamHandoffDraft({ scope, verified }: { scope: string; verified: boolean }) {
  // Each mounted editor owns one exact scope; the caller keys it by that scope.
  const storageKey = storagePrefix + scope;
  const [initial] = useState(() => read(storageKey));
  const [saved, setSaved] = useState(initial.text);
  const [text, setText] = useState(initial.text);
  const [notice, setNotice] = useState("");
  const id = useId();
  const statusId = `${id}-status`;
  const writable = verified && initial.readable;
  const deferredText = useDeferredValue(text);
  const review = useMemo(
    () => writable && deferredText !== saved ? compareDrafts(saved, deferredText) : null,
    [writable, saved, deferredText],
  );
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
    <textarea id={id} aria-describedby={statusId} value={text} rows={4} maxLength={limit} readOnly={!writable}
      onChange={event => { setText(event.currentTarget.value); setNotice(""); }} />
    {review && text === deferredText && <p>
      {`按句或行核对：匹配 ${review.matched} 段，移除 ${review.removed} 段，新增 ${review.added} 段。`}
      {review.removed === 0 && review.added === 0 && "分段内容一致。"}
    </p>}
    <div className="team-actions">
      <button type="button" className="btn small" disabled={!writable || text === saved} onClick={() => persist(text)}>保存到本机</button>
      <button type="button" className="btn small" disabled={!writable || (!text && !saved)} onClick={() => persist("")}>清除本机草稿</button>
    </div>
    {writable && saved.length > 0 && <details>
      <summary>查看并手动复制已保存的备注</summary>
      <label htmlFor={`${id}-saved`}>已保存的交接备注</label>
      <textarea id={`${id}-saved`} value={saved} rows={4} readOnly />
    </details>}
    <p id={statusId} role="status">{!initial.readable ? "无法安全读取草稿，原有数据未改动。"
      : !verified ? "当前小队工作无法核验，草稿暂时只读。"
      : notice || (text !== saved ? "尚未保存。" : saved ? "已保存到本机。" : "本机暂无草稿。")}</p>
  </details>;
}
