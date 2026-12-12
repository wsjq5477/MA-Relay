import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {call} from './api';
import AgentIcon from './AgentIcon';
import {selectDshConnection,dshConnectionIdentity,dshSelectionMessage,type DshConnection,type DshStatus,type DshSelectionState} from './dsh-settings-state';
import type {AgentNode} from './types';

type ReadSummary={state:DshSelectionState;row:{origin:string;label:string}|null};
type StatusRead={source:string;revision:number;phase:'reading'|'confirmed'|'failed';last:ReadSummary|null;recordKey:number|null};

const readbackFields=[
 '本次读回记录',
 '原会话标识',
 '机器',
 'DSH 类型',
 '服务地址',
 'DSH 安装',
 'DSH 配置档',
] as const;
const readbackOptions=[
 ['checked','已核对'],
 ['mismatch','不匹配'],
 ['unknown','待核实'],
] as const;
type ReadbackField=typeof readbackFields[number];
type ReadbackStatus=typeof readbackOptions[number][0];
const repeatDispatch=['是否观察到重复派发','已观察到','未观察到'] as const;
const reconnectFields=[
 ['进程分离独立核对','已独立确认','确认未分离'],
 ['重连前后的请求','同一请求','不同请求'],
 ['重连前后的原任务','同一任务','不同任务'],
 repeatDispatch,
 ['最终结果返回位置','仅原会话','其他会话有返回'],
] as const;
const reconnectOptions=['','yes','no','unknown'] as const;
type ReconnectField=typeof reconnectFields[number][0];
type ReconnectStatus=typeof reconnectOptions[number];

const reviewLabels={
 unsupplied:'未提供',
 mismatch:'操作员标记不匹配',
 unresolved:'待核实',
 agreement:'操作员标记一致',
} as const;
type ReviewState=keyof typeof reviewLabels;
const comparisonLabels={...reviewLabels,observed:repeatDispatch[1],notObserved:repeatDispatch[2]} as const;
type ComparisonState=keyof typeof comparisonLabels;
const repeatReviewStates={'':'unsupplied',yes:'observed',no:'notObserved',unknown:'unresolved'} as const;
const readinessScopes=[
 ['','请选择'],
 ['readback','原会话读回'],
 ['readback-reconnect','原会话读回和重连'],
] as const;
type ReadinessScope=typeof readinessScopes[number][0];
const blockingStates=['mismatch','unresolved','unsupplied'] as const;
const readinessLabels={mismatch:'有差异',unresolved:'有待核实项',unsupplied:'有未提供项'} as const;
const checklistEvidence='独立机器验收、结果送达和实际读回需另行取证。';

function reviewState(status:ReadbackStatus|ReconnectStatus,agreement:'checked'|'yes'):ReviewState{
 if(status==='')return 'unsupplied';
 if(status==='unknown')return 'unresolved';
 return status===agreement?'agreement':'mismatch';
}

function summarizeReview(items:readonly {state:ReviewState}[]){
 return Object.entries(reviewLabels).map(([state,label])=>
  `${label} ${items.filter(item=>item.state===state).length} 项`,
 ).join(' · ');
}

