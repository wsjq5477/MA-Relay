window.__ModuleLoader__.load({id:'dsh-agentbridge-workbench',factory(require){
  const React=require('react'),h=React.createElement
  const PANEL='agentbridge-workbench'
  const labels={pending:'待关联',queued:'排队',accepted:'已接收',running:'运行中',succeeded:'完成',failed:'失败',cancelled:'已取消',unknown:'待核对',rejected:'已拒绝'}
  const symbols={accepted:'接收',started:'启动',progress:'进展（细节未公开）',output:'输出',waiting:'等待交互',completed:'完成',failed:'失败',cancelled:'取消',unknown:'待核对',reconciled:'已对账','binding-observed':'原绑定已观察',tool:'工具事件'}
  const css=`
  .abw{--ab-line:color-mix(in srgb,currentColor 15%,transparent);--ab-muted:color-mix(in srgb,currentColor 62%,transparent);--ab-hover:color-mix(in srgb,currentColor 5%,transparent);--ab-accent:#3979ae;display:flex;flex-direction:column;height:100%;overflow:auto;padding:24px clamp(18px,4vw,44px);color:inherit;font:inherit;gap:17px}
  .abw *{box-sizing:border-box}.abw h1,.abw h2,.abw p{margin:0}.abw h1{font-size:25px;letter-spacing:-.5px;font-weight:650}.abw h2{font-size:15px;font-weight:600}.abw .muted{color:var(--ab-muted);font-size:12px}.abw .head,.abw .sectionhead,.abw .rowhead{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.abw .head{align-items:flex-start}.abw .brand{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--ab-muted);margin-bottom:3px}.abw button{font:inherit;color:inherit;background:transparent;border:1px solid var(--ab-line);border-radius:7px;padding:7px 12px;cursor:pointer}.abw button:hover{background:var(--ab-hover)}.abw button:focus-visible{outline:2px solid var(--ab-accent);outline-offset:2px}.abw button:disabled{opacity:.5;cursor:default}.abw .metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.abw .metric{border:1px solid var(--ab-line);border-radius:10px;padding:12px 15px}.abw .metric strong{font-size:26px;font-weight:620;display:block;line-height:1.35}.abw .grid{display:grid;grid-template-columns:minmax(200px,31%) minmax(0,1fr);gap:12px;align-items:start}.abw .box{border:1px solid var(--ab-line);border-radius:10px;min-width:0;padding:14px}.abw .agent,.abw .event{display:flex;gap:9px;align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--ab-line)}.abw .agent:last-child,.abw .event:last-child{border-bottom:0}.abw .dot{height:8px;width:8px;flex:none;margin-top:6px;border-radius:50%;background:#87919e}.abw .dot.live{background:#36a073}.abw .dot.busy{background:#d09836}.abw .agent-name{font-weight:550;font-size:13px;overflow-wrap:anywhere}.abw .task{width:100%;display:block;text-align:left;margin-top:8px;padding:11px 12px;border:1px solid var(--ab-line);border-radius:8px}.abw .task.selected{border-color:var(--ab-accent);background:color-mix(in srgb,var(--ab-accent) 8%,transparent)}.abw .badge{padding:3px 7px;border-radius:5px;font-size:11px;background:var(--ab-hover);white-space:nowrap}.abw .badge.running{background:#dbeafe;color:#1e40af}.abw .badge.succeeded{background:#dcfce7;color:#166534}.abw .badge.failed,.abw .badge.rejected{background:#fee2e2;color:#991b1b}.abw .badge.unknown,.abw .badge.wait{background:#fef3c7;color:#92400e}.abw .summary{margin-top:6px;font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}.abw .meta{display:flex;gap:12px;flex-wrap:wrap;margin-top:5px}.abw .empty,.abw .err{border:1px dashed var(--ab-line);border-radius:8px;padding:16px;font-size:13px}.abw .err{color:#be4e31;border-style:solid}.abw .events{margin-top:12px;max-height:340px;overflow:auto}.abw .event b{font-size:12px}.abw .result{white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;background:var(--ab-hover);border-radius:6px;font-size:13px;max-height:300px;overflow:auto}.abw .foot{font-size:12px;color:var(--ab-muted)}@media(max-width:720px){.abw{padding:14px}.abw .grid{grid-template-columns:1fr}.abw .metrics{gap:6px}.abw .metric{padding:9px}.abw .metric strong{font-size:21px}}
  `
  const ux=`
  .abw{width:100%;max-width:1440px;margin:0 auto;gap:20px;padding-block:30px;--ab-accent:#4d91c8}
  .abw .head p{margin-top:5px;font-size:13px}.abw .head h1{font-size:28px}.abw .brand{letter-spacing:.09em}.abw .metric{background:var(--ab-hover);padding:16px 18px}.abw .metric strong{margin-top:4px;font-size:30px}.abw .box{padding:17px}.abw .sectionhead{margin-bottom:10px}.abw h2{font-size:16px}.abw .connect-help{display:flex;align-items:flex-start;gap:14px;padding:20px 22px;border-radius:12px;border:1px solid color-mix(in srgb,#d99848 50%,transparent);background:color-mix(in srgb,#d99848 9%,transparent)}.abw .connect-help h2{font-size:17px;margin-bottom:5px}.abw .connect-help p{line-height:1.7;font-size:13px;color:inherit}.abw .connect-help .muted{margin-top:5px}.abw .connect-help .symbol{font-size:24px;line-height:1.3;color:#e6b269}.abw .guide-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:12px}.abw .primary{background:#245c87;color:white;border-color:#245c87}.abw .primary:hover{background:#1e527d}.abw .task-tools{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px}.abw .task-tools input,.abw .task-tools select{min-width:0;border:1px solid var(--ab-line);background:transparent;color:inherit;border-radius:7px;padding:8px; font:inherit;font-size:13px}.abw .task-tools input{flex:1 1 130px}.abw .task-tools option{background:Canvas;color:CanvasText}.abw .task-tools input:focus-visible,.abw .task-tools select:focus-visible{outline:2px solid var(--ab-accent)}.abw .err{color:inherit;border-color:#ce7447;background:color-mix(in srgb,#ce7447 12%,transparent)}.abw .empty{padding:20px;line-height:1.6}.abw .foot{line-height:1.65}
  @media(max-width:720px){.abw{padding:15px;gap:12px}.abw .metric{padding:8px}.abw .metric strong{font-size:22px}.abw .connect-help{padding:14px}.abw .head h1{font-size:23px}.abw .box{padding:12px}}
  `
  const fmt=t=>t?new Date(t).toLocaleString():'—'
  const age=(t,now)=>{const ms=Date.parse(now)-Date.parse(t);if(!Number.isFinite(ms)||ms<0)return '';const m=Math.floor(ms/60000);return m<1?'提交不到1分钟':m<60?'已提交 '+m+' 分钟':m<1440?'已提交 '+Math.floor(m/60)+' 小时 '+m%60+' 分钟':'已提交 '+Math.floor(m/1440)+' 天'}
  function Workbench({ctx}){
    const [data,setData]=React.useState(null),[error,setError]=React.useState(''),[selected,setSelected]=React.useState(''),[detail,setDetail]=React.useState(null),[detailErr,setDetailErr]=React.useState(''),[refresh,setRefresh]=React.useState(0),[live,setLive]=React.useState(true),[filter,setFilter]=React.useState('all'),[query,setQuery]=React.useState('')
    const rpc=(name,payload,signal)=>ctx.connection.rpc.call('/agentbridge-workbench',name,payload,signal)
    React.useEffect(()=>{
      const abort=new AbortController();let timer
      async function tick(){
        if(abort.signal.aborted)return
        if(typeof document!=='undefined'&&document.hidden){if(live)timer=setTimeout(tick,5000);return}
        try{const r=await rpc('snapshot',{},abort.signal);if(!abort.signal.aborted){if(!r.ok)throw Error(r.error?.message||'无法获取');setData(r.value);setError('')}}
        catch(e){if(!abort.signal.aborted){setData(null);setDetail(null);setError(String(e?.message||e))}}
        finally{if(!abort.signal.aborted&&live)timer=setTimeout(tick,5000)}
      }
      tick();return()=>{abort.abort();clearTimeout(timer)}
    },[ctx,refresh,live])
    const selectedRow=data?.tasks?.find(x=>x.delegationId===selected)
    React.useEffect(()=>{
      setDetail(null);setDetailErr('')
      if(!selected||!selectedRow)return
      let cursor=0,history=[],gap=false,timer
      const abort=new AbortController()
      async function tick(){
        if(abort.signal.aborted)return
        if(typeof document!=='undefined'&&document.hidden){if(live)timer=setTimeout(tick,5000);return}
        try{
          const r=await rpc('detail',{delegationId:selected,afterSeq:cursor},abort.signal)
          if(abort.signal.aborted)return
          if(!r.ok)throw Error(r.error?.message||'无法读取原任务')
          const x=r.value
          cursor=x.cursor;gap=gap||Boolean(x.cursorGap);history=[...history,...(x.events||[])].slice(-150)
          setDetail({...x,events:history,cursorGap:gap});setDetailErr('')
          if(live)timer=setTimeout(tick,x.hasMore?1000:5000)
        }catch(e){if(!abort.signal.aborted){setDetail(null);setDetailErr(String(e?.message||e));if(live)timer=setTimeout(tick,5000)}}
      }
      tick();return()=>{abort.abort();clearTimeout(timer)}
    },[ctx,selected,Boolean(selectedRow),live,refresh])
    const tasks=data?.tasks||[],agents=data?.agents||[],running=tasks.filter(t=>t.live&&['queued','accepted','running'].includes(t.status)).length
    const shown=tasks.filter(t=>(filter==='all'||(filter==='active'&&t.live&&['queued','accepted','running'].includes(t.status))||(filter==='waiting'&&t.live&&t.waiting)||(filter==='finished'&&t.live&&['succeeded','failed','cancelled','rejected'].includes(t.status))||(filter==='unknown'&&!t.live))&&[t.name,t.machine,t.summary,t.taskId].some(v=>String(v||'').toLowerCase().includes(query.trim().toLowerCase())))
    const waiting=tasks.filter(t=>t.live&&t.waiting).length
    const badge=(s,w)=>h('span',{className:'badge '+(w?'wait':s)},w?'等待'+(w==='permission'?'授权':'输入'):(labels[s]||'未知'))
    const metric=(label,value)=>h('div',{className:'metric'},h('div',{className:'muted'},label),h('strong',null,value))
    return h('main',{className:'abw'},h('style',null,css+ux),
      h('header',{className:'head'},h('div',null,h('div',{className:'brand'},'AgentBridge / Workbench'),h('h1',null,'协作工作台'),h('p',{className:'muted'},'当前 DSH 获准的 Agent 和原委派任务 · 原始事件实时读取')),h('div',null,h('button',{onClick:()=>setLive(x=>!x)},live?'暂停实时刷新':'继续实时刷新'),' ',h('button',{onClick:()=>setRefresh(x=>x+1)},'刷新'),' ',h('button',{onClick:()=>ctx.layout.selectPanel(null)},'返回对话'))),
      error?h('section',{className:'connect-help',role:'alert'},h('span',{className:'symbol','aria-hidden':true},'!'),h('div',null,h('h2',null,'尚未取得 AgentBridge 连接'),h('p',null,error),h('p',{className:'muted'},'先在 AgentBridge 为此 DSH 配置并授权 MCP，再回工作台刷新。不会读取其他调用方的任务。'),h('div',{className:'guide-actions'},h('button',{className:'primary',onClick:()=>{try{ctx.layout.selectPanel('plugins')}catch{setError('此 DSH 未提供插件管理面板，请在原生配置中接入 AgentBridge MCP。')}}},'打开插件管理'),h('button',{onClick:()=>setRefresh(x=>x+1)},'重新检查')))):null,
      h('div',{className:'metrics'},metric('已授权目标',data?agents.length:'—'),metric('已核验在途任务',data?running:'—'),metric('等待交互',data?waiting:'—')),
      h('div',{className:'grid'},
        h('section',{className:'box','aria-label':'Agent 连接'},h('div',{className:'sectionhead'},h('h2',null,'已连接 Agent'),h('span',{className:'muted'},data?.fetchedAt?'更新 '+new Date(data.fetchedAt).toLocaleTimeString():'等待读取')),
          agents.length?agents.map(a=>h('div',{className:'agent',key:a.nodeId},h('span',{className:'dot '+(a.busy?'busy':a.state==='connected'?'live':'')}),h('div',null,h('div',{className:'agent-name'},a.name),h('div',{className:'muted'},a.machine,' · ',a.busy?'忙碌':a.state==='connected'?'在线':a.state)))):h('p',{className:'empty'},data?'暂无获准 Agent。':'连接未读取。')),
        h('section',{className:'box','aria-label':'原任务列表'},h('div',{className:'sectionhead'},h('h2',null,'我的委派'),h('span',{className:'muted'},data?('显示 '+shown.length+' / 已读 '+tasks.length+' / 台账 '+data.ledgerTotal):'未读取')),
          data?.limited?h('p',{className:'muted'},'仅展示有限记录；统计只计当前可见任务。'):null,
          data&&tasks.length?h('div',{className:'task-tools'},h('input',{type:'search',value:query,onChange:e=>setQuery(e.target.value),placeholder:'搜索任务、Agent 或机器','aria-label':'搜索任务'}),h('select',{value:filter,onChange:e=>setFilter(e.target.value),'aria-label':'按任务状态筛选'},...Object.entries({all:'全部状态',active:'运行/排队',waiting:'等待交互',finished:'已结束',unknown:'待核对'}).map(([v,l])=>h('option',{key:v,value:v},l)))):null,
          shown.length?shown.map(t=>h('button',{type:'button',className:'task '+(selected===t.delegationId?'selected':''),key:t.delegationId,onClick:()=>setSelected(t.delegationId)},h('div',{className:'rowhead'},h('b',null,t.name,' · ',t.machine),t.live?badge(t.status,t.waiting):h('span',{className:'badge unknown'},'台账 '+(labels[t.ledgerState]||'待核对'))),h('div',{className:'summary'},t.summary||'原任务 '+(t.taskId||t.delegationId)),h('div',{className:'meta muted'},...[fmt(t.createdAt),t.readError?'实时读取失败':t.live?'原任务已核对':'未确认实时状态',t.live&&['queued','accepted','running'].includes(t.status)?age(t.createdAt,data?.fetchedAt):'',t.errorCode?'错误码 '+t.errorCode:'',t.errorHint||'',t.waitingSummary||''].filter(Boolean).map((v,i)=>h('span',{key:i},v))))):h('p',{className:'empty'},data?(tasks.length?'没有符合当前筛选的任务。':'暂无该连接的委派。从原 DSH 对话发起任务后会在这里显示。'):'任务尚未读取。')
        )
      ),
      selected&&selectedRow?h('section',{className:'box','aria-label':'任务详情'},h('div',{className:'sectionhead'},h('h2',null,'原任务详情'),h('button',{onClick:()=>setSelected('')},'关闭')),
        detailErr?h('p',{className:'err'},detailErr):null,
        detail?h(React.Fragment,null,h('p',{className:'summary'},detail.summary||detail.taskId||selected),h('p',{className:'meta muted'},'状态：',detail.live?(labels[detail.status]||'未知'):'未确认 · 业务验收尚未判断',detail.waiting?'等待用户交互':''),detail.waitingSummary?h('p',{className:'summary'},detail.waitingSummary):null,detail.errorCode?h('p',{className:'err'},'原任务错误：',detail.errorCode,detail.errorPhase==='before_execution'?' · 执行前':detail.errorPhase==='execution'?' · 执行中':'',detail.errorHint?' · '+detail.errorHint:''):null,h('p',{className:'muted'},'原事件 '+detail.cursor+(detail.cursorGap?' · 存在缺口':'')+(detail.hasMore?' · 正在补读':'')),detail.eventsSupported?h('div',{className:'events'},detail.events.map(e=>h('div',{className:'event',key:e.seq},h('span',{className:'muted'},'#'+e.seq),h('div',null,h('b',null,symbols[e.kind]||e.kind),h('span',{className:'muted'},' · '+fmt(e.timestamp)),e.text?h('p',{className:'summary'},e.text):null,e.errorCode?h('p',{className:'err'},'错误码 '+e.errorCode,e.errorHint?' · '+e.errorHint:''):null,e.truncated?h('p',{className:'muted'},'内容已截断'):null)) )):h('p',{className:'muted'},'原后台事件不可读。'),detail.resultMessage?h('div',null,h('h2',null,'执行结果'),h('pre',{className:'result'},detail.resultMessage)):null):h('p',{className:'muted'},'正在读取原任务…')):null,
      h('p',{className:'foot'},'工作台只读，不会提交、重发、批准或取消任务。原 Agent 对话仍是指挥入口；任务完成不等于业务验收。')
    )
  }
  const inject=['slots','locale','connection','layout']
  function apply(ctx){
    ctx.effect(()=>ctx.locale.register('agentbridgeWorkbench',{zh:{panel:'AgentBridge 工作台'},en:{panel:'AgentBridge workbench'}}),'AgentBridge workbench locale')
    const t=ctx.locale.bind('agentbridgeWorkbench')
    ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:PANEL,locale:'agentbridgeWorkbench',inject:()=>({})},()=>h(Workbench,{ctx})))
    ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id:PANEL,order:20,label:()=>t('panel'),locale:'agentbridgeWorkbench'},({size=18})=>h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,'aria-hidden':true},h('rect',{x:3,y:3,width:7,height:7,rx:1.5}),h('rect',{x:14,y:14,width:7,height:7,rx:1.5}),h('path',{d:'M7 10v7h7M10 7h7v7'}))))
  }
  return {inject,apply,Workbench}
}})
