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

function reviewUnits(text: string) {
  return text
    .split(/\r\n?|\n|(?<=[。！？!?…])(?![。！？!?…])|(?<=\.)(?=\s|$)/u)
    .map(source => ({ source, normalized: source.trim().replace(/\s+/gu, " ") }))
    .filter(unit => unit.normalized.length > 0);
}

function compareDrafts(saved: string, edited: string) {
  const before = reviewUnits(saved);
  const after = reviewUnits(edited);
  let start = 0;
  let savedEnd = before.length;
  let editedEnd = after.length;
  while (start < savedEnd && start < editedEnd
    && before[start]?.normalized === after[start]?.normalized) start += 1;
  while (start < savedEnd && start < editedEnd
    && before[savedEnd - 1]?.normalized === after[editedEnd - 1]?.normalized) {
    savedEnd -= 1;
    editedEnd -= 1;
  }

  const savedUnits = before.slice(start, savedEnd);
  const editedUnits = after.slice(start, editedEnd);
  const width = editedUnits.length + 1;
  const cells = (savedUnits.length + 1) * width;
  if (cells > 65_536) return null;
  const matches = new Uint16Array(cells);
  for (let row = savedUnits.length - 1; row >= 0; row -= 1) {
    for (let column = editedUnits.length - 1; column >= 0; column -= 1) {
      const index = row * width + column;
      matches[index] = savedUnits[row]?.normalized === editedUnits[column]?.normalized
        ? (matches[index + width + 1] ?? 0) + 1
        : Math.max(matches[index + width] ?? 0, matches[index + 1] ?? 0);
    }
  }

  const matchedMiddle = matches[0] ?? 0;
  const removed = savedUnits.length - matchedMiddle;
  const added = editedUnits.length - matchedMiddle;
  const changes: { kind: "removed" | "added"; source: string }[] = [];
  let row = 0;
  let column = 0;
  while (changes.length < 12 && (row < savedUnits.length || column < editedUnits.length)) {
    const savedUnit = savedUnits[row];
    const editedUnit = editedUnits[column];
    if (savedUnit && editedUnit && savedUnit.normalized === editedUnit.normalized) {
      row += 1;
      column += 1;
    } else {
      const index = row * width + column;
      // Prefer removal when either route preserves the same ordered match.
      const remove = !!savedUnit && (!editedUnit || (matches[index + width] ?? 0) >= (matches[index + 1] ?? 0));
      const source = (remove ? savedUnit : editedUnit)?.source ?? "";
      const characters = Array.from(source);
      changes.push({
        kind: remove ? "removed" : "added",
        source: characters.length > 160 ? `${characters.slice(0, 160).join("")}…` : source,
      });
      if (remove) row += 1;
      else column += 1;
    }
  }
  return { matched: before.length - removed, removed, added, changes, remaining: removed + added - changes.length };
}

function MergeReview({ detected, edited }: { detected: string; edited: string }) {
  const diff = useMemo(() => compareDrafts(detected, edited), [detected, edited]);
  if (diff === null) return <p>段数过多，请手动核对上方两份备注。</p>;
  const { matched, removed, added, changes, remaining } = diff;
  if (!changes.length) return <p>按句或行核对后内容一致，合并仍会保留两份。</p>;
  return <>
    <p>{`当前编辑有 ${added} 段未匹配，检测到的草稿有 ${removed} 段未匹配。`}{matched > 0 && `匹配的 ${matched} 段会保留两份。`}</p>
    <ul aria-label="合并前未匹配的片段" style={{ paddingInlineStart: "1.25rem" }}>
      {changes.map(({ kind, source }, index) => <li key={index}
        style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
        {kind === "added" ? "当前编辑：" : "检测到的草稿："}{source}
      </li>)}
    </ul>
    {remaining > 0 && <p>{`另有 ${remaining} 段未显示，请核对原文。`}</p>}
  </>;
}

