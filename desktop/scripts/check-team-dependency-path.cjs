const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTeamDependencyPath(browser,url){
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const member={agentId:"dependency-path-member",entryKey:"path-fixture",name:"模拟成员",kind:"mcp",role:"leader",purpose:"看依赖",inputs:"",outputs:"",limitations:"",revision:1,disabled:false};
 const run={runId:"dependency-path-run",teamId:"dependency-path-team",name:"依赖路径测试",goal:"核对",acceptance:"完成",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
 const item=(id,title,state,dependsOn=[])=>({workItemId:id,title,state,description:"合成",ownerId:member.agentId,kind:"delivery",dependsOn,revision:1,round:1,reports:[]});
 const root=item("root","交付目标","waiting",["prepare","absent","duplicate","cycle-a","done","depth-1","secondary",""]);
 const deepBranch=Array.from({length:11},(_,index)=>item(
  `depth-${index+1}`,`深层依赖 ${index+1}`,"waiting",index<10?[`depth-${index+2}`]:[],
 ));
 const base=[root,item("prepare","准备阶段","waiting",["compile"]),item("compile","编译产物","blocked"),item("done","已经验收","completed",["must-not-be-visited"]),
  item("secondary","另外一个目标","waiting",["compile"]),item("duplicate","重复一","blocked"),item("duplicate","重复二","blocked"),item("cycle-a","循环甲","waiting",["cycle-b"]),item("cycle-b","循环乙","waiting",["cycle-a"]),...deepBranch];
 const sharedBase=[
  {...root,dependsOn:["prepare","secondary","secondary","separate","separate"]},
  item("prepare","准备阶段","waiting",["compile"]),
  {...item("secondary","准备阶段","waiting",["compile"]),description:"secondary 的合成记录"},
  item("separate","独立准备","waiting",["other-compile"]),
  {...item("compile","编译产物","blocked"),description:"主编译的合成记录"},
  item("other-compile","编译产物","blocked"),
  item("shared-downstream","汇合任务","waiting",["prepare","secondary"]),
  item("both-paths","直接与间接","waiting",["compile","prepare"]),
  item("cycle-a","循环甲","waiting",["cycle-b"]),item("cycle-b","循环乙","waiting",["cycle-a"]),
 ];
 const refreshedTitle="刷新后的编译产物";
 const refreshMarker={...member,agentId:"dependency-path-refresh-marker",entryKey:"path-refresh-marker",name:"等价刷新标记",role:"member"};
 const d="E:\\Synthetic-Dependency-Path",unexpected=[],errors=[];let outage=false,showRefreshMarker=false,renameTargetOnRefresh=false,showSharedBlocker=false;
 let impactOverride,refreshes=0;
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot")result={directory:d,configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
   if(method==="preview.preferences")result={directory:d,platform:"win32",theme:"dark",distribution:""};
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
   if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[run]};
   if(method==="team.refresh"&&params.runId===run.runId){
    refreshes++;
    if(outage)return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"fixture unavailable"}}});
    const source=impactOverride??(showSharedBlocker?sharedBase:base);
    const workItems=renameTargetOnRefresh
     ? source.map(row=>row.workItemId==="compile"?{...row,title:refreshedTitle,revision:row.revision+1}:row)
     : source;
    result={run,members:showRefreshMarker?[member,refreshMarker]:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],workItems,handoffGrants:[],handoffs:[],acceptance:null};
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method+":"+params.op);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  const currentWork=page.getByRole("combobox",{name:"当前工作",exact:true});
  await currentWork.selectOption(run.runId);
  await page.getByRole("searchbox",{name:"搜索小队任务",exact:true}).fill("交付目标");
  const pathToggle=page.getByLabel("任务：交付目标",{exact:true}).getByText("追踪未完成的依赖路径",{exact:true});
  const ensureOpen=async summary=>{
   if(!await summary.evaluate(el=>el.closest("details").open))await summary.press("Enter");
  };
  await ensureOpen(pathToggle);
  const view=page.getByRole("region",{name:"依赖路径",exact:true});
  const filter=view.getByRole("combobox",{name:"筛选依赖证据",exact:true});
  await expect(filter).toHaveValue("all");
  await page.getByText("当前工作依赖总览",{exact:true}).press("Enter");
  const overview=page.getByRole("region",{name:"共同阻塞任务",exact:true});
  await expect(overview).toContainText("覆盖不完整");
  await expect(overview).toContainText("至少 3 项未验收任务");
  await expect(overview).not.toContainText("重复一");
  await expect(overview.getByRole("button",{name:/定位依赖任务：编译产物/})).toHaveCount(1);
  const preparePath=view.getByRole("listitem").filter({hasText:"准备阶段 → 编译产物"});
  const secondaryPath=view.getByRole("listitem").filter({hasText:"另外一个目标 → 编译产物"});
  await expect(preparePath).toContainText("受阻");
  await expect(secondaryPath).toContainText("受阻");
  await expect(view).toContainText("依赖未找到");
  const duplicatePath=view.getByRole("listitem").filter({hasText:"依赖记录重复"});
  await expect(duplicatePath).toContainText("duplicate");
  await expect(duplicatePath.getByRole("button")).toHaveCount(0);
  await expect(view).toContainText("依赖循环");
  await expect(view).toContainText("已达到路径深度上限，此分支未核对。");
  await expect(view).toContainText("依赖引用无效");
  await expect(view).not.toContainText(/must-not-be-visited|重复一|重复二/);
  const shared=view.getByRole("region",{name:"本地记录中的共同阻塞",exact:true});
  await expect(shared).toHaveCount(0);
  assert.ok(await view.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  const firstUnresolved=view.getByRole("button",{name:"定位首个未验收前置任务：准备阶段 · prepare",exact:true});
  await filter.selectOption("unresolved");
  await expect(view.getByRole("listitem")).toHaveCount(2);
  await expect(preparePath).toBeVisible();
  await expect(secondaryPath).toBeVisible();
  await expect(view).not.toContainText(/依赖未找到|依赖记录重复|依赖循环|依赖引用无效|已达到路径深度上限/);
  await expect(firstUnresolved).toBeVisible();
  await filter.selectOption("gaps");
  await expect(view.getByRole("listitem")).toHaveCount(5);
  await expect(view.getByRole("button",{name:/定位依赖任务/})).toHaveCount(0);
  await expect(firstUnresolved).toBeVisible();
  await pathToggle.press("Enter");
  await expect(filter).toHaveCount(0);
  await pathToggle.press("Enter");
  await expect(filter).toHaveValue("all");
  const locate=secondaryPath.getByRole("button",{name:"定位依赖任务：编译产物 · compile",exact:true});
  await expect(view.getByRole("button",{name:/定位依赖任务/})).toHaveCount(2);
  await locate.press("Enter");
  const jump=page.getByRole("region",{name:"依赖任务定位",exact:true});
  const clear=jump.getByRole("button",{name:"清除搜索",exact:true});
  await expect(clear).toBeFocused();
  // The owner option confirms the board rendered the refresh with equivalent work items.
  showRefreshMarker=true;
  const refresh=page.getByRole("button",{name:"刷新工作",exact:true});
  await refresh.evaluate(button=>button.click());
  await expect(page.getByRole("combobox",{name:"按负责人看待验收或受阻任务",exact:true}).getByRole("option",{name:/等价刷新标记/})).toHaveCount(1);
  await expect(clear).toBeFocused();
  await expect(page.getByRole("searchbox",{name:"搜索小队任务",exact:true})).toHaveValue("交付目标");
  renameTargetOnRefresh=true;
  await refresh.evaluate(button=>button.click());
  const refreshedPath=view.getByRole("listitem").filter({hasText:`另外一个目标 → ${refreshedTitle}`});
  const refreshedLocate=refreshedPath.getByRole("button",{name:`定位依赖任务：${refreshedTitle} · compile`,exact:true});
  await expect(refreshedLocate).toBeVisible();
  await expect(page.getByRole("searchbox",{name:"搜索小队任务",exact:true})).toHaveValue("交付目标");
  const refreshedHeading=page.getByRole("heading",{name:refreshedTitle,exact:true});
  await expect(refreshedHeading).toHaveCount(0);
  await expect(jump).toHaveCount(0);
  await refreshedLocate.press("Enter");
  await expect(clear).toBeFocused();
  await clear.press("Enter");
  await jump.getByRole("button",{name:"定位依赖任务",exact:true}).press("Enter");
  await expect(refreshedHeading).toBeFocused();
  await expect(jump).toHaveCount(0);
  await page.getByRole("searchbox",{name:"搜索小队任务",exact:true}).fill("交付目标");
  showSharedBlocker=true;
  renameTargetOnRefresh=false;
  await refresh.evaluate(button=>button.click());
  const sharedRow=shared.getByRole("listitem");
  await expect(sharedRow).toHaveCount(1);
  await expect(sharedRow).toContainText("编译产物 · compile");
  await expect(sharedRow).toContainText("2 项直接依赖");
  await expect(sharedRow).toContainText("准备阶段 · prepare");
  await expect(sharedRow).toContainText("准备阶段 · secondary");
  await expect(shared).not.toContainText("other-compile");
  const distinctPath=view.getByRole("listitem").filter({hasText:"独立准备 → 编译产物"});
  await expect(distinctPath.getByRole("button",{name:"定位依赖任务：编译产物 · other-compile",exact:true}).first()).toBeVisible();
  await filter.selectOption("gaps");
  await expect(view.getByRole("status")).toHaveText("没有符合筛选条件的依赖证据。");
  await expect(view).not.toContainText("已记录的前置任务均已验收");
  await expect(sharedRow).toHaveCount(1);
  await expect(firstUnresolved).toBeVisible();
  await expect(distinctPath).toHaveCount(0);
  const search=page.getByRole("searchbox",{name:"搜索小队任务",exact:true});
  const secondaryCard=page.getByRole("article",{name:"任务：准备阶段",exact:true})
   .filter({hasText:"secondary 的合成记录"});
  const secondaryHeading=secondaryCard.getByRole("heading",{name:"准备阶段",exact:true});
  const confirmSecondary=async query=>{
   await expect(clear).toBeFocused();
   await expect(search).toHaveValue(query);
   await expect(secondaryCard).toHaveCount(0);
   await clear.press("Enter");
   await expect(search).toHaveValue("");
   await expect(secondaryHeading).toBeVisible();
   await expect(secondaryHeading).not.toBeFocused();
   await jump.getByRole("button",{name:"定位依赖任务",exact:true}).press("Enter");
   await expect(secondaryHeading).toBeFocused();
   await expect(jump).toHaveCount(0);
   await expect(currentWork).toHaveValue(run.runId);
  };
  const beforeBranch=refreshes;
  await expect(sharedRow.getByRole("button",{name:/^定位直接依赖任务：/})).toHaveCount(2);
  await expect(sharedRow.getByRole("button",{name:"定位直接依赖任务：准备阶段 · prepare",exact:true})).toBeVisible();
  await sharedRow.getByRole("button",{name:"定位直接依赖任务：准备阶段 · secondary",exact:true}).press("Enter");
  await expect(filter).toHaveValue("gaps");
  await confirmSecondary("交付目标");
  assert.equal(refreshes,beforeBranch);
  await search.fill("编译产物");
  const compileCard=page.getByRole("article",{name:"任务：编译产物",exact:true})
   .filter({hasText:"主编译的合成记录"});
  const toggle=compileCard.getByText("查看下游影响",{exact:true});
  const impact=page.getByRole("region",{name:"下游影响",exact:true});
  await expect(impact).toHaveCount(0);
  await toggle.press("Enter");
  const impactRows=impact.getByRole("listitem");
  await expect(impactRows).toHaveCount(5);
  await expect(impactRows.filter({hasText:"准备阶段 · prepare"})).toContainText("直接依赖");
  await expect(impactRows.filter({hasText:"准备阶段 · secondary"})).toContainText("直接依赖");
  await expect(impactRows.filter({hasText:"汇合任务 · shared-downstream"})).toContainText("间接依赖");
  await expect(impactRows.filter({hasText:"交付目标 · root"})).toContainText("间接依赖");
  await expect(impactRows.filter({hasText:"直接与间接 · both-paths"})).toContainText("直接依赖");
  await expect(impact).not.toContainText(/循环甲|循环乙|other-compile/);
  await impact.getByRole("button",{name:"定位下游任务：准备阶段 · secondary",exact:true}).press("Enter");
  await confirmSecondary("编译产物");
  for(const invalid of [
   [...sharedBase,item("shared-downstream","重复下游","waiting",["compile"])],
   sharedBase.map(row=>row.workItemId==="compile"?{...row,dependsOn:["shared-downstream"]}:row),
   sharedBase.map(row=>row.workItemId==="shared-downstream"?{...row,dependsOn:[...row.dependsOn,"missing-task"]}:row),
  ]){
   impactOverride=invalid;
   await refresh.evaluate(button=>button.click());
   await expect(impact.getByRole("status")).toContainText("暂无法核对下游任务");
   await expect(impact.getByRole("button")).toHaveCount(0);
   impactOverride=undefined;
   await refresh.evaluate(button=>button.click());
   await expect(impactRows).toHaveCount(5);
  }
  await search.fill("交付目标");
  await ensureOpen(pathToggle);
  const sharedLocate=sharedRow.getByRole("button",{name:"定位共同阻塞任务：编译产物 · compile",exact:true});
  await sharedLocate.press("Enter");
  await expect(clear).toBeFocused();
  await filter.selectOption("gaps");
  outage=true;
  await page.getByRole("button",{name:"刷新工作",exact:true}).press("Enter");
  await expect(view.getByRole("status")).toContainText("当前工作未重新核对");
  await expect(filter).toHaveCount(0);
  await expect(shared).toHaveCount(0);
  await expect(view.getByRole("button")).toHaveCount(0);
  await expect(overview).toContainText("暂不显示依赖总览");
  await expect(view).not.toContainText("编译产物");
  await search.fill("");
  await ensureOpen(toggle);
  await expect(impact.getByRole("status")).toContainText("暂不显示下游影响");
  await expect(impact.getByRole("button")).toHaveCount(0);
  await expect(impactRows).toHaveCount(0);
  outage=false;
  await search.fill("交付目标");
  await refresh.evaluate(button=>button.click());
  await ensureOpen(pathToggle);
  await expect(filter).toHaveValue("all");
  impactOverride=base.map(row=>row===root?{...row,dependsOn:["done"]}:row);
  await refresh.evaluate(button=>button.click());
  await expect(view).toContainText("已记录的前置任务均已验收");
  await expect(view.getByRole("status")).toHaveCount(0);
  impactOverride=[
   {...root,dependsOn:["entry","depth-1"]},
   item("entry","核对入口","waiting",["prepare"]),
   item("prepare","准备阶段","waiting",["secondary"]),
   ...sharedBase.filter(row=>["secondary","compile"].includes(row.workItemId)),
   ...deepBranch,
  ];
  await refresh.evaluate(button=>button.click());
  const middle=view.getByRole("button",{name:/^定位第 \d+ 级依赖：/});
  await expect(middle).toHaveCount(2);
  const beforeMiddle=refreshes;
  await filter.selectOption("gaps");
  await expect(view).toContainText("已达到路径深度上限");
  await expect(middle).toHaveCount(0);
  await filter.selectOption("unresolved");
  const chain=view.getByRole("listitem").filter({hasText:"核对入口 → 准备阶段 → 准备阶段 → 编译产物"});
  await expect(chain.getByRole("button",{name:"定位第 2 级依赖：准备阶段",exact:true})).toBeVisible();
  await chain.getByRole("button",{name:"定位第 3 级依赖：准备阶段",exact:true}).press("Enter");
  await expect(filter).toHaveValue("unresolved");
  await confirmSecondary("交付目标");
  assert.equal(refreshes,beforeMiddle);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamDependencyPath};
