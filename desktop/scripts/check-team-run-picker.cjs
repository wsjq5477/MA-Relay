const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTeamRunPicker(browser,url) {
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const member={agentId:"run-member",entryKey:"run-fixture",name:"模拟成员",kind:"mcp",role:"leader",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false};
 const run=(runId,name,state,paused=false)=>({runId,name,state,paused,teamId:"team-run-fixture",goal:"合成目标",acceptance:"完结条件",charter:"",leaderId:member.agentId,memberIds:[member.agentId],revision:1});
 const active=run("fixture-run-active","正在进行的编译","active");
 const paused=run("fixture-run-paused","晚点继续的检查","active",true);
 const done=run("fixture-run-finished","已经验收的文件","completed");
 const sameName=run("fixture-run-finished-other",done.name,"completed");
 const closed=run("fixture-run-closed","已归档旧工作","closed");
 const duplicate=run("fixture-run-duplicate","编号重复的工作一","active",true);
 const runs=[active,paused,done,sameName,closed,duplicate,run(duplicate.runId,"编号重复的工作二","completed")];
 const unexpected=[],errors=[],reads=[];
 let snapshotReads=0, snapshotFailed=false;
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot")result={directory:"",configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="team.snapshot"){
    snapshotReads++;
    if(snapshotFailed)return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"mock"}}});
    result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs};
   }
   if(method==="team.refresh"){
    reads.push(params.runId);
    const current=runs.find(item=>item.runId===params.runId);
    if(current)result={run:current,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],workItems:[],handoffGrants:[],handoffs:[],acceptance:null};
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.addInitScript(() => {
   const interval=window.setInterval.bind(window);
   window.setInterval=(fn,ms,...args)=>interval(fn,ms===2500?120000:ms,...args);
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  const chooser=page.getByRole("region",{name:"选择小队工作",exact:true});
  const current=chooser.getByRole("combobox",{name:"当前工作",exact:true});
  const search=chooser.getByRole("searchbox",{name:"搜索工作名称或完整 ID",exact:true});
  const filter=chooser.getByRole("combobox",{name:"工作状态",exact:true});
  const openExact=chooser.getByRole("button",{name:"打开精确匹配的工作",exact:true});
  await expect(current.locator("option")).toHaveCount(6);
  await expect(current.locator("option").filter({hasText:done.name})).toHaveText([
   `${done.name} · 已验收 · ${done.runId}`,
   `${sameName.name} · 已验收 · ${sameName.runId}`,
  ]);
  await current.selectOption(active.runId);
  await expect.poll(()=>reads.slice()).toEqual([active.runId]);
  const readsBeforeLookup=reads.slice();
  await filter.selectOption("paused");
  await expect(current).toHaveValue(active.runId);
  await expect(current.locator("option")).toHaveText(["选择工作，或在下方新建","正在进行的编译 · 进行中 · 筛选范围外","晚点继续的检查 · 已暂停"]);
  await search.fill(" " + paused.runId + " ");
  await expect(current.locator("option")).toHaveCount(3);
  await expect(current).toHaveValue(active.runId);
  await expect(openExact).toBeVisible();
  await search.press("Enter");
  await expect(search).toBeFocused();
  await expect(current).toHaveValue(active.runId);
  assert.deepEqual(reads,readsBeforeLookup);
  await search.fill(paused.runId.toUpperCase());
  await expect(current.locator("option")).toHaveCount(2);
  await expect(openExact).toHaveCount(0);
  await search.fill(paused.runId.slice(0,-1));
  await expect(current.locator("option")).toHaveCount(2);
  await expect(openExact).toHaveCount(0);
  const status=chooser.getByRole("status");
  const clearStatus=chooser.getByRole("button",{name:"清除状态筛选",exact:true});
  await search.fill("不存在");
  await expect(status).toContainText("没有符合条件的工作");
  await expect(status).toContainText("当前工作已保留");
  await expect(current).toHaveValue(active.runId);
  await expect(openExact).toHaveCount(0);
  const snapshotsBeforeLookup=snapshotReads;
  await search.fill(duplicate.runId);
  await expect(status).toContainText("完整 ID 对应多项工作");
  await expect(clearStatus).toHaveCount(0);
  await expect(openExact).toHaveCount(0);
  await expect(current.locator("option")).toHaveCount(2);
  await chooser.getByRole("button",{name:"清除筛选",exact:true}).press("Enter");
  await expect(current.locator("option")).toHaveCount(6);
  await filter.selectOption("paused");
  const exactQuery=" " + done.runId + " ";
  await search.fill(exactQuery);
  await expect(status).toContainText("完整 ID 匹配的工作不在当前状态筛选范围内");
  await expect(current.locator("option")).toHaveCount(2);
  await expect(current).toHaveValue(active.runId);
  await expect(clearStatus).toBeVisible();
  await expect(openExact).toHaveCount(0);
  assert.ok(await chooser.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await current.focus();
  await page.keyboard.press("Tab");
  await expect(clearStatus).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(filter).toHaveValue("all");
  await expect(current).toBeFocused();
  await expect(search).toHaveValue(exactQuery);
  await expect(current).toHaveValue(active.runId);
  await expect(current.locator("option")).toHaveText([
   "选择工作，或在下方新建",
   "正在进行的编译 · 进行中 · 筛选范围外",
   `${done.name} · 已验收 · ${done.runId}`,
  ]);
  await expect(clearStatus).toHaveCount(0);
  assert.deepEqual(reads,readsBeforeLookup);
  assert.equal(snapshotReads,snapshotsBeforeLookup);
  await filter.selectOption("accepted");
  await expect(openExact).toBeVisible();
  snapshotFailed=true;
  const refresh=chooser.getByRole("button",{name:"刷新工作",exact:true});
  await refresh.press("Enter");
  await expect(page.getByText(/暂无法刷新小队设置/)).toBeVisible();
  await expect(openExact).toHaveCount(0);
  assert.deepEqual(reads,readsBeforeLookup);
  snapshotFailed=false;
  await refresh.press("Enter");
  await expect(openExact).toBeVisible();
  await expect.poll(()=>reads.slice()).toEqual([...readsBeforeLookup,active.runId]);
  await current.focus();
  await page.keyboard.press("Tab");
  await expect(openExact).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(current).toHaveValue(done.runId);
  await expect(current).toBeFocused();
  await expect(search).toHaveValue(exactQuery);
  await expect(filter).toHaveValue("accepted");
  await expect(openExact).toHaveCount(0);
  await expect.poll(()=>reads.slice()).toEqual([...readsBeforeLookup,active.runId,done.runId]);
  assert.ok(await chooser.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamRunPicker};
