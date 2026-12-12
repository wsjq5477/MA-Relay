import { useLayoutEffect, useRef, useState } from 'react';
import { call, time } from './api';
import type { TeamContext, TeamMessage } from './team-types';
import { downloadMarkdown, materialFilename } from './team-material-transfer';
import { emptySelections, packetScope, staleTaskSelection, verifyContextPacket } from './team-context-transfer';
import type { ContextPacket, ContextSelections } from './team-context-transfer';

function serializePacketJson(packet: ContextPacket) {
  return JSON.stringify(packet, null, 2) + '\n';
}

function selectionCoverage<Item>(
  selections: Item[],
  rows: Item[],
  itemId: (item: Item) => string,
  matchesVersion: (selection: Item, row: Item) => boolean,
  versionLabel: (item: Item) => string,
  complete: boolean,
) {
  let current = 0, ambiguous = 0, stale = 0;
  const issues: {id: string; version: string; reason: string; removable: boolean}[] = [];
  const retained: Item[] = [];
  for (const selection of selections) {
    const selectedId = itemId(selection);
    const candidates = rows.filter(row => itemId(row) === selectedId);
    const count = candidates.filter(row => matchesVersion(selection, row)).length;
    const removable = complete && count === 0;
    if (!removable) retained.push(selection);
    if (count === 1) {
      current++;
      continue;
    }
    let reason: string;
    if (count > 1) {
      ambiguous++;
      reason = `当前有 ${count} 条精确匹配，无法唯一确定。`;
    } else if (candidates.length > 0) {
      stale++;
      const versions = [...new Set(candidates.map(versionLabel))];
      reason = `未找到所选项。同一标识当前只找到${versions.join('、')}。`;
    } else {
      reason = '当前核对范围内没有同一标识的记录。';
    }
    issues.push({id: selectedId, version: versionLabel(selection), reason, removable});
  }
  return { current, ambiguous, stale, missing: selections.length - current - ambiguous, total: selections.length, issues, retained };
}

