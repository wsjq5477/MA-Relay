const assert=require('node:assert/strict');
const path=require('node:path');
const {test}=require('node:test');
const {createHash,randomUUID}=require('node:crypto');
const {createRequire}=require('node:module');
process.env.TSX_TSCONFIG_PATH=path.resolve(__dirname,'../tsconfig.json');
const {require:requireTsx}=require('tsx/cjs/api');
const h=requireTsx('../src/independent-caller.ts',__filename);
const Panel=requireTsx('../src/IndependentCallerPanel.tsx',__filename).default;
const desktopRequire=createRequire(path.resolve(__dirname,'../package.json'));
const React=desktopRequire('react'),{renderToStaticMarkup}=desktopRequire('react-dom/server');
const agent=(id,other={})=>({agentId:id,kind:'native',name:id,purpose:'test',disabled:false,bindingStatus:'pinned',endpoint:{nodeId:id,endpointId:'endpoint-'+id,adapter:'codex',machineId:'local'},...other});
test('only pinned enabled native targets are offered; no self/implicit grant or extrapolation',()=>{
 const rows=[agent('self'),agent('codex'),agent('mcp',{kind:'mcp'}),agent('disabled',{disabled:true}),agent('unconfirmed',{bindingStatus:'confirmation-required'}),agent('missing',{endpoint:null})];
 assert.deepEqual(h.availableCallerTargets(rows,'self').map(a=>a.agentId),['codex']);
 assert.deepEqual(h.callerPolicy([],[]),{allowedAgentIds:[],operations:[]});
 assert.deepEqual(h.callerPolicy(['codex','codex'],['result','delegate','unknown']),{allowedAgentIds:['codex'],operations:['delegate','result']});
});
test('original operation receipt requires exact method, ID and complete canonical fingerprint',async()=>{
 const intent={method:'callers.configure',params:{operationId:randomUUID(),principalId:'p',expectedRevision:1,allowedAgentIds:['a'],operations:['delegate']}};
 const {teamOperationFingerprint}=requireTsx('../src/team-operation-proof.ts',__filename);
 const fp=await teamOperationFingerprint(intent.method,intent.params);
 const valid={state:'confirmed',operationId:intent.params.operationId,fingerprint:fp};
 assert.equal(await h.callerReceiptMatches(intent,valid),true);
 assert.equal(await h.callerReceiptMatches({...intent,params:{...intent.params,expectedRevision:2}},valid),false);
 assert.equal(await h.callerReceiptMatches({...intent,method:'callers.revoke'},valid),false);
 assert.equal(await h.callerReceiptMatches(intent,{...valid,operationId:'wrong'}),false);
 assert.equal(await h.callerReceiptMatches(intent,{state:'not_found'}),false);
 assert.deepEqual(h.readCallerIntent(JSON.stringify(intent)),intent);
 assert.throws(()=>h.readCallerIntent(JSON.stringify({method:'team.stopRun',params:{operationId:'x'}})));
 assert.equal(h.callerReceiptMethod(intent),'callers.operation');
 assert.equal(h.callerReceiptMethod({...intent,method:'agents.register'}),'agents.operation');
 assert.equal(createHash('sha256').update('fixture').digest('hex').length,64);
});
test('handoff uses existing stdio descriptor path only, rejects arbitrary env, token-bearing args, superseded receipts',()=>{
 const r={callerOperation:true,configurationState:'prepared',principalId:'p',contextId:'c',revision:1,configuration:{command:'C:\\Bridge\\AgentBridge.exe',args:['C:\\Bridge\\runtime\\mcp-client.cjs','C:\\Bridge\\node-contexts\\caller-c\\bridge-endpoint.json'],env:{ELECTRON_RUN_AS_NODE:'1'},secret:'NEVER-DISPLAY'},token:'SECRET'};
 const exportView=h.callerHandoff(r);
 assert.equal(exportView.descriptorPath,r.configuration.args[1]);
 assert.equal(JSON.stringify(exportView).includes('SECRET'),false);
 assert.equal(h.callerHandoff({...r,configurationState:'superseded'}),null);
 assert.equal(h.callerHandoff({...r,configuration:{...r.configuration,env:{...r.configuration.env,TOKEN:'secret'}}}),null);
 assert.equal(h.callerHandoff({...r,configuration:{...r.configuration,args:[...r.configuration.args,'secret']}}),null);
 assert.equal(h.callerHandoff({...r,configuration:{...r.configuration,args:['/tmp/program','/tmp/bridge-endpoint.json']}}),null);
});
test('initial UI is inert until real caller and directory snapshots are loaded',()=>{
 const rendered=renderToStaticMarkup(React.createElement(Panel));
 assert.match(rendered,/独立主 Agent 接入/);
 assert.match(rendered,/不会改变关系图的主节点/);
 assert.match(rendered,/不授权/);
 assert.match(rendered,/<button[^>]*disabled=""[^>]*>登记身份/);
 assert.doesNotMatch(rendered,/token|bridge-endpoint\.json/);
});
test('existing CallerService prepares distinct native snippets without graph mutation or dispatch',async t=>{
 const {fixture}=require('./interconnect-fixture.cjs');
 const {CallerService}=require('../electron/caller-service.cjs');
 const {nativeEntry}=require('../electron/mcp-config.cjs');
 const f=await fixture(t),target=await f.register(f.child);
 const originalGraph=structuredClone(f.network.network.collaboration);
 const svc=f.keep(new CallerService({directory:f.directory,agents:f.registry,network:f.network}));
 await svc.ready;
 const create=(method,params)=>svc.call(method,{...params,operationId:randomUUID()});
 const contexts=[];
 for(const externalKey of ['dsh-fixture','opendesk-fixture']){
   const identity=await f.admin('register',{kind:'mcp',externalKey,name:externalKey,purpose:'Controlled UI integration'});
   const caller=await create('callers.create',{agentId:identity.agentId,...h.callerPolicy([target.agentId],['delegate','result'])});
   const intent={method:'callers.openContext',params:{operationId:randomUUID(),principalId:caller.principalId}};
   const opened=await svc.call(intent.method,intent.params);
   const receipt=await svc.call('callers.operation',{operationId:intent.params.operationId});
   assert.equal(await h.callerReceiptMatches(intent,receipt),true);
   const view=h.callerHandoff(receipt.data);
   assert.ok(view);assert.equal(view.contextId,opened.contextId);
   const snippets=h.callerNativeSnippets(view);
   assert.deepEqual(snippets.dsh,[{insert:[nativeEntry('dsh',opened.configuration)]}]);
   assert.deepEqual(snippets.opendesk,{applications:{mcpmgr:{servers:[nativeEntry('opendesk',opened.configuration)]}}});
   contexts.push(view);
 }
 assert.notEqual(contexts[0].descriptorPath,contexts[1].descriptorPath);
 assert.deepEqual(f.network.network.collaboration,originalGraph);
 assert.equal(f.state.executions,0);
 assert.equal((await svc.call('callers.list')).items.length,2);
});
test('directory-specific intent keys never alias or migrate global intent; offline rendering disables actions',()=>{
 assert.equal(h.callerIntentKey(),h.independentCallerIntentKey);
 assert.notEqual(h.callerIntentKey('D:\\Bridge\\one'),h.callerIntentKey());
 assert.notEqual(h.callerIntentKey('D:\\Bridge\\one'),h.callerIntentKey('D:\\Bridge\\two'));
 assert.notEqual(h.callerIntentKey('a:b'),h.callerIntentKey('a%3Ab'));
 const rendered=renderToStaticMarkup(React.createElement(Panel,{directory:'/fixture/one',online:false}));
 assert.match(rendered,/后台离线/);
 assert.match(rendered,/<button[^>]*disabled=""[^>]*>刷新身份与授权/);
 assert.match(rendered,/<button[^>]*disabled=""[^>]*>登记身份/);
});
test('native registration is explicit; prior pinned bindings are not offered again',async()=>{
 const nodes=[{nodeId:'existing',name:'Codex',machineId:'m1',adapter:'codex'},{nodeId:'new',name:'Claude',machineId:'m2',adapter:'claude'}];
 assert.deepEqual(h.nativeRegistrationTargets(nodes,[agent('existing')]),[nodes[1]]);
 const intent={method:'agents.confirmEndpoint',params:{operationId:'receipt-1',agentId:'old',expectedRevision:1}};
 assert.deepEqual(h.readCallerIntent(JSON.stringify(intent)),intent);
 assert.equal(h.callerReceiptMethod(intent),'agents.operation');
 const html=renderToStaticMarkup(React.createElement(Panel,{nativeNodes:nodes}));
 assert.match(html,/登记原生执行目标（不授权）/);
 assert.match(html,/<button[^>]*disabled=""[^>]*>登记原生端点（不授权）/);
});

