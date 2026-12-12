import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { streamingAnswer } from "./api";
import type { Task, ToolKind } from "./types";

export function renderedTurnAnswer(task: Task, adapter?: ToolKind) {
  return task.error?.message || task.result?.message || streamingAnswer(task, adapter) || task.lastSummary;
}

export function turnRecordId(task: Task): string | null {
  const parts = [task.taskId, task.requestId, task.executionId].map(value => value ?? "");
  const valid = (value: string) => value.length <= 480 && !/[\x00-\x1f\x7f]/.test(value);
  return parts.every(value => typeof value === "string" && valid(value)) && parts[0]!.trim() && (parts[1]!.trim() || parts[2]!.trim())
    ? JSON.stringify(parts) : null;
}

type TurnSearchScope = "both" | "question" | "answer";
const turnHitLabels = { question: "问题", answer: "回答", both: "问题与回答" };
type TurnHitType = keyof typeof turnHitLabels;

function originalTurnAnswer(task: Task) {
  const message = task.result?.message;
  return typeof message === "string" ? message : "";
}

export function searchableTurnAnswer(task: Task, scope: TurnSearchScope, adapter?: ToolKind) {
  if (scope === "question") return { text: "", previewSource: "" };
  const original = originalTurnAnswer(task);
  if (scope === "answer") return { text: original, previewSource: original };
  return {
    text: renderedTurnAnswer(task, adapter) ?? "",
    previewSource: task.error?.message ? "" : original,
  };
}

function turnMatch(task: Task, scope: TurnSearchScope, needle: string, adapter?: ToolKind) {
  const questionText = scope === "answer" ? "" : task.message ?? "";
  const { text: answerText, previewSource } = searchableTurnAnswer(task, scope, adapter);
  const question = questionText.toLocaleLowerCase().includes(needle);
  const answer = answerText.toLocaleLowerCase().includes(needle);
  return { questionText, answerText, previewSource, question, answer };
}

type PreviewSource = { field: "问题" | "原始回答"; source: string };

const previewMatchLimit = 100;

function matchSnippets(source: string, needle: string) {
  const snippets: Array<{ before: string; match: string; after: string }> = [];
  if (!needle) return { snippets, truncated: false };
  const folded = source.toLocaleLowerCase();
  const offsets = new Map<number, number>();
  if (folded.length !== source.length) {
    let original = 0;
    let lowered = 0;
    offsets.set(0, 0);
    for (const character of source) {
      original += character.length;
      lowered += character.toLocaleLowerCase().length;
      offsets.set(lowered, original);
    }
    if (lowered !== folded.length) return { snippets, truncated: false };
  }
  for (let hit = folded.indexOf(needle); hit >= 0; hit = folded.indexOf(needle, hit + 1)) {
    const end = hit + needle.length;
    const first = offsets.size ? offsets.get(hit) : hit;
    const last = offsets.size ? offsets.get(end) : end;
    if (first === undefined || last === undefined) continue;
    const match = source.slice(first, last);
    if (offsets.size && match.toLocaleLowerCase() !== needle) continue;
    if (snippets.length === previewMatchLimit) return { snippets, truncated: true };
    let beforeStart = Math.max(0, first - 12);
    let afterEnd = Math.min(source.length, last + 12);
    if ((source.codePointAt(beforeStart - 1) ?? 0) > 0xffff) beforeStart++;
    if ((source.codePointAt(afterEnd - 1) ?? 0) > 0xffff) afterEnd--;
    const before = source.slice(beforeStart, first).split(/[\r\n\u2028\u2029]/).at(-1) ?? "";
    const after = source.slice(last, afterEnd).split(/[\r\n\u2028\u2029]/, 1)[0] ?? "";
    snippets.push({
      before: (first > before.length ? "…" : "") + before,
      match,
      after: after + (last + after.length < source.length ? "…" : ""),
    });
  }
  return { snippets, truncated: false };
}

