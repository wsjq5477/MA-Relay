const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
const member={agentId:"dependency-owner",kind:"mcp",entryKey:"dependency-fixture",name:"回归成员",purpose:"模拟",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
const run={runId:"dependency-run",teamId:"fixture-team",name:"任务依赖测试",goal:"本地",acceptance:"模拟",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
const item=(id,title,state,dependsOn=[])=>({workItemId:id,title,description:"合成描述",ownerId:member.agentId,kind:"delivery",dependsOn,state,revision:1,round:1,reports:[]});
async function checkTeamDependencyEvidence(browser,url){
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const unexpected=[],errors=[];
 let refreshes=0;
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot")result={directory:"",configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[run]};
   if(method==="team.refresh"&&params.runId===run.runId){
    refreshes++;
    result={run,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],workItems:[
      item("accepted","已交付编译产物","completed"),item("wait","等待上板复验","review"),item("unknown","状态未明确的依赖","novel"),
      item("consumer","集成目标","waiting",["wait","missing","accepted","unknown"]),
    ],handoffGrants:[],handoffs:[],acceptance:null};
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  const team=page.locator(".team-workspace");await team.getByRole("combobox",{name:"当前工作"}).selectOption(run.runId);
  const card=team.getByRole("article",{name:"任务：集成目标"});
  const details=card.locator(".team-dependency-evidence"),rows=details.getByRole("listitem");
  await expect(details.locator("summary")).toBeVisible();await details.locator("summary").press("Enter");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText("等待上板复验");await expect(rows.nth(0)).toContainText("待验收");
  await expect(rows.nth(1)).toContainText("未找到");
  await expect(rows.nth(2)).toContainText("已交付编译产物");await expect(rows.nth(2)).toContainText("已验收");
  await expect(rows.nth(3)).toContainText("状态未明确的依赖");await expect(rows.nth(3)).toContainText("状态未确认");
  assert.ok(await details.evaluate(el=>el.scrollWidth<=el.clientWidth+1));

  const refreshesBeforeOverview=refreshes;
  const overviewSummary=team.getByText("当前工作依赖总览",{exact:true});
  await overviewSummary.press("Enter");
  const overview=team.getByRole("region",{name:"共同阻塞任务",exact:true});
  await expect(overview.getByText("已验收的前置任务可在下游任务的依赖明细中查看。",{exact:true})).toBeVisible();
  await expect(overview.getByText("有前置引用无法核对。可刷新当前工作后再核对。",{exact:true})).toBeVisible();
  await expect(overview.getByRole("button")).toHaveCount(0);
  await expect(overviewSummary).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(overview).toBeHidden();
  assert.equal(refreshes,refreshesBeforeOverview);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamDependencyEvidence};
