import LocalChecksumVerify from './LocalChecksumVerify';
import { Fragment, useEffect, useRef, useState } from 'react';
import { call, time } from './api';
import type { PinnedTeamDocument, TeamContext, TeamWorkItem, TeamWorkReport, TeamMaterials as Materials } from './team-types';
import { documentMarkdown, downloadMarkdown, materialFilename, verifyPinnedDocument } from './team-material-transfer';

type ArtifactRow = Materials['artifacts'][number];
const hasText = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
function artifactOrigin(items: TeamWorkItem[], row: ArtifactRow): { item: TeamWorkItem; report?: TeamWorkReport } | null {
  if (!hasText(row.workItemId)) return null;
  const matches = items.filter(item => item.workItemId === row.workItemId);
  const item = matches.length === 1 ? matches[0] : undefined;
  if (!item) return null;
  if (!hasText(row.artifactId) || !hasText(row.version) || !hasText(row.reference) || !Array.isArray(item.reports)) return { item };
  const reports = item.reports.filter(report => report.artifact && report.artifact.artifactId === row.artifactId && report.artifact.version === row.version);
  const report = reports.length === 1 ? reports[0] : undefined;
  return { item, report: report && hasText(report.reportId) && item.reports.filter(r => r.reportId === report.reportId).length === 1
    && report.artifact?.reference === row.reference ? report : undefined };
}

type ComparisonSelection = { left: string; right: string };
function ArtifactVersionComparison({ item, index, selection, onSelect }: {
  item: TeamWorkItem; index: ArtifactRow[];
  selection?: ComparisonSelection;
  onSelect: (selection: ComparisonSelection) => void;
}) {
  const { left = '', right = '' } = selection ?? {};
  const reports = Array.isArray(item.reports) ? item.reports : [];
  const choices = reports.flatMap(report => {
    const artifact = report.artifact;
    if (!artifact || !hasText(report.reportId) || !hasText(artifact.artifactId) || !hasText(artifact.version) || !hasText(artifact.reference)) return [];
    if (reports.filter(r => r.reportId === report.reportId).length !== 1 || reports.filter(r =>
      r.artifact?.artifactId === artifact.artifactId && r.artifact?.version === artifact.version).length !== 1) return [];
    const match = index.filter(row => row.workItemId === item.workItemId && row.artifactId === artifact.artifactId && row.version === artifact.version);
    const evidence = match.length === 0 ? '报告已保留，本页索引未收录此版本'
      : match.length === 1 && match[0]?.reference === artifact.reference ? '当前材料索引一致' : '报告已保留，当前索引未确认';
    return [{
      key: JSON.stringify([report.reportId, artifact.artifactId, artifact.version, artifact.reference]),
      reportId: report.reportId, artifactId: artifact.artifactId, version: artifact.version, round: report.round, evidence,
    }];
  });
  const a = choices.find(row => row.key === left), b = choices.find(row => row.key === right);
  useEffect(() => {
    if ((left && !a) || (right && !b)) onSelect({ left: a?.key ?? '', right: b?.key ?? '' });
  }, [left, right, a, b, onSelect]);
  if (choices.length < 2) return null;
  const options = choices.map(row => <option key={row.reportId} value={row.key}>{row.version} · {row.reportId}</option>);
  const changedFields = a && b ? [
    a.version !== b.version && '版本',
    a.round !== b.round && '轮次',
  ].filter(Boolean) : [];
  return <details className="team-artifact-comparison">
    <summary>对比此任务的产物版本</summary>
    <p>仅核对报告和索引记录。文件和内容是否相同、引用是否可达均未核验。</p>
    <label>版本 A<select aria-label="产物对比版本 A" value={a?.key ?? ""} onChange={event => onSelect({ left: event.currentTarget.value, right })}>
      <option value="">选择报告版本</option>{options}</select></label>
    <label>版本 B<select aria-label="产物对比版本 B" value={b?.key ?? ""} onChange={event => onSelect({ left, right: event.currentTarget.value })}>
      <option value="">选择报告版本</option>{options}</select></label>
    {a && b && a.reportId === b.reportId ? <p role="status">请选择两个不同的报告。</p>
      : a && b && <div className="team-artifact-comparison-values" aria-label="产物版本对比">
        <p role="status">{changedFields.length ? `记录差异：${changedFields.join('、')}` : '版本和轮次的记录一致。'}</p>
        {[a,b].map((row,i) => <section key={row.reportId} aria-label={i===0?"版本 A 记录":"版本 B 记录"}>
          <p>版本：{row.version}</p><p>轮次：{row.round}</p>
          <p>报告 ID：{row.reportId}</p><p>产物 ID：{row.artifactId}</p><p>{row.evidence}</p>
        </section>)}
      </div>}
  </details>;
}

