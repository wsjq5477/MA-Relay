import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {ArrowDown,ArrowRight,ArrowUpRight,CheckCircle2,ChevronRight,Circle,Clock3,GitBranch,Link2,Search,Settings2,TriangleAlert,Workflow} from 'lucide-react';
import type {Snapshot,Task} from './types';
import type {CallerAgent,CallerSnapshot} from './independent-caller';
import {call} from './api';
import AgentIcon from './AgentIcon';
import {observedRouteWatches,routeReadPlan,routingHistoryTone,routingProjection,verifiedRoutePulses} from './collaboration-routing';
import type {RoutingMain,RoutingRoute,RoutingRow,RoutePulse,RouteWatch,RoutingPolicy} from './collaboration-routing';
import './collaboration-routing.css';

type Call=<T>(method:string,params?:Record<string,unknown>)=>Promise<T>;
type Props={data:Snapshot;ready:boolean;current:boolean;request?:Call;onOpen:(task:Task)=>void;onNativeAuthorization:(main?:RoutingMain)=>void;onIndependentAuthorization:()=>void;onAdvanced:()=>void;onAudit:()=>void;authorizationLocked?:boolean};
const timeLabel=(value?:string)=>{const d=new Date(value??'');return Number.isFinite(+d)?d.toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'时间未记录';};
const shortSession=(task?:Task)=>task?.native?.sessionId?'Session '+(task.native.sessionId.length>22?task.native.sessionId.slice(0,8)+'…'+task.native.sessionId.slice(-8):task.native.sessionId):task?.conversationId?'原会话 '+(task.conversationId.length>22?task.conversationId.slice(0,8)+'…'+task.conversationId.slice(-8):task.conversationId):'未核对原会话';
function eventName(kind:string){return kind==='accepted'?'原接收':kind==='started'?'原开始':kind==='completed'?'原完成':kind==='failed'?'原失败':'原取消';}
function useReadCallers(directory:string,current:boolean,request:Call){
  const [value,setValue]=useState<{directory:string;registry:CallerAgent[];callers:CallerSnapshot}|undefined>();const [policies,setPolicies]=useState<{directory:string;rows:RoutingPolicy[]}|undefined>();const [failed,setFailed]=useState(false);
  useEffect(()=>{if(!current||!directory){setValue(undefined);setPolicies(undefined);return;}
    let live=true,reading=false;async function refresh(){if(reading||!live)return;reading=true;try{const [identities,policy]=await Promise.allSettled([Promise.all([request<{items:CallerAgent[]}>('agents.list'),request<CallerSnapshot>('callers.list')]),request<{relations:RoutingPolicy[]}>('connectionPolicies')]);if(live){if(identities.status==='fulfilled'){const [registry,callers]=identities.value;setValue({directory,registry:registry.items,callers});setFailed(false);}else{setValue(undefined);setFailed(true);}setPolicies(policy.status==='fulfilled'?{directory,rows:policy.value.relations}:undefined);}}finally{reading=false;}}
    void refresh();const timer=setInterval(()=>void refresh(),4000);return()=>{live=false;clearInterval(timer);};
  },[directory,current,request]);return {value:value?.directory===directory&&current?value:undefined,policies:policies?.directory===directory&&current?policies.rows:undefined,failed};
}
function useRoutePulses(directory:string,current:boolean,rows:RoutingRow[],request:Call){
  const watches=observedRouteWatches(rows),fingerprint=JSON.stringify(watches.map(w=>[w.key,w.routeId,w.seq,w.createdAt]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
  const latest=useRef({directory,current,watches});latest.current={directory,current,watches};
  const baseline=useRef<{directory:string;time:number;rows:Map<string,RouteWatch>}|null>(null),epoch=useRef(0);
  const [pulses,setPulses]=useState<RoutePulse[]>([]);const timers=useRef(new Set<ReturnType<typeof setTimeout>>());const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;for(const t of timers.current)clearTimeout(t);timers.current.clear();epoch.current++;};},[]);
  useEffect(()=>{if(!current||!directory){epoch.current++;baseline.current=null;setPulses([]);return;}
    const now=Date.now(),before=baseline.current,sameDirectory=before?.directory===directory;
    if(!sameDirectory){epoch.current++;setPulses([]);}
    const next=latest.current.watches;baseline.current={directory,time:now,rows:new Map(next.map(w=>[w.key,w]))};
    const planned=routeReadPlan(sameDirectory?before!.rows:null,next,before?.time??now),generation=epoch.current;
    // Exact, bounded task detail reads; no dispatch, no retry, no arbitrary sessions.
    for(const {watch,after} of planned.slice(0,32))void request<Task>('ipc',{op:'task',taskId:watch.task.taskId,machineId:watch.task.machineId}).then(detail=>{
      if(!mounted.current||epoch.current!==generation||!latest.current.current||latest.current.directory!==directory||!latest.current.watches.some(w=>w.key===watch.key&&w.routeId===watch.routeId&&w.seq>=watch.seq))return;
      const observed=verifiedRoutePulses(watch,after,detail);if(!observed.length)return;
      // Each actual event retains its own key and animation; concurrent sessions never merge.
      setPulses(prev=>[...prev,...observed.filter(p=>!prev.some(q=>q.key===p.key))].slice(-120));
      const ids=new Set(observed.map(p=>p.key));const timer=setTimeout(()=>{timers.current.delete(timer);if(mounted.current)setPulses(prev=>prev.filter(p=>!ids.has(p.key)));},Math.min(5000,2200+observed.length*180));timers.current.add(timer);
    }).catch(()=>{/* Missing or denied original event means no pulse. */});
  },[directory,current,fingerprint,request]);return pulses;
}