export default function TeamContextPacket({runId, context}: {runId: string; context: TeamContext}) {
  const [open, setOpen] = useState(false), [target, setTarget] = useState('');
  const [rehearsal, setRehearsal] = useState(false);
  const selectors = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(emptySelections), [revisions, setRevisions] = useState<Record<string, number>>({});
  const [result, setResult] = useState<{packet: ContextPacket; scope: string; readAt: string} | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [pin, setPin] = useState<{digest: string; bytes: number; count: number; stale: boolean} | null>(null);
  const [pinning, setPinning] = useState(false), [digestFeedback, setDigestFeedback] = useState('');
  const receiverDigest = useRef<HTMLInputElement>(null);
  const [older, setOlder] = useState<TeamMessage[]>([]), [cursor, setCursor] = useState(0), [more, setMore] = useState(true), [reading, setReading] = useState(false);
  const alive = useRef(true), generation = useRef(0);
  const scope = packetScope(context, selected), currentScope = useRef(scope); currentScope.current = scope;
  const ready = result?.scope === scope && context.run.runId === runId ? result : null;
  const pool = [...new Map([...older, ...context.messages].map(m => [m.messageId, m])).values()].sort((a,b) => a.seq - b.seq);
  const artifacts = context.workItems.flatMap(t => t.reports.flatMap(r => r.artifact ? [{...r.artifact, title: t.title, round: r.round}] : []));
  const total = Object.values(selected).reduce((n, items) => n + items.length, 0);
  const targetMember = context.members.find(m => m.agentId === target);
  const validTarget = !!targetMember, stale = staleTaskSelection(context, selected);
  useLayoutEffect(() => {alive.current = true; return () => {alive.current = false; generation.current++;};}, []);
  useLayoutEffect(() => {invalidate(true);}, [runId, context.run.runId, context.run.teamId]);
  useLayoutEffect(() => {invalidate();}, [scope]);
  function invalidate(clearPin = false) {
    generation.current++;
    setResult(null); setBusy(false); setError(''); setNotice('');
    setPinning(false); setDigestFeedback('');
    if (receiverDigest.current) receiverDigest.current.value = '';
    setPin(previous => previous && !clearPin ? {...previous, stale: true} : null);
  }
  function change(next: ContextSelections) {invalidate(); setSelected(next);}
  async function generate() {
    invalidate();
    const seq = generation.current, originalScope = scope;
    setBusy(true);
    try {
      const value = await call<unknown>('team.contextPacket', {runId, targetAgentId: target, selections: selected});
      const packet = await verifyContextPacket(value, context, target, selected, pool);
      if (alive.current && generation.current === seq && currentScope.current === originalScope)
        setResult({packet, scope: originalScope, readAt: new Date().toISOString()});
    } catch (e) {if (alive.current && generation.current === seq && currentScope.current === originalScope) setError((e as Error).message);}
    finally {if (alive.current && generation.current === seq) setBusy(false);}
  }
  async function history() {
    const originalScope = scope; setReading(true); setError('');
    try {
      const page = await call<{items: TeamMessage[]; cursor: number; hasMore: boolean}>('team.messages', {runId, after: cursor});
      if (!Array.isArray(page.items) || !Number.isSafeInteger(page.cursor) || page.cursor < cursor || (page.hasMore && page.cursor <= cursor) ||
          page.items.some(m => m.runId !== runId || typeof m.messageId !== 'string' || !Number.isSafeInteger(m.seq) || m.seq <= cursor || typeof m.content !== 'string'))
        throw new Error('历史消息未返回本工作的有效分页，请刷新工作后重试。');
      if (alive.current && currentScope.current === originalScope) {setOlder(v => [...v, ...page.items]); setCursor(page.cursor); setMore(page.hasMore);}
    } catch (e) {if (alive.current && currentScope.current === originalScope) setError((e as Error).message);}
    finally {if (alive.current) setReading(false);}
  }
  async function copy() {
    if (!ready) return;
    const seq = generation.current; setNotice('');
    try {await navigator.clipboard.writeText(ready.packet.markdown); if (alive.current && seq === generation.current) setNotice('已复制选定材料包，尚未发送给目标。');}
    catch {if (alive.current && seq === generation.current) setNotice('复制失败，请手动复制下方已核对的材料包文本。');}
  }
  async function pinDigest() {
    if (!ready || pin || pinning) return;
    const seq = generation.current;
    setPinning(true); setDigestFeedback('');
    try {
      const bytes = new TextEncoder().encode(serializePacketJson(ready.packet));
      const byteLength = bytes.byteLength;
      const hash = await crypto.subtle.digest('SHA-256', bytes);
      if (alive.current && generation.current === seq) {
        const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
        setPin({digest, bytes: byteLength, count: total, stale: false});
      }
    } catch {
      if (alive.current && generation.current === seq) setDigestFeedback('无法计算本机 JSON 的 SHA-256。');
    } finally {
      if (alive.current && generation.current === seq) setPinning(false);
    }
  }
  function compareDigest() {
    const field = receiverDigest.current;
    if (!pin || pin.stale || !field) return;
    const entered = field.value.trim().toLowerCase();
    field.value = '';
    if (!/^[0-9a-f]{64}$/.test(entered)) {
      setDigestFeedback('请输入 64 位十六进制 SHA-256 摘要。');
      return;
    }
    setDigestFeedback(entered === pin.digest ? 'SHA-256 匹配。' : 'SHA-256 不匹配。');
  }
  function download(format: 'md' | 'json') {
    if (!ready) return;
    const p = ready.packet, content = format === 'md' ? p.markdown : serializePacketJson(p);
    const filename = materialFilename(p.source.name + '-' + p.target.name, '上下文包').replace(/\.md$/, '.' + format);
    try {
      if (format === 'md') downloadMarkdown(content, filename);
      else {
        const url = URL.createObjectURL(new Blob([content], {type:'application/json;charset=utf-8'})), a = document.createElement('a');
        a.href = url; a.download = filename; document.body.appendChild(a);
        try {a.click();} finally {a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);}
      }
      setNotice('已发起材料包下载，请在本机下载记录确认文件；尚未发送给目标。');
    } catch {setNotice('下载未发起，请手动复制下方材料包文本。');}
  }
  function jumpToSelector(key: keyof ContextSelections) {
    const selector = selectors.current?.querySelector<HTMLDetailsElement>(`details[data-selection-section="${key}"]`);
    if (!selector) return;
    selector.open = true;
    selector.querySelector('summary')?.focus();
  }
  function renderSelectionCoverage() {
    const documentVersions = context.documents.flatMap(document => document.history.map(version => ({
      documentId: document.documentId, revision: version.revision,
    })));
    const liveMessages = context.messages.filter(message => message.runId === runId);
    const liveIds = new Set(liveMessages.map(message => message.messageId));
    // The picker gives the live tail priority when it overlaps loaded history.
    const messages = [
      ...liveMessages,
      ...older.filter(message => message.runId === runId && !liveIds.has(message.messageId)),
    ];
    const documents = selectionCoverage(selected.documents, documentVersions, row => row.documentId,
      (choice, row) => choice.revision === row.revision, row => `第 ${row.revision} 版`, true);
    const tasks = selectionCoverage(selected.tasks, context.workItems, row => row.workItemId,
      (choice, row) => choice.revision === row.revision && choice.round === row.round,
      row => `第 ${row.round} 轮 · 修订 ${row.revision}`, true);
    const messageChoices = selectionCoverage(selected.messages, messages, row => row.messageId,
      (choice, row) => choice.seq === row.seq, row => `序号 ${row.seq}`, context.hasOlderMessages === false);
    const artifactChoices = selectionCoverage(selected.artifacts, artifacts, row => row.artifactId,
      (choice, row) => choice.version === row.version, row => `版本 ${row.version}`, true);
    const coverage = [
      ['documents', '文档版本', documents],
      ['tasks', '任务轮次', tasks],
      ['messages', '消息', messageChoices],
      ['artifacts', '产物版本引用', artifactChoices],
    ] as const;
    const removable = coverage.flatMap(([, label, counts]) => counts.issues
      .filter(issue => issue.removable).map(issue => ({label, ...issue})));
    const summary = coverage.reduce((sum, [, , counts]) => ({
      total: sum.total + counts.total,
      current: sum.current + counts.current,
      stale: sum.stale + counts.stale,
    }), {total: 0, current: 0, stale: 0});
    return <section aria-label="当前选材核对">
      {rehearsal ? <section aria-label="本机生成演练">
        <p>{target && context.members.filter(member => member.agentId === target).length > 1 ? "目标成员无法唯一核对。"
          : targetMember ? `目标就绪 · ${targetMember.name}` : target ? "目标已失效，请重新选择。" : "尚未明确选择目标成员。"}</p>
        <p className="team-meta">仅核对当前已加载的材料。目标就绪仅表示已选定当前成员，不授予访问权、不发送材料、不启动执行。</p>
        <ul>{[...coverage, [null, '合计', summary] as const].map(([key, label, counts]) => <li key={label}>
          <span>{label} · 已选 {counts.total} · 当前 {counts.current} · 过期 {counts.stale} · 不可用 {counts.total - counts.current - counts.stale}</span>
          {key && counts.stale > 0 && <button type="button" className="btn small" onClick={() => jumpToSelector(key)}>返回{label}选择</button>}
        </li>)}</ul>
        {context.hasOlderMessages !== false && <p className="team-meta">较早消息未完整核对，保留未匹配的消息选择。</p>}
        <p role="status">可移除 {removable.length} 项选材。</p>
        {removable.length > 0 && <ul aria-label="可移除的选材">{removable.map(({label, id, version, reason}) =>
          <li key={`${label}:${id}:${version}`}>{label} · {id} · {version} · {reason}</li>
        )}</ul>}
        <button type="button" className="btn small" aria-disabled={removable.length === 0} onClick={() => {
          if (!removable.length) return;
          change({documents: documents.retained, tasks: tasks.retained,
            messages: messageChoices.retained, artifacts: artifactChoices.retained});
        }}>移除已确认不可用的选材</button>
      </section> : <>
        <h3>当前选材核对</h3>
        <ul>{coverage.map(([, label, counts]) => <li key={label}>
          {label} · 精确匹配 {counts.current} / {counts.total} · 歧义 {counts.ambiguous} · 未匹配 {counts.missing}
        </li>)}</ul>
      </>}
      {targetMember && coverage.some(([, , counts]) => counts.issues.length > 0) &&
        <section aria-label="交接前核对详情">
          <h4>交接前核对 · {targetMember.name}</h4>
          <ul>{coverage.flatMap(([, label, counts]) => counts.issues.map(issue =>
            <li key={`${label}:${issue.id}`}>{label} · {issue.id} · {issue.version} · {issue.reason}</li>
          ))}</ul>
        </section>}
    </section>;
  }
  if (context.run.runId !== runId) return null;
  return <section className="team-card team-context-packet" aria-label="选定上下文包">
    <div className="team-row"><div><h2>选定上下文包</h2><p className="team-meta">为本工作成员整理明确版本的材料，预览后复制或下载。</p></div>
      <button className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '收起上下文选材' : '打开上下文选材'}</button></div>
    {open && <>
      <p className="team-meta">只生成本机副本，不发送、执行、授予访问或确认已读。产物仅保留引用，未检查可达性。每类最多选 8 项；材料过大时请拆分。</p>
      <label>目标成员<select aria-label="上下文目标成员" value={target} onChange={e => {invalidate(); setTarget(e.target.value);}}><option value="">请明确选择本工作成员</option>{context.members.map(m => <option key={m.agentId} value={m.agentId}>{m.name} · {m.role === 'leader' ? '主智能体' : '队员'}</option>)}</select></label>
      {target && !validTarget && <p role="alert">原目标已不在当前有效成员中，请重新选择。</p>}
      <div className="team-context-choices" ref={selectors}>
        <details open data-selection-section="documents"><summary>文档版本（已选 {selected.documents.length}/8）</summary>{context.documents.map(d => {
          const chosen = selected.documents.find(x => x.documentId === d.documentId), revision = chosen?.revision ?? revisions[d.documentId] ?? d.revision;
          return <article key={d.documentId}><label className="team-check"><input aria-label={'选择文档：' + d.title} type="checkbox" checked={!!chosen} disabled={!chosen && selected.documents.length >= 8} onChange={() => change({...selected, documents: chosen ? selected.documents.filter(x => x.documentId !== d.documentId) : [...selected.documents, {documentId: d.documentId, revision}]})}/>{d.title}</label>
            <label>材料修订<select aria-label={'材料修订：' + d.title} value={revision} onChange={e => {const value = Number(e.target.value); invalidate(); setRevisions({...revisions, [d.documentId]: value}); if (chosen) setSelected({...selected, documents: selected.documents.map(x => x.documentId === d.documentId ? {...x, revision: value} : x)});}}>{d.history.map(h => <option key={h.revision} value={h.revision}>第 {h.revision} 版 · {h.title}</option>)}</select></label></article>;
        })}{!context.documents.length && <p>本工作没有共享文档。</p>}</details>
        <details data-selection-section="tasks"><summary>任务当前轮次（已选 {selected.tasks.length}/8）</summary>{context.workItems.map(t => {
          const chosen = selected.tasks.some(x => x.workItemId === t.workItemId);
          return <label className="team-check" key={t.workItemId}><input aria-label={'选择任务：' + t.title} type="checkbox" checked={chosen} disabled={!chosen && selected.tasks.length >= 8} onChange={() => change({...selected, tasks: chosen ? selected.tasks.filter(x => x.workItemId !== t.workItemId) : [...selected.tasks, {workItemId: t.workItemId, revision: t.revision, round: t.round}]})}/>{t.title} · 第 {t.round} 轮 · 修订 {t.revision}</label>;
        })}{stale && <p role="alert">所选任务修订或轮次已变化，请取消该任务后重新选择。</p>}{!context.workItems.length && <p>尚未分配任务。</p>}</details>
        <details data-selection-section="messages"><summary>消息（已选 {selected.messages.length}/8）</summary><div className="team-context-message-list">{pool.map(m => {
          const chosen = selected.messages.some(x => x.messageId === m.messageId);
          return <label className="team-check" key={m.messageId}><input aria-label={'选择消息：序号 ' + m.seq} type="checkbox" checked={chosen} disabled={!chosen && selected.messages.length >= 8} onChange={() => change({...selected, messages: chosen ? selected.messages.filter(x => x.messageId !== m.messageId) : [...selected.messages, {messageId: m.messageId, seq: m.seq}]})}/><span>序号 {m.seq} · {time(m.createdAt)}<br/>{m.content.slice(0, 280)}{m.content.length > 280 ? '…（生成时包含完整原文）' : ''}</span></label>;
        })}</div>{more && (context.hasOlderMessages || cursor > 0) && <button className="btn small" disabled={reading} onClick={() => void history()}>{reading ? '正在读取历史消息…' : cursor ? '读取下一页历史消息' : '读取较早消息供选择'}</button>}{!pool.length && <p>尚无消息。</p>}</details>
        <details data-selection-section="artifacts"><summary>产物版本引用（已选 {selected.artifacts.length}/8）</summary>{artifacts.map(a => {
          const chosen = selected.artifacts.some(x => x.artifactId === a.artifactId);
          return <label className="team-check" key={a.artifactId}><input aria-label={'选择产物：' + a.title + ' · ' + a.version} type="checkbox" checked={chosen} disabled={!chosen && selected.artifacts.length >= 8} onChange={() => change({...selected, artifacts: chosen ? selected.artifacts.filter(x => x.artifactId !== a.artifactId) : [...selected.artifacts, {artifactId: a.artifactId, version: a.version}]})}/><span>{a.title} · {a.version} · 第 {a.round} 轮<br/>{a.reference}（未检查可达性）</span></label>;
        })}{!artifacts.length && <p>没有已登记的产物版本。</p>}</details>
      </div>
      <button type="button" className="btn small" aria-expanded={rehearsal} onClick={() => setRehearsal(!rehearsal)}>本机生成演练</button>
      {(total > 0 || rehearsal) && renderSelectionCoverage()}
      <div className="team-actions"><span>已明确选择 {total} 项材料</span><button className="btn primary" disabled={busy || !validTarget || !total || stale} onClick={() => void generate()}>{busy ? '正在核对材料包…' : '生成只读材料包'}</button><button className="btn small" onClick={() => {change(emptySelections()); setRevisions({});}}>清空材料选择</button></div>
      {error && <p className="notice-banner" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
      {(ready || pin) && <section aria-label="材料包 JSON 摘要核对">
        {pin ? <>
          <p>SHA-256 <output aria-label="固定的 JSON SHA-256" style={{overflowWrap: 'anywhere'}}>{pin.digest}</output></p>
          <p>{pin.bytes} 字节 · {pin.count} 项材料{pin.stale ? ' · 已过期' : ''}</p>
          <label>接收方 SHA-256<input ref={receiverDigest} autoComplete="off" spellCheck={false}
            disabled={pin.stale} onChange={() => setDigestFeedback('')}/></label>
          <button type="button" className="btn small" disabled={pin.stale} onClick={compareDigest}>比较接收方 SHA-256</button>
          <button type="button" className="btn small" onClick={() => {setPin(null); setDigestFeedback('');}}>清除固定摘要</button>
          <p className="team-meta">匹配仅核对 JSON 字节，无法确认送达、接收方身份、权限或验收。</p>
        </> : <button type="button" className="btn small" disabled={pinning} onClick={() => void pinDigest()}>
          {pinning ? '正在计算 JSON SHA-256…' : '固定材料包 JSON 的 SHA-256'}
        </button>}
        {digestFeedback && <p role="status">{digestFeedback}</p>}
      </section>}
      {ready && <article className="team-context-preview" aria-label="已核对上下文包"><h3>材料包预览 · {ready.packet.target.name}</h3><p className="team-meta">读取于 {time(ready.readAt)} · 仅为本机副本，未通过此入口发送给目标。</p>
        <div className="team-actions"><button className="btn small" onClick={() => void copy()}>复制材料包 Markdown</button><button className="btn small" onClick={() => download('md')}>下载材料包 MD</button><button className="btn small" onClick={() => download('json')}>下载材料包 JSON</button></div>
        <label>已核对材料包 Markdown<textarea aria-label="已核对材料包 Markdown" readOnly rows={16} value={ready.packet.markdown}/></label>
        <details><summary>已核对材料包 JSON</summary><textarea aria-label="已核对材料包 JSON" readOnly rows={12} value={serializePacketJson(ready.packet)}/></details>
      </article>}
    </>}
  </section>;
}