export default function TeamHandoffDraft({ scope, verified }: { scope: string; verified: boolean }) {
  // Each mounted editor owns one exact scope; the caller keys it by that scope.
  const storageKey = storagePrefix + scope;
  const [stored, setStored] = useState(() => read(storageKey));
  const saved = stored?.text ?? "";
  const [text, setText] = useState(saved);
  const [checkpoint, setCheckpoint] = useState<UndoCheckpoint | null>(null);
  const [conflict, setConflict] = useState<(DraftSnapshot & { warning?: string }) | null>(null);
  const [mergeReviewed, setMergeReviewed] = useState(false);
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false);
  const [reviewSource, setReviewSource] = useState<DraftSnapshot | null>(null);
  const [showChanges, setShowChanges] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  const statusId = `${id}-status`;
  const writable = verified && stored !== null;
  const combined = writable && conflict && text && conflict.text && text !== conflict.text
    ? `${text}\n\n${conflict.text}` : null;
  const canUndo = writable && !conflict && text === saved
    && checkpoint !== null && stored.raw === checkpoint.written;
  const deferredText = useDeferredValue(text);
  const reviewText = open && writable && !conflict && deferredText !== saved ? deferredText : null;
  const review = useMemo(
    () => reviewText !== null && reviewSource === stored ? compareDrafts(saved, reviewText) : undefined,
    [reviewSource, reviewText, saved, stored],
  );

  // Failed rechecks replace the conflict object even when its text is unchanged.
  useLayoutEffect(() => { setMergeReviewed(false); }, [conflict, text, open, writable]);

  useLayoutEffect(() => {
    if (reviewText === null || !stored) {
      setReviewSource(null);
      setShowChanges(false);
      return;
    }
    function checkReviewSource() {
      const matches = read(storageKey)?.raw === stored?.raw;
      setReviewSource(matches ? stored : null);
      if (!matches) setShowChanges(false);
    }
    function onStorage(event: StorageEvent) {
      if (event.key === storageKey || event.key === null) checkReviewSource();
    }
    window.addEventListener("storage", onStorage);
    checkReviewSource();
    return () => window.removeEventListener("storage", onStorage);
  }, [reviewText, storageKey, stored]);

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
  function resolveConflict(choice: "keep" | "load" | "merge") {
    if (!writable || !conflict || !editor.current?.closest("details")?.open) return;
    if (choice === "merge" && !mergeReviewed) return;
    const next = choice === "merge" ? combined : choice === "load" ? conflict.text : text;
    if (next === null || next.length > limit) return;
    const current = read(storageKey);
    if (!current || current.raw !== conflict.raw) {
      setConflict({
        ...(current ?? conflict),
        warning: current ? "本机草稿再次变化。请重新比较后确认。"
          : "无法核对本机草稿。当前编辑和上次检测到的草稿仍在，请重试。",
      });
      return;
    }
    setStored(current);
    setConflict(null);
    setText(next);
    setNotice(choice === "merge" ? "两份备注已合并，尚未保存。"
      : choice === "load" ? "已载入检测到的本机草稿。" : "已保留当前编辑。");
    editor.current?.focus();
  }

  return <details className="team-card team-local-handoff" onToggle={event => {
    if (event.target === event.currentTarget) setOpen(event.currentTarget.open);
  }}>
    <summary>交接备注草稿</summary>
    <p>只保存在此设备，不会发给队员。</p>
    <label htmlFor={id}>本机交接备注</label>
    <textarea ref={editor} id={id} aria-describedby={statusId} value={text} rows={4} maxLength={limit} readOnly={!writable}
      onChange={event => { setText(event.currentTarget.value); setNotice(""); }} />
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
      <button type="button" className="btn small" onClick={() => resolveConflict("keep")}>保留当前编辑</button>
      <button type="button" className="btn small" onClick={() => resolveConflict("load")}>载入并替换当前编辑</button>
    </div>}
    {writable && (conflict ? <details key="conflict" onToggle={event => {
      if (!event.currentTarget.open) setMergeReviewed(false);
    }}>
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
      {combined !== null && (combined.length > limit
        ? <p>合并后超过 {limit} 个字符。请先缩短当前编辑或手动复制需要的内容。</p>
        : <>
          <MergeReview detected={conflict.text} edited={text} />
          <label htmlFor={`${id}-combined`}>合并预览</label>
          <textarea id={`${id}-combined`} value={combined} rows={4} readOnly />
          <label>
            <input type="checkbox" checked={mergeReviewed}
              onChange={event => setMergeReviewed(event.currentTarget.checked)} />
            我已核对两份备注
          </label>
          <button type="button" className="btn small" disabled={!mergeReviewed} onClick={event => {
            if (event.currentTarget.closest("details")?.open) resolveConflict("merge");
          }}>确认合并，暂不保存</button>
        </>)}
    </details> : saved.length > 0 && <details key="saved">
      <summary>查看并手动复制已保存的备注</summary>
      <label htmlFor={`${id}-saved`}>已保存的交接备注</label>
      <textarea id={`${id}-saved`} value={saved} rows={4} readOnly />
    </details>)}
    {review !== undefined && text === deferredText && (review === null ? <p>改动段数过多，无法按句或行核对。</p> : <>
      <p>
        {`按句或行核对：匹配 ${review.matched} 段，移除 ${review.removed} 段，新增 ${review.added} 段。`}
        {review.removed === 0 && review.added === 0 && "分段内容一致。"}
      </p>
      {review.changes.length > 0 && <>
        <button type="button" className="btn small" aria-expanded={showChanges}
          aria-controls={showChanges ? `${id}-changes` : undefined} onClick={event => {
            if (!event.currentTarget.closest("details")?.open) return;
            if (read(storageKey)?.raw === stored?.raw) setShowChanges(!showChanges);
            else {
              setReviewSource(null);
              setShowChanges(false);
            }
          }}>
          {showChanges ? "收起改动" : "查看改动"}
        </button>
        {showChanges && <>
          <ul id={`${id}-changes`} aria-label="改动内容" style={{ paddingInlineStart: "1.25rem" }}>
            {review.changes.map(({ kind, source }, index) => <li key={index}
              style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {kind === "removed" ? <>移除：<del>{source}</del></> : <>新增：<ins>{source}</ins></>}
            </li>)}
          </ul>
          {review.remaining > 0 && <p>{`另有 ${review.remaining} 段改动未显示。`}</p>}
        </>}
      </>}
    </>)}
    <p id={statusId} role="status">{!stored ? "无法安全读取草稿，原有数据未改动。"
      : !verified ? "当前小队工作无法核验，草稿暂时只读。"
      : conflict ? conflict.warning ?? "本机草稿已发生变化。请展开比较后选择如何处理。"
      : notice || (text !== saved ? "尚未保存。" : saved ? "已保存到本机。" : "本机暂无草稿。")}</p>
  </details>;
}
