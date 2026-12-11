import TeamDependencyOverview from "./TeamDependencyOverview";
import TeamDependencyPath, { TeamDownstreamImpact } from "./TeamDependencyPath";
import TeamAcceptanceReceipt, { teamAcceptanceReceiptData } from "./TeamAcceptanceReceipt";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { TeamContext, TeamWorkItem } from './team-types';

type Act = (method: string, params: Record<string, unknown>, done?: () => void) => Promise<void>;
type DependencyJump = {
  runId: TeamContext["run"]["runId"];
  teamId: TeamContext["run"]["teamId"];
  workItemId: TeamWorkItem["workItemId"];
  targetIdentity: string;
};
const states: Record<string, string> = { waiting: '等待依赖', ready: '待接手', running: '进行中', blocked: '受阻', review: '待验收', completed: '已验收' };
const outcomes: Record<string, string> = { submitted: '已交付', passed: '复验通过', failed: '失败', blocked: '受阻' };

function dependencyJumpIdentity(item: TeamWorkItem): string {
  // Key the exact work item revision, not the array instance returned by a refresh.
  // Source data and eligibility are always read again from the current snapshot.
  return JSON.stringify([item.workItemId, item.revision, item.round, item.kind,
    item.ownerId, item.title, item.state, item.sourceTaskId, item.currentReportId, item.dependsOn]);
}

function hasEvidenceText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function resolveCurrentRoundReport(
  item: TeamWorkItem,
  label: "复验" | "原交付",
  gaps: string[],
) {
  const id = item.currentReportId;
  if (!hasEvidenceText(id)) {
    gaps.push(`${label}任务缺少当前报告引用。`);
    return undefined;
  }

  const [report, duplicate] = item.reports.filter(entry => entry.reportId === id);
  if (!report) {
    gaps.push(`${label}任务的当前报告引用找不到对应记录。`);
    return undefined;
  }
  if (duplicate) {
    gaps.push(`${label}任务的当前报告引用对应多条记录。`);
    return undefined;
  }
  if (report.round !== item.round) {
    gaps.push(`${label}任务的当前报告不属于当前轮次。`);
    return undefined;
  }
  return report;
}

function currentVerificationEvidenceGaps(
  item: TeamWorkItem,
  items: ReadonlyMap<string, TeamWorkItem[]>,
) {
  const gaps: string[] = [];
  const verification = resolveCurrentRoundReport(item, "复验", gaps);
  const targetArtifactId = verification?.targetArtifactId;
  const targetVersion = verification?.targetVersion;
  if (verification) {
    if (verification.outcome !== "passed") gaps.push("当前轮复验报告未记录复验通过。");
    if (!hasEvidenceText(targetArtifactId)) gaps.push("复验报告缺少目标产物 ID。");
    if (!hasEvidenceText(targetVersion)) gaps.push("复验报告缺少目标版本。");
    if (!hasEvidenceText(verification.evidenceReference)) gaps.push("复验报告缺少证据引用。");
    if (verification.accessConfirmed !== true) gaps.push("复验报告缺少明确的产物访问确认。");
  }

  if (!hasEvidenceText(item.sourceTaskId)) {
    gaps.push("复验任务缺少原交付任务引用。");
    return gaps;
  }

  const [source, duplicate] = items.get(item.sourceTaskId) ?? [];
  if (!source) {
    gaps.push("原交付任务引用找不到对应记录。");
    return gaps;
  }
  if (duplicate) {
    gaps.push("原交付任务引用对应多条记录。");
    return gaps;
  }
  if (source.kind !== "delivery") {
    gaps.push("原交付任务引用指向的记录类型不符。");
    return gaps;
  }

  const delivery = resolveCurrentRoundReport(source, "原交付", gaps);
  if (!delivery) return gaps;
  if (delivery.outcome !== "submitted") gaps.push("当前轮原交付报告未记录产物已提交。");

  const artifact = delivery.artifact;
  if (!artifact) {
    gaps.push("当前轮原交付报告缺少产物记录。");
    return gaps;
  }

  if (!hasEvidenceText(artifact.reference)) gaps.push("当前交付产物缺少引用。");
  if (!hasEvidenceText(artifact.artifactId)) {
    gaps.push("当前交付产物缺少 ID。");
  } else if (hasEvidenceText(targetArtifactId) && targetArtifactId !== artifact.artifactId) {
    gaps.push("复验目标产物 ID 与当前交付产物不一致。");
  }
  if (!hasEvidenceText(artifact.version)) {
    gaps.push("当前交付产物缺少版本。");
  } else if (hasEvidenceText(targetVersion) && targetVersion !== artifact.version) {
    gaps.push("复验目标版本与当前交付产物版本不一致。");
  }

  return gaps;
}

