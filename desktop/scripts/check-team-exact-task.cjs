const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
const member={agentId:"fixture-mem",kind:"native",nodeId:"original-team-node",entryKey:"fixture",name:"合成成员",purpose:"回归",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
const work={runId:"fixture-work",teamId:"fixture-team",name:"测试工作",goal:"本地",acceptance:"只读",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
const requestId="team-8cb84e8f-0142-4a12-87c1-d1c215d7d759";
const attempt={attemptId:"native-original",runId:work.runId,agentId:member.agentId,nodeId:member.nodeId,requestId,taskId:"shared-task-key",message:"尝试原记录",state:"succeeded"};
const machine=(id,name,kind="windows")=>({machineId:id,name,kind,platform:kind==="windows"?"win32":"linux",online:true});
const a=machine("fixture-machine-a","机器 A"),b=machine("fixture-machine-b","机器 B","linux");
const node={nodeId:member.nodeId,machineId:b.machineId,name:"合成源节点",adapter:"codex",online:true,connected:true,status:"connected",executionSupported:true};
const original={nodeId:node.nodeId,machineId:b.machineId,taskId:attempt.taskId,executionId:"fixture-execution",requestId,message:"需定位的真实合成记录",targetAgent:"provider",status:"succeeded",updatedAt:"2031-01-02T00:00:00Z",createdAt:"2031-01-02T00:00:00Z"};
const decoy={...original,machineId:a.machineId,requestId:"req-5269",message:"无关机器同任务 ID"};
async function checkTeamExactTask(browser,url){
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const origin=new URL(url).origin,reads=[],unexpected=[],errors=[];
 let mode="exact", snapshots=0, teamReads=0;
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot"){
    snapshots++;
    const nodes=mode==="duplicate-node"?[node,{...node,machineId:a.machineId,name:"重名源"}]:[node];
    const tasks=mode==="duplicate-task"?[decoy,original,{...original,executionId:"duplicate-exec"}]:mode==="duplicate-source"?[decoy,original,{...decoy,machineId:b.machineId}]:mode==="no-source"?[decoy,{...original,machineId:undefined}]:[decoy,original];
    result={directory:"",configured:true,teamSpaceSupported:true,machines:[a,b],nodes,agents:{revision:1,connected:true,items:[]},tasks,conversations:[]};
   }
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[work]};
   if(method==="team.refresh"&&params.runId===work.runId){
    teamReads++;
    result={run:work,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:mode==="bad-session"?[{...attempt,continuationError:"TEAM_SESSION_CHANGED"}]:[attempt],workItems:[],handoffGrants:[],handoffs:[],acceptance:null};
   }
   if(method==="ipc"&&params.op==="task"){
    reads.push([params.machineId,params.taskId]);assert.equal(params.machineId,b.machineId);assert.equal(params.taskId,original.taskId);result=mode==="bad-detail"?{...original,requestId:"team-80c9f586-8050-43bb-94c7-6b37ac9f7764",message:"同机不同请求的详情"}:original;
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  const team=page.locator(".team-workspace"),picker=team.getByRole("combobox",{name:"当前工作"});
  await picker.selectOption(work.runId);
  const card=team.locator(".team-attempt"),link=card.getByRole("button",{name:"查看原任务",exact:true});
  const drawer=page.getByRole("dialog",{name:"任务详情"});
  await expect(link).toBeVisible();
  assert.deepEqual(reads,[]);
  await link.press("Enter");await expect(drawer.getByText(original.message,{exact:true})).toBeVisible();
  await expect(drawer.locator(".task-audit-request-id code")).toHaveText(requestId);
  await expect(drawer.getByText(decoy.message,{exact:true})).toHaveCount(0);
  await expect(drawer.getByRole("button",{name:"处理这条原执行",exact:true})).toHaveCount(0);
  await expect.poll(()=>reads.length).toBeGreaterThan(0);
  assert.ok(reads.every(x=>x[0]===b.machineId&&x[1]===original.taskId));
  await drawer.locator(".task-audit-receipt summary").press("Enter");
  await expect(drawer.getByRole("textbox",{name:"审计回执内容"})).toHaveValue(new RegExp(requestId));
  await page.keyboard.press("Escape");await expect(drawer).toHaveCount(0);
  await expect(picker).toHaveValue(work.runId);
  await expect(link).toBeFocused();
  mode="bad-detail";
  const prior=reads.length;
  await link.press("Enter");
  await expect.poll(()=>reads.length).toBeGreaterThan(prior);
  await expect(drawer.getByText("同机不同请求的详情",{exact:true})).toHaveCount(0);
  await expect(drawer.locator(".task-audit-request-id code")).toHaveText(requestId);
  await expect(drawer.getByText("任务详情暂不可用",{exact:true})).toBeVisible();
  await page.keyboard.press("Escape");await expect(drawer).toHaveCount(0);
  const before=reads.length;
  for(const value of ["duplicate-task","duplicate-source","duplicate-node","no-source","bad-session"]){
   mode=value;
   const snaps=snapshots,teams=teamReads;
   await page.getByRole("button",{name:"刷新数据",exact:true}).click();
   await expect.poll(()=>snapshots).toBeGreaterThan(snaps);
   if(value==="bad-session")await expect.poll(()=>teamReads,{timeout:16000}).toBeGreaterThan(teams);
   await expect(link).toHaveCount(0,{timeout:16000});
  }
  assert.equal(reads.length,before);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamExactTask};
