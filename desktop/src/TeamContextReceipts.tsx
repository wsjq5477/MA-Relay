import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { call, time } from './api';
import { verifyContextReceipts } from './team-context-receipts';
import type { ContextReceipt } from './team-context-receipts';

const exactLookupMiss = {
  more: '当前已核对的页中没有符合筛选条件的传递。还有后续记录可读取。',
  complete: '已核对至列表末页，没有符合筛选条件的传递。',
  appendFailed: '先前已核对的记录中没有符合筛选条件的传递。后续页读取失败，核对范围仍不完整。',
};

export default function TeamContextReceipts({ runId }: { runId: string }) {
  return <RunContextReceipts key={runId} runId={runId} />;
}

function RunContextReceipts({ runId }: { runId: string }) {
  const [items, setItems] = useState<ContextReceipt[] | null>(null), [next, setNext] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<keyof typeof exactLookupMiss | null>(null);
  const [readState, setReadState] = useState({ busy: false, notice: '' });
  const { busy, notice } = readState;
  const [pendingReceiversOnly, setPendingReceiversOnly] = useState(false);
  const [stage, setStage] = useState<'all' | ContextReceipt['stage']>('all');
  const [accessRemovedOnly, setAccessRemovedOnly] = useState(false);
  const [referenceType, setReferenceType] = useState<'transferId' | 'packetId'>('transferId');
  const [reference, setReference] = useState('');
  const generation = useRef(0), mounted = useRef(false), lock = useRef(false);
  const appendButton = useRef<HTMLButtonElement>(null), coverageHeading = useRef<HTMLHeadingElement>(null);
  const canAppend = !!next && (coverage === 'more' || coverage === 'appendFailed');
  useEffect(() => {
    mounted.current = true; generation.current++; lock.current = false;
    setItems(null); setNext(null); setCoverage(null); setReadState({ busy: false, notice: '' });
    return () => { mounted.current = false; generation.current++; };
  }, [runId]);
  useLayoutEffect(() => {
    if (!readState.busy) lock.current = false;
  }, [readState]);
  async function read(append = false) {
    if (!mounted.current || lock.current || (append && !canAppend)) return;
    lock.current = true; const original = ++generation.current, after = append ? next || undefined : undefined;
    setReadState({ busy: true, notice: '' }); if (!append) { setItems(null); setCoverage(null); setNext(null); }
    let failure = '';
    try {
      const result = verifyContextReceipts(await call('team.contextTransfers', { runId, ...(after ? { after } : {}) }), runId, after);
      if (!mounted.current || generation.current !== original) return;
      if (append && result.items.some(x => items?.some(old => old.transferId === x.transferId))) throw Error('传递审计响应包含重复传递。');
      if (append && !result.hasMore && document.activeElement === appendButton.current) {
        coverageHeading.current?.focus();
      }
      setItems(append ? [...(items || []), ...result.items] : result.items); setNext(result.next); setCoverage(result.hasMore ? 'more' : 'complete');
    } catch (e) {
      if (!mounted.current || generation.current !== original) return;
      failure = (e as Error).message;
      if (append) setCoverage('appendFailed');
    } finally {
      if (mounted.current && generation.current === original) setReadState({ busy: false, notice: failure });
    }
  }
  const byReceiver = new Map<string, { name: string; total: number; acknowledged: number }>();
  let acknowledged = 0;
  for (const receipt of items ?? []) {
    const current = byReceiver.get(receipt.targetAgentId) ?? { name: receipt.targetName, total: 0, acknowledged: 0 };
    current.total++;
    if (receipt.stage === 'acknowledged') { current.acknowledged++; acknowledged++; }
    byReceiver.set(receipt.targetAgentId, current);
  }
  const receivers = [...byReceiver.entries()];
  const repeatedNames = new Map<string, number>();
  for (const [, row] of receivers) repeatedNames.set(row.name, (repeatedNames.get(row.name) ?? 0) + 1);
  const visible = (items ?? []).filter(receipt =>
    (stage === 'all' || receipt.stage === stage) &&
    (!accessRemovedOnly || receipt.recipientAuthorized === false) &&
    (!reference || receipt[referenceType] === reference),
  );
  return <details className="team-card team-context-receipts"><summary>选材传递与接收审计</summary>
    <p className="team-meta">查看成员通过工作 MCP 保存的原包及接收收据。待确认仅表示尚无接收收据；接收确认不代表业务验收、模型理解或产物可达，也不会启动执行。</p>
    <button className="btn small" disabled={busy} onClick={() => void read()}>{items === null ? '读取传递审计' : '刷新传递审计'}</button>
    {busy && <p role="status">正在读取传递记录…</p>}{notice && <p role="status">{notice}</p>}
    {items?.length === 0 && <p>当前工作没有已保存的选材传递记录。</p>}
    {!!items?.length && <section aria-label="接收方确认覆盖">
      <h3 ref={coverageHeading} tabIndex={-1}>接收方确认覆盖</h3>
      <p>当前工作已读取并核对 {items.length} 条传递，{acknowledged} 条有接收确认。明细筛选期间，汇总仍覆盖这些记录。仅统计已核对的页，不代表业务验收。</p>
      {coverage === 'more' && <p>还有后续传递记录未核对。</p>}
      {coverage === 'complete' && <p>已核对至列表末页。</p>}
      {coverage === 'appendFailed' && <p>此次读取未完成，以下仅为先前保留的记录。</p>}
      <label>
        <input type="checkbox" checked={pendingReceiversOnly}
          onChange={event => setPendingReceiversOnly(event.currentTarget.checked)} />
        仅看有待接收确认的接收方
      </label>
      {pendingReceiversOnly && acknowledged === items.length
        ? <p>已核对的记录中没有待接收确认的传递。</p>
        : <ul>{receivers.map(([id,row], i) =>
          (!pendingReceiversOnly || row.acknowledged < row.total) && <li key={id}>
            <strong>{row.name || '未命名接收方'}{(repeatedNames.get(row.name) ?? 0) > 1 ? '（同名项 '+(i+1)+'）' : ''}</strong>
            {"："}{row.acknowledged} / {row.total}
          </li>)}</ul>}
    </section>}
    {!!items?.length && <section aria-label="筛选后的传递明细">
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
      {!visible.length && <p>{reference && coverage ? exactLookupMiss[coverage] :
        '已核对的记录中没有符合筛选条件的传递。'}</p>}
      {visible.map(x => <article className="team-document" key={x.transferId}><h3>{x.senderName} → {x.targetName}</h3>
        <p>{x.stage === 'acknowledged' ? '目标接入已确认原包' : '已保存原包，待接收确认'} · {time(x.createdAt)}</p>
        {x.acknowledgedAt && <p>接收确认：{time(x.acknowledgedAt)}</p>}
        {!x.recipientAuthorized && <p>记录显示目标成员已无这项工作的访问权。历史记录保留。</p>}
        <p className="team-meta">文档 {x.materials.documents} · 任务 {x.materials.tasks} · 消息 {x.materials.messages} · 产物引用 {x.materials.artifacts}</p>
        <details><summary>原传递引用</summary><p>传递 ID：<code>{x.transferId}</code></p><p>原包摘要：<code>{x.packetId}</code></p></details>
      </article>)}
    </section>}
    {canAppend && <button ref={appendButton} className="btn small" aria-disabled={busy} onClick={() => void read(true)}>
      {coverage === 'appendFailed' ? '重试读取后续传递记录' : '读取后续传递记录'}
    </button>}
  </details>;
}