function ReadbackRecord({editable}:{editable:boolean}){
 const [statuses,setStatuses]=useState<Partial<Record<ReadbackField,ReadbackStatus|''>>>({});
 const [reconnect,setReconnect]=useState<Partial<Record<ReconnectField,ReconnectStatus>>>({});
 const [scope,setScope]=useState<ReadinessScope>('');
 const [baseline,setBaseline]=useState<readonly ComparisonState[]|null>(null);
 const choices=useRef<Partial<Record<ReadbackField|ReconnectField,HTMLSelectElement|null>>>({});
 const observations=reconnectFields.map(([field,yes,no])=>({
  field,labels:{'':'未选择',yes,no,unknown:'待核实'},status:reconnect[field]??'',
 }));
 const hasReconnect=observations.some(({status})=>status!=='');
 const record=['DSH 原会话读回记录',...readbackFields.map(field=>{
  const selected=readbackOptions.find(([value])=>value===statuses[field]);
  return `${field}：${selected?.[1]??'未选择'}`;
 }),
  ...(hasReconnect?['重连观察',...observations.map(({field,labels,status})=>`${field}：${labels[status]}`)]:[]),
 ].join('\n');
 const readbackReview=readbackFields.map(field=>({field,state:reviewState(statuses[field]??'','checked')}));
 const [repeatField]=repeatDispatch;
 const reconnectReview=observations.filter(({field})=>field!==repeatField).map(({field,status})=>({field,state:reviewState(status,'yes')}));
 const repeatState=repeatReviewStates[reconnect[repeatField]??''];
 const repeatLabel=comparisonLabels[repeatState];
 const comparison=[...readbackReview,...reconnectReview,{field:repeatField,state:repeatState}];
 const changes=baseline?.flatMap((before,index)=>{
  const current=comparison[index];
  return current&&current.state!==before?[{...current,before}]:[];
 })??[];
 const nextField=readbackReview.find(({state})=>state==='unsupplied'||state==='unresolved')?.field
  ??(hasReconnect?observations.find(({status})=>status===''||status==='unknown')?.field:undefined);
 const fieldOrder=[...readbackFields,...reconnectFields.map(([field])=>field)];
 const scopedItems=scope===''?[]:scope==='readback'?readbackReview
  :[...comparison].sort((a,b)=>fieldOrder.indexOf(a.field)-fieldOrder.indexOf(b.field));
 const blockers=blockingStates.flatMap(reason=>scopedItems
  .filter(({state})=>(state==='observed'?'mismatch':state)===reason)
  .map(item=>({...item,reason})),
 );
 const firstBlocker=blockers[0];
 const readiness=scope===''?'请选择核对范围':firstBlocker?readinessLabels[firstBlocker.reason]:'操作员标记的核对清单已完成';
 const checklist=[
  'DSH 原会话交接清单（操作员陈述）',
  checklistEvidence,
  ...(scope===''?[]:[
   `核对范围：${readinessScopes.find(([value])=>value===scope)?.[1]}`,
   `核对状态：${readiness}`,
  ]),
  '原会话读回',
  ...readbackReview.map(({field,state})=>`${field}：${reviewLabels[state]}`),
  ...(scope==='readback'?[]:[
   scope==='readback-reconnect'?'重连观察':'重连观察（可选）',
   ...(scope==='readback-reconnect'||hasReconnect?[
    ...reconnectReview.map(({field,state})=>`${field}：${reviewLabels[state]}`),
    `${repeatField}：${repeatLabel}`,
   ]:['未提供重连观察']),
  ]),
 ].join('\n');
 return <>
  <p className="settings-footnote">{editable?'选择核对结果后，可复制本地记录。':'连接确认后可选择核对结果。'}</p>
  {readbackFields.map(field=><label className="settings-row" key={field}>{field}
   <select ref={element=>{choices.current[field]=element;}} disabled={!editable} value={statuses[field]??''} onChange={event=>{
    const selected=readbackOptions.find(([value])=>value===event.target.value);
    setStatuses(previous=>({...previous,[field]:selected?.[0]??''}));
   }}>
    <option value="">未选择</option>
    {readbackOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}
   </select>
  </label>)}
  <fieldset disabled={!editable}>
   <legend>重连观察（可选）</legend>
   <p className="settings-footnote">用原请求和原任务的标识核对重连前后，只记录观察结果。</p>
   {observations.map(({field,labels,status})=><label className="settings-row" key={field}>{field}
    <select ref={element=>{choices.current[field]=element;}} value={status} onChange={event=>{
     const selected=reconnectOptions.find(value=>value===event.target.value);
     setReconnect(previous=>({...previous,[field]:selected??''}));
    }}>
     {reconnectOptions.map(value=><option key={value} value={value}>{labels[value]}</option>)}
    </select>
   </label>)}
  </fieldset>
  <label>
   本地读回记录
   <textarea readOnly rows={hasReconnect?14:8} value={record} style={{display:'block',width:'100%'}}/>
  </label>
  {editable&&<details>
   <summary>审阅交接清单</summary>
   <section aria-label="原会话交接审阅">
    <p className="settings-footnote">这里记录操作员的核对和观察。{checklistEvidence}</p>
    <h3>原会话读回</h3>
    <p>{summarizeReview(readbackReview)}</p>
    <h3>重连观察（可选）</h3>
    <p>{hasReconnect?summarizeReview(reconnectReview):'未提供重连观察'}</p>
    {hasReconnect&&<p>{repeatField}：{repeatLabel}</p>}
    <section aria-label="操作员核对状态">
     <label className="settings-row">核对范围
      <select value={scope} onChange={event=>{
       const selected=readinessScopes.find(([value])=>value===event.target.value);
       setScope(selected?.[0]??'');
      }}>
       {readinessScopes.map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select>
     </label>
     <p aria-live="polite">{readiness}</p>
     {scope===""&&nextField&&<button type="button" className="btn" onClick={()=>choices.current[nextField]?.focus()}>前往「{nextField}」</button>}
     {blockers.length>0&&<ul>
      {blockers.map(({field,state})=><li key={field}><button type="button" className="btn" onClick={()=>choices.current[field]?.focus()}>前往「{field}」</button>：{comparisonLabels[state]}</li>)}
     </ul>}
    </section>
    <label>
     交接清单文本
     <textarea readOnly rows={hasReconnect?15:11} value={checklist} style={{display:'block',width:'100%'}}/>
    </label>
    <section aria-label="清单基线比较">
     <button type="button" className="btn" onClick={()=>setBaseline(comparison.map(({state})=>state))}>
      {baseline===null?'固定当前清单为基线':'用当前清单替换基线'}
     </button>
     <div aria-live="polite">
      {baseline!==null&&(changes.length===0?<p>操作员标记与基线相同。</p>:<ul>
       {changes.map(({field,before,state})=><li key={field}>{field}：{comparisonLabels[before]} → {comparisonLabels[state]}</li>)}
      </ul>)}
     </div>
    </section>
   </section>
  </details>}
 </>;
}

function summarizeRead({row,state}:ReturnType<typeof selectDshConnection>):ReadSummary{
 if(!row)return {state,row:null};
 let origin='';
 try{const address=new URL(row.origin);if(['http:','https:'].includes(address.protocol))origin=address.origin;}
 catch{/* Keep the selection state when the address cannot be displayed. */}
 return {state,row:{origin,label:row.error||!row.origin?'配置损坏':row.enabled?'已启用':'已停用'}};
}

export default function DshSettings({node,disabled=false,onBusyChange}:{node:AgentNode;disabled?:boolean;onBusyChange?:(busy:boolean)=>void}){
 const {machineId,nodeId,adapter,executable}=node;
 const [url,setUrl]=useState(''),[token,setToken]=useState(''),[connection,setConnection]=useState<DshConnection|null>(null),[state,setState]=useState<DshSelectionState>('unconfigured'),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const source=JSON.stringify([machineId,nodeId,adapter,executable]);
 const [read,setRead]=useState<StatusRead>({source,revision:0,phase:'reading',last:null,recordKey:null});
 if(read.source!==source)setRead({source,revision:0,phase:'reading',last:null,recordKey:null});
 const {revision}=read,phase=read.source===source?read.phase:'reading';
 const last=read.source===source&&phase!=='confirmed'?read.last:null;
 const readOwner=useRef<symbol|null>(null),nextRecordKey=useRef(0);
 useLayoutEffect(()=>{
  readOwner.current=Symbol();
  return()=>{readOwner.current=null;};
 },[source,revision]);
 useEffect(()=>{onBusyChange?.(busy);},[busy,onBusyChange]);
 function apply(status:DshStatus,selected?:string|null){
  const value=selectDshConnection(status,node,selected??status.selectedConnectionId);
  setConnection(value.row);setState(value.state);setUrl(value.row?.origin?value.row.origin+'/':value.state==='unconfigured'?'http://127.0.0.1:3080/':'');
  const recordKey=value.row?.origin&&!value.row.error&&(value.state==='loaded'||value.state==='reload_required')?++nextRecordKey.current:null;
  return {value,recordKey};
 }
 useEffect(()=>{
  const owner=readOwner.current;
  const ownsRead=()=>owner!==null&&readOwner.current===owner;
  setConnection(null);setNotice('');setToken('');setUrl('');setBusy(false);
  void call<DshStatus>('dsh.status',{machineId,nodeId}).then(result=>{
   if(!ownsRead())return;
   const {value,recordKey}=apply(result);
   const last=summarizeRead(value);
   setRead(snapshot=>snapshot.source===source&&snapshot.revision===revision?{...snapshot,phase:'confirmed',last,recordKey}:snapshot);
  }).catch(()=>{
   if(ownsRead())setRead(value=>value.source===source&&value.revision===revision?{...value,phase:'failed'}:value);
  });
 },[source,revision]);
 const writable=phase==='confirmed'&&['unconfigured','loaded','reload_required'].includes(state);
 const recordKey=phase==='confirmed'?read.recordKey:null;
 async function save(toggle=false){
  if(busy||disabled||!writable||toggle&&!connection)return;
  const owner=readOwner.current;
  if(owner===null)return;
  setBusy(true);setNotice('');
  const address=toggle?connection!.origin:url;
  try{
   const origin=new URL(address).origin;
   setRead(value=>({...value,recordKey:null}));
   const result=await call<DshStatus>('dsh.configure',{machineId,nodeId,adapter,url:address,...(toggle?{enabled:!connection!.enabled}:{token})});
   if(readOwner.current!==owner)return;
   const matches=result.items.filter(row=>row.adapter===adapter&&row.origin===origin);if(matches.length!==1)throw Error('WRONG_TARGET');
   const selected=result.selectedConnectionId||dshConnectionIdentity(matches[0]!);if(selected!==dshConnectionIdentity(matches[0]!))throw Error('WRONG_TARGET');
   const {recordKey}=apply(result,selected);
   setRead(value=>value.source===source&&value.revision===revision&&value.phase==='confirmed'?{...value,recordKey}:value);
   setNotice('连接已保存。'+(matches[0]!.executable===executable?'当前节点使用这条连接。':'请重新扫描本机器后在对应节点接入；旧连接不会被删除。'));
  }catch{if(readOwner.current===owner)setNotice('保存结果未能完整核对，请刷新连接状态；不会自动重试或切换其他连接。');}
  finally{if(readOwner.current===owner){setToken('');setBusy(false);try{setUrl(new URL(address).origin+'/');}catch{/* Retain invalid user input for correction. */}}}
 }
 return <section className="settings-card network-relations settings-dsh" aria-labelledby="settings-dsh">
  <div className="settings-card-heading"><AgentIcon adapter={adapter}/><div><h2 id="settings-dsh">在 Bridge 中运行 DSH（可选）</h2><p>连接已运行的 {adapter==='dsh-desktop'?'Desktop':'Web'}，沿用原生登录、模型和权限。</p></div></div>
  <p className="settings-footnote">填写当前机器可访问的服务根地址和连接 token。HTTP 使用该机器的本机地址，token 仅保存在目标机器私有配置中。Desktop 需要开启原生浏览器访问，原生权限和问题仍在 DSH 界面处理。</p>
  <label className="settings-row">服务地址<input aria-label="DSH 服务地址" value={phase==='confirmed'?url:''} disabled={busy||disabled||!writable} onChange={event=>setUrl(event.target.value)}/></label>
  <label className="settings-row">连接 token<input aria-label="DSH 连接 token" type="password" autoComplete="off" value={phase==='confirmed'?token:''} disabled={busy||disabled||!writable} onChange={event=>setToken(event.target.value)}/></label>
  <div className="ssh-actions"><button className="btn primary" disabled={busy||disabled||!writable||!url} onClick={()=>void save()}>保存 DSH 连接</button><button className="btn" disabled={busy} onClick={()=>setRead(value=>({...value,revision:value.revision+1,phase:'reading'}))}>刷新连接状态</button></div>
  {phase==='reading'&&<p role="status">正在读取连接状态…</p>}
  {phase==='failed'&&<p role="status">{last?'连接状态刷新失败，当前状态未核实。':'初次读取连接状态失败，请刷新核对。'}</p>}
  {phase==='confirmed'&&<p role="status">{dshSelectionMessage[state]}</p>}
  {last&&<div>
   <p>上次确认的连接状态（历史记录，当前状态未核实）</p>
   <p>{last.state==='loaded'?'节点已加载这条连接。':last.state==='reload_required'?'节点尚未加载已保存的新连接。':dshSelectionMessage[last.state]}</p>
   {last.row&&<p>{last.row.origin?last.row.origin+' · ':''}{last.row.label}</p>}
  </div>}
  {phase==='confirmed'&&connection&&<div className="settings-row"><span>{connection.origin} · {connection.error?'配置损坏':connection.enabled?'已启用':'已停用'}</span><button className="btn" disabled={busy||disabled||!writable} onClick={()=>void save(true)}>{connection.enabled?'停用连接':'启用连接'}</button></div>}
  <p className="settings-footnote">这里显示 DSH 连接配置的读取状态。原会话读回需要实际观察记录。</p>
  <details>
   <summary>核对原会话读回</summary>
   <ul>
    <li>只有历史配置或本次读取失败时，将当前配置记为待核实。</li>
    <li>用已有的原会话标识核对读回记录，再比对当前配置与读回中都明确记录的机器、DSH 类型和服务地址。</li>
    <li>比对原记录与本次读回中的非敏感 DSH 安装和配置档标识。即使机器、类型、地址和会话标识相同，安装或配置档标识不同也记为不匹配；两项均一致才确认此项，缺少可比标识则记为待核实。只记录核对结果和差异字段。</li>
    <li>读回缺失、过期或无法确认会话标识时，记为待核实。有明确差异时，记录不匹配的字段。</li>
   </ul>
   <ReadbackRecord key={recordKey??'unconfirmed'} editable={recordKey!==null}/>
  </details>
  <p className="settings-footnote">停用保留历史和原请求。服务重启后若 token 变化，请更新原地址；更换服务地址会形成新连接。Desktop、Web 和 CLI 会话分别归属。</p>
  {phase==='confirmed'&&notice&&<p role="status">{notice}</p>}
 </section>;
}