test('re-export handoff requires original principal, context and exact revision',()=>{
 const identity={principalId:'p',agentId:'p',enabled:true,grants:[],operations:[],revision:1};
 const ctx={contextId:'c',principalId:'p',enabled:true,revision:2};
 const result={callerOperation:true,configurationState:'prepared',principalId:'p',contextId:'c',revision:2,configuration:{command:'/bridge/AgentBridge',args:['/bridge/runtime/mcp-client.cjs','/bridge/caller-c/bridge-endpoint.json'],env:{ELECTRON_RUN_AS_NODE:'1'}}};
 assert.ok(h.callerExportHandoff(ctx,identity,result));
 assert.equal(h.callerExportHandoff(ctx,identity,{...result,revision:1}),null);
 assert.equal(h.callerExportHandoff(ctx,identity,{...result,principalId:'other'}),null);
 assert.equal(h.callerExportHandoff(ctx,identity,{...result,contextId:'other'}),null);
 assert.equal(h.callerExportHandoff({...ctx,enabled:false},identity,result),null);
 assert.equal(h.callerExportHandoff(ctx,{...identity,enabled:false},result),null);
 assert.equal(h.callerExportHandoff(ctx,identity,{...result,configurationState:'superseded'}),null);
});

test('caller identity is only enabled if the actual registry identity is still enabled',()=>{
 const principal={agentId:'shared',principalId:'shared',enabled:true,revision:1,operations:[],grants:[]};
 assert.equal(h.callerIdentityEnabled(principal,[agent('shared')]),true);
 assert.equal(h.callerIdentityEnabled(principal,[agent('different')]),false);
 assert.equal(h.callerIdentityEnabled(principal,[agent('shared',{disabled:true})]),false);
 assert.equal(h.callerIdentityEnabled({...principal,enabled:false},[agent('shared')]),false);
});

