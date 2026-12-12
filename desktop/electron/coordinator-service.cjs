const { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } = require('node:fs');
const { resolve } = require('node:path');
const os = require('node:os');
const { HostConnection, distributions } = require('./rpc.cjs');
const { ClaudeHost } = require('./claude-host.cjs');
const { AgentNetwork } = require('./agent-network.cjs');
const { MachineHost } = require('./machine-host.cjs');
const { workerRuntime } = require('./worker-runtime.cjs');
const { recoverJournal } = require('./pending-journal.cjs');
const {digest}=require('./graph-layout.cjs');
const { GraphOperationJournal } = require('./graph-operations.cjs');
const {isSshTransition}=require('./ssh-state.cjs');
const { supportsTeamCollaboration, connectionCapabilities, isCollaborationCapabilityRejection } = require('./builtin-adapters.cjs');
const teamMethods=new Set([...require('./team-context-transfers.cjs').methods,'team.contextPacket','team.materials','team.stopRun','team.configureAutomation','team.wake','team.tasks',...require('./team-work.cjs').taskMethods,'team.snapshot','team.operation','team.registerAgent','team.disableAgent','team.createTeam','team.createRun','team.context','team.messages','team.postMessage','team.document','team.writeDocument','team.revokeMember','team.pause','team.closeRun','team.connect','team.execute','team.refresh']);
const machineWrites=new Set(['machine.updateSsh','machine.remove','machine.restore','machine.disconnect','machine.reconnect','machine.maintainDaemon']);
const sshMethods = new Set(['machine.createSshDraft','credential.provide','machine.testSsh','machine.trustHost','machine.connectSsh','machine.reconnect','machine.disconnect','machine.daemonPreview','machine.maintenanceBlockers','machine.queryBlockedOperation','machine.confirmMaintenanceNotRun']);
const methods = new Set(['dsh.status','dsh.configure','mcp.status','mcp.install','mcp.remove','mcp.export','mcp.revoke','mcp.probe','snapshot','discover','ipc','environment','attachNode','manageNode','nodeOperation','nodeRequest','connectionPolicies','saveConnectionPolicy','decideConnection','connectionPolicyOperation','relations','saveCollaboration','collaboration','collaborationOperation','graphLayout','saveGraphLayout','graphLayoutOperation','graphPending','machine.operation',...machineWrites,...sshMethods,...teamMethods]);
methods.add('customRuntime.create');
for(const method of require('./agent-directory.cjs').methods)methods.add(method);
for(const method of require('./caller-service.cjs').methods)methods.add(method);
for(const method of require('./browser-management.cjs').methods)methods.add(method);
// SSH state is a complete observation: absent errors revoke cached failures.
methods.add('relationRecovery.inspect');methods.add('relationRecovery.confirm');
// A live transport must not hide a failed business snapshot (e.g. RPC timeout).
function mergeSshState(machine, state, snapshot = false) {
  if (!state) return machine;
  const snapshotOnline = machine.online;
  const snapshotError = snapshot && snapshotOnline === false && !isSshTransition(state.stage) ? machine.error : undefined;
  delete machine.probe;
  Object.assign(machine, state);
  delete machine.error;
  if(typeof state.objectRoutingSupported==='boolean')machine.objectRoutingSupported=state.objectRoutingSupported;
  delete machine.connectionError;
  if(!state.installProgress)delete machine.installProgress;
  if(!state.progressWarning)delete machine.progressWarning;
  if (state.connectionError?.message || state.error || snapshotError) machine.error = state.connectionError?.message || state.error || snapshotError;
  if (state.connectionError) machine.connectionError = state.connectionError;
  if (snapshot) machine.online = state.online && snapshotOnline;
  return machine;
}
function projectSshNodes(nodes,machines){
  return nodes.map(node=>{
    const machine=machines.find(m=>m.machineId===node.machineId);
    if(machine?.kind!=='ssh')return node;
    const connectionState=machine.stage||machine.connectionState;
    if(isSshTransition(connectionState)||machine.connectionError){
      return {...node,online:false,available:false,connectionState,error:machine.error,
        errorCode:machine.connectionError?.code,status:machine.connectionError?.code==='SSH_DAEMON_UPGRADE_REQUIRED'?'upgrade_required':'offline'};
    }
    return node;
  });
}
// On a Linux desktop the coordinator process itself runs beside the native
// products, so the local machine can manage MCP configuration directly. The core
// Bridge host (dist/desktop-host.js) owns execution and has no mcp.* methods, so
// Native context creation and scope injection keep the existing core host. The
// same local MachineHost owns MCP and browser contexts, and merges observations;
// no second broker or router is created. WSL keeps its existing remote path.
const localMcpMethods = new Set(['mcp.status','mcp.install','mcp.export','mcp.remove','mcp.revoke','mcp.probe']);
function localMcpHost(options) {
  if(options.legacy){
    const native=options.legacy,local=new MachineHost({...options,directory:resolve(options.directory,'local')});
    return {
      async call(method,params={}) {
        if(localMcpMethods.has(method)||require('./browser-management.cjs').methods.has(method)||method==='snapshot'||method==='ipc'||method==='customRuntime.create'||
          method==='context'&&(require('./adapter-identity.cjs').isBrowser(params)||require('./custom-runtime.cjs').isCustomRuntime(params.executable)))return local.call(method,params);
        if(method==='discover'){
          await local.browserManagement?.restore().catch(()=>{});
          const discovered=await native.call(method,params);
          return {...discovered,items:[...discovered.items,...local.customRuntimes.list().map(item=>({...item,executionSupported:true})),...await require('./browser-discovery.cjs').discoverBrowsers(local.browser)]};
        }
        return native.call(method,params);
      },
      setCollaboration(handler){local.setCollaboration(handler);},
      close(){return local.close();}
    };
  }
  const { McpIntegration } = require('./mcp-integration.cjs');
  const { CollaborationBroker } = require('./collaboration-broker.cjs');
  const directory = resolve(options.directory, 'local');
  const broker = new CollaborationBroker(directory, (...args) => {
    if (args[0].externalConnectionId) mcp.authorize(args[0]);
    if (!options.collaboration) throw Object.assign(new Error('主 Agent 协作通道未连接。'), {code: 'COLLABORATION_OFFLINE'});
    return options.collaboration(...args);
  });
  const mcp = new McpIntegration({...options, directory, home: options.home || os.homedir()}, broker);
  const ready = mcp.restore();
  ready.catch(() => {});
  return {
    async call(method, params) {
      if (!localMcpMethods.has(method)) throw Object.assign(new Error('本地 MCP 主机不处理该请求。'), {code: 'DESKTOP_METHOD'});
      if (method === 'mcp.remove') await ready.catch(() => {});
      else await ready;
      return mcp.call(method, params);
    },
    setCollaboration(handler) { options.collaboration = handler; },
    close() { broker.close(); },
  };
}
function createCoordinatorService(options) {
  const platform = options.platform || process.platform;
  let host, ssh=options.ssh;
  let teams,teamBroker,teamEngine,teamTimer,teamReady=Promise.resolve(),agentDirectory,callerController;
  function directoryService(){
    if(!agentDirectory)agentDirectory=new (require('./agent-directory.cjs').AgentDirectory)({directory:options.directory,network:connection()});
    return agentDirectory;
  }
  function callerService(){
    if(!callerController){
      installAdmissionChecks();
      callerController=new(require('./caller-service.cjs').CallerService)({directory:options.directory,agents:directoryService(),network:connection()});
    }
    return callerController;
  }
  const teamInvocation=Symbol('teamInvocation');
  const graphJournal=new GraphOperationJournal(options.directory,{nodeConflict:(params,row)=>connection().managementBlocks?.(row,params)??true,relationConflict:(params,row)=>connection().relationManagementBlocks?.(row,params)??true});
  async function teamRead(params){
    const reply=await call({method:'ipc',params});
    if(!reply.ok)throw Object.assign(Error('原执行或控制收据尚无法核对。'),{code:reply.error.code});
    return reply.result;
  }
  function installAdmissionChecks(){
    connection().options??={};
    connection().options.admissionCheck=machine=>{if(graphJournal.pending().some(r=>r.lane==='machine'&&r.params.machineId===machine.machineId))throw Object.assign(Error('原机器维护尚未确认，请查询原操作。'),{code:'DESKTOP_UNCONFIRMED'});};
    connection().options.executionAdmissionCheck=(machine,instance,params)=>{
      if(params.teamScope)teamService().admit(params.teamScope,instance.nodeId);
      if(graphJournal.pending().some(row=>connection().managementBlocks?.(row,{...params,machineId:machine.machineId,nodeId:instance.nodeId,agentId:instance.instanceId,workspace:instance.workspace})))throw Object.assign(Error('原管理操作影响这个执行资源，请查询原操作；独立节点仍可使用。'),{code:'DESKTOP_UNCONFIRMED',executionNotDispatched:true});
      if(read('pending.json',[]).some(row=>['pending','unknown'].includes(row.state)&&
        connection().pendingBlocks?.(row,{machineId:machine.machineId,agentId:instance.instanceId})&&
        !(row.id===journalKey(params)&&row.machineId===machine.machineId)))throw Object.assign(Error('这个执行资源有未确认操作，请查询原请求；独立节点仍可使用。'),{code:'DESKTOP_UNCONFIRMED',executionNotDispatched:true});
    };
  }
  function teamService(){
    if(teams)return teams;
    const {TeamSpace}=require('./team-space.cjs');
    const {CollaborationBroker}=require('./collaboration-broker.cjs');
    teamBroker=new CollaborationBroker(resolve(options.directory,'team-connections'),(scope,name,args)=>teamService().tool(scope.teamSessionId,name,args));
    teams=new TeamSpace({directory:options.directory,
      validateNode:nodeId=>{const n=connection().node(nodeId);if(!n.connected||n.removed||!n.executionSupported)throw Object.assign(Error('请先接入一个支持执行的原生节点。'),{code:'TEAM_NODE'});return n;},
      configure:session=>teamBroker.configure('team-'+session.sessionId,{teamSessionId:session.sessionId,nodeId:'external',parentRequestId:session.sessionId}),
      execute:async attempt=>{
        const reply=await call({method:'nodeRequest',params:{op:attempt.resumeConversationId?'continue':'submit',...(attempt.resumeConversationId?{conversationId:attempt.resumeConversationId}:{}),nodeId:attempt.nodeId,requestId:attempt.requestId,message:attempt.message,teamScope:attempt.teamScope},[teamInvocation]:true});
        if(!reply.ok){const row=read('pending.json',[]).find(r=>r.id===attempt.requestId);throw Object.assign(Error(reply.error.message),{code:reply.error.code,executionNotDispatched:row?.state==='rejected'||!row});}
        return reply.result;
      },
      conversation:attempt=>{const n=connection().node(attempt.nodeId);return connection().call('ipc',{op:'conversation',machineId:n.machineId,conversationId:attempt.conversationId});},
      query:attempt=>{const n=connection().node(attempt.nodeId);return teamRead({op:'request',machineId:n.machineId,requestId:attempt.requestId});},
      cancel:async attempt=>{
        const n=connection().node(attempt.nodeId);
        const reply=await call({method:'ipc',params:{op:'cancel',machineId:n.machineId,taskId:attempt.cancellation.taskId,operationId:attempt.cancellation.operationId}});
        if(!reply.ok)throw Object.assign(Error('原取消操作尚未确认，请查询原操作。'),{code:reply.error.code});
        return reply.result;
      },
      cancellation:attempt=>{const n=connection().node(attempt.nodeId);return teamRead({op:'operation',machineId:n.machineId,taskId:attempt.cancellation.taskId,operationId:attempt.cancellation.operationId});}
    });
    teamEngine=new (require('./team-automation.cjs').TeamAutomation)(teams);
    teamTimer=setInterval(()=>{void teamReady.then(()=>teamEngine.tick()).catch(()=>{});},options.teamTickMs||2000);teamTimer.unref?.();
    teamReady=teams.restoreConnections();
    void teamReady.catch(()=>{});
    return teams;
  }
function dataFile(name) {
  const folder = options.directory;
  mkdirSync(folder, { recursive: true });
  return resolve(folder, name);
}
const payloadDigest=params=>digest({...params,machineId:undefined});
function journalParams(params){
  if(params?.op!=='reply'||params.reply?.action!=='form')return params;
  return {...params,reply:{...params.reply,answer:Object.fromEntries(Object.keys(params.reply.answer||{}).map(key=>[key,'[redacted]']))}};
}
function journalResult(row,result){return row.op==='reply'&&row.params.reply?.action==='form'?{operationId:result?.operationId,state:result?.state,data:{redacted:true}}:result;}
function read(name, fallback) {
  try {
    const value=JSON.parse(readFileSync(dataFile(name),"utf8"));
    if(name==='pending.json'&&Array.isArray(value)){let changed=false;for(const row of value)if(row.op==='reply'&&row.params?.reply?.action==='form'&&!row.payloadFingerprint){row.payloadFingerprint=payloadDigest(row.params);row.params=journalParams(row.params);if(row.result)row.result=journalResult(row,row.result);changed=true;}if(changed)write(name,value);}
    return value;
  } catch(error) {
    if(name==='pending.json'&&error.code!=='ENOENT')throw Object.assign(Error('原操作台账无法读取或保存，保留占位并停止新提交。'),{code:'DESKTOP_JOURNAL_INVALID'});
    return fallback;
  }
}
function write(name, value) {
  const file = dataFile(name),
    tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(tmp, file);
}
function settings() {
  return read("desktop.json", {
    theme: "system",
    distribution: "",
    directory: "",
  });
}
function hostPath() {
  return options.packaged
    ? resolve(options.resourcesPath, "bridge/dist/desktop-host.js")
    : resolve(__dirname, "../../dist/desktop-host.js");
}
function connection() {
  if (host) return host;
  if (options.network) return (host = options.network);
  const networkFile=resolve(options.directory,'agent-network.json');
  if(existsSync(networkFile))require('./relation-state.cjs').loadRelationState(JSON.parse(readFileSync(networkFile,'utf8')));
  const { SshManager } = require('./ssh-host.cjs');
  const register = machine => {
    const existing = host.catalog.machines.find(m => m.machineId === machine.machineId);
    if (existing) Object.assign(existing, machine); else host.catalog.machines.push(machine);
    host.save();
  };
  ssh = new SshManager({directory: options.directory, coordinatorId: options.coordinatorId,
    packageDirectory: options.packageDirectory, onMachine: register,
    reserveAutomaticUpgrade(machineId){
      if(!host||host.machineLocks.has(machineId)||read('pending.json',[]).some(row=>['pending','unknown'].includes(row.state)&&(!row.machineId||row.machineId===machineId))||graphJournal.pending().some(row=>(row.lane==='node'||row.lane==='machine'&&row.method!=='machine.reconnect')&&(!row.params?.machineId||row.params.machineId===machineId)))return null;
      const machine=host.catalog.machines.find(row=>row.machineId===machineId);
      if(!machine||host.catalog.instances.some(row=>row.machineId===machineId&&(host.nodeJobs.has(row.nodeId)||host.locks.has(require('./machine-router.cjs').workspaceKey(machine,row.workspace||'')))))return null;
      host.machineLocks.add(machineId);return ()=>host.machineLocks.delete(machineId);
    },
    onSnapshot:(machineId,snapshot)=>{const machine=host.machine(machineId);host.importSnapshot(machine,snapshot);host.cache.set(machineId,snapshot);host.retryAfter.delete(machineId);},
    onChange: (_state,meta) => { if (!host) return;
      const previous=structuredClone(host.catalog.machines);
      try{for (const state of ssh.states()) {
        const machine = host.catalog.machines.find(m => m.connectionId === state.connectionId);
        if (machine) mergeSshState(machine, state);
      } if(!meta?.progressOnly)host.save();}
      catch(error){host.catalog.machines=previous;throw error;}
    }});
  host = new AgentNetwork({ directory: options.directory, platform: platform, agentDirectory:()=>directoryService(),
    preferences: settings, distributions,
    createHost: machine => machine.kind === 'ssh' ? ssh.host(machine)
      : machine.kind === 'windows' ? new MachineHost({directory: resolve(options.directory,'windows'),
        enableBrowser:true,
        legacy: new ClaudeHost({directory: resolve(options.directory,'windows')}),
        openCode: directory => new HostConnection(hostPath(), {directory,native:true,leaf:true,runtime:workerRuntime(resolve(options.directory,'windows'))})})
      : (() => {
        const exec = new HostConnection(hostPath(), {native: platform !== 'win32',distribution: machine.distribution,
          bootstrapPath: existsSync(resolve(__dirname,'../../bootstrap.sh')) ? resolve(__dirname,'../../bootstrap.sh') : resolve(__dirname,'bootstrap.sh'),
          directory: (!settings().distribution || settings().distribution === machine.distribution) ? settings().directory : ''});
        if (machine.kind === 'wsl' || machine.distribution) return exec;
        // The local Linux machine: MCP management runs in this process, execution
        // keeps the existing core host. MCP failures never fall back to execution.
        return localMcpHost({...options,legacy:exec,enableBrowser:true,
          openCode:directory=>new HostConnection(hostPath(),{directory,native:true,leaf:true,runtime:workerRuntime(resolve(options.directory,'local'))})});
      })()
  });
  void ssh.start();
  return host;
}
const mutating = new Set(["submit", "continue", "verify", "reply", "cancel", "session.close"]);
function journalKey(params) {
  return params.requestId || params.operationId || params.reply?.operationId;
}
function operation(name, params, state, result) {
  const rows = read("pending.json", []);
  const key = journalKey(params);
  if (!key) return;
  const index = rows.findIndex((r) => r.id === key && r.machineId === params.machineId);
  const row = {
    id: key,
    op: name,
    params:journalParams(params),
    payloadFingerprint:payloadDigest(params),
    machineId: params.machineId,
    state,
    time: new Date().toISOString(),
    ...(result ? {result:journalResult({op:name,params},result)} : {}),
  };
  if (index >= 0) rows[index] = row;
  else rows.push(row);
  write(
    "pending.json",
    rows
      .filter((r) => ["pending", "unknown"].includes(r.state))
      .concat(
        rows
          .filter((r) => !["pending", "unknown"].includes(r.state))
          .slice(-100),
      ),
  );
}
function settleOperation(id, result, machineId, retained) {
  const rows = read("pending.json", []);
  const row = rows.find((r) => r.id === id && r.machineId === machineId);
  if (!row) return;
  if(['cancel','reply','session.close'].includes(row.op)){
    if(result?.operationId!==id||!['confirmed','rejected'].includes(result.state))return;
    const receivedTask=result.taskId||result.data?.taskId,originalTask=row.params.taskId||row.params.reply?.taskId;
    if(receivedTask&&receivedTask!==originalTask)return;
  }else if(result?.reconciliation==='original daemon rejection verified'){
    if(result.state!=='rejected'||result.requestId!==id||result.machineId!==machineId||!connection().undispatchedRejection?.(row))return;
    if(retained&&retained.id===id&&retained.machineId===machineId&&payloadDigest(retained.params)===payloadDigest(row.params)){
      row.time=retained.time;row.params=retained.params;
    }
  }else if(!result?.taskId||result.requestId!==id||(result.machineId&&result.machineId!==machineId))return;
  row.state = ["unknown","rejected"].includes(result?.state) ? result.state : "confirmed";
  row.result = journalResult(row,result);
  write("pending.json", rows);
}
let recoveringJournal;
function recoverPending() {
  if (recoveringJournal) return recoveringJournal;
  recoveringJournal = recoverJournal(read("pending.json", []),
    (method, params) => connection().call(method, params),
    (original, state, result) => {
      const rows = read("pending.json", []);
      const row = rows.find(r => r.id === original.id && r.machineId === original.machineId);
      // A concurrent submission/query may already have updated this receipt.
      if (!row || !["pending", "unknown"].includes(row.state) || row.time !== original.time
        || JSON.stringify(row.params) !== JSON.stringify(original.params)) return false;
      if (['original daemon rejection verified','original undispatched node intent and rejection verified','original undispatched node intent and runtime rejection verified','original undispatched local network persistence failure verified'].includes(result?.reconciliation)
        && !connection().undispatchedRejection?.(row)) return false;
      Object.assign(row, { state, result:journalResult(row,result), reconciledAt: new Date().toISOString() });
      write("pending.json", rows);
      return true;
    }, row => connection().machine(row.machineId).kind === "wsl",
    (row,error) => connection().undispatchedRejection?.(row,error)
  ).finally(() => { recoveringJournal = null; });
  return recoveringJournal;
}
async function call(input) {
  try {
    if (
      !input ||
      !methods.has(input.method) ||
      !input.params ||
      typeof input.params !== "object" ||
      JSON.stringify(input).length > 1048576
    )
      throw new Error("桌面请求不合法");
    if(input.method==='attachNode')input={...input,method:'manageNode',params:{...input.params,action:'attach',operationId:require('node:crypto').randomUUID()}};
    if(['relationRecovery.inspect','relationRecovery.confirm'].includes(input.method)){
      if(host){
        const prior=host.network?.relationRecoveryOperations?.find(op=>op.operationId===input.params.operationId);
        if(input.method==='relationRecovery.confirm'&&input.params.confirm===true&&prior?.sourceDigest===input.params.sourceDigest)return {ok:true,result:prior};
        throw Object.assign(Error('网络已载入，请重新检查当前关系。'),{code:'RELATION_RECOVERY_BLOCKED'});
      }
      const recovery=require('./relation-recovery.cjs');
      return {ok:true,result:input.method.endsWith('.inspect')?recovery.inspect(options.directory):recovery.recover(options.directory,input.params)};
    }
    connection();
    connection().options??={};
    connection().options.agentDirectory=()=>directoryService();
    connection().options.teamTool=(scope,name,args,sourceMachine)=>teamService().nativeTool(scope,name,args,sourceMachine);
    if(input.params.teamScope&&input[teamInvocation]!==true)throw Object.assign(Error('小队执行身份必须由后台派生。'),{code:'TEAM_FORBIDDEN'});
    if(teamMethods.has(input.method)){const service=teamService();await teamReady;return {ok:true,result:await service.call(input.method,input.params)};}
    installAdmissionChecks();
    if(require('./agent-directory.cjs').methods.has(input.method))return {ok:true,result:await directoryService().call(input.method,input.params)};
    if(require('./caller-service.cjs').methods.has(input.method))return {ok:true,result:await callerService().call(input.method,input.params)};
    const machineDispatch=async(method,params)=>{
      if(!ssh)throw Object.assign(Error('当前后台未启用 SSH 连接管理。'),{code:'INVALID_INPUT'});
      if(method==='machine.operation'){
        const receipt=await ssh.call(method,params);
        const result=connection().finalizeMachine(receipt);
        if(result.state==='confirmed'&&result.data?.action==='reconnect')await ssh.resumeConnection(result.data.connectionId,result.data.revision,result.operationId);
        return result;
      }
      const c=ssh.find(params),machineId=c.machineId;
      if(machineId&&connection().machineLocks.has(machineId))throw Object.assign(Error('机器连接正在变更。'),{code:'MACHINE_BUSY'});
      if(machineId)connection().machineLocks.add(machineId);
      try{
        // Reconnect restores observations, so it remains available for unknown work.
        if(!['machine.reconnect','machine.restore'].includes(method)&&machineId){
          if(read('pending.json',[]).some(r=>['pending','unknown'].includes(r.state)&&(!r.machineId||r.machineId===machineId)))throw Object.assign(Error('来源机器有未确认操作，请查询原请求。'),{code:'DESKTOP_UNCONFIRMED'});
          const state=await connection().snapshot();
          const machine=state.machines.find(m=>m.machineId===machineId);
          const busy=state.tasks.some(t=>t.machineId===machineId&&!['succeeded','failed','cancelled'].includes(t.status))||state.nodes.some(n=>n.machineId===machineId&&(n.busy||n.unconfirmed||connection().nodeJobs.has(n.nodeId)))||state.instances.some(i=>i.machineId===machineId&&(i.busy||i.currentTask&&!['succeeded','failed','cancelled'].includes(i.currentTask.status)))||connection().catalog.instances.some(i=>i.machineId===machineId&&(connection().nodeJobs.has(i.nodeId)||connection().locks.has(require('./machine-router.cjs').workspaceKey(machine,i.workspace||''))));
          if(busy)throw Object.assign(Error('机器有运行、等待或未知任务，请先核对原执行。'),{code:'MACHINE_BUSY'});
          if(!machine.online&&!(method==='machine.maintainDaemon'&&params.config?.action==='replace'))throw Object.assign(Error('先重新连接并核对原执行，再编辑或移除机器。'),{code:'MACHINE_OFFLINE'});
        }
        const receipt=await ssh.call(method,params);const result=connection().finalizeMachine(receipt);
        if(result.data?.action==='reconnect')await ssh.resumeConnection(result.data.connectionId,result.data.revision,result.operationId);
        return result;
      }finally{if(machineId)connection().machineLocks.delete(machineId);}
    };
    const graphDispatch=(method,params)=>method.startsWith('machine.')?machineDispatch(method,params):connection().call(method,params);
    if(input.method==='machine.confirmMaintenanceNotRun'){
      const p=input.params;
      if(Object.keys(p).some(k=>!['operationId','connectionId','machineId','confirmNotRun'].includes(k)))throw Object.assign(Error('恢复请求包含不支持的字段。'),{code:'INVALID_INPUT'});
      const entry=graphJournal.pending().find(r=>r.lane==='machine'&&r.operationId===p.operationId);
      if(!entry||entry.method!=='machine.maintainDaemon'||entry.params?.operationId!==p.operationId||entry.params?.connectionId!==p.connectionId||p.machineId&&entry.params?.machineId!==p.machineId||entry.fingerprint!==require('./graph-layout.cjs').digest(entry.params))throw Object.assign(Error('原图维护记录不匹配，保留原操作。'),{code:'DAEMON_RECOVERY_UNSAFE'});
      const original=ssh.lifecycleOperations?.find(row=>row.operationId===p.operationId);
      if(!original||original.fingerprint!==entry.fingerprint)throw Object.assign(Error('原维护与图记录不匹配，保留原操作。'),{code:'DAEMON_RECOVERY_UNSAFE'});
      await ssh.call(input.method,p);
      return {ok:true,result:await graphJournal.lookup('machine.operation',{operationId:p.operationId},graphDispatch)};
    }
    if(input.method==='machine.operation')return {ok:true,result:await graphJournal.lookup(input.method,input.params,graphDispatch)};
    if(machineWrites.has(input.method)){
      if(!ssh)throw Object.assign(Error('当前后台未启用 SSH 连接管理。'),{code:'INVALID_INPUT'});
      const c=ssh.find(input.params);
      if(input.params.machineId&&input.params.machineId!==c.machineId)throw Object.assign(Error('连接不属于这台机器。'),{code:'WRONG_MACHINE'});
      if(input.method==='machine.updateSsh'){
        const config=input.params.config;
        if(!config||typeof config!=='object'||Object.keys(config).some(k=>!['name','host','port','username','authKind','keyPath'].includes(k)))throw Object.assign(Error('连接配置只接受地址、用户和认证方式；凭据请使用专用入口。'),{code:'INVALID_INPUT'});
        input={...input,params:{...input.params,config:require('./ssh-host.cjs').validateDraft(config)}};
      }
      if(input.method==='machine.maintainDaemon'){const config=input.params.config;if(!config||Object.keys(config).some(k=>!['action','previewId','expectedVersion','targetVersion','allowUnresolved','confirmReplacement'].includes(k)))throw Object.assign(Error('后台维护只接受动作与可信版本摘要。'),{code:'INVALID_INPUT'});}else if(input.method!=='machine.updateSsh'&&input.params.config)throw Object.assign(Error('该机器操作不接受配置字段。'),{code:'INVALID_INPUT'});
      const params={...input.params,connectionId:c.connectionId,...(c.machineId?{machineId:c.machineId}:{}),operationId:input.params.operationId||require('node:crypto').randomUUID(),expectedRevision:input.params.expectedRevision??c.revision};
      return {ok:true,result:await graphJournal.save(input.method,params,graphDispatch)};
    }
    if (sshMethods.has(input.method)) return {ok: true, result: await ssh.call(input.method, input.params)};
    if(['connectionPolicies','saveConnectionPolicy','decideConnection','connectionPolicyOperation'].includes(input.method))return {ok:true,result:await connection().call(input.method,input.params)};
    if(input.method==='graphPending')return {ok:true,result:graphJournal.pending().map(row=>({...row,blockedNodeIds:connection().managementBlocks&&connection().network?.nodes?connection().network.nodes.filter(node=>connection().managementBlocks(row,{machineId:node.machineId,nodeId:node.nodeId})).map(node=>node.nodeId):undefined}))};
    if(['dsh.status', 'dsh.configure'].includes(input.method)) return {ok:true,result:await connection().call(input.method,input.params)};
    if(require('./browser-management.cjs').methods.has(input.method))return {ok:true,result:await connection().call(input.method,input.params)};
    if(['collaborationOperation','graphLayoutOperation','nodeOperation'].includes(input.method))return {ok:true,result:await graphJournal.lookup(input.method,input.params,graphDispatch)};
    if(input.method==='manageNode'){
      const prepared=await connection().prepare(input.method,input.params);input={...input,params:prepared.params};
      if(read('pending.json',[]).some(r=>['pending','unknown'].includes(r.state)&&(!r.machineId||r.machineId===prepared.machineId)))throw Object.assign(new Error('来源机器仍有未确认操作，请先查询原请求。'),{code:'DESKTOP_UNCONFIRMED'});
    }
    if(input.method==='saveCollaboration'&&Object.hasOwn(input.params,'relationId')&&!input.params.operationId)throw Object.assign(Error('指定关系保存需要原操作 ID，未派发。'),{code:'INVALID_INPUT'});
    if(input.method==='saveCollaboration'&&!input.params.operationId){
      const receipt=await graphJournal.save(input.method,{...input.params,operationId:require('node:crypto').randomUUID()},graphDispatch);
      return {ok:true,result:receipt?.state==='confirmed'?receipt.data:receipt};
    }
    if(['saveCollaboration','saveGraphLayout','manageNode'].includes(input.method)&&input.params.operationId)return {ok:true,result:await graphJournal.save(input.method,input.params,graphDispatch)};
    const prepared = await connection().prepare(input.method, input.params);
    const oldRows = read("pending.json", []);
    if (oldRows.some(r => !r.machineId && ["pending", "unknown"].includes(r.state))) {
      const originalMachine = connection().defaultMachine();
      if (platform === "win32" && originalMachine.kind !== "wsl")
        throw Object.assign(new Error("旧操作来自 WSL，目前无法定位原发行版；请恢复原 WSL 后查询原操作。"), { code: "LEGACY_SOURCE_UNKNOWN" });
      for (const row of oldRows.filter(r => !r.machineId && ["pending", "unknown"].includes(r.state))) {
        row.machineId = originalMachine.machineId;
        row.params = { ...row.params, machineId: originalMachine.machineId };
      }
      write("pending.json", oldRows);
    }
    const p = prepared.params,
      mutation = ["ipc","nodeRequest"].includes(input.method) && mutating.has(p.op);
    if(mutation&&graphJournal.pending().some(row=>row.lane==='machine'&&row.params.machineId===p.machineId))throw Object.assign(Error('原机器维护尚未确认，请查询原操作。'),{code:'DESKTOP_UNCONFIRMED'});
    if(mutation&&['submit','continue','verify'].includes(p.op)&&graphJournal.pending().some(row=>connection().managementBlocks?.(row,p)))throw Object.assign(Error('原管理操作影响这个执行资源，请查询原操作；独立节点仍可使用。'),{code:'DESKTOP_UNCONFIRMED'});
    const previousPending = mutation && read("pending.json", []).find(r =>
      r.id === journalKey(p) && r.machineId === p.machineId && ["pending", "unknown"].includes(r.state));
    if (previousPending && (previousPending.payloadFingerprint||payloadDigest(previousPending.params)) !== payloadDigest(p))
      throw Object.assign(new Error("原请求的回应尚未确认，不能用相同 ID 替换内容；请先核对原请求。"), { code: "DESKTOP_UNCONFIRMED" });
    if (mutation && !journalKey(p))
      throw new Error("提交或控制前必须保存请求 ID");
    if (
      mutation &&
      read("pending.json", []).some(
        (r) =>
          ["pending", "unknown"].includes(r.state) && !(r.id === journalKey(p)&&r.machineId===p.machineId)
            && (connection().pendingBlocks ? connection().pendingBlocks(r,p) : !r.machineId || r.machineId === p.machineId),
      )
    )
      throw Object.assign(
        new Error(
          "这个执行资源有操作的回应尚未确认，请先在设置中查询原操作；独立节点仍可使用。",
        ),
        { code: "DESKTOP_UNCONFIRMED" },
      );
    if (mutation && !previousPending) operation(p.op, p, "pending");
    try {
      const result = await connection().call(input.method, p);
      if (input.method === 'snapshot' && ssh) {
        result.machineManagement=true;result.daemonManagement=true;
        const states = ssh.states();
        result.machines = result.machines.map(machine => ({...mergeSshState({...machine}, states.find(s => s.machineId === machine.machineId), true),busy:result.tasks.some(t=>t.machineId===machine.machineId&&!['succeeded','failed','cancelled'].includes(t.status))||result.nodes.some(n=>n.machineId===machine.machineId&&n.busy)||read('pending.json',[]).some(r=>['pending','unknown'].includes(r.state)&&(!r.machineId||r.machineId===machine.machineId))}));
        for (const draft of states.filter(s => !s.machineId)) result.machines.push({...draft, machineId: 'draft-' + draft.connectionId, kind:'ssh', platform:'linux', online:false});
        result.nodes=projectSshNodes(result.nodes||[],result.machines);
      }
      if (input.method === "snapshot") {
        result.teamSpaceSupported=true;
        result.nodes=(result.nodes||[]).map(node=>({...node,...connectionCapabilities(node),teamCollaboration:supportsTeamCollaboration(node)}));
        try {
          write("runtime.json", {
            time: new Date().toISOString(),
            platform: platform,
            version: options.version,
            configured: result.configured,
            connected: !!result.agents?.connected,
            agents: result.agents?.items.length || 0,
            tasks: result.tasks?.length || 0,
            machines: (result.machines || []).map(m => ({ machineId: m.machineId, name: m.name, kind: m.kind, online: m.online })),
            connections: (result.connections || []).map(c => ({ name: c.name, machineId: c.machineId, connected: c.connected, healthy: c.healthy })),
            instances: result.instances?.length || 0,
            nodes: (result.nodes || []).map(n => ({nodeId:n.nodeId,machineId:n.machineId,name:n.name,adapter:n.adapter,status:n.status,connected:n.connected,version:n.version})),
            collaboration: result.collaboration,
          });
        } catch {
          /* Diagnostic persistence must not block the user flow. */
        }
      }
      if (mutation)
        operation(
          p.op,
          p,
          result?.state === "unknown" ? "unknown" : "confirmed",
          result,
        );
      if (!mutation && p.op === "request") settleOperation(p.requestId, result, p.machineId);
      if (!mutation && p.op === "operation")
        settleOperation(p.operationId, result, p.machineId);
      return { ok: true, result };
    } catch (error) {
      const original=read('pending.json',[]).find(r=>r.id===(p.requestId||journalKey(p))&&r.machineId===p.machineId);
      const daemonRejection=original&&connection().undispatchedRejection?.(original,error);
      if(daemonRejection?.reconciliation==='original daemon rejection verified'){
        settleOperation(original.id,daemonRejection,original.machineId,oldRows.find(r=>r.id===original.id&&r.machineId===original.machineId));
        if(!mutation&&p.op==='request')return {ok:true,result:daemonRejection};
        throw error;
      }
      const runtimeRejection = mutation && input.method === 'nodeRequest' && !previousPending
        && connection().undispatchedRejection?.({id:journalKey(p),op:p.op,machineId:p.machineId,params:p,result:{error:{code:error.code,message:error.message}}});
      if (mutation)
        operation(
          p.op,
          p,
          runtimeRejection || !previousPending && (isCollaborationCapabilityRejection(error) || [
            "AGENT_BUSY",
            "PROJECT_BUSY",
            "AGENT_NOT_FOUND",
            "AGENT_UNAVAILABLE",
            "INVALID_ANSWER",
            "REVISION_CONFLICT",
            "REQUEST_CONFLICT",
            "NOT_CONFIGURED",
            "CONFIG_NOT_APPLIED",
            "INVALID_VERIFY",
            "VERIFICATION_CONTRACT",
            "INVALID_INPUT",
            "TASK_NOT_FOUND",
            "AGENT_OFFLINE",
            "MACHINE_NOT_FOUND",
            "MACHINE_OFFLINE",
            "WRONG_MACHINE",
            "AUTH_REQUIRED",
            "PROJECT_SOURCE_OFFLINE",
            "REQUEST_ID_REQUIRED",
            "IDEMPOTENCY_CONFLICT",
            "AGENT_DISABLED",
            "INVALID_MESSAGE",
            "CONVERSATION_NOT_FOUND",
            "CONVERSATION_UNBOUND",
            "CONVERSATION_BINDING",
            "CONVERSATION_CONFIG",
            "CONVERSATION_LIMIT",
            "CONVERSATION_BUSY",
            "AGENT_UNHEALTHY",
            "STALE_TASK",
            "NODE_NOT_FOUND",
            "NODE_DISCONNECTED",
            "ADAPTER_UNSUPPORTED",
            "WORKSPACE_UNAVAILABLE",
            "DISCOVERY_CHANGED",
            "COLLABORATION_FORBIDDEN",
            "TOOL_LAUNCHER",
          ].includes(error.code))
            ? "rejected"
            : "unknown",
          { error: { code: error.code || "DESKTOP_ERROR", message: error.message || "操作未完成" } },
        );
      throw error;
    }
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error.code || "DESKTOP_ERROR",
        message: error.message || "操作未完成",
      },
    };
  }
}
function savePreferences(value) {
  if (
    !value ||
    !["light", "dark", "system"].includes(value.theme) ||
    typeof value.distribution !== "string" ||
    typeof value.directory !== "string" ||
    value.directory.length > 1000 ||
    value.distribution.length > 100
  )
    throw new Error("设置不合法");
  const previous = settings();
  if (
    (previous.distribution !== value.distribution ||
      previous.directory !== value.directory) &&
    read("pending.json", []).some((r) =>
      ["pending", "unknown"].includes(r.state),
    )
  )
    throw new Error("请先查询原操作，再切换运行环境或实例。主题仍可调整。");
  write("desktop.json", {
    theme: value.theme,
    distribution: value.distribution,
    directory: value.directory,
  });
  if (
    previous.distribution !== value.distribution ||
    previous.directory !== value.directory
  ) {
    // Selecting a different machine must retain other machine channels.
    if (previous.directory !== value.directory) {
      for (const machine of host?.catalog.machines || []) {
        if (machine.kind === "wsl" && (!value.distribution || machine.distribution === value.distribution)) {
          host.hosts.get(machine.machineId)?.close();
          host.hosts.delete(machine.machineId);
        }
      }
    }
  }
  return settings();
}

