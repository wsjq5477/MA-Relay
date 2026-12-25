import {useCallback,useEffect,useRef,useState} from 'react';
import {call} from './api';
import {availableCallerTargets,callerExportHandoff,callerHandoff,callerIdentityEnabled,callerHostPresets,registeredCallerSelection,callerNativeSnippets,callerOperationNames,callerOperations,callerPolicy,callerReceiptMatches,callerReceiptMethod,callerIntentKey,nativeRegistrationTargets,pendingCallerIdentities,readCallerIntent} from './independent-caller';
import type {CallerAgent,CallerContext,CallerIntent,CallerNativeNode,CallerOperation,CallerSnapshot,IndependentCaller} from './independent-caller';
import {teamOperationFingerprint} from './team-operation-proof';
import {routingTargetAdapter} from './collaboration-routing';
type Call = <T>(method:string,params?:Record<string,unknown>)=>Promise<T>;
type Handoff = NonNullable<ReturnType<typeof callerHandoff>>;
type FocusIntent = {kind:'authorization';principalId:string}|{kind:'configuration';contextId:string;revision:number};
const empty:CallerSnapshot={items:[],contexts:[]};
type PanelProps={request?:Call;directory?:string;online?:boolean;nativeNodes?:CallerNativeNode[];routingMode?:boolean};
export default function IndependentCallerPanel(props:PanelProps={}) {
  // Remount form/receipt state on directory switch even outside NetworkApp.
  return <CallerPanel key={callerIntentKey(props.directory)} {...props}/>;
}
function CallerPanel({request=call,directory,online=true,nativeNodes=[],routingMode=false}:PanelProps) {
  const intentKey=callerIntentKey(directory);
  const active=useRef(true),connected=useRef(online);
  connected.current=online;
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const [agents,setAgents]=useState<CallerAgent[]>([]),[snapshot,setSnapshot]=useState<CallerSnapshot>(empty);
  const [loaded,setLoaded]=useState(false),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[storageError,setStorageError]=useState(false);
  const [pending,setPending]=useState<CallerIntent|null>(null),[handoff,setHandoff]=useState<Handoff|null>(null);
  const [selected,setSelected]=useState(''),[targets,setTargets]=useState<string[]>([]),[ops,setOps]=useState<CallerOperation[]>([]);
  const [revision,setRevision]=useState<number|null>(null),[externalName,setExternalName]=useState(''),[externalKey,setExternalKey]=useState('');
  const [purpose,setPurpose]=useState(''),[confirmed,setConfirmed]=useState(false);
  const [nativeNodeId,setNativeNodeId]=useState(''),[nativeName,setNativeName]=useState(''),[nativePurpose,setNativePurpose]=useState('');
  const lock=useRef(false);
  const authorizationHeading=useRef<HTMLHeadingElement>(null),configurationHeading=useRef<HTMLHeadingElement>(null);
  const [focusIntent,setFocusIntent]=useState<FocusIntent|null>(null);
  // Only an explicit UI action supplies a focus intent. Snapshot updates and
  // initial pending-receipt recovery never move keyboard focus or scroll.
  useEffect(()=>{
    if(!focusIntent)return;
    const heading=online&&loaded?(focusIntent.kind==='authorization'&&selected===focusIntent.principalId?
      authorizationHeading.current:focusIntent.kind==='configuration'&&handoff?.contextId===focusIntent.contextId&&handoff.revision===focusIntent.revision?
      configurationHeading.current:null):null;
    setFocusIntent(null);
    if(heading){
      heading.focus({preventScroll:true});
      heading.scrollIntoView({block:'start',inline:'nearest',behavior:'auto'});
    }
  },[focusIntent,online,loaded,selected,handoff]);
  const refresh=useCallback(async()=>{
    if(!active.current||!connected.current)return;
    try{
      setLoaded(false);
      const [registry,callers]=await Promise.all([request<{items:CallerAgent[]}>('agents.list'),request<CallerSnapshot>('callers.list')]);
      if(!active.current||!connected.current)return;
      setAgents(registry.items);setSnapshot(callers);setLoaded(true);
      // A handoff is valid only if its original identity and context remain enabled.
      setHandoff(h=>h&&callers.items.some(c=>c.principalId===h.principalId&&callerIdentityEnabled(c,registry.items))&&callers.contexts.some(c=>c.principalId===h.principalId&&c.contextId===h.contextId&&c.enabled&&c.revision===h.revision)?h:null);
      return {registry:registry.items,callers};
    }catch{if(active.current&&connected.current)setNotice('无法读取原身份和授权，请刷新或升级后台；未执行任何授权变更。');}
  },[request]);
  useEffect(()=>{
    try{const raw=localStorage.getItem(intentKey);if(raw)setPending(readCallerIntent(raw));}
    catch{setStorageError(true);setNotice('原操作记录无法安全读取，所有记录保留。');}
  },[intentKey]);
  useEffect(()=>{
    if(!online){setLoaded(false);setHandoff(null);setConfirmed(false);setFocusIntent(null);return;}
    void refresh();
  },[online,refresh]);
  const selectedCaller=snapshot.items.find(c=>c.principalId===selected);
  const name=(id:string)=>agents.find(a=>a.agentId===id)?.name||id;
  function edit(identity:string,caller?:IndependentCaller,focus=false,registry=agents){
    const suggested=routingMode&&!caller?availableCallerTargets(registry,identity).filter(a=>a.endpoint&&routingTargetAdapter(a.endpoint.adapter)&&nativeNodes.some(n=>n.nodeId===a.endpoint?.nodeId&&n.machineId===a.endpoint?.machineId)).map(a=>a.agentId):[];
    setSelected(identity);setTargets(caller?.grants.map(g=>g.agentId)||suggested);setOps(caller?[...caller.operations]:[]);
    setRevision(caller?.revision??null);setConfirmed(false);setHandoff(null);
    if(focus)setFocusIntent({kind:'authorization',principalId:identity});
  }
  async function clearIntent(intent:CallerIntent){
    const raw=localStorage.getItem(intentKey);
    if(!raw)throw Error('原意图记录缺失');
    const old=readCallerIntent(raw);
    if(old.method!==intent.method||old.params.operationId!==intent.params.operationId||await teamOperationFingerprint(old.method,old.params)!==await teamOperationFingerprint(intent.method,intent.params)||localStorage.getItem(intentKey)!==raw)throw Error('原意图已变化');
    localStorage.removeItem(intentKey);
  }
  async function finish(intent:CallerIntent,result:unknown){
    if(!active.current||!connected.current)return; // Keep original receipt reference for recovery after switch/offline.
    await clearIntent(intent);setPending(null);setConfirmed(false);setHandoff(null);
    setNotice('原操作已确认。配置准备不代表原生客户端已连接或任务已执行。');
    setSelected('');setRevision(null);
    const fresh=await refresh();
    if(!active.current||!connected.current||!fresh)return;
    const h=callerHandoff(result);
    if(h&&fresh.callers.items.some(c=>c.principalId===h.principalId&&callerIdentityEnabled(c,fresh.registry))&&fresh.callers.contexts.some(c=>c.principalId===h.principalId&&c.contextId===h.contextId&&c.enabled&&c.revision===h.revision)){
      setHandoff(h);
      // finish is called only by an explicit mutation or a manually queried
      // original receipt; a register/create-identity result has no handoff.
      if(intent.method==='callers.openContext'||intent.method==='callers.rotateCredential')setFocusIntent({kind:'configuration',contextId:h.contextId,revision:h.revision!});
    }
    const identity=registeredCallerSelection(intent,result,fresh.registry);
    if(identity){
      edit(identity,undefined,false,fresh.registry);setExternalName('');setExternalKey('');setPurpose('');
      setNotice('主身份已登记（无执行授权）。请在下方选择执行目标和操作。');
    }
  }
  async function act(method:string,params:Record<string,unknown>){
    if(!active.current||!connected.current||lock.current||pending||storageError||!loaded)return;
    lock.current=true;setBusy(true);setNotice('');setHandoff(null);
    const intent={method,params:{...params,operationId:crypto.randomUUID()}};
    try{
      try {
        const raw=localStorage.getItem(intentKey);
        if(raw){setPending(readCallerIntent(raw));setNotice('已有原操作待核对，未发送。');return;}
        localStorage.setItem(intentKey,JSON.stringify(intent));
      }catch{setStorageError(true);setNotice('原操作无法安全记录，未发送请求。');return;}
      setPending(intent);
      const result=await request(method,intent.params);
      await finish(intent,result);
    }catch(error){
      const code=(error as {code?:string}).code;
      // Only explicit deterministic pre-mutation rejections. Post-commit broker
      // failure and transport unknown always keep their original intent.
      if(active.current&&connected.current&&code&&/^(CALLER_(INPUT|DUPLICATE|REVISION|CONTEXT|CAPACITY)|AGENT_(INPUT|NOT_FOUND|DUPLICATE|DISABLED|ENDPOINT_UNAVAILABLE|ENDPOINT_UNSUPPORTED|ENDPOINT_UNCONFIRMED|ENDPOINT_CHANGED|ENDPOINT_CONFLICT|REVISION))$/.test(code)){
        try{await clearIntent(intent);setPending(null);await refresh();}catch{setStorageError(true);}
        setNotice('后台明确拒绝原请求（'+code+'），请核对授权与端点。');
      }else setNotice('原操作结果未确认，保留原ID；请查询原操作，不换ID重发。');
    }finally{lock.current=false;setBusy(false);}
  }
  async function queryOriginal(){
    if(!active.current||!connected.current||lock.current||!pending||storageError)return;
    lock.current=true;setBusy(true);
    try{
      const receipt=await request<{operationId?:string;fingerprint?:string;state:string;data?:unknown}>(callerReceiptMethod(pending),{operationId:pending.params.operationId});
      if(await callerReceiptMatches(pending,receipt))await finish(pending,receipt.data);
      else setNotice('尚无匹配原ID与完整指纹的收据；原记录保留，未重发。');
    }catch{setNotice('无法查询原收据，所有记录保留，未重发。');}
    finally{lock.current=false;setBusy(false);}
  }
  async function exportOriginal(context:CallerContext,principal:IndependentCaller){
    if(!active.current||!connected.current||lock.current||pending||storageError||!loaded||!principal.enabled||!context.enabled)return;
    lock.current=true;setBusy(true);setHandoff(null);setNotice('');
    try{
      const original=await request<unknown>('callers.exportContext',{principalId:principal.principalId,contextId:context.contextId,expectedRevision:context.revision});
      if(!active.current||!connected.current)return;
      const h=callerExportHandoff(context,principal,original);
      if(!h){setNotice('返回配置与原上下文不一致，未显示任何配置。');return;}
      const fresh=await refresh();
      if(!active.current||!connected.current||!fresh)return;
      if(!fresh.callers.items.some(c=>c.principalId===h.principalId&&callerIdentityEnabled(c,fresh.registry))||!fresh.callers.contexts.some(c=>c.principalId===h.principalId&&c.contextId===h.contextId&&c.enabled&&c.revision===h.revision)){setNotice('原身份或上下文已变化，未显示配置。');return;}
      setHandoff(h);setFocusIntent({kind:'configuration',contextId:h.contextId,revision:h.revision!});setNotice('已读取原上下文的配置；没有创建新上下文或轮换凭据。');
    }catch{
      if(active.current&&connected.current){
        setNotice('无法重新导出原上下文。请核对当前授权、修订或升级后台；不会自动创建或轮换。');
      }
    }finally{lock.current=false;setBusy(false);}
  }
  const disabled=!online||busy||!!pending||storageError||!loaded;
  const choices=availableCallerTargets(agents,selected).filter(a=>!routingMode||targets.includes(a.agentId)||!!a.endpoint&&routingTargetAdapter(a.endpoint.adapter));
  const pendingIdentities=pendingCallerIdentities(agents,snapshot.items);
  const registrationChoices=nativeRegistrationTargets(nativeNodes,agents);
  const toggleTarget=(id:string)=>{setTargets(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);setConfirmed(false);};
  const device=(id?:string)=>nativeNodes.find(n=>n.machineId===id)?.machineName||id||'原机器';
  async function copyText(value:string,label:string){
    try{if(!navigator.clipboard?.writeText)throw Error('clipboard unavailable');await navigator.clipboard.writeText(value);setNotice(label+'已复制。未执行任何授权或任务。');}
    catch{setNotice('无法复制'+label+'，请手动选择配置文本。');}
  }
  const contextAction=(c:CallerContext,kind:'closeContext'|'rotateCredential')=>{
    if(!window.confirm(kind==='closeContext'?'关闭此原上下文将撤销其入口权限，但不会取消已运行的原任务。继续？':'旋转此上下文凭据将替换本机描述文件，原入口可能需要重新加载。继续？'))return;
    void act('callers.'+kind,{contextId:c.contextId,expectedRevision:c.revision});
  };
  return <section className="team-card independent-caller" aria-label="独立主 Agent 接入">
    <h2>独立主 Agent 接入</h2>
    <p>让 DSH、OpenDesk 使用各自明确授权的身份和上下文调用指定 Agent。独立入口不会改变关系图的主节点，不是统一任务调度器。</p>
    <div className="independent-caller-steps" aria-label="接入步骤"><span><b>1</b> 登记主身份与执行目标</span><span><b>2</b> 选择目标与权限</span><span><b>3</b> 导出原生客户端配置</span></div>
    <p className="team-meta">只使用目标原生默认目录和原生权限。不同上下文彼此隔离；撤权不会自动取消原任务。</p>
    <button className="btn" type="button" disabled={busy||!online} onClick={()=>void refresh()}>刷新身份与授权</button>
    {!online&&<p role="status">后台离线：仅显示本页上次读取的授权，不发起或查询任何变更，原记录保留。</p>}
    {notice&&<p role="status">{notice}</p>}
    {storageError&&<p role="alert">本机原操作记录异常，禁止修改授权。请先核对原记录。</p>}
    {pending&&<div><p>原操作待核对：{pending.method} · {pending.params.operationId}</p><button className="btn" disabled={!online||busy||storageError} onClick={()=>void queryOriginal()}>查询原操作（不重发）</button></div>}
    <div className="independent-caller-register-grid">
    <section className="team-card independent-caller-register" aria-label="登记主身份">
    <h3>登记新的主 Agent 身份</h3>
    <p className="team-meta">选择常用客户端预填，或自定义身份。预填不执行登记、不授权。</p>
    <div className="team-actions">{callerHostPresets.map(p=><button type="button" className="btn" key={p.key} disabled={disabled} onClick={()=>{setExternalName(p.name);setExternalKey(p.externalKey);setPurpose(p.purpose);}}>{p.label}</button>)}</div>
    <form className="independent-caller-form" onSubmit={e=>{e.preventDefault();if(!window.confirm('登记此独立 MCP 身份？登记本身不授予任何执行权限。'))return;void act('agents.register',{kind:'mcp',name:externalName,externalKey,purpose});}}>
      <label>名称 <input value={externalName} maxLength={100} required onChange={e=>setExternalName(e.target.value)} placeholder="例如 DSH 主入口"/></label>{' '}
      <label>稳定身份标识 <input value={externalKey} maxLength={150} required onChange={e=>setExternalKey(e.target.value)} placeholder="例如 dsh-personal-local"/></label>{' '}
      <label className="caller-span">用途 <input value={purpose} maxLength={2000} required onChange={e=>setPurpose(e.target.value)} placeholder="仅该客户端使用"/></label>{' '}
      <button className="btn" disabled={disabled||!externalName.trim()||!externalKey.trim()||!purpose.trim()}>登记身份（不授权）</button>
    </form>
    </section>
    <section className="team-card independent-caller-register" aria-label="登记执行目标">
    <h3>登记原生执行目标（不授权）</h3>
    <p>只显示已连接且支持委派的节点。登记固定端点，不直接授权。</p>
    <form className="independent-caller-form" onSubmit={e=>{e.preventDefault();const node=registrationChoices.find(n=>n.nodeId===nativeNodeId);
      if(!node||!nativeName.trim()||!nativePurpose.trim()||!window.confirm('登记固定原生端点 '+node.name+' · '+(node.machineName||node.machineId)+'？此操作不授予任何主身份执行权限。'))return;
      void act('agents.register',{kind:'native',nodeId:node.nodeId,name:nativeName,purpose:nativePurpose});}}>
      <label className="caller-span">原生节点 <select aria-label="原生节点" required value={nativeNodeId} disabled={disabled} onChange={e=>{setNativeNodeId(e.target.value);setNativeName(registrationChoices.find(n=>n.nodeId===e.target.value)?.name||'');setNativePurpose(old=>old||'接收已明确授权主 Agent 的普通委派');}}>
        <option value="">请选择已接入节点</option>{registrationChoices.map(node=><option key={node.nodeId} value={node.nodeId}>{node.name} · {node.adapter} · {node.machineName||node.machineId} · {node.nodeId}</option>)}
      </select></label>{' '}
      <label>名称 <input value={nativeName} maxLength={100} required onChange={e=>setNativeName(e.target.value)}/></label>{' '}
      <label>用途 <input value={nativePurpose} maxLength={2000} required onChange={e=>setNativePurpose(e.target.value)}/></label>{' '}
      <button className="btn" disabled={disabled||!registrationChoices.some(n=>n.nodeId===nativeNodeId)||!nativeName.trim()||!nativePurpose.trim()}>登记原生端点（不授权）</button>
    </form>
    {agents.filter(a=>!a.disabled&&a.kind==='native'&&a.bindingStatus==='confirmation-required').map(a=><div key={a.agentId}>
      <span>{a.name} · 原登记 {a.agentId} · 端点尚未确认</span>{' '}
      <button className="btn" disabled={disabled} onClick={()=>{if(window.confirm('明确确认 '+a.name+' 原登记现有端点？确认不是执行授权，不会重绑已有固定端点。'))void act('agents.confirmEndpoint',{agentId:a.agentId,expectedRevision:a.revision});}}>确认原端点（不授权）</button>
    </div>)}
    </section></div>
    <h3 ref={authorizationHeading} tabIndex={-1}>设置执行授权</h3>
    {loaded&&pendingIdentities.length>0&&<p className="independent-caller-pending">已登记待授权：{pendingIdentities.map(a=>a.name).join("、")}。尚未建立调用方执行授权。</p>}
    <label>主身份 <select aria-label="主身份" value={selected} disabled={disabled} onChange={e=>edit(e.target.value,snapshot.items.find(c=>c.principalId===e.target.value))}>
      <option value="">请选择</option>{agents.filter(a=>!a.disabled&&!snapshot.items.some(c=>c.agentId===a.agentId&&!c.enabled)).map(a=><option key={a.agentId} value={a.agentId}>{a.name} · {a.kind==='mcp'?'独立MCP':'原生登记'} · {a.agentId}</option>)}
    </select></label>
    {selected&&<fieldset disabled={disabled}><legend>逐项选择固定执行目标</legend>{routingMode&&<p className="team-meta">新建身份仅预选已登记且可用的 Codex / OpenCode；仍须明确选择执行操作并确认保存，已有授权不自动扩大。</p>}
      <div className="independent-caller-options">
      {choices.length===0&&<p>暂无已确认端点的目标。先在上方登记并确认原生端点。</p>}
      {choices.map(a=><label key={a.agentId} style={{display:'block'}}><input type="checkbox" checked={targets.includes(a.agentId)} onChange={()=>toggleTarget(a.agentId)}/>{a.name} · {a.endpoint?.adapter} · {device(a.endpoint?.machineId)}</label>)}
      {targets.filter(id=>!choices.some(a=>a.agentId===id)).map(id=><label key={id} style={{display:'block'}}><input type="checkbox" checked onChange={()=>toggleTarget(id)}/>{name(id)} · 原固定授权（当前不可选，可撤销）</label>)}
      </div><h4>明确授权操作（默认不选择）</h4>
      <div className="independent-caller-options">
      {callerOperations.map(op=><label key={op} style={{display:'block'}}><input type="checkbox" checked={ops.includes(op)} onChange={()=>{setOps(old=>old.includes(op)?old.filter(v=>v!==op):[...old,op]);setConfirmed(false);}}/>{callerOperationNames[op]}</label>)}
      </div><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>确认仅为此独立身份授予以上目标和操作</label>{' '}
      <button className="btn" disabled={!confirmed||!!selectedCaller&&revision!==selectedCaller.revision} onClick={()=>void act(selectedCaller?'callers.configure':'callers.create',{...(selectedCaller?{principalId:selected,expectedRevision:revision}:{agentId:selected}),...callerPolicy(targets,ops)})}>保存授权</button>
      {selectedCaller&&revision!==selectedCaller.revision&&<p>原授权已变化，重新选择或编辑后再操作。</p>}
    </fieldset>}
    <h3>已授权独立主身份 {loaded ? `（${snapshot.items.filter(c=>callerIdentityEnabled(c,agents)).length} 个有效）` : ""}</h3>
    {snapshot.items.length===0&&<p>{loaded?'暂无已授权调用方。登记身份不会自动授予执行权限。':'尚未读取当前目录的独立主身份。'}</p>}
    <div className="independent-caller-owner-grid">
    {snapshot.items.map(c=>{const enabled=callerIdentityEnabled(c,agents);return <article key={c.principalId} className="team-card">
      <h4>{name(c.agentId)} · {enabled?'已启用':c.enabled?'登记身份停用／不可确认':'已撤权'}</h4>
      <p>授权修订 {c.revision} · {c.grants.length} 个固定目标 · {c.operations.map(op=>callerOperationNames[op]).join('、')||'无操作权限'}</p>
      <ul>{c.grants.map(g=><li key={g.agentId}>{name(g.agentId)} · {device(g.machineId)} <details><summary>原端点标识</summary><code>{g.nodeId}</code></details></li>)}</ul>
      {enabled&&<><button className="btn" disabled={disabled} onClick={()=>edit(c.agentId,c,true)}>编辑授权</button>{' '}
      <button className="btn" disabled={disabled} onClick={()=>{if(window.confirm('为 '+name(c.agentId)+' 创建独立 MCP 上下文？请仅交给此身份。'))void act('callers.openContext',{principalId:c.principalId});}}>创建上下文并导出</button>{' '}</>}{c.enabled&&<button className="btn" disabled={disabled} onClick={()=>{if(window.confirm('撤销 '+name(c.agentId)+' 全部上下文权限？不可通过新入口接管旧任务。'))void act('callers.revoke',{principalId:c.principalId,expectedRevision:c.revision});}}>撤销身份</button>}
      {snapshot.contexts.filter(x=>x.principalId===c.principalId).map(ctx=><div key={ctx.contextId}>
        <p>上下文 {ctx.contextId} · {ctx.enabled&&enabled?'有效':'已撤权或不可用'} · 修订 {ctx.revision}</p>
        {ctx.enabled&&enabled&&<><button className="btn" disabled={disabled} onClick={()=>void exportOriginal(ctx,c)}>查看原配置</button>{' '}<button className="btn" disabled={disabled} onClick={()=>contextAction(ctx,'rotateCredential')}>轮换凭据并重新导出</button>{' '}</>}{ctx.enabled&&<button className="btn" disabled={disabled} onClick={()=>contextAction(ctx,'closeContext')}>关闭上下文</button>}
      </div>)}
    </article>})}
    </div>
    {online&&loaded&&handoff&&<article className="team-card">
      <h3 ref={configurationHeading} tabIndex={-1}>原上下文配置已准备</h3><p>{name(handoff.principalId)} · {handoff.contextId}</p>
      <p>仅同机使用，勿复制、公开或读取私有描述文件内容。只向所选客户端添加以下原 MCP stdio 配置；不自动修改任何原生配置。</p>
      <details><summary>DSH 原生配置</summary><p>DSH：以下为原生 patch JSON（亦是合法 YAML）；只在该身份专用 profile 添加此条目，不覆盖已有同名配置或整个文件。</p>
      <pre tabIndex={0}>{JSON.stringify(callerNativeSnippets(handoff).dsh,null,2)}</pre><button className="btn" onClick={()=>void copyText(JSON.stringify(callerNativeSnippets(handoff).dsh,null,2),'DSH 原配置')}>复制 DSH 配置</button></details>
      <details><summary>OpenDesk 原生配置</summary><p>OpenDesk：原生 MCP 配置片段，只添加指定服务，不替换其他配置。</p>
      <pre tabIndex={0}>{JSON.stringify(callerNativeSnippets(handoff).opendesk,null,2)}</pre><button className="btn" onClick={()=>void copyText(JSON.stringify(callerNativeSnippets(handoff).opendesk,null,2),'OpenDesk 原配置')}>复制 OpenDesk 配置</button></details>
      <p>OpenDesk 工作台：在插件配置中使用下列 descriptorPath；不要粘贴 token。</p>
      <pre tabIndex={0}>{JSON.stringify(callerNativeSnippets(handoff).workbench,null,2)}</pre>
      <button className="btn" onClick={()=>void copyText(handoff.descriptorPath,'描述文件路径')}>复制描述文件路径</button>
    </article>}
  </section>;
}
