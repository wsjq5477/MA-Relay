'use strict';
// Owner-only local command; never registered as remote MCP/RPC. No daemon launch.
const {OwnerSessionStore,OwnerNativeSession}=require('../electron/codex-native-owner.cjs');
const {CodexAppServerHost,openExistingDaemon}=require('../electron/codex-app-server-host.cjs');
(async()=>{
 const args=process.argv.slice(2),confirm=args.at(-1)==='--owner-confirm';if(confirm)args.pop();
 const [command,profile,home,workspace,threadId,operationId,payload,expectedTurnId]=args;
 const counts={claim:6,revoke:5,receipt:6,reconcile:6,goal:7,steer:8,interrupt:7};
 if(!counts[command]||args.length!==counts[command]||args.some(x=>!x))throw Error('Usage: codex-native-owner.cjs COMMAND PROFILE HOME WORKSPACE THREAD_ID [OPERATION_ID] [PAYLOAD] [EXPECTED_TURN_ID] --owner-confirm');
 if(!['receipt','reconcile'].includes(command)&&!confirm)throw Error('Explicit --owner-confirm required');
 const store=new OwnerSessionStore(profile);
 if(command==='receipt'||command==='revoke'){
  const owner=new OwnerNativeSession({store});
  const result=command==='receipt'?await owner.receipt(threadId,operationId):await owner.revoke(threadId,confirm);
  process.stdout.write(JSON.stringify(result,null,2)+'\n');return;
 }
 const rpc=openExistingDaemon();
 try{
  await rpc.initialize();const host=new CodexAppServerHost({rpc,workspace}),owner=new OwnerNativeSession({store,host,expectedHome:home});
  const result=command==='claim'?await owner.claim(threadId,confirm,operationId.split(',')):command==='reconcile'?await owner.reconcile(threadId,operationId):await owner.control({threadId,kind:command,operationId,objective:command==='goal'?payload:undefined,message:command==='steer'?payload:undefined,expectedTurnId:command==='steer'?expectedTurnId:command==='interrupt'?payload:undefined},confirm);
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
 }finally{rpc.close();}
})().catch(e=>{process.stderr.write((e.code||'OWNER_ERROR')+': '+e.message+'\n');process.exitCode=1;});
