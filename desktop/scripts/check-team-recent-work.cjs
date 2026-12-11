const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");
async function checkTeamRecentWork(browser, url) {
 const origin = new URL(url).origin;
 const page = await browser.newPage({ viewport: { width: 390, height: 850 }, serviceWorkers: "block" });
 const agent = {agentId:"recent-member",entryKey:"recent-fixture",name:"本地成员",kind:"mcp",role:"leader",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false};
 const make = i => ({runId:"recent-fixture-"+i,name:"同名工作",state:"active",paused:false,teamId:"recent-team",goal:"合成目标",acceptance:"完结条件",charter:"",leaderId:agent.agentId,memberIds:[agent.agentId],revision:1});
 const stableRuns = Array.from({length:7},(_,i)=>make(i+1));
 const d1 = "E:\\Synthetic-Team-Recent-1", d2 = "E:\\Synthetic-Team-Recent-2";
 const calls = [], unexpected = [], errors = [];
 let directory = d1, outage = false, duplicate = false, wrong = false, unmatched = false;
 try {
  page.on("pageerror", error=>errors.push(error.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot")result={directory,configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
   if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
   if(method==="team.snapshot"){
    if(outage)return route.fulfill({json:{ok:false,error:{code:"BACKEND_UNAVAILABLE",message:"合成断线"}}});
    const runs = unmatched ? [make(1), make(3), make(3)] : stableRuns;
    result={stage:"I07C1",automaticCoordination:false,agents:[agent],teams:[],runs:duplicate?[...runs,make(6)]:runs};
   }
   if(method==="team.refresh"){
    calls.push(params.runId);
    let run=stableRuns.find(item=>item.runId===params.runId);
    if(wrong&&params.runId===make(7).runId)run=make(1);
    if(run)result={run,members:[agent],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],workItems:[],handoffGrants:[],handoffs:[],acceptance:null};
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  const open = async () => {
   await page.goto(url);
   await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  };
  await open();
  const current=page.getByRole("combobox",{name:"当前工作",exact:true});
  const recent=page.getByRole("region",{name:"最近打开的工作",exact:true});
  const recentItem=i=>recent.getByRole("button",{name:new RegExp("recent-fixture-"+i+"(?:\\D|$)")});
  await expect(current).toHaveValue("");
  for (let i=1;i<=6;i++) {
   await current.selectOption(make(i).runId);
   await expect(recentItem(i)).toBeVisible();
  }
  await expect(recent.getByRole("button")).toHaveCount(5);
  await expect(recentItem(1)).toHaveCount(0);
  wrong=true;
  await current.selectOption(make(7).runId);
  await expect.poll(()=>calls.includes(make(7).runId)).toBe(true);
  await expect(recentItem(7)).toHaveCount(0);
  await recentItem(3).press("Enter");
  await expect(current).toHaveValue(make(3).runId);
  const reminder = page.getByRole("region", {name:"待回访的工作",exact:true});
  const mark = reminder.getByRole("button", {name:"标记当前工作为待回访",exact:true});
  const marked = reminder.getByRole("status");
  const openMarked = reminder.getByRole("button", {name:"打开待回访工作",exact:true});
  const keep = reminder.getByRole("button", {name:"在此设备保留待回访工作",exact:true});
  const openKept = reminder.getByRole("button", {name:"打开本机保留的待回访工作",exact:true});
  const clearKept = reminder.getByRole("button", {name:"移除本机保留",exact:true});
  const unconfirmedKept = reminder.getByText("本机保留的工作暂无法确认", {exact:true});
  const readKept = scope => page.evaluate(directory =>
   localStorage.getItem("agentbridge.team.follow-up.v1:" + JSON.stringify(directory)), scope);
  await expect(mark).toBeVisible();
  await expect(marked).toHaveText("尚未标记");
  await mark.press("Enter");
  await expect(marked).toHaveText("同名工作 · "+make(3).runId);
  await expect(mark).toHaveAttribute("aria-pressed","true");
  await current.selectOption(make(6).runId);
  await expect(mark).toHaveAttribute("aria-pressed","false");
  await expect(marked).toHaveText("同名工作 · "+make(3).runId);
  await openMarked.press("Enter");
  await expect(current).toHaveValue(make(3).runId);
  await expect(mark).toHaveAttribute("aria-pressed","true");
  outage=true;
  await expect(recentItem(6)).toHaveCount(0);
  await expect(reminder).toHaveCount(0);
  outage=false;
  await expect(recentItem(6)).toBeVisible();
  await expect(marked).toHaveText("同名工作 · "+make(3).runId);
  await current.selectOption(make(6).runId);
  await expect(mark).toHaveAttribute("aria-pressed","false");
  await mark.press("Enter");
  await expect(marked).toHaveText("同名工作 · "+make(6).runId);
  duplicate=true;
  await expect(recentItem(6)).toHaveCount(0);
  await expect(reminder).toHaveCount(0);
  duplicate=false;
  await expect(recentItem(6)).toBeVisible();
  await expect(marked).toHaveText("尚未标记");
  await mark.press("Enter");
  await expect(marked).toHaveText("同名工作 · "+make(6).runId);
  directory=d2;
  await expect(current).toHaveValue("");
  await expect(recentItem(3)).toHaveCount(0);
  directory=d1;
  await expect(current).toHaveValue("");
  await expect(recentItem(3)).toBeVisible();
  await expect(reminder).toHaveCount(0);
  await open();
  await expect(current).toHaveValue("");
  await expect(recentItem(3)).toBeVisible();
  assert.equal(await readKept(d1), null);
  assert.equal(await readKept(d2), null);

  const status = recent.getByRole("status");
  const refreshesBeforeRecovery = calls.length;
  const readSaved = scope => page.evaluate(directory =>
   localStorage.getItem("agentbridge.team.recent-work.v1:" + JSON.stringify(directory)), scope);
  const saved = await readSaved(d1);
  assert.ok(JSON.parse(saved).includes(make(3).runId));

  outage = true;
  await expect(status).toHaveText("工作列表暂不可用。可刷新后重试。");
  await expect(recent.getByRole("button")).toHaveCount(0);
  await expect(current).toHaveValue("");
  assert.equal(await readSaved(d1), saved);
  assert.equal(calls.length, refreshesBeforeRecovery);
  outage = false;
  await open();
  await expect(recentItem(3)).toBeVisible();

  unmatched = true;
  await expect(status).toHaveText("当前列表中没有可确认的最近工作。可从「当前工作」选择。");
  await expect(recent.getByRole("button")).toHaveCount(0);
  await expect(current).toHaveValue("");

  directory = d2;
  await open();
  await expect(current.locator(`option[value="${make(1).runId}"]`)).toHaveCount(1);
  await expect(current).toHaveValue("");
  await expect(recent).toHaveCount(0);
  assert.equal(await readSaved(d2), null);
  directory = d1;
  await open();
  await expect(status).toHaveText("当前列表中没有可确认的最近工作。可从「当前工作」选择。");
  assert.equal(await readSaved(d1), saved);
  assert.equal(calls.length, refreshesBeforeRecovery);

  await current.selectOption(make(1).runId);
  await expect(recent.getByRole("button", {name:/^同名工作(?: · recent-fixture-1)?$/})).toBeVisible();
  await expect(recent.getByRole("button")).toHaveCount(1);
  await expect(status).toHaveText("另有 4 项最近工作在当前列表中无法确认。");
  const recoveryCalls = calls.slice(refreshesBeforeRecovery);
  assert.ok(recoveryCalls.length > 0);
  assert.ok(recoveryCalls.every(id => id === make(1).runId));

  unmatched = false;
  await open();
  await current.selectOption(make(6).runId);
  await expect(mark).toBeVisible();
  await expect(keep).toHaveCount(0);
  await mark.press("Enter");
  await expect(keep).toBeVisible();
  assert.equal(await readKept(d1), null);
  await keep.press("Enter");
  await expect(clearKept).toBeVisible();
  assert.equal(await readKept(d1), make(6).runId);
  assert.equal(await readKept(d2), null);

  const callsBeforeKeptReload = calls.length;
  await open();
  await expect(openKept).toBeVisible();
  await expect(current).toHaveValue("");
  assert.equal(calls.length, callsBeforeKeptReload);
  outage = true;
  await expect(reminder).toHaveCount(0);
  assert.equal(await readKept(d1), make(6).runId);
  outage = false;
  await expect(openKept).toBeVisible();
  duplicate = true;
  await expect(unconfirmedKept).toBeVisible();
  await expect(openKept).toHaveCount(0);
  await expect(keep).toHaveCount(0);
  assert.equal(await readKept(d1), make(6).runId);
  duplicate = false;
  await expect(openKept).toBeVisible();
  unmatched = true;
  await expect(unconfirmedKept).toBeVisible();
  await expect(openKept).toHaveCount(0);
  await expect(keep).toHaveCount(0);
  assert.equal(await readKept(d1), make(6).runId);
  assert.equal(calls.length, callsBeforeKeptReload);
  unmatched = false;
  await openKept.press("Enter");
  await expect(current).toHaveValue(make(6).runId);
  await expect(mark).toHaveAttribute("aria-pressed","false");

  directory = d2;
  await open();
  await expect(current).toHaveValue("");
  await expect(reminder).toHaveCount(0);
  await current.selectOption(make(1).runId);
  await mark.press("Enter");
  await keep.press("Enter");
  await expect(clearKept).toBeVisible();
  assert.equal(await readKept(d2), make(1).runId);
  assert.equal(await readKept(d1), make(6).runId);
  await open();
  await expect(openKept).toBeVisible();
  const callsBeforeConcurrentChange = calls.length;
  await page.evaluate(scope => {
   localStorage.setItem("agentbridge.team.follow-up.v1:" + JSON.stringify(scope), "");
  }, d2);
  await openKept.press("Enter");
  await expect(unconfirmedKept).toBeVisible();
  await expect(reminder).toContainText("本机记录已更改，未执行本次操作");
  await expect(current).toHaveValue("");
  assert.equal(calls.length, callsBeforeConcurrentChange);
  assert.equal(await readKept(d2), "");
  await clearKept.press("Enter");
  await expect(reminder).toHaveCount(0);
  assert.equal(await readKept(d2), null);
  assert.equal(await readKept(d1), make(6).runId);

  directory = d1;
  await open();
  await expect(openKept).toBeVisible();
  const recentBeforeClear = await readSaved(d1);
  await clearKept.press("Enter");
  await expect(reminder).toHaveCount(0);
  assert.equal(await readKept(d1), null);
  await open();
  await expect(current).toHaveValue("");
  await expect(reminder).toHaveCount(0);
  assert.equal(await readSaved(d1), recentBeforeClear);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamRecentWork};