test('native host presets are just form data; a confirmed registration selects only the matching new MCP identity',()=>{
 assert.deepEqual(h.callerHostPresets.map(p=>p.key),['dsh','opendesk']);
 const p=h.callerHostPresets[0],intent={method:'agents.register',params:{operationId:'u',kind:'mcp',name:p.name,purpose:p.purpose,externalKey:p.externalKey}};
 const registered=agent('new',{kind:'mcp',name:p.name,purpose:p.purpose});
 assert.equal(h.registeredCallerSelection(intent,{agentId:'new'},[registered]),'new');
 assert.equal(h.registeredCallerSelection(intent,{agentId:'new'},[{...registered,agentId:'other-same-name'},registered]),'new');
 assert.equal(h.registeredCallerSelection(intent,{agentId:'new'},[{...registered,disabled:true}]),null);
 assert.equal(h.registeredCallerSelection(intent,{agentId:'different'},[registered]),null);
 assert.equal(h.registeredCallerSelection({...intent,params:{...intent.params,kind:'native'}},{agentId:'new'},[registered]),null);
 assert.equal(h.registeredCallerSelection(intent,{agentId:'new'},[{...registered,purpose:'unrelated'}]),null);
 assert.deepEqual(h.callerPolicy([],[]),{allowedAgentIds:[],operations:[]});
 const html=renderToStaticMarkup(React.createElement(Panel));
 assert.match(html,/预填不执行登记、不授权/);
 assert.match(html,/DSH 主 Agent/);
 assert.match(html,/OpenDesk 主 Agent/);
});

test('registered MCP identities remain visible as awaiting authorization, not as active or native targets',()=>{
 const rows=[agent('new',{kind:'mcp'}),agent('revoked',{kind:'mcp'}),agent('enabled',{kind:'mcp'}),agent('disabled',{kind:'mcp',disabled:true}),agent('native')];
 const callers=[{agentId:'revoked',enabled:false},{agentId:'enabled',enabled:true}];
 assert.deepEqual(h.pendingCallerIdentities(rows,callers).map(a=>a.agentId),['new']);
 const rendered=renderToStaticMarkup(React.createElement(Panel));
 assert.match(rendered,/class="independent-caller-register-grid"/);
 assert.match(rendered,/<select aria-label="主身份"/);
 assert.match(rendered,/<select aria-label="原生节点"/);
});