function TeamReviewHandoff({ referenceCount, locked }: { referenceCount: number; locked: boolean }) {
  const [status, setStatus] = useState<'copying' | 'copied' | 'failed'>();

  async function copySummary(fieldset: HTMLFieldSetElement | null) {
    if (!fieldset) return;
    const steps = Array.from(fieldset.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
    const completed = steps.filter(step => step.checked).length;
    setStatus('copying');
    try {
      await navigator.clipboard.writeText([
        `当前报告与所读索引一致的产物引用：${referenceCount} 条`,
        `复核清单勾选：${completed}/${steps.length}`,
      ].join('\n'));
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  }
  return <div className="team-actions">
    <button type="button" className="btn small" disabled={locked || status === 'copying'}
      onClick={event => void copySummary(event.currentTarget.closest('fieldset'))}>复制复核摘要</button>
    {status === 'copied' && <p role="status">已复制复核摘要。</p>}
    {status === 'failed' && <p role="status">复制复核摘要失败。</p>}
  </div>;
}

function TeamReviewChecklist({ run, items, artifacts, origins, locked }: {
  run: TeamContext['run'];
  items: TeamWorkItem[];
  artifacts: ArtifactRow[];
  origins: ReturnType<typeof artifactOrigin>[];
  locked: boolean;
}) {
  const references = artifacts.flatMap((row, position) => {
    const origin = origins[position];
    const report = origin?.report;
    if (!origin || !report || report.reportId !== origin.item.currentReportId ||
      !Number.isSafeInteger(report.round) || report.round < 1 || report.round !== origin.item.round) return [];
    const matches = artifacts.filter(candidate => candidate.workItemId === row.workItemId &&
      candidate.artifactId === row.artifactId && candidate.version === row.version);
    return matches.length === 1 ? [{ row, item: origin.item, report }] : [];
  });
  const referencedItems = new Set(references.map(({ item }) => item.workItemId));
  const gaps = items.filter(item => item.kind === 'delivery' && !referencedItems.has(item.workItemId));
  const missing = gaps.filter(item => {
    if (!hasText(item.workItemId) || items.filter(candidate => candidate.workItemId === item.workItemId).length !== 1 ||
      !Array.isArray(item.reports)) return false;
    if (item.currentReportId == null) return item.reports.length === 0;
    if (!hasText(item.currentReportId) || !Number.isSafeInteger(item.round) || item.round < 1) return false;
    const reports = item.reports.filter(report => report.reportId === item.currentReportId);
    return reports.length === 1 && reports[0]?.round === item.round && reports[0]?.artifact == null;
  });
  const unknown = gaps.filter(item => !missing.includes(item));
  const checklistKey = JSON.stringify([
    run.teamId, run.runId, run.revision, run.acceptance,
    items.map(item => [item.workItemId, item.revision, item.state, item.round, item.currentReportId]),
    references.map(({ row, report }) => [row.workItemId, report.reportId, row.artifactId, row.version, row.reference]),
  ]);

  return <fieldset key={checklistKey}>
    <legend>复核步骤</legend>
    <p className="team-meta">勾选仅保留在当前清单中。</p>
    <label className="team-check"><input type="checkbox"/>已对照本次完成标准</label>
    <pre>{hasText(run.acceptance) ? run.acceptance : '本次工作未提供完成标准。'}</pre>
    <label className="team-check"><input type="checkbox"/>已核对当前报告的产物引用和缺口</label>
    <p>当前报告与所读索引一致的产物引用：{references.length} 条</p>
    {references.length > 0 && <ul>{references.map(({ row, item, report }) =>
      <li key={item.workItemId}><strong>{item.title}</strong> · 第 {report.round} 轮 · {report.reportId}
        <br/>{row.version} · {row.reference}
        <details>
          <summary>查看当前报告摘要 · {item.title}</summary>
          <p className="team-artifact-report">{hasText(report.summary) ? report.summary : '当前报告未提供摘要。'}</p>
        </details>
      </li>
    )}</ul>}
    {missing.length > 0 && <p>未声明产物引用的交付任务有 {missing.map(item => item.title).join('、')}。</p>}
    {unknown.length > 0 && <p>产物引用待确认的交付任务有 {unknown.map(item => item.title).join('、')}。</p>}
    <p className="team-meta">产物文件可达性未知（未检查）。可从下方读取共享文档的指定版本。</p>
    <label className="team-check"><input type="checkbox"/>已人工核对所需材料的访问、版本与内容</label>
    <label className="team-check"><input type="checkbox"/>已在任务板核对复验结果与未解决事项</label>
    {references.length > 0 && Number.isSafeInteger(run.revision) && run.revision > 0 &&
      <TeamReviewHandoff key={String(locked)} referenceCount={references.length} locked={locked} />}
  </fieldset>;
}

type TeamMaterialsProps = { runId: string; workContext?: TeamContext };
type PageRequest = { after?: string; back: (string | undefined)[] };
type ConfirmedPage = { index: Materials; request: PageRequest; readAt: string; generation: number };
export default function TeamMaterials(props: TeamMaterialsProps) {
  return <TeamMaterialsForRun key={props.runId} {...props} />;
}

function TeamMaterialsForRun({ runId, workContext }: TeamMaterialsProps) {
  const [open, setOpen] = useState(false), [confirmed, setConfirmed] = useState<ConfirmedPage | null>(null);
  const [busy, setBusy] = useState(false), [reading, setReading] = useState(false);
  const [notice, setNotice] = useState(''), [error, setError] = useState('');
  const [failedPage, setFailedPage] = useState<PageRequest | null>(null);
  const [chosen, setChosen] = useState<Materials['documents']['items'][number] | null>(null);
  const [revision, setRevision] = useState(''), [document, setDocument] = useState<PinnedTeamDocument | null>(null);
  const [referenceType, setReferenceType] = useState('all');
  const [comparisonSelections, setComparisonSelections] = useState(() => new Map<string, ComparisonSelection>());
  const alive = useRef(true), generation = useRef(0), documentGeneration = useRef(0);
  const indexLock = useRef(false);
  const retryButton = useRef<HTMLButtonElement>(null);
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const index = confirmed?.index;
  const locked = busy || failedPage !== null;
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++; documentGeneration.current++; }; }, []);
  async function load(request: PageRequest = { back: [] }) {
    if (indexLock.current) return;
    indexLock.current = true;
    const seq = ++generation.current; documentGeneration.current++;
    setBusy(true); setError(''); setNotice(''); setChosen(null); setDocument(null); setReading(false);
    try {
      const value = await call<Materials>('team.materials', { runId, ...(request.after === undefined ? {} : { documentAfter: request.after }) });
      if (value?.run?.runId !== runId || value.schema !== 1 || value.readOnly !== true || typeof value.markdown !== 'string' || !Array.isArray(value.documents?.items) || !Array.isArray(value.artifacts))
        throw new Error('后台未返回本工作的材料索引，请升级后台后重试。');
      if (!alive.current || seq !== generation.current) return;
      if (globalThis.document.activeElement === retryButton.current) panelHeading.current?.focus();
      setConfirmed({ index: value, request, readAt: new Date().toISOString(), generation: seq });
      setFailedPage(null); setReferenceType('all');
    } catch (e) {
      if (alive.current && seq === generation.current) {
        setFailedPage(request);
        setError((e as Error).message);
      }
    } finally { if (alive.current && seq === generation.current) { indexLock.current = false; setBusy(false); } }
  }
  async function read(item: NonNullable<typeof chosen>, wanted: number) {
    if (locked) return;
    const seq = ++documentGeneration.current;
    setChosen(item); setRevision(String(wanted)); setReading(true); setDocument(null); setError(''); setNotice('');
    try {
      if (!Number.isSafeInteger(wanted) || wanted < 1) throw new Error('请输入有效的正整数文档修订。');
      const result = await call<PinnedTeamDocument>('team.document', { runId, documentId: item.documentId, revision: wanted });
      await verifyPinnedDocument(result, runId, item.documentId, wanted);
      if (wanted === item.revision && result.contentSha256 !== item.contentSha256)
        throw new Error('正文与索引指定版本的摘要不一致，请刷新索引后重试。');
      if (alive.current && seq === documentGeneration.current) setDocument(result);
    } catch (e) { if (alive.current && seq === documentGeneration.current) setError((e as Error).message); }
    finally { if (alive.current && seq === documentGeneration.current) setReading(false); }
  }
  async function copy(content: string) {
    if (locked) return;
    const indexSeq = generation.current, documentSeq = documentGeneration.current;
    setNotice('');
    try { await navigator.clipboard.writeText(content); if (alive.current && indexSeq === generation.current && documentSeq === documentGeneration.current) setNotice('已复制 Markdown。'); }
    catch { if (alive.current && indexSeq === generation.current && documentSeq === documentGeneration.current) setNotice('复制失败，请从下方 Markdown 文本框手动复制。'); }
  }
  function download(content: string, filename: string) {
    if (locked) return;
    try { downloadMarkdown(content, filename); setNotice('已发起 MD 下载，请在本机下载记录中确认文件。'); }
    catch { setNotice('下载未发起，请复制下方 Markdown 文本。'); }
  }
  const source = workContext?.run.runId === runId && index?.run.runId === runId &&
    Array.isArray(workContext.workItems) ? workContext.workItems : null;
  const indexedOrigins = index?.artifacts.map(row => source ? artifactOrigin(source, row) : null) ?? [];
  const exactSources = new Set(indexedOrigins.flatMap(origin => origin?.report
    ? [JSON.stringify([origin.item.workItemId, origin.report.reportId])] : []));
  const countTotal = index?.documents.total;
  const totalKnown = index && Number.isSafeInteger(countTotal) && countTotal! >= index.documents.items.length;
  return <section className="team-card team-materials" aria-label="公共材料阅读">
    <div className="team-row"><div><h2 ref={panelHeading} tabIndex={-1}>公共材料</h2><p className="team-meta">按需读取工作索引和指定文档版本，复制或下载为 Markdown。</p></div>
      <button className="btn small" aria-expanded={open} onClick={() => { setOpen(!open); if (!open && !index && !locked) void load(); }}>{open ? '收起材料索引' : '打开材料索引'}</button></div>
    <LocalChecksumVerify key={runId} />
    {open && <>
      <p className="team-meta">材料是读取时的快照。索引仅含当前页文档目录；文档正文单独读取。下载是本机副本，任务状态和成员权限仍以 Bridge 为准。</p>
      <div className="team-actions">
        {failedPage && index && <button ref={retryButton} className="btn small" aria-disabled={busy}
          onClick={() => { if (!busy) void load(failedPage); }}>重试失败页</button>}
        <button className="btn small" disabled={busy} onClick={() => void load()}>
          刷新材料索引
        </button>
        {index && <><button className="btn small" disabled={locked} onClick={() => void copy(index.markdown)}>复制当前页索引</button><button className="btn small" disabled={locked} onClick={() => download(index.markdown, materialFilename(index.run.name, '索引'))}>下载当前页索引 MD</button></>}
      </div>
      {busy && <p role="status">正在读取材料索引…</p>}
      {error && <p className="notice-banner" role="alert">{error}</p>}
      {failedPage && index && <p role="status">显示上次确认的索引快照。</p>}
      {notice && <p role="status">{notice}</p>}
      <section aria-label="本次工作复核清单">
        <h3>本次工作复核清单</h3>
        {!index ? <p role="status">读取本次工作的材料索引后可开始复核。</p>
          : !source || !workContext ? <p role="status">当前工作记录未确认，请刷新工作后继续复核。</p>
          : <TeamReviewChecklist key={confirmed?.generation} run={workContext.run} items={source} artifacts={index.artifacts} origins={indexedOrigins} locked={locked} />}
      </section>
      {index && confirmed && <Fragment key={confirmed.generation}>
        <p className="team-meta">读取于 {time(confirmed.readAt)} · 刷新从首页重新读取。</p>
        <section aria-label="材料交接概览">
          <p className="team-meta">共享文档：本页 {index.documents.items.length} 份，{totalKnown ? '共 '+countTotal+' 份' : '总数未确认'}</p>
          <p className="team-meta">索引中的产物引用：{index.artifacts.length} 条（未检查文件可达性）</p>
          <p className="team-meta">{source ? '可核对的独立产出报告：'+exactSources.size+' 份' : '当前工作记录未确认，暂不统计产出报告。'}</p>
          {index.documents.items.length > 0 && index.artifacts.length > 0 &&
            <label>引用类型 <select value={referenceType} onChange={event => setReferenceType(event.currentTarget.value)}>
              <option value="all">全部</option>
              <option value="document">共享文档</option>
              <option value="artifact">产物引用</option>
            </select></label>}
        </section>
        <div hidden={referenceType === 'artifact'}>
          <div className="team-material-documents">{index.documents.items.map(d => <article key={d.documentId}><h3>{d.title}</h3><span className="team-meta">索引指定第 {d.revision} 版</span><button className="btn small" disabled={locked || reading} onClick={() => void read(d, d.revision)} aria-label={'阅读文档：' + d.title}>阅读此版本</button></article>)}</div>
          {!index.documents.items.length && <p>本页没有共享文档。</p>}
          <nav className="team-actions" aria-label="材料文档分页">
            <button className="btn small" disabled={locked || !confirmed.request.back.length}
              onClick={() => void load({ after: confirmed.request.back.at(-1), back: confirmed.request.back.slice(0, -1) })}>上一页文档</button>
            <button className="btn small" disabled={locked || !index.documents.hasMore || !index.documents.next}
              onClick={() => void load({ after: index.documents.next!, back: [...confirmed.request.back, confirmed.request.after] })}>下一页文档</button>
          </nav>
        </div>
        {!!index.artifacts.length && <details hidden={referenceType === 'document'}>
          <summary>当前产物引用（未检查可达性）</summary>
          {!source && <p role="status">当前工作记录未确认，暂无法核对产物来源。</p>}
          <ul className="team-artifact-sources">{index.artifacts.map((row, position) => {
            const origin = indexedOrigins[position] ?? null;
            const isCurrentReport = origin?.report && origin.report.reportId === origin.item.currentReportId &&
              Number.isSafeInteger(origin.report.round) && origin.report.round === origin.item.round;
            return <li key={JSON.stringify([row.workItemId, row.artifactId, row.version, position])}>
              <p>{row.version} · {row.reference}</p>
              {origin ? <details key={origin.report?.reportId ?? "task-only"}>
                <summary>{isCurrentReport ? "当前报告中的产物引用" : origin.report ? "查看来源" : "查看关联任务"} · {origin.item.title}</summary>
                <p>原任务 ID：{origin.item.workItemId}</p>
                {origin.report ? <>
                  <p>报告 ID：{origin.report.reportId} · 第 {origin.report.round} 轮</p>
                  <p className="team-artifact-report">{origin.report.summary}</p>
                </> : <p>当前记录无法确认产出报告。</p>}
              </details> : source && <p>当前记录无法确认关联任务。</p>}
              {origin?.item && index.artifacts.findIndex(a => a.workItemId === row.workItemId) === position &&
                <ArtifactVersionComparison key={origin.item.workItemId} item={origin.item} index={index.artifacts}
                  selection={comparisonSelections.get(origin.item.workItemId)}
                  onSelect={selection => setComparisonSelections(current => new Map(current).set(origin.item.workItemId, selection))} />}
            </li>;
          })}</ul>
        </details>}
        {!locked && <details><summary>当前页索引 Markdown</summary><label>索引 Markdown<textarea aria-label="索引 Markdown" readOnly rows={12} value={index.markdown}/></label></details>}
      </Fragment>}
      {chosen && <article className="team-material-reader" aria-label="文档版本阅读">
        <h3>{chosen.title}</h3><form className="team-material-revision" onSubmit={e => { e.preventDefault(); void read(chosen, Number(revision)); }}><label>指定文档修订<input aria-label="指定文档修订" type="number" min={1} step={1} required value={revision} onChange={e => setRevision(e.target.value)}/></label><button className="btn small" disabled={reading || locked}>读取指定版本</button></form>
        {reading && <p role="status">正在核对指定文档版本…</p>}
        {document && <><p>正在阅读第 {document.revision} 版 · 读取时最新为第 {document.currentRevision} 版</p><pre>{document.content}</pre><div className="team-actions"><button className="btn small" onClick={() => void copy(documentMarkdown(document))}>复制此版本文档</button><button className="btn small" onClick={() => download(documentMarkdown(document), materialFilename(document.title, '第' + document.revision + '版'))}>下载此版本 MD</button></div><details><summary>此版本文档 Markdown</summary><label>文档 Markdown<textarea aria-label="文档 Markdown" readOnly rows={12} value={documentMarkdown(document)}/></label></details></>}
      </article>}
    </>}
  </section>;
}
