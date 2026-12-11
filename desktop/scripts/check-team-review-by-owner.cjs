const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTeamReviewByOwner(browser,url) {
 const origin=new URL(url).origin;
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const member=(agentId,role)=>({agentId,entryKey:agentId+"-fixture",name:"同名成员",kind:"mcp",role,purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false});
 const a=member("fixture-owner-A","leader"),b=member("fixture-owner-B","member"),c=member("fixture-owner-C","member");
 const d=member("fixture-owner-D","member");
 const members=[a,b,c];
 const run={runId:"owner-fixture",teamId:"owner-team",name:"负责人验收测试",goal:"核对",acceptance:"完成条件",charter:"",leaderId:a.agentId,memberIds:members.map(entry=>entry.agentId),state:"active",paused:false,revision:1};
 const nextMembers=[a,c,d];
 const nextRun={...run,runId:"owner-fixture-next",memberIds:nextMembers.map(entry=>entry.agentId)};
 const item=(workItemId,title,state,ownerId)=>({workItemId,title,state,ownerId,description:"合成工作项",kind:"delivery",dependsOn:[],revision:1,round:1,reports:[]});
 const items=[item("review-a","甲的待验收","review",a.agentId),item("done-a","甲已完成","completed",a.agentId),
   item("blocked-b","乙的受阻","blocked",b.agentId),item("review-b","乙的待验收","review",b.agentId),
   item("review-unlisted","名单外的待验收","review","fixture-unlisted")];
 const nextItems=[item("next-review-d","乙的待验收","review",d.agentId),
   item("next-done-a","甲已完成","completed",a.agentId),
   item("next-review-b","名单外的待验收","review",b.agentId)];
 const unexpected=[],errors=[];
 let phase="current";
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot")result={directory:"",configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[...members,d],teams:[],runs:[run,nextRun]};
   if(method==="team.refresh"&&(params.runId===run.runId||params.runId===nextRun.runId)){
    const isNextRun=params.runId===nextRun.runId;
    if(!isNextRun&&phase==="stale")return route.fulfill({json:{ok:false,error:{code:"OFFLINE",message:"fixture unavailable"}}});
    const refreshedMembers=phase==="ambiguous"?[...members,{...b}]:members;
    result={run:isNextRun?nextRun:run,members:isNextRun?nextMembers:refreshedMembers,documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],workItems:isNextRun?nextItems:items,handoffGrants:[],handoffs:[],acceptance:null};
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  const team=page.locator(".team-workspace");
  const runPicker=team.getByRole("combobox",{name:"当前工作",exact:true});
  await runPicker.selectOption(run.runId);
  const board=team.getByRole("region",{name:"任务板",exact:true});
  const rows=board.locator(".team-task:visible");
  const owner=board.getByRole("combobox",{name:"按负责人看待验收或受阻任务",exact:true});
  const search=board.getByRole("searchbox",{name:"搜索小队任务",exact:true});
  const options=owner.locator("option");
  await expect(rows).toHaveCount(5);
  await expect(options).toHaveText([
   "所有任务","同名成员 · fixture-owner-A · 1 项","同名成员 · fixture-owner-B · 2 项","同名成员 · fixture-owner-C · 0 项",
  ]);
  await owner.selectOption(a.agentId);
  await expect(rows).toHaveCount(1);await expect(rows.first()).toContainText("甲的待验收");
  await owner.selectOption(b.agentId);
  await expect(rows).toHaveCount(2);await expect(rows.first()).toContainText("乙的受阻");
  await search.fill("乙的受阻");await expect(rows).toHaveCount(1);
  await expect(board.getByText("显示 1 / 2 项待验收或受阻任务。",{exact:true})).toBeVisible();
  await expect(owner.locator("option:checked")).toHaveText("同名成员 · fixture-owner-B · 2 项");
  await search.fill("甲的待验收");
  await expect(rows).toHaveCount(0);
  const clearOwner=board.getByRole("button",{name:"清除负责人筛选",exact:true});
  const clearSearch=board.getByRole("button",{name:"清除搜索",exact:true});
  const recovery=board.getByRole("status").filter({hasText:"当前负责人筛选隐藏了与搜索匹配的任务。"});
  await expect(recovery).toContainText("当前搜索隐藏了筛选范围内的任务。");
  await clearOwner.press("Enter");
  await expect(owner).toHaveValue("");
  await expect(search).toHaveValue("甲的待验收");
  await expect(search).toBeFocused();
  await expect(rows.getByRole("heading")).toHaveText(["甲的待验收"]);
  await expect(clearOwner).toHaveCount(0);
  await owner.selectOption(b.agentId);
  await clearSearch.press("Enter");
  await expect(owner).toHaveValue(b.agentId);
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(rows.getByRole("heading")).toHaveText(["乙的受阻","乙的待验收"]);
  await expect(clearSearch).toHaveCount(0);
  await expect(runPicker).toHaveValue(run.runId);
  await board.getByRole("button",{name:"定位待验收任务",exact:true}).press("Enter");
  await expect(board.getByRole("heading",{name:"乙的待验收",exact:true})).toBeFocused();
  await search.fill("甲的待验收");
  phase="stale";
  await team.getByRole("button",{name:"刷新工作",exact:true}).press("Enter");
  await expect(board.getByText("工作记录未刷新，暂不确认负责人范围。",{exact:true})).toBeVisible();
  await expect(options).toHaveText([
   "所有任务","同名成员 · fixture-owner-A","同名成员 · fixture-owner-B","同名成员 · fixture-owner-C",
  ]);
  await expect(rows).toHaveCount(0);
  await expect(clearOwner).toHaveCount(0);
  await expect(clearSearch).toHaveCount(0);
  await expect(search).toHaveValue("甲的待验收");
  phase="ambiguous";
  await team.getByRole("button",{name:"重试读取",exact:true}).press("Enter");
  await expect(board.getByText("所选负责人不可确认，未展示对应记录。",{exact:true})).toBeVisible();
  await expect(options).toHaveText([
   "所有任务","所选负责人不可确认","同名成员 · fixture-owner-A · 1 项","同名成员 · fixture-owner-C · 0 项",
  ]);
  await expect(owner).toHaveValue(b.agentId);
  await expect(rows).toHaveCount(0);
  await search.clear();
  await owner.selectOption("");
  await expect(rows).toHaveCount(5);

  await owner.selectOption(a.agentId);
  await expect(rows.getByRole("heading")).toHaveText(["甲的待验收"]);
  await runPicker.selectOption(nextRun.runId);
  await expect(owner).toHaveValue("");
  await expect(rows).toHaveCount(3);
  await expect(options).toHaveText([
   "所有任务","同名成员 · fixture-owner-A · 0 项","同名成员 · fixture-owner-C · 0 项","同名成员 · fixture-owner-D · 1 项",
  ]);
  await owner.selectOption(d.agentId);
  await expect(rows.getByRole("heading")).toHaveText(["乙的待验收"]);
  assert.ok(await owner.evaluate(e=>e.getBoundingClientRect().right<=innerWidth));
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamReviewByOwner};