if(existsSync(resolve(options.directory,'team-space.sqlite')))teamService();
if(existsSync(resolve(options.directory,'caller-connections','bridge-scopes.json')))callerService();
return { call, pending: () => read('pending.json', []).filter(r => ['pending','unknown'].includes(r.state)).map(row=>({
    ...row,...(connection().pendingBlocks?{blockedNodeIds:connection().network.nodes.filter(node=>connection().pendingBlocks(row,{nodeId:node.nodeId,machineId:node.machineId})).map(node=>node.nodeId)}:{})
  })),
  recoverPending, preferences: () => ({...settings(), platform, version:options.version}), savePreferences,
  runtimes: async () => ({platform,distributions:await distributions()}),
  machines: async () => connection().machines(),
  dispatch(method, params) {
    if (method === 'call') return call(params);
    if (method === 'pending') return this.pending();
    if (method === 'recoverPending') return recoverPending();
    if (method === 'preferences') return this.preferences();
    if (method === 'savePreferences') return savePreferences(params);
    if (method === 'runtimes') return this.runtimes();
    if (method === 'machines') return this.machines();
    throw Object.assign(new Error('后台请求不受支持。'), {code:'COORDINATOR_METHOD'});
  }, close() { callerController?.close();clearInterval(teamTimer);teamEngine?.close();teamBroker?.close();teams?.close();agentDirectory?.close();ssh?.close(); host?.close(); }
};
}
module.exports = {createCoordinatorService, mergeSshState, projectSshNodes, localMcpHost, localMcpMethods};
