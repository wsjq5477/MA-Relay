import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { call, time } from './api';
import { verifyContextReceipts } from './team-context-receipts';
import type { ContextReceipt } from './team-context-receipts';

type ReviewClassification = { receipt: ContextReceipt; priority: 'blocked' | 'informational' };

const exactLookupMiss = {
  more: '当前已核对的页中没有符合筛选条件的传递。还有后续记录可读取。',
  complete: '已核对至列表末页，没有符合筛选条件的传递。',
  appendFailed: '先前已核对的记录中没有符合筛选条件的传递。后续页读取失败，核对范围仍不完整。',
};

export default function TeamContextReceipts({ runId }: { runId: string }) {
  return <RunContextReceipts key={runId} runId={runId} />;
}

function TraceReceipts({ receiver, receipts }: { receiver: string; receipts: readonly ContextReceipt[] }) {
  const [active, setActive] = useState(0);
  return <ul>{receipts.map((receipt, index) => {
    const status = (receipt.stage === 'acknowledged' ? '已接收确认' : '待接收确认')
      + (receipt.recipientAuthorized ? '' : ' · 授权已移除');
    return <li key={receipt.transferId} tabIndex={index === active ? 0 : -1}
      aria-label={`${receiver}，第 ${index + 1} 条，共 ${receipts.length} 条，${status}`}
      aria-keyshortcuts="ArrowUp ArrowDown Home End"
      onFocus={() => setActive(index)}
      onKeyDown={event => {
        const item = event.currentTarget;
        if (event.target !== item || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        let target: Element | null | undefined;
        switch (event.key) {
          case 'ArrowUp': target = item.previousElementSibling; break;
          case 'ArrowDown': target = item.nextElementSibling; break;
          case 'Home': target = item.parentElement?.firstElementChild; break;
          case 'End': target = item.parentElement?.lastElementChild; break;
          default: return;
        }
        event.preventDefault();
        if (target instanceof HTMLLIElement) target.focus();
      }}>
      <code style={{ overflowWrap: 'anywhere' }}>{receipt.transferId}</code>
      {' · '}{status}
    </li>;
  })}</ul>;
}

function RunContextReceipts({ runId }: { runId: string }) {
  const [items, setItems] = useState<ContextReceipt[] | null>(null), [next, setNext] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<keyof typeof exactLookupMiss | null>(null);
  const [readState, setReadState] = useState({ busy: false, notice: '' });
  const { busy, notice } = readState;
  const [pendingReceiversOnly, setPendingReceiversOnly] = useState(false);
  const [stage, setStage] = useState<'all' | ContextReceipt['stage']>('all');
  const [accessRemovedOnly, setAccessRemovedOnly] = useState(false);
  const [unreviewedOnly, setUnreviewedOnly] = useState(false);
  const [reviewedPendingOnly, setReviewedPendingOnly] = useState(false);
  const [reviewed, setReviewed] = useState<ReadonlySet<string>>(() => new Set());
  const [priorities, setPriorities] = useState<ReadonlyMap<string, ReviewClassification>>(() => new Map());
  const [focusReceipt, setFocusReceipt] = useState<ContextReceipt | null>(null);
  const [referenceType, setReferenceType] = useState<'transferId' | 'packetId'>('transferId');
  const [reference, setReference] = useState('');
  const [traceTransferId, setTraceTransferId] = useState<string | null>(null);
  const generation = useRef(0), mounted = useRef(false), lock = useRef(false);
  const appendButton = useRef<HTMLButtonElement>(null), coverageHeading = useRef<HTMLHeadingElement>(null);
  const traceOpener = useRef<HTMLButtonElement | null>(null);
  const reviewFilter = useRef<HTMLInputElement>(null);
  const reviewedPendingFilter = useRef<HTMLInputElement>(null);
  const reviewControls = useRef(new Map<string, HTMLInputElement>());
  const receiptArticles = useRef(new Map<string, HTMLElement>());
  const canAppend = !!next && (coverage === 'more' || coverage === 'appendFailed');
  useEffect(() => {
    mounted.current = true; generation.current++; lock.current = false;
    setItems(null); setNext(null); setCoverage(null); setReadState({ busy: false, notice: '' });
    return () => { mounted.current = false; generation.current++; };
  }, [runId]);
  useLayoutEffect(() => {
    if (!readState.busy) lock.current = false;
  }, [readState]);
  useLayoutEffect(() => {
    if (traceTransferId !== null) {
      coverageHeading.current?.focus();
    } else if (traceOpener.current) {
      traceOpener.current.focus();
      traceOpener.current = null;
    }
  }, [traceTransferId]);
  useLayoutEffect(() => {
    if (!focusReceipt) return;
    const matches = items?.filter(receipt => receipt.transferId === focusReceipt.transferId);
    if (traceTransferId === null && matches?.length === 1 && matches[0] === focusReceipt) {
      receiptArticles.current.get(focusReceipt.transferId)?.focus();
    }
    setFocusReceipt(null);
  }, [focusReceipt, items, traceTransferId]);
  async function read(append = false) {
    if (!mounted.current || lock.current || (append && !canAppend)) return;
    lock.current = true; const original = ++generation.current, after = append ? next || undefined : undefined;
    setReadState({ busy: true, notice: '' });
    if (!append) {
      traceOpener.current = null;
      setTraceTransferId(null);
      setReviewed(new Set());
      setPriorities(new Map());
      setFocusReceipt(null);
      setItems(null); setCoverage(null); setNext(null);
    }
    let failure = '';
    try {
      const result = verifyContextReceipts(await call('team.contextTransfers', { runId, ...(after ? { after } : {}) }), runId, after);
      if (!mounted.current || generation.current !== original) return;
      if (append && result.items.some(x => items?.some(old => old.transferId === x.transferId))) throw Error('传递审计响应包含重复传递。');
      if (append && !result.hasMore && document.activeElement === appendButton.current) {
        coverageHeading.current?.focus();
      }
      const updatedItems = append ? [...(items || []), ...result.items] : result.items;
      setPriorities(previous => {
        if (!previous.size) return previous;
        const retained = new Map<string, ReviewClassification>();
        for (const receipt of updatedItems) {
          const entry = previous.get(receipt.transferId);
          if (entry?.receipt === receipt) retained.set(receipt.transferId, entry);
        }
        return retained;
      });
      setItems(updatedItems); setNext(result.next); setCoverage(result.hasMore ? 'more' : 'complete');
    } catch (e) {
      if (!mounted.current || generation.current !== original) return;
      failure = (e as Error).message;
      if (append) setCoverage('appendFailed');
    } finally {
      if (mounted.current && generation.current === original) setReadState({ busy: false, notice: failure });
    }
  }
  const loaded = items ?? [];
  const trace = loaded.find(receipt => receipt.transferId === traceTransferId);
  const scopedItems = trace
    ? loaded.filter(receipt => receipt.runId === trace.runId && receipt.packetId === trace.packetId)
    : loaded;
  const byReceiver = new Map<string, { name: string; receipts: ContextReceipt[]; acknowledged: number }>();
  let acknowledged = 0;
  for (const receipt of scopedItems) {
    const current = byReceiver.get(receipt.targetAgentId) ?? { name: receipt.targetName, receipts: [], acknowledged: 0 };
    current.receipts.push(receipt);
    if (receipt.stage === 'acknowledged') { current.acknowledged++; acknowledged++; }
    byReceiver.set(receipt.targetAgentId, current);
  }
  const receivers = [...byReceiver.entries()];
  const repeatedNames = new Map<string, number>();
  for (const [, row] of receivers) repeatedNames.set(row.name, (repeatedNames.get(row.name) ?? 0) + 1);
  function isReviewedPending(receipt: ContextReceipt) {
    return reviewed.has(receipt.transferId) && receipt.stage === 'pending_receipt';
  }
  const visible = loaded.filter(receipt =>
    (stage === 'all' || receipt.stage === stage) &&
    (!accessRemovedOnly || receipt.recipientAuthorized === false) &&
    (!unreviewedOnly || !reviewed.has(receipt.transferId)) &&
    (!reviewedPendingOnly || isReviewedPending(receipt)) &&
    (!reference || receipt[referenceType] === reference),
  );
  function priorityFor(receipt: ContextReceipt) {
    const entry = priorities.get(receipt.transferId);
    return entry?.receipt === receipt ? entry.priority : '';
  }
  const blockers = loaded.filter(receipt => priorityFor(receipt) === 'blocked');
  function locateReceipt(receipt: ContextReceipt) {
    const matches = loaded.filter(item => item.transferId === receipt.transferId);
    if (matches.length !== 1 || matches[0] !== receipt) return;
    if (stage !== 'all' && stage !== receipt.stage) setStage('all');
    if (accessRemovedOnly && receipt.recipientAuthorized) setAccessRemovedOnly(false);
    if (unreviewedOnly && reviewed.has(receipt.transferId)) setUnreviewedOnly(false);
    if (reviewedPendingOnly && !isReviewedPending(receipt)) setReviewedPendingOnly(false);
    if (reference && receipt[referenceType] !== reference) setReference('');
    traceOpener.current = null;
    setTraceTransferId(null);
    setFocusReceipt(receipt);
  }
  return <details className="team-card team-context-receipts"><summary>选材传递与接收审计</summary>
    <p className="team-meta">查看成员通过工作 MCP 保存的原包及接收收据。待确认仅表示尚无接收收据；接收确认不代表业务验收、模型理解或产物可达，也不会启动执行。</p>
    <button className="btn small" disabled={busy} onClick={() => void read()}>{items === null ? '读取传递审计' : '刷新传递审计'}</button>
    {busy && <p role="status">正在读取传递记录…</p>}{notice && <p role="status">{notice}</p>}
    {items?.length === 0 && <p>当前工作没有已保存的选材传递记录。</p>}
    {items !== null && <section aria-label="验收阻碍清单">
      <h3>验收阻碍清单（{blockers.length}）</h3>
      <p className="team-meta">分类仅记录对已核对传递的本次复核判断。独立验证和业务验收须另有证据。{coverage !== 'complete' && ' 尚未核对全部传递。'}</p>
      {!!blockers.length && <ul>{blockers.map(receipt => <li key={receipt.transferId}>
        <strong>{receipt.targetName || '未命名接收方'}</strong>
        {' · '}<code style={{ overflowWrap: 'anywhere' }}>{receipt.transferId}</code>
        {' · '}{receipt.stage === 'acknowledged' ? '已接收确认' : '待接收确认'}
        {!receipt.recipientAuthorized && ' · 授权已移除'}
        {' '}<button className="btn small" aria-label={`定位原记录 ${receipt.transferId}`}
          onClick={() => locateReceipt(receipt)}>定位原记录</button>
      </li>)}</ul>}
    </section>}
    {!!items?.length && <section aria-label={trace ? '原包接收方追踪' : '接收方确认覆盖'}>
      <h3 ref={coverageHeading} tabIndex={-1}>{trace ? '原包接收方追踪' : '接收方确认覆盖'}</h3>
      {trace ? <>
        <button className="btn small" onClick={() => setTraceTransferId(null)}>返回传递明细</button>
        <p>原包摘要：<code style={{ overflowWrap: 'anywhere' }}>{trace.packetId}</code></p>
        <p>当前工作已核对页中有 {scopedItems.length} 条传递匹配此原包。其他接收方的发送与接收、跨机器传递及业务完成情况无法由此判断。</p>
        <p className="team-meta">Tab 切换接收方，↑ / ↓ 在同一接收方的记录间移动，Home / End 跳至首条或末条。</p>
      </> : <p>当前工作已读取并核对 {items.length} 条传递，{acknowledged} 条有接收确认。明细筛选期间，汇总仍覆盖这些记录。仅统计已核对的页，不代表业务验收。</p>}
      {coverage === 'more' && <p>还有后续传递记录未核对。</p>}
      {coverage === 'complete' && <p>已核对至列表末页。</p>}
      {coverage === 'appendFailed' && <p>此次读取未完成，以下仅为先前保留的记录。</p>}
      {!trace && <label>
        <input type="checkbox" checked={pendingReceiversOnly}
          onChange={event => setPendingReceiversOnly(event.currentTarget.checked)} />
        仅看有待接收确认的接收方
      </label>}
      {!trace && pendingReceiversOnly && acknowledged === items.length
        ? <p>已核对的记录中没有待接收确认的传递。</p>
        : <ul>{receivers.map(([id, row], i) => {
          const name = (row.name || '未命名接收方') +
            ((repeatedNames.get(row.name) ?? 0) > 1 ? `（同名项 ${i + 1}）` : '');
          return (trace || !pendingReceiversOnly || row.acknowledged < row.receipts.length) && <li key={id}>
            <strong>{name}</strong>
            {trace ? <TraceReceipts receiver={name} receipts={row.receipts} /> : <>{"："}{row.acknowledged} / {row.receipts.length}</>}
          </li>;
        })}</ul>}
    </section>}
    {items !== null && !trace && <p role="status">
      本次已复核 {reviewed.size} / {items.length} 条已核对记录。{coverage !== 'complete' && '后续页尚未核对，复核范围不完整。'}
    </p>}
    {!!items?.length && <section aria-label="筛选后的传递明细" hidden={!!trace}>
      <h3>筛选后的传递明细</h3>
      <label>接收状态
        <select value={stage} onChange={event => {
          const value = event.currentTarget.value;
          setStage(value === 'pending_receipt' || value === 'acknowledged' ? value : 'all');
        }}>
          <option value="all">全部接收状态</option>
          <option value="pending_receipt">待接收确认</option>
          <option value="acknowledged">已接收确认</option>
        </select>
      </label>
      <label>
        <input type="checkbox" checked={accessRemovedOnly}
          onChange={event => setAccessRemovedOnly(event.currentTarget.checked)} />
        仅看记录中已无访问权的传递
      </label>
      <label>
        <input ref={reviewFilter} type="checkbox" checked={unreviewedOnly}
          onChange={event => {
            const checked = event.currentTarget.checked;
            setUnreviewedOnly(checked);
            if (checked) setReviewedPendingOnly(false);
          }} />
        仅看未复核的传递
      </label>
      <label>
        <input ref={reviewedPendingFilter} type="checkbox" checked={reviewedPendingOnly}
          onChange={event => {
            const checked = event.currentTarget.checked;
            setReviewedPendingOnly(checked);
            if (checked) setUnreviewedOnly(false);
          }} />
        仅看已复核但待接收确认的传递
      </label>
      <label>原传递引用类型
        <select value={referenceType} onChange={event => {
          setReferenceType(event.currentTarget.value === 'packetId' ? 'packetId' : 'transferId');
          setReference('');
        }}>
          <option value="transferId">传递 ID</option>
          <option value="packetId">原包摘要</option>
        </select>
      </label>
      <label>精确查找已核对记录
        <input type="search" autoComplete="off" spellCheck={false} maxLength={256}
          style={{maxInlineSize:"100%",minInlineSize:0}} value={reference}
          onChange={event => setReference(event.currentTarget.value)} />
      </label>
      <p>仅筛选已核对的记录，不会读取未打开的页面。</p>
      <p role="status">显示 {visible.length} / {items.length} 条已核对记录。</p>
      {!visible.length && <p>{reference && loaded.some(receipt => receipt[referenceType] === reference) ? '已核对的记录中有此引用，但当前筛选未显示。' : reference && coverage ? exactLookupMiss[coverage] :
        '已核对的记录中没有符合筛选条件的传递。'}</p>}
      {visible.map((x, index) => <article className="team-document" key={x.transferId} tabIndex={-1}
        aria-label={`传递 ${x.transferId}`} ref={element => {
          if (element) receiptArticles.current.set(x.transferId, element);
          else receiptArticles.current.delete(x.transferId);
        }}><h3>{x.senderName} → {x.targetName}</h3>
        <p>{x.stage === 'acknowledged' ? '目标接入已确认原包' : '已保存原包，待接收确认'} · {time(x.createdAt)}</p>
        {x.acknowledgedAt && <p>接收确认：{time(x.acknowledgedAt)}</p>}
        {isReviewedPending(x) && <p>本次已复核 · 尚无接收确认收据</p>}
        {!x.recipientAuthorized && <p>记录显示目标成员已无这项工作的访问权。历史记录保留。</p>}
        <p className="team-meta">文档 {x.materials.documents} · 任务 {x.materials.tasks} · 消息 {x.materials.messages} · 产物引用 {x.materials.artifacts}</p>
        <label>复核分类
          <select value={priorityFor(x)} onChange={event => {
            const priority = event.currentTarget.value;
            setPriorities(previous => {
              const updated = new Map(previous);
              if (priority === 'blocked' || priority === 'informational') {
                updated.set(x.transferId, { receipt: x, priority });
              } else {
                updated.delete(x.transferId);
              }
              return updated;
            });
          }}>
            <option value="">未分类</option>
            <option value="blocked">阻碍验收</option>
            <option value="informational">仅供参考</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={reviewed.has(x.transferId)} ref={element => {
            if (element) reviewControls.current.set(x.transferId, element);
            else reviewControls.current.delete(x.transferId);
          }} onChange={event => {
            const checked = event.currentTarget.checked;
            const willHide = checked ? unreviewedOnly : reviewedPendingOnly;
            if (willHide && document.activeElement === event.currentTarget) {
              const neighbor = visible[index + 1] ?? visible[index - 1];
              const control = neighbor && reviewControls.current.get(neighbor.transferId);
              (control ?? (checked ? reviewFilter.current : reviewedPendingFilter.current))?.focus();
            }
            setReviewed(previous => {
              const updated = new Set(previous);
              if (checked) updated.add(x.transferId);
              else updated.delete(x.transferId);
              return updated;
            });
          }} />
          本次已复核
        </label>
        <details style={{ overflowWrap: 'anywhere' }}><summary>原传递引用</summary><p>传递 ID：<code>{x.transferId}</code></p><p>原包摘要：<code>{x.packetId}</code></p>
          <button className="btn small" onClick={event => {
            traceOpener.current = event.currentTarget;
            setTraceTransferId(x.transferId);
          }}>追踪原包接收方</button>
        </details>
      </article>)}
    </section>}
    {canAppend && <button ref={appendButton} className="btn small" aria-disabled={busy} onClick={() => void read(true)}>
      {coverage === 'appendFailed' ? '重试读取后续传递记录' : '读取后续传递记录'}
    </button>}
  </details>;
}
