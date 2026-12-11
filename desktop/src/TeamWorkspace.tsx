import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {Users,UserRound,FolderOpen,ArrowRight} from 'lucide-react';
import { call, time } from './api';
import {teamOperationFingerprint} from './team-operation-proof';
import AgentIcon from './AgentIcon';
import type { AgentNode, Task } from './types';
import type { TeamSnapshot, TeamContext, TeamDocument, TeamConnection, TeamRun, TeamMessage, TeamAttempt } from './team-types';
import './team.css';
import TeamTaskBoard from './TeamTaskBoard';
import TeamMaterials from './TeamMaterials';
import TeamContextPacket from './TeamContextPacket';
import TeamContextReceipts from './TeamContextReceipts';
import TeamAutomationSettings from './TeamAutomationSettings';
import TeamStopStatus, {cancellationLabel} from './TeamStopStatus';
import NativeTeamNodeSelect, { nativeTeamNodes } from './TeamNativeNodeSelect';
import TeamRunPicker from './TeamRunPicker';
import TeamRecentWork from './TeamRecentWork';
import TeamHandoffDraft, { handoffDraftScope } from './TeamHandoffDraft';

type Pending = { method: string; params: Record<string, unknown> };
function readIntent(raw:string):Pending{const value=JSON.parse(raw);if(!value||typeof value.method!=='string'||!value.method.startsWith('team.')||!value.params||typeof value.params!=='object'||Array.isArray(value.params)||typeof value.params.operationId!=='string'||!value.params.operationId.trim()||Object.hasOwn(value.params,'method'))throw Error('Invalid original team intent');return value;}
const initial: TeamSnapshot = { stage: 'I07C1', agents: [], teams: [], runs: [], automaticCoordination: false };
const status: Record<string, string> = { dispatching: '准备提交', queued: '等待执行', accepted: '已接收', running: '执行中', succeeded: '本轮已完成', failed: '本轮失败', cancelled: '本轮已取消', unknown: '原执行待核对', rejected: '未派发' };