function DependencyEvidence({ references, items }: { references: unknown; items: ReadonlyMap<string, TeamWorkItem[]> }) {
  if (Array.isArray(references) && references.length === 0) return null;
  return <details className="team-dependency-evidence">
    <summary>依赖依据{Array.isArray(references) && ' · '+references.length+' 项'}</summary>
    {!Array.isArray(references) ? <p>依赖记录不可用</p> :
      <ul>{references.map((id: unknown, index) => {
        if (typeof id !== 'string' || !id.trim()) return <li key={index}>第 {index + 1} 项：依赖引用无效</li>;
        const exact = items.get(id) ?? [];
        const matched = exact[0];
        if (!matched) return <li key={index}>第 {index + 1} 项：未找到依赖记录</li>;
        if (exact.length !== 1) return <li key={index}>第 {index + 1} 项：同一标识有 {exact.length} 条记录，无法确认</li>;
        const status = Object.hasOwn(states, matched.state) ? states[matched.state] : '状态未确认';
        return <li key={index}><span>{matched.title}</span><strong>{status}</strong></li>;
      })}</ul>}
  </details>;
}
export default function TeamTaskBoard({ context, act, disabled, policyOnly = false, stale = false }: { context: TeamContext; act: Act; disabled: boolean; policyOnly?: boolean; stale?: boolean }) {
  const searchInput = useRef<HTMLInputElement>(null);
  const ownerInput = useRef<HTMLSelectElement>(null);
  const boardHeading = useRef<HTMLHeadingElement>(null);
  const evidenceInput = useRef<HTMLSelectElement | null>(null);
  const evidenceLocator = useRef<HTMLButtonElement | null>(null);
  const evidenceReturn = useRef<HTMLButtonElement | null>(null);
  const restoreEvidenceFocus = useRef(false);
  const setEvidenceControl = useCallback(<T extends HTMLElement,>(control: { current: T | null }, element: T | null) => {
    const previous = control.current;
    if (!element && previous && previous.ownerDocument.activeElement === previous) {
      restoreEvidenceFocus.current = true;
    }
    control.current = element;
  }, []);
  const setEvidenceInput = useCallback((element: HTMLSelectElement | null) =>
    setEvidenceControl(evidenceInput, element), [setEvidenceControl]);
  const setEvidenceLocator = useCallback((element: HTMLButtonElement | null) =>
    setEvidenceControl(evidenceLocator, element), [setEvidenceControl]);
  const setEvidenceReturn = useCallback((element: HTMLButtonElement | null) =>
    setEvidenceControl(evidenceReturn, element), [setEvidenceControl]);
  useLayoutEffect(() => {
    if (!restoreEvidenceFocus.current) return;
    restoreEvidenceFocus.current = false;
    (evidenceInput.current ?? searchInput.current ?? boardHeading.current)?.focus();
  });
  const [owner, setOwner] = useState({ runId: context.run.runId, id: "" });
  const ownerId = owner.runId === context.run.runId ? owner.id : "";
  if (owner.runId !== context.run.runId) setOwner({ runId: context.run.runId, id: "" });
  const [evidence, setEvidence] = useState<{ runId: string; value: "ready" | "gaps" } | null>(null);
  const canReviewEvidence = !stale && !context.acceptance &&
    context.run.state === "active" && !context.run.paused;
  const evidenceFilter = canReviewEvidence && evidence?.runId === context.run.runId ? evidence.value : "";
  if (evidence && !evidenceFilter) setEvidence(null);
  const [followUp, setFollowUp] = useState<string | null>(null);
  const canFilterFollowUp = !stale && !context.acceptance &&
    context.run.state === "active" && Array.isArray(context.workItems) &&
    context.workItems.some(item => item.state === "review" || item.state === "blocked");
  const followUpOnly = canFilterFollowUp && followUp === context.run.runId;
  useEffect(() => { if (followUp && !followUpOnly) setFollowUp(null); }, [followUp, followUpOnly]);
  const taskHeadings = useRef(new Map<TeamWorkItem, HTMLHeadingElement>());
  const artifactParagraphs = useRef(new Map<TeamWorkItem, HTMLParagraphElement>());
  const [jumpRequest, setJumpRequest] = useState<DependencyJump | null>(null);
  const jumpControl = useRef<HTMLButtonElement>(null);
  const [candidate, duplicate] = jumpRequest && !stale &&
    jumpRequest.runId === context.run.runId && jumpRequest.teamId === context.run.teamId &&
    Array.isArray(context.workItems)
    ? context.workItems.filter(item => item.workItemId === jumpRequest.workItemId) : [];
  const currentJump = jumpRequest && candidate && !duplicate &&
    dependencyJumpIdentity(candidate) === jumpRequest.targetIdentity ? candidate : null;
  if (jumpRequest && !currentJump) setJumpRequest(null);
  useEffect(() => {
    if (jumpRequest) jumpControl.current?.focus();
  }, [jumpRequest]);
  const reviewHint = useId();
  const [search, setSearch] = useState(() => ({ runId: context.run.runId, query: "" }));
  const activeSearch = search.runId === context.run.runId ? search.query : "";
  if (search.runId !== context.run.runId) setSearch({ runId: context.run.runId, query: "" });
  const updateSearch = (query: string) => setSearch({ runId: context.run.runId, query });
  const [kind, setKind] = useState<'delivery' | 'verification'>('delivery');
  const [dependencies, setDependencies] = useState<string[]>([]), [fromId, setFromId] = useState(''), [toId, setToId] = useState('');
  if (!Array.isArray(context.workItems)) return <p>当前后台只支持公共空间；更新并重启后台后可使用任务板。</p>;
  const items = context.workItems, runId = context.run.runId, active = context.run.state === 'active' && !context.run.paused;
  const name = (id: string) => context.members.find(a => a.agentId === id)?.name || '已撤权成员';
  const query = activeSearch.trim().toLocaleLowerCase();
  const owners = new Map<string, TeamContext["members"][number] | null>();
  for (const member of context.members) if (member.agentId) owners.set(member.agentId, owners.has(member.agentId) ? null : member);
  const relevant = (item: TeamWorkItem) => item.state === "review" || item.state === "blocked";
  const ownerCounts = new Map<string, number>();
  if (!stale) {
    for (const item of items) {
      if (!relevant(item) || !owners.get(item.ownerId)) continue;
      ownerCounts.set(item.ownerId, (ownerCounts.get(item.ownerId) ?? 0) + 1);
    }
  }
  const withoutOwner = followUpOnly ? items.filter(relevant) : items;
  const inOwner = !ownerId ? withoutOwner : stale || !owners.get(ownerId) ? []
    : items.filter(item => item.ownerId === ownerId && relevant(item));
  const searchItems = (scope: readonly TeamWorkItem[]) => {
    if (!query) return scope;
    const exact = scope.filter(item => item.workItemId.toLocaleLowerCase() === query);
    return exact.length ? exact : scope.filter(item =>
      [item.title, name(item.ownerId), item.workItemId].some(value => value.toLocaleLowerCase().includes(query)));
  };
  const searched = searchItems(inOwner);
  const stateCounts = new Map<string, number>();
  for (const item of items) stateCounts.set(item.state, (stateCounts.get(item.state) ?? 0) + 1);
  const reviewCount = stateCounts.get('review') ?? 0;
  const accepted = stateCounts.get('completed') ?? 0;
  const otherCount = [...stateCounts].reduce((sum, [id, count]) => Object.hasOwn(states, id) ? sum : sum + count, 0);
  const title = (id: string) => items.find(x => x.workItemId === id)?.title || '历史任务';
  const dependencyItems = new Map<string, TeamWorkItem[]>();
  const duplicateKeys = new Map<TeamWorkItem, string>();
  for (const item of items) {
    const rows = dependencyItems.get(item.workItemId) ?? [];
    duplicateKeys.set(item, JSON.stringify([item.workItemId, rows.length]));
    rows.push(item);
    dependencyItems.set(item.workItemId, rows);
  }
  const isUniqueTarget = (target: TeamWorkItem) => {
    const matches = dependencyItems.get(target.workItemId);
    return !stale && matches?.length === 1 && matches[0] === target;
  };

  const verificationGapsByItem = new Map<TeamWorkItem, string[]>();
  if (canReviewEvidence) {
    for (const item of items) {
      if (item.kind !== "verification" || item.state !== "review" ||
          item.reports.find(report => report.reportId === item.currentReportId)?.outcome !== "passed") continue;
      verificationGapsByItem.set(item, isUniqueTarget(item)
        ? currentVerificationEvidenceGaps(item, dependencyItems)
        : ["复验任务标识无法唯一对应当前任务。"]);
    }
  }
  const filterEvidence = (scope: readonly TeamWorkItem[]) => evidenceFilter ? scope.filter(item => {
    const gaps = verificationGapsByItem.get(item);
    return gaps !== undefined && (evidenceFilter === "ready" ? gaps.length === 0 : gaps.length > 0);
  }) : scope;
  const visibleItems = filterEvidence(searched);
  const canLocateEvidence = evidenceFilter !== "" && visibleItems.length > 0;
  const recovery: { reason: string; label: string; reset: () => void }[] = [];
  if (!stale && query && !visibleItems.length && (!ownerId || owners.get(ownerId))) {
    if ((ownerId || followUpOnly || evidenceFilter) && filterEvidence(inOwner).length) {
      recovery.push({
        reason: "当前搜索隐藏了筛选范围内的任务。",
        label: "清除搜索",
        reset: () => updateSearch(""),
      });
    }
    if ((ownerId || followUpOnly) && filterEvidence(searchItems(ownerId ? withoutOwner : items)).length) {
      const scope = ownerId ? "负责人筛选" : "待验收或受阻筛选";
      recovery.push({
        reason: `当前${scope}隐藏了与搜索匹配的任务。`,
        label: `清除${scope}`,
        reset: ownerId ? () => setOwner({ runId, id: "" }) : () => setFollowUp(null),
      });
    }
    if (evidenceFilter && searched.length) {
      recovery.push({
        reason: "当前复验证据筛选隐藏了与搜索匹配的任务。",
        label: "清除复验证据筛选",
        reset: () => setEvidence(null),
      });
    }
  }
  const firstVisibleReview = visibleItems.find(item => item.state === 'review');
  const ownerHidesReview = ownerId && !inOwner.some(item => item.state === "review");
  const evidenceHidesReview = !firstVisibleReview && searched.some(item => item.state === "review");

  const locateDependency = (target: TeamWorkItem) => {
    if (!isUniqueTarget(target)) return;
    if (!visibleItems.includes(target)) {
      setJumpRequest({
        runId,
        teamId: context.run.teamId,
        workItemId: target.workItemId,
        targetIdentity: dependencyJumpIdentity(target),
      });
      return;
    }
    const heading = taskHeadings.current.get(target);
    if (heading) {
      heading.focus();
      setJumpRequest(null);
    }
  };

  const dependencyJumpAction = (target: TeamWorkItem) => {
    if (!inOwner.includes(target)) {
      if (ownerId) {
        return { label: "清除负责人筛选", run: () => setOwner({ runId, id: "" }) };
      }
      return { label: "清除待验收或受阻筛选", run: () => setFollowUp(null) };
    }
    if (!searched.includes(target)) {
      return { label: "清除搜索", run: () => updateSearch("") };
    }
    if (!visibleItems.includes(target)) {
      return { label: "清除复验证据筛选", run: () => setEvidence(null) };
    }
    return { label: "定位依赖任务", run: () => locateDependency(target) };
  };

  const jumpAction = currentJump ? dependencyJumpAction(currentJump) : null;
  const acceptanceReceipt = !stale ? teamAcceptanceReceiptData(context) : null;
  const verificationItems = acceptanceReceipt && items.every(item => item.kind === "delivery" || item.kind === "verification")
    ? items.filter(item => item.kind === "verification")
    : null;
  const verificationAccepted = verificationItems?.filter(item => item.state === "completed").length ?? 0;
  const grant = context.handoffGrants.find(g => g.fromTaskId === fromId && g.toTaskId === toId);
  const targets = items.filter(x => { const from = items.find(y => y.workItemId === fromId); return from && (x.sourceTaskId === fromId || from.sourceTaskId === x.workItemId); });
  const form = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)); };
  return <section className="team-card team-task-board" aria-label="任务板">
    <div className="team-row"><h2 ref={boardHeading} tabIndex={-1}>任务板与交接</h2><span className="team-meta">{accepted} / {items.length} 项已验收</span></div>
    <p className="team-meta">主智能体分配，负责人接手和报告；报错与交接通知主智能体。交接保存后，仅用户已授权且支持自动续接的原生成员会由事件激活；其他成员手动执行。每次工作最多 50 项，每项最多 5 轮。</p>
    <section className="team-readiness" aria-label="总工作验收进度">
      <h3>总工作验收进度</h3>
      {stale ? <p role="status">当前工作读取失败，无法确认最新验收进度。</p> : <>
        {context.acceptance ? <p role="status">总工作已验收：{context.acceptance.summary}</p>
          : !items.length ? <p>尚无任务，暂不能判断验收进度。</p>
          : accepted === items.length ? <p>所有任务均已验收，仍需人工核对总工作完成标准。</p> : null}
        {context.run.state === "closed" ? <p>工作已归档。</p>
          : context.run.state === "stopping" ? <p>工作正在停止。</p>
          : context.run.state === "active" && context.run.paused ? <p>工作已暂停。</p> : null}
        {policyOnly && <p>此处只查看任务验收记录。</p>}
        {acceptanceReceipt ? <TeamAcceptanceReceipt key={JSON.stringify([runId, acceptanceReceipt.text])} {...acceptanceReceipt} />
          : <p className="team-meta">任务标识、状态或验收记录未核对，暂不能复制验收摘要。</p>}
        {verificationItems && items.length > 0 && <p className="team-meta">
          {verificationItems.length === 0 ? "当前工作没有独立复验任务" :
            `交付任务已验收 ${accepted - verificationAccepted} / ${items.length - verificationItems.length}` +
            ` · 独立复验任务已验收 ${verificationAccepted} / ${verificationItems.length}`}
        </p>}
        {items.length > 0 && accepted !== items.length && <ul>{Object.entries(states).map(([id, label]) => {
          const count = stateCounts.get(id);
          return id !== "completed" && count ? <li key={id}>{label} {count} 项</li> : null;
        })}{otherCount > 0 && <li>状态未确认 {otherCount} 项</li>}</ul>}
        {canFilterFollowUp && <label>
          <input type="checkbox" checked={followUpOnly}
            onChange={event => setFollowUp(event.currentTarget.checked ? runId : null)} />
          只看待验收或受阻任务
        </label>}
        {reviewCount > 0 && !context.acceptance && <>
          <button type="button" className="text-btn" aria-describedby={!firstVisibleReview ? reviewHint : undefined} onClick={() => {
            const heading = firstVisibleReview && taskHeadings.current.get(firstVisibleReview);
            const fallback = ownerHidesReview ? ownerInput.current
              : evidenceHidesReview ? evidenceInput.current : searchInput.current;
            (heading || fallback)?.focus();
          }}>定位待验收任务</button>
          {!firstVisibleReview && <p id={reviewHint}>{ownerHidesReview
            ? "当前负责人范围没有待验收任务，请调整负责人筛选。"
            : evidenceHidesReview ? "当前复验证据筛选隐藏了待验收任务。"
            : "当前搜索隐藏了待验收任务。清除搜索后可定位。"}</p>}
        </>}
      </>}
    </section>
    {items.length > 0 && <div className="team-task-quick-find">
      <label>搜索小队任务 <input ref={searchInput} type="search" aria-label="搜索小队任务" placeholder="任务名、负责人或任务 ID"
        value={activeSearch} onChange={event => updateSearch(event.currentTarget.value)}
        onKeyDown={event => { if (event.key === "Escape" && activeSearch) {
          event.preventDefault(); event.stopPropagation(); updateSearch("");
        } }} /></label>
      <label>按负责人看待验收或受阻任务
        <select ref={ownerInput} aria-label="按负责人看待验收或受阻任务" value={ownerId} disabled={stale && !ownerId}
          onChange={event => setOwner({ runId, id: event.currentTarget.value })}>
          <option value="">所有任务</option>
          {ownerId && !owners.get(ownerId) && <option value={ownerId} disabled>所选负责人不可确认</option>}
          {[...owners].map(([id, member]) => member && <option key={id} value={id}>
            {member.name || "未命名成员"} · {id}{!stale && ` · ${ownerCounts.get(id) ?? 0} 项`}
          </option>)}
        </select>
      </label>
      {(verificationGapsByItem.size > 0 || evidenceFilter !== "") && <label>按当前复验证据筛选
        <select ref={setEvidenceInput} value={evidenceFilter} onChange={event => {
          const value = event.currentTarget.value;
          setEvidence(value === "ready" || value === "gaps" ? { runId, value } : null);
        }}>
          <option value="">全部任务</option>
          <option value="ready">证据引用齐备</option>
          <option value="gaps">证据待补齐或核对</option>
        </select>
      </label>}
      {canLocateEvidence && <button ref={setEvidenceLocator} type="button" className="text-btn"
        onClick={() => evidenceReturn.current?.focus()}>定位当前复验证据结果（{visibleItems.length} 项）</button>}
      {recovery.length ? <>
        <p role="status">{recovery.map(action => action.reason).join("")}</p>
        {recovery.map(({ label, reset }) => <button key={label} type="button" className="text-btn" onClick={() => {
          reset();
          searchInput.current?.focus();
        }}>{label}</button>)}
      </> : ownerId ? <p role="status">{stale ? "工作记录未刷新，暂不确认负责人范围。" : !owners.get(ownerId)
        ? "所选负责人不可确认，未展示对应记录。" : "显示 " + visibleItems.length + " / " + inOwner.length + " 项待验收或受阻任务。"}</p>
      : (query || followUpOnly || evidenceFilter) && <p role="status">{visibleItems.length ? "显示 " + visibleItems.length + " / " + inOwner.length + " 项任务。" : "没有匹配的小队任务。"}</p>}
    </div>}
    {currentJump && jumpAction && <section aria-label="依赖任务定位">
      <p>{currentJump.title} · {currentJump.workItemId}
        {!visibleItems.includes(currentJump) && "（当前筛选下不可见）"}
      </p>
      <button ref={jumpControl} type="button" className="text-btn" onClick={jumpAction.run}>
        {jumpAction.label}
      </button>
    </section>}
    <TeamDependencyOverview items={items} byId={dependencyItems} stale={stale} onLocate={locateDependency} />
    {canLocateEvidence && <button ref={setEvidenceReturn} type="button" className="text-btn"
      onClick={() => evidenceLocator.current?.focus()}>返回复验证据筛选区</button>}
    <div className="team-task-grid">{items.map(item => {
      const current = item.reports.find(r => r.reportId === item.currentReportId);
      const verificationGaps = verificationGapsByItem.get(item) ?? null;
      const evidenceSource = verificationGaps?.length === 0 && item.sourceTaskId
        ? dependencyItems.get(item.sourceTaskId)?.[0] : undefined;
      const target = item.kind === 'verification' ? items.find(x => x.workItemId === item.sourceTaskId) : items.find(x => x.sourceTaskId === item.workItemId);
      const canHandoff = target && (item.kind === 'delivery' ? item.state === 'review' && target.state === 'ready' : item.state === 'blocked');
      const native = context.members.find(a => a.agentId === item.ownerId)?.kind === 'native';
      return <article className="team-task" hidden={!visibleItems.includes(item)} key={duplicateKeys.get(item)} aria-label={'任务：' + item.title}>
        <div className="team-row"><h3 tabIndex={-1} ref={heading => {
          if (heading) taskHeadings.current.set(item, heading);
          else taskHeadings.current.delete(item);
        }}>{item.title}</h3><strong>{states[item.state] || item.state}</strong></div>
        <small>{name(item.ownerId)} · {item.kind === 'delivery' ? '交付' : '独立复验'} · 第 {item.round} 轮 · 修订 {item.revision}</small>
        <pre>{item.description}</pre><DependencyEvidence references={item.dependsOn} items={dependencyItems}/>
        <TeamDependencyPath root={item} items={dependencyItems} stale={stale}
          onLocate={locateDependency} />
        {Object.hasOwn(states, item.state) && item.state !== "completed" && <TeamDownstreamImpact
          key={JSON.stringify([context.run.teamId, runId])} root={item}
          items={dependencyItems} stale={stale} onLocate={locateDependency} />}
        {current?.artifact && <p tabIndex={-1} ref={paragraph => {
          if (paragraph) artifactParagraphs.current.set(item, paragraph);
          else artifactParagraphs.current.delete(item);
        }}>当前版本：<strong>{current.artifact.version}</strong><br/>产物引用：{current.artifact.reference}</p>}
        {current && <p>{outcomes[current.outcome]}{current.targetVersion ? ' · 版本 ' + current.targetVersion : ''}：{current.summary}</p>}
        {current?.evidenceReference && <p>证据引用：{current.evidenceReference} · {current.accessConfirmed ? '成员确认已取得产物' : '未确认取得产物'}</p>}
        {verificationGaps !== null && <>
          <p className="team-meta">{verificationGaps.length === 0
            ? "当前版本的证据引用齐备，可供人工验收核对。"
            : "候选结果，当前版本的原始证据待补齐或核对。"}</p>
          {verificationGaps.length > 0 && <ul className="team-meta" aria-label="当前复验证据缺项">
            {verificationGaps.map(gap => <li key={gap}>{gap}</li>)}
          </ul>}
          {evidenceSource && visibleItems.includes(evidenceSource) && <button type="button" className="text-btn"
            onClick={() => artifactParagraphs.current.get(evidenceSource)?.focus()}>定位原交付产物</button>}
        </>}
        {!policyOnly&&<div className="team-actions">
          <button className="btn small" disabled={disabled || !active || item.state !== 'review'} onClick={() => { const summary = prompt('核对当前版本、复验报告和原执行后，填写验收说明：'); if (summary?.trim()) void act('team.acceptTask', {runId,workItemId:item.workItemId,expectedRevision:item.revision,summary}); }}>验收此项</button>
          {item.state === 'blocked' && <button className="btn small" disabled={disabled || !active} onClick={() => void act('team.retryTask',{runId,workItemId:item.workItemId,expectedRevision:item.revision})}>安排重试本项</button>}
          {canHandoff && <button className="btn small" disabled={disabled || !active} onClick={() => void act('team.handoffTask', {runId,workItemId:item.workItemId,expectedRevision:item.revision,toTaskId:target.workItemId,targetRevision:target.revision})}>{item.kind === 'delivery' ? '交给复验' : '退回返修'}</button>}
        </div>}
        {!policyOnly && native && ['ready','running'].includes(item.state) && <details><summary>手动执行此任务</summary><form onSubmit={e => {const p=form(e);void act('team.execute',{...p,runId,agentId:item.ownerId,workItemId:item.workItemId,expectedRevision:item.revision});}}><label>任务执行要求<textarea aria-label={'执行要求：'+item.title} name="message" required rows={3} maxLength={16000} defaultValue={'请读取 team_context 和 team_tasks，完成分配给你的“'+item.title+'”，使用 team_report_task 提交实际结果和版本。'}/></label><button className="btn primary" disabled={disabled || !active}>启动此项原生执行</button></form></details>}
        <details><summary>完整报告历史（{item.reports.length}）</summary>{item.reports.map(r => <div key={r.reportId}><strong>第 {r.round} 轮 · {outcomes[r.outcome]} · {r.artifact?.version || r.targetVersion || '无产物版本'}</strong><pre>{r.summary}</pre>{r.artifact && <p>产物：{r.artifact.reference}</p>}{r.evidenceReference && <p>证据：{r.evidenceReference}</p>}</div>)}</details>
      </article>;
    })}</div>
    {!items.length && <p>{policyOnly?'成员接入工作 MCP 后，由主 Agent 分配交付与独立复验任务。':'先分配交付任务，再创建指定该交付的独立复验任务。'}</p>}
    <div className="team-columns">
      {!policyOnly&&<details><summary>分配新任务</summary><form onSubmit={e => {const element=e.currentTarget,p=form(e);void act('team.createTask',{...p,runId,kind,dependsOn:dependencies},()=>{element.reset();setDependencies([]);});}}>
        <label>任务名称<input aria-label="任务名称" name="title" maxLength={150} required/></label><label>任务要求<textarea aria-label="任务要求" name="description" rows={3} maxLength={8000} required/></label>
        <label>任务类型<select aria-label="任务类型" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}><option value="delivery">交付</option><option value="verification">独立复验</option></select></label>
        <label>任务负责人<select aria-label="任务负责人" name="ownerId" required defaultValue=""><option value="" disabled>请选择队员</option>{context.members.map(a=><option key={a.agentId} value={a.agentId}>{a.name}</option>)}</select></label>
        {kind==='verification' && <label>复验的交付<select aria-label="复验的交付" name="sourceTaskId" required defaultValue=""><option value="" disabled>请选择交付任务</option>{items.filter(x=>x.kind==='delivery').map(x=><option key={x.workItemId} value={x.workItemId}>{x.title}</option>)}</select></label>}
        <fieldset><legend>其他依赖（验收后解锁）</legend>{items.map(x=><label className="team-check" key={x.workItemId}><input type="checkbox" checked={dependencies.includes(x.workItemId)} onChange={()=>setDependencies(dependencies.includes(x.workItemId)?dependencies.filter(id=>id!==x.workItemId):[...dependencies,x.workItemId])}/>{x.title}</label>)}</fieldset>
        <button className="btn primary" disabled={disabled || !active}>分配任务</button>
      </form></details>}
      <details><summary>用户授权队员直接交接</summary><form onSubmit={e=>{const p=form(e);void act('team.configureHandoff',{runId,workItemId:fromId,toTaskId:toId,maxUses:Number(p.maxUses),enabled:true,expectedRevision:grant?.revision || 0});}}>
        <p className="team-meta">只授权这两个任务之间的复验或返修，不允许扩大任务范围，也不代替原生工具权限。</p>
        <label>交出任务<select aria-label="交出任务" value={fromId} required onChange={e=>{setFromId(e.target.value);setToId('');}}><option value="" disabled>请选择任务</option>{items.map(x=><option key={x.workItemId} value={x.workItemId}>{x.title}</option>)}</select></label>
        <label>交给任务<select aria-label="交给任务" value={toId} required onChange={e=>setToId(e.target.value)}><option value="" disabled>请选择关联任务</option>{targets.map(x=><option key={x.workItemId} value={x.workItemId}>{x.title}</option>)}</select></label>
        <label>累计交接次数上限<input aria-label="累计交接次数上限" name="maxUses" type="number" min={Math.max(1,grant?.used || 0)} max={20} defaultValue={3} required/></label>
        {grant && <p>已用 {grant.used} / {grant.maxUses} 次 · {grant.enabled ? '授权有效' : '已撤销'}</p>}
        <button className="btn primary" disabled={disabled || !active || !toId}>保存交接授权</button>
        {grant?.enabled && <button type="button" className="text-btn" disabled={disabled || !active} onClick={()=>void act('team.configureHandoff',{runId,workItemId:fromId,toTaskId:toId,maxUses:grant.maxUses,enabled:false,expectedRevision:grant.revision})}>撤销这项交接授权</button>}
      </form></details>
    </div>
    {context.handoffGrants.length>0 && <p className="team-meta">交接授权：{context.handoffGrants.map(g=>`${title(g.fromTaskId)} → ${title(g.toTaskId)}（${g.used}/${g.maxUses}，${g.enabled?'启用':'撤销'}）`).join('；')}</p>}
    {!policyOnly&&<button className="btn primary" disabled={disabled || !active || !items.length || items.some(x=>x.state!=='completed')} onClick={()=>{const summary=prompt('请核对完成标准，并填写总工作验收说明：');if(summary?.trim())void act('team.acceptRun',{runId,expectedRevision:context.run.revision,summary});}}>验收总工作</button>}
  </section>;
}