type Wire={key:string;path:string;outbound:string;reverse:string;active:boolean;stale:boolean;rowKey:string};
function RoutingCanvas({main,mains,onSelect,pulses,current,onOpen,onTarget}:{main?:RoutingMain;mains:RoutingMain[];onSelect:(id:string)=>void;pulses:RoutePulse[];current:boolean;onOpen:(t:Task)=>void;onTarget:(route:string)=>void}){
  const canvas=useRef<HTMLDivElement>(null),hub=useRef<HTMLDivElement>(null),selectedMaster=useRef<HTMLButtonElement>(null),list=useRef<HTMLDivElement>(null),masterList=useRef<HTMLDivElement>(null),rowRefs=useRef(new Map<string,HTMLElement>());
  const [wires,setWires]=useState<Wire[]>([]);
  const visible=main?.routes.flatMap<{key:string;row?:RoutingRow;route:RoutingRoute}>(route=>route.rows.length?route.rows.map(row=>({key:row.key,row,route})): [{key:'idle:'+route.id,row:undefined,route}])??[];
  const version=JSON.stringify(visible.map(x=>[x.key,x.row?.active,x.row?.current,x.route.available]));
  useLayoutEffect(()=>{if(!canvas.current||!hub.current||!selectedMaster.current){setWires([]);return;}let frame=0;const measure=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
      if(!canvas.current||!hub.current||!selectedMaster.current||!list.current)return;
      const c=canvas.current.getBoundingClientRect(),m=selectedMaster.current.getBoundingClientRect(),h=hub.current.getBoundingClientRect(),l=list.current.getBoundingClientRect();
      const ml=masterList.current?.getBoundingClientRect();if((ml&&(m.bottom<ml.top||m.top>ml.bottom))||m.right>=h.left||h.right>=l.left){setWires([]);return;}
      const start:[number,number]=[m.right-c.left,m.top+m.height/2-c.top],inHub:[number,number]=[h.left-c.left,h.top+h.height/2-c.top],outHub:[number,number]=[h.right-c.left,h.top+h.height/2-c.top];
      const cubic=(a:[number,number],b:[number,number])=>`C ${(a[0]+b[0])/2} ${a[1]}, ${(a[0]+b[0])/2} ${b[1]}, ${b[0]} ${b[1]}`;
      setWires(visible.flatMap(({key,row,route})=>{const element=rowRefs.current.get(key);if(!element)return [];const r=element.getBoundingClientRect();if(r.bottom<l.top||r.top>l.bottom)return [];const end:[number,number]=[r.left-c.left,Math.max(l.top,Math.min(l.bottom,r.top+r.height/2))-c.top];const path=`M ${outHub.join(' ')} ${cubic(outHub,end)}`,outbound=`M ${start.join(' ')} ${cubic(start,inHub)} L ${outHub.join(' ')} ${cubic(outHub,end)}`,reverse=`M ${end.join(' ')} ${cubic(end,outHub)} L ${inHub.join(' ')} ${cubic(inHub,start)}`;return [{key,rowKey:key,path,outbound,reverse,active:!!row?.active,stale:!current||route.authorization==='preauthorized'||(!route.available&&!row?.current)}];}));
      // One gateway trunk; the per-session branches stay independent.
      if(visible.length)setWires(previous=>[{key:'trunk',rowKey:'trunk',path:`M ${start.join(' ')} ${cubic(start,inHub)}`,outbound:`M ${start.join(' ')} ${cubic(start,inHub)}`,reverse:`M ${inHub.join(' ')} ${cubic(inHub,start)}`,active:visible.some(x=>x.row?.active),stale:!current},...previous]);
    });};const ro=new ResizeObserver(measure);ro.observe(canvas.current);ro.observe(hub.current);ro.observe(selectedMaster.current);if(list.current){ro.observe(list.current);list.current.addEventListener('scroll',measure,{passive:true});}
    for(const row of rowRefs.current.values())ro.observe(row);measure();const observedList=list.current,observedMasters=masterList.current;observedMasters?.addEventListener('scroll',measure,{passive:true});return()=>{ro.disconnect();observedList?.removeEventListener('scroll',measure);observedMasters?.removeEventListener('scroll',measure);cancelAnimationFrame(frame);};
  },[main?.id,version,current]);
  return <div className="routing-canvas" ref={canvas} aria-label="主 Agent 经过 AgentBridge 到原会话的实时有向路线">
    <svg className="routing-wires" aria-hidden="true"><defs><marker id="routing-arrow" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path d="M0 0 L5 2.5 L0 5 Z" fill="currentColor"/></marker></defs>
      {wires.map(w=><path key={w.key} className={'routing-wire'+(w.active?' active':'')+(w.stale?' stale':'')} d={w.path} markerEnd="url(#routing-arrow)"/>)}
      {wires.flatMap(w=>(current&&w.key!=='trunk'?pulses.filter(p=>p.rowKey===w.rowKey):[]).map((p,i)=><circle key={p.key} className={'routing-pulse '+p.direction} r="4"><animateMotion begin={`${Math.min(i,6)*.15}s`} dur="1.4s" fill="freeze" path={p.direction==='out'?w.outbound:w.reverse}/></circle>))}
    </svg>
    <div className="routing-masters" ref={masterList}><h3>主 Agent</h3>{mains.map(m=><button type="button" key={m.id} ref={m.id===main?.id?selectedMaster:undefined} aria-pressed={m.id===main?.id} className={"routing-master"+(!m.routes.length?" unconfigured":"")} onClick={()=>onSelect(m.id)}><span className="routing-master-icon">{m.node?<AgentIcon adapter={m.node.adapter} size={20}/>:<Link2 size={19}/>}</span><span><strong>{m.name}</strong><small>{m.machineLabel}</small><small>{m.status} · {m.routes.length} 个目标</small></span><ChevronRight size={14}/></button>)}{!mains.length&&<p className="routing-empty-small">尚无已核对的主入口</p>}</div>
    <div className="routing-gateway"><div className="routing-hub" ref={hub}><span className="routing-hub-mark"><Workflow size={24}/></span><strong>AgentBridge</strong><small>主从委派</small><span className="routing-hub-badge">{current?'原记录同步':'状态未核对'}</span></div></div>
    <div className="routing-targets"><div className="routing-target-head"><h3>执行 Agent / 原会话</h3><span>{visible.length} 条可核对通道</span></div><div className="routing-target-scroll" ref={list}>{main?.routes.map(route=><section className="routing-target-group" key={route.id}><button className="routing-target-label" onClick={()=>onTarget(route.id)}><AgentIcon adapter={route.target.adapter} size={18}/><strong>{route.target.name}</strong><small>{route.targetLabel}</small><span className={'routing-target-state '+(route.available?'good':'')}>{!current?'未核对':route.authorization==='preauthorized'?'预授权 · 未连接':route.available?'已授权':'授权已记录 · 当前不可核对'}</span></button>
      {route.rows.length?route.rows.map(row=><button key={row.key} ref={n=>{if(n)rowRefs.current.set(row.key,n);else rowRefs.current.delete(row.key);}} className={'routing-channel '+(row.active?'active':row.waiting?'waiting':'')} disabled={!row.task} onClick={()=>row.task&&onOpen(row.task)} title={row.task?.native?.sessionId||row.task?.conversationId||row.reason}><span className="routing-channel-dot"/><span className="routing-channel-id">{shortSession(row.task)}<small>{row.task?'原任务 '+(row.task.taskId.length>32?row.task.taskId.slice(0,9)+'…'+row.task.taskId.slice(-12):row.task.taskId):'原委派记录'}</small></span><span className="routing-channel-status">{!row.current?'上次／':''}{row.status}{pulses.filter(p=>p.rowKey===row.key).slice(-1).map(p=><small className={'routing-event '+p.direction} key={p.key}>{p.direction==='out'?<ArrowRight size={11}/>:<ArrowDown size={11}/>} {eventName(p.kind)}</small>)}</span><ChevronRight size={13}/></button>):<div ref={n=>{const key='idle:'+route.id;if(n)rowRefs.current.set(key,n);else rowRefs.current.delete(key);}} className="routing-channel idle"><Circle size={12}/><span>尚无已核对原任务</span><small>{route.available?'空闲':'不可核对'}</small></div>}
    </section>)}{!main?.routes.length&&<div className="routing-empty-small">未保存可核对的 Codex / OpenCode 执行授权。请在下方设置授权。</div>}</div></div>
  </div>;
}
export default function CollaborationRoutingPage({data,ready,current,request=call,onOpen,onNativeAuthorization,onIndependentAuthorization,onAdvanced,onAudit,authorizationLocked=false}:Props){
  const callers=useReadCallers(data.directory,ready&&current,request);
  const projection=useMemo(()=>routingProjection(data,current,callers.value?.registry,callers.value?.callers,callers.policies),[data,current,callers.value,callers.policies]);
  const [viewMode,setViewMode]=useState<'sessions'|'relations'>('sessions');
  const [selected,setSelected]=useState(''),[query,setQuery]=useState(''),[scope,setScope]=useState('all'),[target,setTarget]=useState('');
  const main=projection.mains.find(m=>m.id===selected)??projection.mains.find(m=>m.routes.length)??projection.mains[0];
  const allRows=projection.mains.flatMap(m=>m.routes.flatMap(r=>r.rows)),pulses=useRoutePulses(data.directory,ready&&current,allRows,request);
  const history=main?.routes.flatMap(r=>r.rows.map(row=>({row,route:r}))).filter(({row,route})=>(!target||route.id===target)&&(scope==='all'||(scope==='active'?row.active:scope==='attention'?row.waiting||!row.task:!row.active&&!row.waiting&&!!row.task))&&[row.receipt.message,row.status,route.target.name,route.targetLabel,shortSession(row.task)].some(s=>(s??'').toLowerCase().includes(query.trim().toLowerCase()))).sort((a,b)=> (b.row.task?.updatedAt??b.row.receipt.createdAt).localeCompare(a.row.task?.updatedAt??a.row.receipt.createdAt))??[];
  const locked=!ready||!current||authorizationLocked;
  return <div className="routing-page"><header className="routing-heading"><div><span><GitBranch size={14}/> AGENTBRIDGE / 协作</span><h1>协作与实时路由</h1><p>在原生会话中委派，在这里查看每条真实协作通道。</p></div><div className="routing-heading-right"><span className="routing-mode">模式：主从委派</span><span className={'routing-sync '+(current?'good':'')}><i/>{!ready?'等待后台读取':current?'原记录同步':'上次记录 · 当前未核对'}</span></div></header>
    {!ready?<div className="routing-panel" role="status">正在读取原授权与任务…</div>:<section className="routing-panel" aria-labelledby="routing-map-title"><div className="routing-panel-head"><div><h2 id="routing-map-title">实时路由</h2><p>已保存授权在图上显示；仅原事件新到达时播放动画。</p></div><div className="routing-panel-actions"><div className="routing-tabs" role="group" aria-label="路由视图"><button aria-pressed={viewMode==='sessions'} onClick={()=>setViewMode('sessions')}>实时会话</button><button aria-pressed={viewMode==='relations'} onClick={()=>setViewMode('relations')}>全部关系</button></div><button className="routing-btn" disabled={locked} onClick={()=>main?.kind==='independent'?onIndependentAuthorization():onNativeAuthorization(main)}><Settings2 size={15}/>编辑授权</button></div></div>
      {viewMode==='sessions'?<RoutingCanvas main={main} mains={projection.mains} current={current} pulses={pulses} onOpen={onOpen} onSelect={id=>{setSelected(id);setTarget('');setQuery('');}} onTarget={route=>setTarget(t=>t===route?'':route)}/>:<div className="routing-all-relations">{projection.mains.map(m=><section key={m.id}><h3>{m.name}<small>{m.machineLabel} · {m.status}</small></h3>{m.routes.length?m.routes.map(r=><button className="routing-relation-entry" key={r.id} onClick={()=>{setSelected(m.id);setTarget(r.id);setViewMode('sessions');}}><ArrowRight size={14}/><AgentIcon adapter={r.target.adapter} size={16}/><strong>{r.target.name}</strong><small>{r.targetLabel}</small><span>{!current?'上次记录':r.authorization==='preauthorized'?'预授权 · 未连接':'已保存授权'}</span></button>):<p className="routing-note">未授权</p>}</section>)}</div>}
      <footer className="routing-legend"><span><i className="legend-idle"/>已授权／空闲</span><span><i className="legend-active"/>原任务进行中</span><span><i className="legend-out"/>原接收／开始</span><span><i className="legend-in"/>原终态返回</span><span>动画为原执行事件，不是网络送达回执。</span></footer>
      {callers.failed&&<p role="status" className="routing-note">独立主身份当前未读取；不会推断其授权或连接。</p>}
      {!!projection.excluded&&<p className="routing-note">{projection.excluded} 条其他模式、撤权或未核对来源的历史保留在原委派审计，不纳入当前路线。</p>}
    </section>}
    <section className="routing-panel routing-history" aria-labelledby="routing-history-title"><div className="routing-panel-head"><div><h2 id="routing-history-title">原委派任务</h2><p>下方只展示所选主 Agent 的原记录，点击行查看完整原请求、事件与结果。</p></div><button className="routing-link" onClick={onAudit}>原任务审计 <ArrowUpRight size={14}/></button></div><div className="routing-history-toolbar"><div className="routing-tabs" role="group" aria-label="协作任务筛选">{([['all','全部'],['active','进行中'],['attention','待处理'],['finished','已结束']] as const).map(([id,label])=><button key={id} aria-pressed={scope===id} onClick={()=>setScope(id)}>{label}</button>)}</div><label className="routing-search"><Search size={15}/><input type="search" value={query} onChange={e=>setQuery(e.target.value)} aria-label="搜索协作任务" placeholder="搜索原任务…"/></label>{target&&<button className="routing-link" onClick={()=>setTarget('')}>清除 Agent 筛选</button>}</div>
    {history.length?<div className="routing-history-rows">{history.map(({row,route})=><button key={row.key} className="routing-history-row" disabled={!row.task} onClick={()=>row.task&&onOpen(row.task)}><span className={'routing-history-icon '+routingHistoryTone(row)}>{routingHistoryTone(row)==='active'?<Clock3 size={17}/>:routingHistoryTone(row)==='success'?<CheckCircle2 size={17}/>:routingHistoryTone(row)==='unknown'?<Circle size={17}/>:<TriangleAlert size={17}/>}</span><span className="routing-history-main"><strong>{row.receipt.message?.trim()||row.task?.message||'原委派未记录标题'}</strong><small>{main?.name} → {route.target.name} · {route.targetLabel} · {shortSession(row.task)}</small></span><span className="routing-history-status">{!row.current?'上次／':''}{row.status}<small>{timeLabel(row.task?.updatedAt??row.receipt.createdAt)}</small></span><ChevronRight size={15}/></button>)}</div>:<p className="routing-empty-small">{!ready?'等待后台同步':history.length?'暂无任务':'没有匹配的原委派任务。'}</p>}
    </section><div className="routing-secondary"><button className="routing-btn" disabled={locked} onClick={onIndependentAuthorization}>独立主 Agent 接入</button><button className="routing-btn" onClick={onAdvanced}>高级关系与原授权记录</button></div>
  </div>;
}