function TurnMatchPreview({ field, source, needle, label }: PreviewSource & { needle: string; label: string }) {
  const id = useId();
  const [openedSource, setOpenedSource] = useState<string | null>(null);
  const [matchIndex, setMatchIndex] = useState(0);
  const expanded = openedSource === source;
  const matches = useMemo(() => expanded ? matchSnippets(source, needle) : null, [expanded, source, needle]);
  const snippet = matches?.snippets[matchIndex];
  useLayoutEffect(() => {
    if (openedSource !== null && !expanded) {
      setOpenedSource(null);
      setMatchIndex(0);
    }
  }, [expanded, openedSource]);
  return <>
    <button type="button" className="text-btn" aria-label={`匹配预览：${field}，${label}`}
      aria-controls={id} aria-expanded={expanded} onClick={() => {
        setOpenedSource(expanded ? null : source);
        setMatchIndex(0);
      }}>
      匹配预览：{field}
    </button>
    <p id={id} hidden={!expanded} style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
      {expanded && (snippet ? <>{field}：{snippet.before}<mark>{snippet.match}</mark>{snippet.after}</> : "无法在原文准确标记此匹配。")}
    </p>
    {matches && matches.snippets.length > 1 && <div role="group" aria-label={`${field}内匹配`}>
      <button type="button" className="text-btn" aria-controls={id}
        aria-disabled={matchIndex === 0} onClick={() => setMatchIndex(index => Math.max(0, index - 1))}>
        上一处匹配
      </button>
      <span aria-live="polite" aria-atomic="true">
        {matches.truncated
          ? `已加载摘录中的匹配，第 ${matchIndex + 1} 处（仅显示前 ${matches.snippets.length} 处）`
          : `第 ${matchIndex + 1} 处，共 ${matches.snippets.length} 处`}
      </span>
      <button type="button" className="text-btn" aria-controls={id}
        aria-disabled={matchIndex === matches.snippets.length - 1}
        onClick={() => setMatchIndex(index => Math.min(matches.snippets.length - 1, index + 1))}>
        下一处匹配
      </button>
    </div>}
  </>;
}

type Props = {
  records: Task[];
  adapter?: ToolKind;
  locate: (recordId: string) => boolean;
  source?: {
    machineId: string;
    conversationId: string;
    nodeId: string;
  } | null;
};

export default function ConversationTurnFinder(props: Props) {
  const { source } = props;
  const identity = source && [source.machineId, source.conversationId, source.nodeId];
  const sourceKey = identity?.every(part => part.trim()) ? JSON.stringify(identity) : undefined;
  return <TurnFinder key={sourceKey} {...props} rememberLocation={sourceKey !== undefined} />;
}