export default function TeamWorkspace({ nodes, directory, settingsOnly = false, findOriginalTask, onOpenOriginalTask }: {
  nodes: AgentNode[]; directory: string; settingsOnly?: boolean;
  findOriginalTask?: (attempt: TeamAttempt) => Task | undefined;
  onOpenOriginalTask?: (task: Task) => void;
}) {
  const [snapshot, setSnapshot] = useState<TeamSnapshot | null>(null);
  const [context, setContext] = useState<TeamContext | null>(null);
  const [snapshotReadFailed, setSnapshotReadFailed] = useState(false);
  const [failedRunRead, setFailedRunRead] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [tab, setTab] = useState<'work' | 'agents' | 'teams'>('work');
  const [runId, setRunId] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [storageError,setStorageError]=useState(false);
  const [pending, setPending] = useState<Pending | null>(null), [config, setConfig] = useState<TeamConnection | null>(null);
  const [kind, setKind] = useState<'native' | 'mcp'>('native'), [memberIds, setMemberIds] = useState<string[]>([]);
  const [storedTeamDraft, setTeamDraft] = useState(() => ({ directory, name: '', charter: '' }));
  const teamDraft = storedTeamDraft.directory === directory ? storedTeamDraft : { directory, name: '', charter: '' };
  if (teamDraft !== storedTeamDraft) setTeamDraft(teamDraft);
  const [doc, setDoc] = useState<TeamDocument | null>(null), [editingDoc, setEditingDoc] = useState(false);
  const [docTitle, setDocTitle] = useState(''), [docContent, setDocContent] = useState(''), [editorIds, setEditorIds] = useState<string[]>([]);
  const [message, setMessage] = useState(''), [notifyIds, setNotifyIds] = useState<string[]>([]), [replyTo, setReplyTo] = useState('');
  const [allMessages, setAllMessages] = useState<TeamContext['messages'] | null>(null);
  const [historyRead, setHistoryRead] =
    useState<'idle' | 'loading' | 'failed'>('idle');
  const historyOwner = useRef<{ inFlight: boolean } | null>(null);
  const [draftOwner, setDraftOwner] = useState<typeof historyOwner.current>(null);
  const selected = useRef(runId), alive = useRef(true), refreshing = useRef(false), lock = useRef(false);
  const attemptHeadings = useRef(new Map<string, HTMLHeadingElement>());
  const setupHeading = useRef<HTMLHeadingElement>(null);
  const focusSetupHeading = useRef(false);
  const key = 'agentbridge.team.pending.' + directory;
  const snapshotReady = snapshot !== null;
  const data = snapshot ?? initial;
  const workReadFailed = tab === 'work' && failedRunRead === runId;
  const agents = data.agents.filter(a => !a.disabled);
  const manualNodes = nativeTeamNodes(nodes);
  const manualMembers = context?.members.filter(a => a.kind === 'native' && manualNodes.some(n => n.nodeId === a.nodeId)) || [];
  const name = (id: string) => id === 'user' ? '你' : id === 'system' ? 'Bridge' : data.agents.find(a => a.agentId === id)?.name || '已撤权成员';
  selected.current = runId;
  async function refresh() {
    if (refreshing.current) return;
    refreshing.current = true;
    setReading(true);
    try {
      try {
        const nextSnapshot = await call<TeamSnapshot>('team.snapshot');
        if (!alive.current) return;
        setSnapshot(nextSnapshot);
        setSnapshotReadFailed(false);
      } catch {
        if (alive.current) setSnapshotReadFailed(true);
        return;
      }

      const id = selected.current;
      const owner = historyOwner.current;
      if (!id) return;
      try {
        const view = await call<TeamContext>('team.refresh', { runId: id });
        if (alive.current && selected.current === id && historyOwner.current === owner) {
          setContext(view);
          setFailedRunRead(null);
          if (view.run.runId === id) setDraftOwner(owner);
        }
      } catch {
        if (alive.current && selected.current === id && historyOwner.current === owner) setFailedRunRead(id);
      }
    } finally {
      refreshing.current = false;
      if (alive.current) setReading(false);
    }
  }
  useEffect(() => {
    alive.current = true;
    try {const stored=localStorage.getItem(key);setPending(stored?readIntent(stored):null);setStorageError(false);}catch{setStorageError(true);setNotice('原操作记录无法安全读取，原字节已保留；不能换ID执行新的配置。');}
    void refresh(); const timer = setInterval(() => void refresh(), 2500);
    return () => { alive.current = false; clearInterval(timer); };
  }, [key]);
  useLayoutEffect(() => {
    historyOwner.current = { inFlight: false };
    setDraftOwner(null);
    setAllMessages(null);
    setHistoryRead('idle');

    return () => {
      historyOwner.current = null;
    };
  }, [directory, runId]);
  useEffect(() => { setContext(null); setFailedRunRead(null); setEditingDoc(false); setReplyTo(''); setMessage(''); setNotifyIds([]); void refresh(); }, [runId]);
  useEffect(() => {
    if (focusSetupHeading.current) {
      focusSetupHeading.current = false;
      setupHeading.current?.focus();
    }
  }, [tab]);
  function openSetup(nextTab: 'agents' | 'teams') {
    focusSetupHeading.current = true;
    setTab(nextTab);
  }
  async function readOlderMessages() {
    const owner = historyOwner.current;
    if (
      !owner || owner.inFlight || !runId ||
      context?.run.runId !== runId || allMessages !== null
    ) return;

    owner.inFlight = true;
    setHistoryRead('loading');
    const items: TeamContext['messages'] = [];
    let after = 0;

    try {
      for (;;) {
        const page = await call<{
          items: TeamContext['messages'];
          cursor: number;
          hasMore: boolean;
        }>('team.messages', { runId, after });

        if (historyOwner.current !== owner) return;
        if (page.items.some(item => item.runId !== runId)) {
          throw new Error('History page belongs to a different run');
        }
        if (page.hasMore && (!Number.isSafeInteger(page.cursor) || page.cursor <= after)) {
          throw new Error('History cursor did not advance');
        }

        items.push(...page.items);
        if (!page.hasMore) break;
        after = page.cursor;
      }

      setAllMessages(items);
      setHistoryRead('idle');
    } catch {
      if (historyOwner.current === owner) setHistoryRead('failed');
    } finally {
      owner.inFlight = false;
    }
  }

  function applyResult(result: unknown) {
    const r = result as Partial<TeamConnection & TeamRun>;
    if (r?.configuration) setConfig(r as TeamConnection);
    if (r?.runId && r?.goal) setRunId(r.runId);
  }
  async function act(method: string, params: Record<string, unknown>, done?: () => void) {
    if (lock.current || pending || storageError) return;
    if(settingsOnly&&!['team.registerAgent','team.disableAgent','team.createTeam','team.createRun','team.connect','team.revokeMember','team.pause','team.stopRun','team.closeRun','team.configureAutomation','team.configureHandoff'].includes(method)){
      if(method!=='team.writeDocument'||!doc||params.documentId!==doc.documentId||params.expectedRevision!==doc.revision||params.title!==doc.title||params.content!==doc.content){setNotice('此处仅配置与审计，日常操作请在原生 Agent 会话通过工作 MCP 完成。');return;}
    }
    lock.current = true; setBusy(true); setNotice('');
    const operation = { method, params: { ...params, operationId: crypto.randomUUID() } };
    try {
      try{const existing=localStorage.getItem(key);if(existing){setPending(readIntent(existing));setNotice('已有原操作待核对，请先查询原操作。');return;}localStorage.setItem(key,JSON.stringify(operation));}catch{setStorageError(true);setNotice('操作未发送：本机原意图无法安全保存或读取，原记录保留。');return;}setPending(operation);
      const result = await call(method, operation.params);
      if(!await clearIntent(operation))return;setPending(null); applyResult(result); done?.(); await refresh();
    } catch (e) {
      const error = e as Error & { code?: string };
      if (/^TEAM_(INPUT|DUPLICATE|AGENT|NODE|RUN|FORBIDDEN|REVISION|DOCUMENT|BUSY|CLOSED|MANUAL|METHOD|WORK_ITEM|TASK_STATE|ARTIFACT|CAPABILITY)$/.test(error.code || '')) {if(await clearIntent(operation))setPending(null);}
      setNotice(error.message);
    } finally { lock.current = false; setBusy(false); }
  }
  async function clearIntent(original:Pending){
    try{const raw=localStorage.getItem(key);if(raw){const current=readIntent(raw);if(current.method!==original.method||current.params.operationId!==original.params.operationId||await teamOperationFingerprint(current.method,current.params)!==await teamOperationFingerprint(original.method,original.params)){setStorageError(true);setNotice('本机原意图已变化，所有记录保留，请重新打开核对。');return false;}if(localStorage.getItem(key)!==raw){setStorageError(true);setNotice('核对期间本机原意图已变化，记录保留，请重新打开核对。');return false;}localStorage.removeItem(key);}return true;}
    catch{setStorageError(true);setNotice('原意图无法安全清理，记录保留，未重新发送。');return false;}
  }
  async function queryOriginal() {
    if (!pending || lock.current || storageError) return;lock.current=true;setBusy(true);
    try {
      const result=await call<{operationId?:string;fingerprint?:string;state:string;data?:unknown}>('team.operation',{operationId:pending.params.operationId});
      if(result.state==='confirmed'&&result.operationId===pending.params.operationId&&result.fingerprint===await teamOperationFingerprint(pending.method,pending.params)){
        if(!await clearIntent(pending))return;setPending(null);applyResult(result.data);setNotice('原操作已按原ID与完整指纹核对，未重复提交；不代表任务已完成。');await refresh();
      }else setNotice('尚无匹配原ID与完整指纹的收据；原意图保留。旧后台需升级后再查询，不能换ID重发。');
    }catch(e){setNotice((e as Error).message);}finally{lock.current=false;setBusy(false);}
  }
  function toggle(list: string[], id: string) { return list.includes(id) ? list.filter(x => x !== id) : [...list, id]; }
  function form(event: FormEvent<HTMLFormElement>) { event.preventDefault(); return Object.fromEntries(new FormData(event.currentTarget)); }
  function editDocument(value: TeamDocument | null) { setDoc(value); setDocTitle(value?.title || ''); setDocContent(value?.content || ''); setEditorIds(value?.editorIds || []); setEditingDoc(true); }
  const disabled = busy || !!pending || storageError;
  const active = context?.run.state === 'active';
  const registryEmpty = <section className="team-card team-onboarding">
    <div>
      <h2>暂无可用的小队智能体</h2>
      <p>小队名册记录智能体的职责、输入、交付和边界，供组队时选用。</p>
      <p>{manualNodes.length
        ? '可选择已接入的原生节点，或登记支持 MCP 的外部智能体。'
        : '当前没有可选的原生节点，可以登记支持 MCP 的外部智能体。'}</p>
    </div>
    <button type="button" className="btn" onClick={() => openSetup('agents')}>登记智能体<ArrowRight size={14} aria-hidden="true"/></button>
  </section>;
  const historyContext = context?.run.runId === runId ? context : null;
  const tail = historyContext?.messages;
  const lastHistorySequence = useMemo(() => allMessages?.reduce((last, row) => Math.max(last, row.seq), 0) ?? 0, [allMessages]);
  const incompleteMessageRange = historyContext?.hasOlderMessages && (allMessages === null ||
    !historyContext.messages.some(row => row.runId === runId && row.seq <= lastHistorySequence + 1));
  const visibleMessages = useMemo(() => {
    if (!tail) return [];
    if (allMessages === null) return tail;
    const byId = new Map([...allMessages, ...tail].map(item => [item.messageId, item] as const));
    return [...byId.values()].sort((a, b) => a.seq - b.seq);
  }, [allMessages, tail]);
  const attemptMessages = useMemo(() => {
    const byAttempt = new Map<string, TeamMessage[]>();
    if (!runId) return byAttempt;
    for (const row of visibleMessages) {
      if (row.runId !== runId || !row.attemptId) continue;
      const bucket = byAttempt.get(row.attemptId);
      if (bucket) bucket.push(row);
      else byAttempt.set(row.attemptId, [row]);
    }
    return byAttempt;
  }, [visibleMessages, runId]);

  return <section className="team-workspace">
    <div className="page-heading"><div><h1>{settingsOnly?'小队设置':'小队协作'}</h1></div></div>
    <nav className="team-tabs" aria-label="小队导航">{([['work', settingsOnly?'工作范围与审计':'工作空间'], ['agents', '智能体'], ['teams', '小队设置']] as const).map(([value, label]) => <button key={value} aria-label={label} aria-current={tab===value?'page':undefined} className={'btn ' + (tab === value ? 'primary' : '')} onClick={() => setTab(value)}>{value==='work'?<FolderOpen size={15}/>:value==='agents'?<UserRound size={15}/>:<Users size={15}/>} {label}{snapshotReady && <span>{value==='work'?data.runs.length:value==='agents'?agents.length:data.teams.length}</span>}</button>)}</nav>
    {notice && <div className="notice-banner" role="status">{notice}<button className="text-btn" onClick={() => setNotice('')}>关闭提示</button></div>}
    {storageError&&<div className="notice-banner" role="alert">本机原意图不可安全读取，配置写入暂停；原记录已保留。</div>}
    {pending && <div className="notice-banner" role="status">原小队操作尚待确认，其他写入暂停。<button className="btn small" disabled={busy} onClick={() => void queryOriginal()}>查询原小队操作</button></div>}
    {!snapshotReady && !snapshotReadFailed && <p role="status">正在读取小队设置…</p>}
    {(snapshotReadFailed || workReadFailed) && <div className="notice-banner">
      <div role="status">
        {snapshotReadFailed && <div>{snapshotReady ? '暂无法刷新小队设置。当前显示上次读取的内容。' : '暂无法读取小队设置。'}</div>}
        {workReadFailed && <div>{context ? '暂无法刷新当前工作。当前显示上次读取的内容。' : '暂无法读取当前工作。'}</div>}
      </div>
      <button type="button" className="btn small" disabled={reading} onClick={() => void refresh()}>重试读取</button>
    </div>}
    {snapshotReady && tab === 'agents' && <div className="team-columns team-setup">
      <form className="team-card" onSubmit={e => {
        const element = e.currentTarget;
        const p = form(e);
        void act('team.registerAgent', { ...p, kind }, () => {
          element.reset();
          if (agents.length === 0) setNotice('智能体已登记，可以在「小队设置」创建小队。');
        });
      }}>
        <h2 ref={setupHeading} tabIndex={-1}>登记智能体</h2>
        <p className="team-meta team-setup-help">名称和职责必填。输入、交付及职责边界可按需填写。</p>
        <label>接入方式<select aria-label="接入方式" value={kind} onChange={e => setKind(e.target.value as typeof kind)}><option value="native">已接入的原生节点</option><option value="mcp">外部智能体（支持 MCP）</option></select></label>
        {kind === 'native' && !manualNodes.length && <p className="team-meta team-setup-help">当前没有可选的原生节点。已有外部智能体时，请选择「外部智能体（支持 MCP）」。</p>}
        {kind === 'native' ? <NativeTeamNodeSelect nodes={nodes}/> : <label>外部实例标识<input aria-label="外部实例标识" name="externalKey" maxLength={150} required placeholder="该智能体已有的唯一名称或实例标识"/><small>功能与运行环境由你在外部配置；每个独立入口分别登记。</small></label>}
        <label>智能体名称<input aria-label="智能体名称" name="name" maxLength={100} required/></label><label>职责与适用任务<textarea aria-label="职责与适用任务" name="purpose" maxLength={2000} required rows={3}/></label>
        <label>需要的输入<textarea aria-label="需要的输入" name="inputs" maxLength={2000} rows={2}/></label><label>交付什么<textarea aria-label="交付什么" name="outputs" maxLength={2000} rows={2}/></label><label>不负责什么<textarea aria-label="不负责什么" name="limitations" maxLength={2000} rows={2}/></label>
        <button className="btn primary" disabled={disabled}>保存智能体</button>
      </form>
      {agents.length > 0 && <div className="team-stack">{agents.map(a => <article className="team-card" key={a.agentId}><h2><AgentIcon adapter={nodes.find(n => n.nodeId === a.nodeId)?.adapter} size={22}/> {a.name}</h2><span className="team-meta">{a.kind === 'native' ? '原生节点' : '外部 MCP'}</span><p>{a.purpose}</p><dl><dt>输入</dt><dd>{a.inputs || '未说明'}</dd><dt>交付</dt><dd>{a.outputs || '未说明'}</dd><dt>边界</dt><dd>{a.limitations || '未说明'}</dd></dl><button className="btn small" disabled={disabled} onClick={() => { if (confirm('停用此智能体将撤销其当前工作访问，不取消已有执行。')) void act('team.disableAgent', { agentId: a.agentId }); }}>停用接入</button></article>)}</div>}
    </div>}
    {snapshotReady && tab === 'teams' && <div className="team-columns team-setup">
      {agents.length > 0 ? <form className="team-card" onSubmit={e => { const p = form(e); void act('team.createTeam', { ...p, memberIds }, () => { setMemberIds([]); setTeamDraft(previous => previous === teamDraft ? { directory, name: '', charter: '' } : previous); setNotice(settingsOnly?'小队已建立，可以在「工作范围与审计」建立工作范围。':'小队已建立，可以发起工作。'); }); }}>
        <h2 ref={setupHeading} tabIndex={-1}>创建小队</h2>
        <p className="team-meta team-setup-help">勾选队员，再从已勾选的队员中选择主智能体。</p>
        <label>小队名称<input aria-label="小队名称" name="name" maxLength={100} required value={teamDraft.name} onChange={e => setTeamDraft({ ...teamDraft, name: e.target.value })}/></label>
        <fieldset><legend>队员</legend>{agents.map(a => <label className="team-check" key={a.agentId}><input type="checkbox" checked={memberIds.includes(a.agentId)} onChange={() => setMemberIds(toggle(memberIds, a.agentId))}/>{a.name} — {a.purpose}</label>)}</fieldset>
        <label>主智能体<select aria-label="主智能体" name="leaderId" required defaultValue=""><option value="" disabled>从队员中选择</option>{agents.filter(a => memberIds.includes(a.agentId)).map(a => <option key={a.agentId} value={a.agentId}>{a.name}</option>)}</select></label>
        <label>小队公共约定<textarea aria-label="小队公共约定" name="charter" maxLength={8000} rows={6} value={teamDraft.charter} onChange={e => setTeamDraft({ ...teamDraft, charter: e.target.value })} placeholder="职责边界、协作约定及需要人工决定的事项"/></label>
        <p className="team-meta">成员可在本次工作群内交流；只能编辑本人或你明确授权的文档，不能增删队员或更改权限。</p><button className="btn primary" disabled={disabled || memberIds.length === 0}>保存小队</button>
      </form> : registryEmpty}
      {data.teams.length > 0 && <div className="team-stack">{data.teams.map(t => <article className="team-card" key={t.teamId}><h2>{t.name}</h2><p>主智能体：{name(t.leaderId)}</p><p>队员：{t.memberIds.map(name).join('、')}</p><pre>{t.charter || '未填写公共约定'}</pre></article>)}</div>}
    </div>}
    {snapshotReady && tab === 'work' && <>
      {directory && <TeamRecentWork key={directory} directory={directory} runs={data.runs}
        selected={runId} verifiedRun={context?.run.runId === runId && draftOwner && draftOwner === historyOwner.current ? runId : null}
        current={snapshotReady && !snapshotReadFailed && !workReadFailed} onOpen={setRunId} />}
      {(data.runs.length > 0 || runId !== "") && <TeamRunPicker runs={data.runs} runId={runId}
        onSelectRun={setRunId} onRefresh={() => void refresh()} refreshingDisabled={busy}
        exactSourceCurrent={snapshotReady && !snapshotReadFailed && !reading} />}
      {!runId && !data.teams.length && (agents.length === 0 ? registryEmpty : <section className="team-card team-onboarding">
        <div>
          <h2>尚未创建小队</h2>
          <p>从名册中选定队员和主智能体，即可为这个小队建立工作范围。</p>
        </div>
        <button type="button" className="btn" onClick={() => openSetup('teams')}>创建小队<ArrowRight size={14} aria-hidden="true"/></button>
      </section>)}
      {!runId && data.teams.length > 0 && <form className="team-card team-new-run" onSubmit={e => { const p = form(e); void act('team.createRun', p); }}>
        <h2>{settingsOnly ? '建立工作范围' : '发起小队工作'}</h2>
        {data.runs.length === 0 && <p className="team-meta team-setup-help">
          {settingsOnly
            ? '选择本次工作的小队，填写目标和完成标准。建立后可按成员生成本次工作的 MCP 配置，并查看审计记录。'
            : '选择本次工作的小队，填写目标和完成标准。'}
        </p>}
        <label>选择小队<select aria-label="选择小队" name="teamId" required defaultValue=""><option value="" disabled>请选择小队</option>{data.teams.map(t => <option key={t.teamId} value={t.teamId}>{t.name}</option>)}</select></label>
        <label>工作名称<input aria-label="工作名称" name="name" maxLength={150} required/></label>
        <label>工作目标<textarea aria-label="工作目标" name="goal" rows={4} maxLength={8000} required/></label>
        <label>完成标准<textarea aria-label="完成标准" name="acceptance" rows={3} maxLength={8000} required/></label>
        <button type="submit" className="btn primary" disabled={disabled}>{settingsOnly ? '建立工作范围' : '建立工作空间'}</button>
      </form>}
      {runId && !context && !workReadFailed && <p role="status">正在读取工作空间…</p>}
      {context && <>
        <article className="team-card"><div className="team-row"><h2>{context.run.name}</h2><span>{active ? context.run.paused ? '暂停新执行' : '工作进行中' : context.run.state === 'stopping' ? '正在停止并核对原执行' : context.run.state === 'completed' ? '总工作已验收' : '已归档'}</span><div className="team-actions"><button className="btn small" disabled={disabled || !active} onClick={() => void act('team.pause', { runId, paused: !context.run.paused })}>{context.run.paused ? '允许后续执行' : '暂停新执行'}</button><button className="btn small" disabled={disabled || !active || !context.stopSupported} onClick={() => { if (confirm('停止本项工作将阻止新调度、撤销成员访问，并取消Bridge关联的原生执行。外部MCP成员自身的运行需在原入口停止。已有记录保留，是否继续？')) void act('team.stopRun', { runId, expectedRevision: context.run.revision }); }}>停止本项工作</button><button className="btn small" disabled={disabled || !active} onClick={() => { if (confirm('归档将结束成员访问，已有消息与文档保留。请先核对所有原执行。')) void act('team.closeRun', { runId }); }}>结束并归档</button></div></div><p>{context.run.goal}</p><h3>完成标准</h3><pre>{context.run.acceptance}</pre><details><summary>小队公共约定</summary><pre>{context.run.charter || '未填写'}</pre></details></article>
        <div className="team-members">{context.members.map(a => <article className="team-card" key={a.agentId}><h3>{a.name} · {a.role === 'leader' ? '主智能体' : '队员'}</h3><p>{a.purpose}</p><small>{a.limitations || '未说明职责边界'}</small><div className="team-actions"><button className="btn small" disabled={disabled || !active} onClick={() => void act('team.connect', { runId, agentId: a.agentId })}>生成接入配置</button><button className="text-btn" disabled={disabled || !active} onClick={() => { if (confirm('撤销该成员后，原接入配置立即失效；已有执行不会自动取消。')) void act('team.revokeMember', { runId, agentId: a.agentId, expectedRevision: context.run.revision }); }}>撤销本次访问</button></div></article>)}</div>
        {directory && runId && context.run.runId === runId && draftOwner && draftOwner === historyOwner.current
          && data.runs.filter(run => run.runId === runId).length === 1 && <TeamHandoffDraft
            key={handoffDraftScope(directory, runId)} scope={handoffDraftScope(directory, runId)}
            verified={!snapshotReadFailed && !workReadFailed} />}
        {historyContext && <TeamStopStatus context={historyContext} name={name} stale={snapshotReadFailed || workReadFailed}
          onFocusAttempt={attemptId => attemptHeadings.current.get(attemptId)?.focus()} />}
        <TeamMaterials key={JSON.stringify([directory, runId, 'materials'])} runId={runId}
          workContext={!snapshotReadFailed && !workReadFailed && context.run.runId === runId ? context : undefined}/>
        <TeamContextReceipts key={JSON.stringify([directory,runId,'context-receipts'])} runId={runId}/>
        <TeamContextPacket key={directory+':'+runId+':context-packet'} runId={runId} context={context}/>
        <TeamAutomationSettings key={runId+':auto'} context={context} act={act} disabled={disabled} policyOnly={settingsOnly} stale={snapshotReadFailed || workReadFailed}/>
        <TeamTaskBoard key={runId} context={context} act={act} disabled={disabled} policyOnly={settingsOnly} stale={workReadFailed || context.run.runId !== runId}/>
        <div className="team-columns">
          <section className="team-card"><h2>公共群消息</h2><div className="team-message-list">
            {historyContext && historyRead === 'failed' && (
              <p role="status">暂无法读取更早消息。当前显示最近消息。</p>
            )}
            {historyContext && allMessages === null &&
              (historyContext.hasOlderMessages || historyRead !== 'idle') && (
                <button
                  type="button"
                  className="btn small"
                  disabled={historyRead === 'loading'}
                  onClick={() => void readOlderMessages()}
                >
                  {historyRead === 'loading' ? '正在读取更早消息…'
                    : historyRead === 'failed' ? '重试读取更早消息'
                    : '读取更早消息'}
                </button>
              )}
            {visibleMessages.map(m => <article className="team-message" key={m.messageId}><div className="team-row"><strong>{name(m.senderId)}</strong><time>{time(m.createdAt)}</time>{m.replyTo && <small>回复群内消息</small>}</div><pre>{m.content}</pre>{context.deliveries.filter(d => d.messageId === m.messageId).map(d => <small key={d.agentId}>{name(d.agentId)}：{d.state === 'pending' ? '待接收' : d.state === 'delivered' ? '接入端已接收' : '已读'}　</small>)}{!settingsOnly&&<button className="text-btn" disabled={!active} onClick={() => { setReplyTo(m.messageId); setNotifyIds(context.members.some(a => a.agentId === m.senderId) ? [m.senderId] : []); }}>回复</button>}</article>)}</div>
            {!settingsOnly&&<form onSubmit={e => { e.preventDefault(); void act('team.postMessage', { runId, content: message, notifyIds, ...(replyTo ? { replyTo } : {}) }, () => { setMessage(''); setReplyTo(''); setAllMessages(null); }); }}>{replyTo && <p>正在回复选中消息 <button type="button" className="text-btn" onClick={() => setReplyTo('')}>取消回复</button></p>}<label>发到工作群<textarea aria-label="工作群消息" value={message} onChange={e => setMessage(e.target.value)} rows={3} maxLength={16000} required/></label><fieldset><legend>通知队员</legend>{context.members.map(a => <label className="team-check" key={a.agentId}><input type="checkbox" checked={notifyIds.includes(a.agentId)} onChange={() => setNotifyIds(toggle(notifyIds, a.agentId))}/>{a.name}</label>)}</fieldset><button className="btn primary" disabled={disabled || !active}>发送群消息</button></form>}
          </section>
          <section className="team-card"><div className="team-row"><h2>共享工作文档</h2>{!settingsOnly&&<button className="btn small" disabled={disabled || !active} onClick={() => editDocument(null)}>新建共享文档</button>}</div>{context.documents.map(d => <article className="team-document" key={d.documentId}><h3>{d.title} <small>第 {d.revision} 版</small></h3><pre>{d.content}</pre><small>维护者：{name(d.ownerId)} · 授权编辑：{d.editorIds.map(name).join('、') || '仅维护者及你'}</small><div className="team-actions"><button className="text-btn" disabled={disabled || !active} onClick={() => editDocument(d)}>{settingsOnly?'配置编辑权限':'编辑文档'}</button><details><summary>修订历史</summary>{d.history.map(v => <div key={v.revision}><strong>第 {v.revision} 版 · {name(v.authorId)}</strong><pre>{v.content}</pre></div>)}</details></div></article>)}{!context.documents.length && <p>保存方案、接口共识或执行报告，成员可读取获准的公共材料。</p>}</section>
        </div>
        <section className="team-card"><h2>{settingsOnly?'原执行与结果审计':'手动执行与原结果'}</h2><p className="team-meta">{settingsOnly?'此处只读取原执行；请生成成员工作 MCP 配置，在原生 Agent 会话内接手、报告与验收。':'已接入原生节点可以在这里执行一轮，成员会收到本次工作的小队工具。外部 MCP 智能体请配置接入后，从其自身入口开始工作。任务板中的“手动执行此任务”会绑定具体任务；这里的独立一轮可用于主智能体协调，不直接改变任务状态。'}</p>{!settingsOnly&&<form className="team-execute" onSubmit={e => { const p = form(e); void act('team.execute', { ...p, runId }); }}><label>执行成员<select aria-label="执行成员" name="agentId" required defaultValue=""><option value="" disabled>选择原生成员</option>{manualMembers.map(a => <option key={a.agentId} value={a.agentId}>{a.name}</option>)}</select></label><label>本轮需求<textarea aria-label="本轮需求" name="message" required rows={3} maxLength={16000}/></label><button className="btn primary" disabled={disabled || !active || context.run.paused || manualMembers.length === 0}>执行这一轮</button></form>}{context.attempts.map(a => <article className="team-attempt" key={a.attemptId}><h3 tabIndex={a.stop && a.runId === runId ? -1 : undefined} ref={a.stop && a.runId === runId ? heading => {
  if (heading) attemptHeadings.current.set(a.attemptId, heading);
  else attemptHeadings.current.delete(a.attemptId);
} : undefined}>{name(a.agentId)} · {status[a.state] || '待核对'}</h3>{a.continuationError && <p className="notice-banner team-binding-warning" role="status">会话身份异常，当前记录不能作为可信验收依据。</p>}<pre>{a.message}</pre>{a.waiting && <p role="status">{a.state === 'unknown' ? '上次观察到' : '需要用户处理'}原生{a.waiting.kind === 'permission' ? '权限' : '输入'}等待（{a.waiting.requestCount} 项）。请到对应节点的原任务处理，当前未批准或重新执行。</p>}{a.stop && <p role="status">{cancellationLabel[a.stop.state] || '停止操作待核对'}</p>}
{a.runId === runId && context.run.runId === runId && onOpenOriginalTask && findOriginalTask?.(a) && (
  <button type="button" className="btn small" onClick={() => {
    const task = findOriginalTask(a);
    if (task) onOpenOriginalTask(task);
  }}>查看原任务</button>
)}
{a.runId === runId && historyContext && draftOwner && draftOwner === historyOwner.current && (
  <>
    {incompleteMessageRange && (
      <p className="team-meta">当前读取范围可能有缺口，无法确认本轮是否还有关联消息。</p>
    )}
    {attemptMessages.get(a.attemptId)?.length ? (
      <details key={JSON.stringify([directory, runId, a.attemptId])} className="team-attempt-messages">
        <summary>本轮已读取的关联群消息 · {attemptMessages.get(a.attemptId)?.length} 条</summary>
        <ol>
          {attemptMessages.get(a.attemptId)?.map(message => (
            <li key={message.messageId}>
              <div className="team-row"><strong>{name(message.senderId)}</strong><time>{time(message.createdAt)}</time></div>
              <pre>{message.content}</pre>
            </li>
          ))}
        </ol>
      </details>
    ) : (
      <p className="team-meta">本轮已读取的关联群消息 · 0 条</p>
    )}
  </>
)}{a.result && <pre>{a.result}</pre>}{a.error && <p role="status">{a.error.message}</p>}</article>)}</section>
      </>}
    </>}
    {editingDoc && context && <div className="modal-overlay"><section className="modal team-modal" role="dialog" aria-modal="true" aria-label={settingsOnly?'配置文档编辑权限':'编辑共享文档'}><div className="modal-head"><h2>{settingsOnly?'配置文档编辑权限':doc ? '编辑共享文档' : '新建共享文档'}</h2><button className="btn small" disabled={busy} onClick={() => setEditingDoc(false)}>关闭文档编辑</button></div><form className="team-card" onSubmit={e => { e.preventDefault(); void act('team.writeDocument', { runId, documentId: doc?.documentId, expectedRevision: doc?.revision || 0, title: settingsOnly?doc?.title:docTitle, content: settingsOnly?doc?.content:docContent, editorIds }, () => setEditingDoc(false)); }}><label>文档标题<input aria-label="文档标题" readOnly={settingsOnly} value={docTitle} onChange={e => setDocTitle(e.target.value)} required maxLength={150}/></label><label>文档内容<textarea aria-label="文档内容" readOnly={settingsOnly} value={docContent} onChange={e => setDocContent(e.target.value)} rows={12} maxLength={32000}/></label><fieldset><legend>允许编辑此文档的队员</legend>{context.members.map(a => <label key={a.agentId} className="team-check"><input type="checkbox" checked={editorIds.includes(a.agentId)} onChange={() => setEditorIds(toggle(editorIds, a.agentId))}/>{a.name}</label>)}</fieldset><button className="btn primary" disabled={disabled}>{settingsOnly?'保存文档编辑权限':'保存共享文档'}</button></form></section></div>}
    {config && <div className="modal-overlay"><section className="modal team-modal" role="dialog" aria-modal="true" aria-label="智能体接入配置"><div className="modal-head"><h2>智能体接入配置</h2><button className="btn small" onClick={() => setConfig(null)}>关闭接入配置</button></div><div className="team-card"><p>在这台电脑上，把此配置添加到该智能体现有的 MCP 设置。接入仅对本成员和本次工作有效，撤销访问后失效。</p><label>本机 MCP 配置<textarea aria-label="本机 MCP 配置" rows={9} readOnly value={JSON.stringify({ mcpServers: { agentbridge: config.configuration } }, null, 2)}/></label><button className="btn" onClick={() => void navigator.clipboard.writeText(JSON.stringify({ mcpServers: { agentbridge: config.configuration } }, null, 2)).then(() => setNotice('接入配置已复制。')).catch(() => setNotice('复制失败，请从配置框中手动复制。'))}>复制接入配置</button><label>协作指引<textarea aria-label="协作指引" readOnly rows={6} value={config.instructions}/></label><p className="team-meta">配置引用本机受保护连接文件，不包含模型账号或供应商配置。</p></div></section></div>}
  </section>;
}
