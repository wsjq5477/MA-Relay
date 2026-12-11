import { useDeferredValue, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

const storagePrefix = "agentbridge.team.handoff-draft.v1:";
const limit = 4000;
export const handoffDraftScope = (directory: string, runId: string) => JSON.stringify([directory, runId]);

type DraftSnapshot = { raw: string | null; text: string };
type UndoCheckpoint = { previous: DraftSnapshot; written: string | null };

function read(key: string): DraftSnapshot | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return { raw, text: "" };
    const record: unknown = JSON.parse(raw);
    if (!record || typeof record !== "object" || Array.isArray(record)) return null;
    const { version, text } = record as {version?: unknown; text?: unknown};
    return version === 1 && typeof text === "string" && text.length <= limit
      ? { raw, text } : null;
  } catch { return null; }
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
  const [stored, setStored] = useState(() => read(storageKey));
  const saved = stored?.text ?? "";
  const [text, setText] = useState(saved);
  const [checkpoint, setCheckpoint] = useState<UndoCheckpoint | null>(null);
  const [conflict, setConflict] = useState<DraftSnapshot | null>(null);
  const [notice, setNotice] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  const statusId = `${id}-status`;
  const writable = verified && stored !== null;
  const canUndo = writable && !conflict && text === saved
    && checkpoint !== null && stored.raw === checkpoint.written;
  const deferredText = useDeferredValue(text);
  const review = useMemo(
    () => writable && deferredText !== saved ? compareDrafts(saved, deferredText) : null,
    [writable, saved, deferredText],
  );

  useLayoutEffect(() => {
    if (!checkpoint) return;
    if (!verified) {
      setCheckpoint(null);
      return;
    }
    const { written } = checkpoint;
    function checkSource() {
      const current = read(storageKey);
      if (current && current.raw === written) return;
      if (undoButton.current === document.activeElement) editor.current?.focus();
      setCheckpoint(null);
      if (!canUndo) return;
      if (current) setConflict(current);
      else setNotice("无法核对本机草稿。");
    }
    function onStorage(event: StorageEvent) {
      if (event.key === storageKey || event.key === null) checkSource();
    }
    window.addEventListener("storage", onStorage);
    checkSource();
    return () => window.removeEventListener("storage", onStorage);
  }, [canUndo, checkpoint, storageKey, verified]);

  function persist(next: string | DraftSnapshot) {
    const undoing = typeof next !== "string";
    if (!verified || !stored || conflict || (undoing && !canUndo)) return;
    const current = read(storageKey);
    if (!current || current.raw !== stored.raw) {
      if (undoing) editor.current?.focus();
      setCheckpoint(null);
      if (current) setConflict(current);
      else setNotice("无法核对本机草稿。当前编辑仍在，可重试保存或清除。");
      return;
    }
    const snapshot = undoing ? next : { raw: next ? JSON.stringify({version: 1, text: next}) : null, text: next };
    try {
      if (snapshot.raw === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, snapshot.raw);
      setStored(snapshot);
      setText(snapshot.text);
      if (undoing) {
        setCheckpoint(null);
        editor.current?.focus();
        setNotice("已撤销上次本机更改。");
      } else {
        if (snapshot.raw !== current.raw) setCheckpoint({ previous: current, written: snapshot.raw });
        setNotice(snapshot.text ? "已保存到本机。" : "已清除本机草稿。");
      }
    } catch {
      setNotice(undoing ? "未能撤销上次本机更改，可重试。" : "未能写入本机。当前编辑内容仍在，可重试。");
    }
  }
  function resolveConflict(load: boolean) {
    if (!writable || !conflict) return;
    setStored(conflict);
    setConflict(null);
    if (load) setText(conflict.text);
    setNotice(load ? "已载入检测到的本机草稿。" : "已保留当前编辑。");
  }

  return <details className="team-card team-local-handoff">
    <summary>交接备注草稿</summary>
    <p>只保存在此设备，不会发给队员。</p>
    <label htmlFor={id}>本机交接备注</label>
    <textarea ref={editor} id={id} aria-describedby={statusId} value={text} rows={4} maxLength={limit} readOnly={!writable}
      onChange={event => { setText(event.currentTarget.value); setNotice(""); }} />
    {!conflict && review && text === deferredText && <p>
      {`按句或行核对：匹配 ${review.matched} 段，移除 ${review.removed} 段，新增 ${review.added} 段。`}
      {review.removed === 0 && review.added === 0 && "分段内容一致。"}
    </p>}
    <div className="team-actions">
      <button type="button" className="btn small" disabled={!writable || conflict !== null || text === saved} onClick={() => persist(text)}>保存到本机</button>
      <button type="button" className="btn small" disabled={!writable || conflict !== null || (!text && !saved)} onClick={() => persist("")}>清除本机草稿</button>
    </div>
    {canUndo && checkpoint && <div className="team-actions">
      <button ref={undoButton} type="button" className="btn small" onClick={event => {
        if (event.currentTarget.closest("details")?.open) persist(checkpoint.previous);
      }}>撤销上次本机更改</button>
    </div>}
    {writable && conflict && <div className="team-actions">
      <button type="button" className="btn small" onClick={() => resolveConflict(false)}>保留当前编辑</button>
      <button type="button" className="btn small" onClick={() => resolveConflict(true)}>载入并替换当前编辑</button>
    </div>}
    {writable && (conflict ? <details key="conflict">
      <summary>比较当前编辑和检测到的草稿</summary>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 14rem), 1fr))", gap: "0.5rem" }}>
        <label>
          当前编辑
          <textarea value={text} rows={4} readOnly style={{ width: "100%", boxSizing: "border-box" }} />
        </label>
        <label>
          检测到的已保存备注
          <textarea value={conflict.text} rows={4} readOnly style={{ width: "100%", boxSizing: "border-box" }} />
        </label>
      </div>
    </details> : saved.length > 0 && <details key="saved">
      <summary>查看并手动复制已保存的备注</summary>
      <label htmlFor={`${id}-saved`}>已保存的交接备注</label>
      <textarea id={`${id}-saved`} value={saved} rows={4} readOnly />
    </details>)}
    <p id={statusId} role="status">{!stored ? "无法安全读取草稿，原有数据未改动。"
      : !verified ? "当前小队工作无法核验，草稿暂时只读。"
      : conflict ? "本机草稿已发生变化。请选择保留当前编辑或载入检测到的草稿。"
      : notice || (text !== saved ? "尚未保存。" : saved ? "已保存到本机。" : "本机暂无草稿。")}</p>
  </details>;
}