function TurnFinder({ records, adapter, locate, rememberLocation }: Props & {
  rememberLocation: boolean;
}) {
  const listId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const [scope, setScope] = useState<TurnSearchScope>("both");
  const [hitFilter, setHitFilter] = useState<TurnHitType | "all">("all");
  const [byTurn, setByTurn] = useState(false);
  const [turnInput, setTurnInput] = useState("");
  const [page, setPage] = useState(0);
  const [failed, setFailed] = useState(false);
  const [lastVerifiedId, setLastVerifiedId] = useState<string | null>(null);
  const returnPoint = useRef<{ button: HTMLButtonElement; recordId: string; turn: HTMLElement | null } | null>(null);
  const resultButtons = useRef(new Map<string, HTMLButtonElement>());
  const nextResultFocus = useRef<string | null>(null);

  useEffect(() => {
    const trackFocus = (event: FocusEvent) => {
      const jump = returnPoint.current;
      if (!jump) return;
      const target = event.target;
      if (!jump.turn && target instanceof HTMLElement && target.matches(".workspace-turns .workspace-turn") && target.dataset.turnRecord === jump.recordId) {
        jump.turn = target;
      } else if (target !== jump.turn) {
        returnPoint.current = null;
      }
    };
    const returnToResult = (event: KeyboardEvent) => {
      const jump = returnPoint.current;
      if (!jump?.turn || event.target !== jump.turn || event.key !== "Escape" || event.defaultPrevented ||
          event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
      returnPoint.current = null;
      if (jump.turn.dataset.turnRecord !== jump.recordId) return;
      const target = jump.button.isConnected && !jump.button.disabled
        ? jump.button : searchInput.current;
      if (!target?.isConnected || !target.closest("details")?.open) return;
      event.preventDefault();
      target.focus();
    };
    document.addEventListener("focusin", trackFocus);
    document.addEventListener("keydown", returnToResult);
    return () => {
      document.removeEventListener("focusin", trackFocus);
      document.removeEventListener("keydown", returnToResult);
    };
  }, []);

  const loaded = useMemo(() => {
    const unique = new Set<number>();
    let unknown = 0;
    let missingAnswers = 0;
    const ordinals = records.map(task => {
      if (!byTurn && !originalTurnAnswer(task).trim()) missingAnswers++;
      const { turn } = task;
      if (typeof turn === "number" && Number.isSafeInteger(turn) && turn > 0) {
        unique.add(turn);
        return turn;
      }
      unknown++;
      return null;
    });
    const ranges: Array<{ first: number; last: number }> = [];
    for (const turn of [...unique].sort((a, b) => a - b)) {
      const previous = ranges.at(-1);
      if (previous && turn === previous.last + 1) previous.last = turn;
      else ranges.push({ first: turn, last: turn });
    }
    return { ordinals, ranges, unknown, missingAnswers };
  }, [records, byTurn]);

  const directMatch = useMemo(() => {
    const value = turnInput.trim();
    if (!byTurn || !value) return null;
    const turn = Number(value);
    if (!/^[0-9]+$/.test(value) || !Number.isSafeInteger(turn) || turn < 1) {
      return { status: "请输入正整数轮次编号。" };
    }
    const index = loaded.ordinals.indexOf(turn);
    if (index < 0) {
      const ids = records.map(turnRecordId);
      const idCounts = new Map<string, number>();
      const ordinalCounts = new Map<number, number>();
      for (const id of ids) if (id) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
      for (const ordinal of loaded.ordinals) {
        if (ordinal !== null) ordinalCounts.set(ordinal, (ordinalCounts.get(ordinal) ?? 0) + 1);
      }
      type NumberedRecord = { id: string; turn: number };
      let lower: NumberedRecord | undefined;
      let higher: NumberedRecord | undefined;
      for (const [position, ordinal] of loaded.ordinals.entries()) {
        const id = ids[position];
        if (ordinal === null || ordinalCounts.get(ordinal) !== 1 || !id || idCounts.get(id) !== 1) continue;
        if (ordinal < turn && (!lower || ordinal > lower.turn)) lower = { id, turn: ordinal };
        if (ordinal > turn && (!higher || ordinal < higher.turn)) higher = { id, turn: ordinal };
      }
      const neighbors = [];
      if (lower) neighbors.push({ ...lower, label: "较低编号" });
      if (higher) neighbors.push({ ...higher, label: "较高编号" });
      return { neighbors, status: loaded.unknown
        ? `无法确认第 ${turn} 轮是否已加载，部分已加载记录的轮次编号未知。`
        : `第 ${turn} 轮未加载。` };
    }
    if (loaded.ordinals.lastIndexOf(turn) !== index) {
      return { status: `第 ${turn} 轮的编号重复，无法唯一定位。` };
    }
    const id = turnRecordId(records[index]!);
    if (!id) return { status: `第 ${turn} 轮缺少可定位的原记录标识。` };
    if (records.some((task, position) => position !== index && turnRecordId(task) === id)) {
      return { status: `第 ${turn} 轮的原记录标识重复，无法唯一定位。` };
    }
    return { target: { id, turn } };
  }, [records, loaded, byTurn, turnInput]);
  const directTarget = directMatch?.target;
  const neighbors = directMatch?.neighbors ?? [];

  const needle = byTurn ? "" : input.trim().toLocaleLowerCase();
  const results = useMemo(() => {
    const counts = { question: 0, answer: 0, both: 0, unavailable: 0 };
    if (!needle) return { rows: [], counts, hasSearchableText: false };
    const ids = records.map(turnRecordId);
    const count = new Map<string, number>();
    for (const id of ids) if (id) count.set(id, (count.get(id) ?? 0) + 1);
    const rows: Array<{ id: string | null; position: number; turn: number | null;
      hitType: TurnHitType; previews: PreviewSource[] }> = [];
    let hasSearchableText = false;
    records.forEach((task, index) => {
      const { questionText, answerText, previewSource, question, answer } = turnMatch(task, scope, needle, adapter);
      hasSearchableText ||= questionText.trim() !== "" || answerText.trim() !== "";
      if (!question && !answer) return;
      const hitType = question && answer ? "both" : question ? "question" : "answer";
      counts[hitType]++;
      const candidate = ids[index];
      const id = candidate && count.get(candidate) === 1 ? candidate : null;
      if (!id) counts.unavailable++;
      const previews: PreviewSource[] = [];
      if (question) previews.push({ field: "问题", source: questionText });
      if (answer && previewSource) previews.push({ field: "原始回答", source: previewSource });
      rows.push({ id, position: index + 1, turn: loaded.ordinals[index] ?? null,
        hitType, previews });
    });
    return { rows, counts, hasSearchableText };
  }, [records, adapter, needle, loaded, scope]);
  const { rows, unavailable } = useMemo(() => {
    if (scope !== "both" || hitFilter === "all") {
      return { rows: results.rows, unavailable: results.counts.unavailable };
    }
    const rows = results.rows.filter(row => row.hitType === hitFilter);
    return { rows, unavailable: rows.filter(row => row.id === null).length };
  }, [results, scope, hitFilter]);
  const emptySearchStatus = results.hasSearchableText
    ? "已加载内容中没有匹配。"
    : {
        both: "当前没有已加载的问题或回答可供搜索。",
        question: "当前没有已加载的问题可供搜索。",
        answer: "当前没有已加载的原始回答可供搜索。",
      }[scope];
  const pageSize = 25;
  const lastPage = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const currentPage = Math.min(page, lastPage);
  const start = currentPage * pageSize;
  const shown = rows.slice(start, start + pageSize);

  useLayoutEffect(() => {
    const id = nextResultFocus.current;
    if (id === null) return;
    const index = rows.findIndex(row => row.id === id);
    if (index >= 0 && Math.floor(index / pageSize) !== currentPage) {
      setPage(Math.floor(index / pageSize));
      return;
    }
    nextResultFocus.current = null;
    resultButtons.current.get(id)?.focus();
  }, [rows, currentPage]);

  const countRecord = (recordId: string) => records.filter(task => turnRecordId(task) === recordId).length;
  const lastVerifiedMatches = lastVerifiedId === null ? 0 : countRecord(lastVerifiedId);
  let canReveal = false;
  let lastVerifiedStatus = "可返回上次定位的原轮次。";
  if (lastVerifiedId !== null) {
    if (lastVerifiedMatches === 0) {
      lastVerifiedStatus = "当前未加载上次定位的原轮次。";
    } else if (lastVerifiedMatches > 1) {
      lastVerifiedStatus = "原记录标识重复，无法唯一定位。";
    } else if (!needle) {
      lastVerifiedStatus = "可返回上次定位的原轮次。";
    } else if (!results.rows.some(row => row.id === lastVerifiedId)) {
      const original = scope !== "both" && records.find(task => turnRecordId(task) === lastVerifiedId);
      if (original) {
        const { question, answer } = turnMatch(original, "both", needle, adapter);
        canReveal = question || answer;
      }
      lastVerifiedStatus = canReveal ? "原轮次被当前搜索范围隐藏。" : "原轮次未命中当前搜索条件。";
    } else {
      const index = rows.findIndex(row => row.id === lastVerifiedId);
      if (index < 0) {
        canReveal = true;
        lastVerifiedStatus = "原轮次被当前匹配类型隐藏。";
      } else if (index < start || index >= start + shown.length) {
        lastVerifiedStatus = `原轮次位于第 ${Math.floor(index / pageSize) + 1} 页。`;
      }
    }
  }
  const locateResult = (recordId: string, button: HTMLButtonElement) => {
    if (countRecord(recordId) !== 1) {
      returnPoint.current = null;
      setFailed(true);
      return;
    }
    returnPoint.current = { button, recordId, turn: null };
    const located = locate(recordId);
    if (!located) returnPoint.current = null;
    else if (rememberLocation) setLastVerifiedId(recordId);
    setFailed(!located);
  };
  const resetSearch = () => {
    returnPoint.current = null;
    nextResultFocus.current = null;
    setPage(0);
    setFailed(false);
  };
  const changePage = (nextPage: number, focusId: string | null = null) => {
    if (nextPage < 0 || nextPage > lastPage) return;
    returnPoint.current = null;
    nextResultFocus.current = focusId;
    setPage(nextPage);
    setFailed(false);
  };

  const moveResult = (event: ReactKeyboardEvent<HTMLButtonElement>, id: string) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.nativeEvent.isComposing || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    const index = rows.findIndex(row => row.id === id);
    if (index < 0) return;
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    for (let next = index + step; next >= 0 && next < rows.length; next += step) {
      const nextId = rows[next]?.id;
      if (!nextId) continue;
      const nextPage = Math.floor(next / pageSize);
      if (nextPage === currentPage) resultButtons.current.get(nextId)?.focus();
      else changePage(nextPage, nextId);
      return;
    }
  };

  return <details className="conversation-turn-finder">
    <summary>查找本会话轮次</summary>
    {!byTurn && <>
      <label htmlFor={listId}>搜索当前会话文字</label>
      <input id={listId} type="search" maxLength={120} value={input} aria-describedby={listId + "-scope"}
        ref={searchInput}
        onChange={event => {
          setInput(event.currentTarget.value);
          if (!event.currentTarget.value.trim()) setHitFilter("all");
          resetSearch();
        }}
        placeholder="问题或回答中的词" />
      <label htmlFor={listId + "-role"}>搜索范围</label>
      <select id={listId + "-role"} value={scope} aria-describedby={listId + "-scope"}
        onChange={event => {
          setScope(event.currentTarget.value as TurnSearchScope);
          setHitFilter("all");
          resetSearch();
        }}>
        <option value="both">问题与显示文字</option>
        <option value="question">仅问题</option>
        <option value="answer">仅回答</option>
      </select>
      {needle && <>
        <p id={listId + "-hit-counts"}>
          {`仅问题 ${results.counts.question} · 仅回答 ${results.counts.answer} · 两者 ${results.counts.both} · 无法定位 ${results.counts.unavailable}`}
        </p>
        {scope === "both" && <>
          <label htmlFor={listId + "-hit-type"}>匹配类型</label>
          <select id={listId + "-hit-type"} value={hitFilter} aria-describedby={listId + "-hit-counts"}
            onChange={event => {
              setHitFilter(event.currentTarget.value as TurnHitType | "all");
              resetSearch();
            }}>
            <option value="all">全部</option>
            <option value="question">只命中问题</option>
            <option value="answer">只命中回答</option>
            <option value="both">两者均命中</option>
          </select>
        </>}
      </>}
    </>}
    <button type="button" className="text-btn" aria-pressed={byTurn} onClick={() => {
      setByTurn(!byTurn);
      setHitFilter("all");
      resetSearch();
    }}>按轮次编号查找</button>
    {lastVerifiedId !== null && <>
      <button type="button" className="text-btn" disabled={lastVerifiedMatches !== 1}
        aria-describedby={listId + "-last-verified"}
        onClick={event => locateResult(lastVerifiedId, event.currentTarget)}>
        返回上次定位轮次
      </button>
      <span id={listId + "-last-verified"} aria-live="polite">{lastVerifiedStatus}</span>
      {canReveal && <button type="button" className="text-btn" onClick={() => {
        resetSearch();
        setScope("both");
        setHitFilter("all");
        nextResultFocus.current = lastVerifiedId;
      }}>在全部匹配中显示原轮次</button>}
    </>}
    {byTurn && <>
      <label htmlFor={listId + "-turn"}>轮次编号</label>
      <input id={listId + "-turn"} type="text" inputMode="numeric" value={turnInput} aria-describedby={listId + "-scope"}
        ref={searchInput}
        onChange={event => {
          setTurnInput(event.currentTarget.value);
          resetSearch();
        }} />
    </>}
    <p id={listId + "-scope"}>
      {byTurn ? "仅查找已加载的轮次编号。" : "仅搜索已加载内容。仅回答不包含摘要或错误说明。"}
      {loaded.ranges.length > 0
        ? `已加载轮次 ${loaded.ranges.map(({ first, last }) => first === last ? first : `${first}–${last}`).join("、")}。`
        : "暂无可确认的轮次编号。"}
      {loaded.ranges.length > 0 && (loaded.ranges.length > 1 ? "已加载编号之间有间隔。" : "已加载编号之间无间隔。")}
      {loaded.unknown > 0 && `${loaded.unknown} 条已加载记录的轮次编号未知。`}
      {scope !== "question" && loaded.missingAnswers > 0 &&
        `${loaded.missingAnswers} 条已加载记录没有可搜索的原始回答。`}
    </p>
    <p role="status">
      {byTurn && directMatch?.status}
      {needle && (rows.length
        ? `已加载内容中 ${rows.length - unavailable} 条可定位`
        : results.rows.length ? "当前匹配类型没有结果。" : emptySearchStatus)}
      {unavailable > 0 && `，${unavailable} 条匹配无法唯一定位`}
      {lastPage > 0 && `；当前显示第 ${start + 1} 至 ${start + shown.length} 条匹配结果。`}
      {failed && " 原轮次已变化，请重新选择。"}
      {directTarget && " 定位后按 Esc 返回。"}
      {shown.some(result => result.id !== null) && " 在结果上按 ↑ 或 ↓ 移动，按 Enter 定位，定位后按 Esc 返回。"}
    </p>
    {directTarget && <button key={directTarget.id} type="button" className="text-btn"
      onClick={event => locateResult(directTarget.id, event.currentTarget)}>
      定位第 {directTarget.turn} 轮
    </button>}
    {neighbors.length > 0 && <div role="group" aria-label="邻近的已加载轮次">
      <p>定位后按 Esc 返回。</p>
      {neighbors.map(({ id, turn, label }) => <button key={JSON.stringify([id, turn])} type="button" className="text-btn"
        onClick={event => locateResult(id, event.currentTarget)}>
        定位第 {turn} 轮（{label}）
      </button>)}
    </div>}
    {lastPage > 0 && <div role="group" aria-label="匹配轮次分页">
      <button type="button" className="text-btn" aria-disabled={currentPage === 0}
        onClick={() => changePage(currentPage - 1)}>
        上一页
      </button>
      <button type="button" className="text-btn" aria-disabled={currentPage === lastPage}
        onClick={() => changePage(currentPage + 1)}>
        下一页
      </button>
    </div>}
    {!!shown.length && <ul aria-label="匹配轮次">{shown.map(({ id, position, turn, hitType, previews }) => {
      const ordinal = turn === null ? "轮次编号未知" : `第 ${turn} 轮`;
      const label = `${ordinal} · 记录 ${position} · ${turnHitLabels[hitType]}`;
      return <li key={id ?? position}>
        {id === null ? <span>{label} · 无法唯一定位</span>
          : <>
            <button type="button" className="text-btn"
              ref={button => {
                if (button) resultButtons.current.set(id, button);
                else resultButtons.current.delete(id);
              }}
              onKeyDown={event => moveResult(event, id)}
              onClick={event => locateResult(id, event.currentTarget)}>
              {label}
            </button>
            {previews.map(preview => <TurnMatchPreview key={JSON.stringify([input, scope, currentPage, preview.field])}
              {...preview} needle={needle} label={label} />)}
          </>}
      </li>;
    })}</ul>}
  </details>;
}
