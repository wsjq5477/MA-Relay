const assert = require("node:assert/strict");
const {expect} = require("../node_modules/@playwright/test");
async function checkTeamStopTriage(browser, url) {
  const origin = new URL(url).origin;
  const page = await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
  const member = {agentId:"triage-leader",kind:"mcp",entryKey:"triage-member", name:"同名执行者",purpose:"受控",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
  const run = {runId:"triage-run",teamId:"triage-team",name:"停止核对",goal:"仅定位",acceptance:"需复验",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"stopping",paused:true,revision:1};
  const otherRun = {...run,runId:"triage-other-run",name:"另一项停止核对"};
  const item = (attemptId,state,stopState,extra={}) => ({attemptId,runId:run.runId,agentId:member.agentId,nodeId:"fixture-node",requestId:"request-"+attemptId,message:"attempt body: "+attemptId,state,stop:{state:stopState},...extra});
  let attempts = [
    item("pending","running","pending"),item("done","cancelled","unknown"),
    item("identity","succeeded","pending",{continuationError:"unverified"}),
    item("missing","future_state","awaiting_original"),
    item("transition","running","unknown"),
    item("ambiguous","running","pending"),item("gone","running","pending"),
    item("same","running","pending"),item("same","running","pending"),
    item("foreign","running","pending",{runId:"other-run"}),
    item("pending","succeeded","confirmed",{runId:otherRun.runId}),
  ];
  const calls=[], outside=[], errors=[];
  let outage=false;
  try {
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const req=route.request(), parsed=new URL(req.url());
      if(parsed.origin!==origin){outside.push(parsed.origin);return route.abort();}
      if(parsed.pathname!=="/rpc") return route.continue();
      const {method,params={}}=req.postDataJSON();let result;
      calls.push(method);
      if(method==="snapshot")result={directory:"",configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
      if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
      if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[run,otherRun]};
      if(method==="team.refresh"){
        const selectedRun=[run,otherRun].find(candidate=>candidate.runId===params.runId);
        if(selectedRun&&outage)return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"controlled"}}});
        if(selectedRun)result={run:selectedRun,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:selectedRun===run?attempts:[item("other","running","pending",{runId:otherRun.runId})],workItems:[],handoffGrants:[],handoffs:[],acceptance:null,stopSupported:true,stop:{requestedAt:"2030-01-01T00:00:00Z",total:7,unresolved:0,externalCount:1}};
      }
      if(result===undefined){outside.push(method);return route.abort();}
      return route.fulfill({json:{ok:true,result}});
    });
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
    const runPicker=page.locator(".team-workspace").getByRole("combobox",{name:"当前工作",exact:true});
    await runPicker.selectOption(run.runId);
    const status=page.getByRole("region",{name:"工作停止进度",exact:true});
    const list=status.getByRole("list",{name:"当前已读取的停止记录",exact:true});
    await expect(list.getByRole("listitem")).toHaveCount(7);
    const pick=id=>page.getByRole("button",{name:"定位原执行 同名执行者 · "+id,exact:true});
    const row=id=>list.getByRole("listitem").filter({has:pick(id)});
    await expect(row("pending")).toContainText("原执行终态待核对");
    await expect(row("done")).toContainText("原执行已取消");
    await expect(row("done")).toContainText("取消回应待核对，只查询原操作");
    await expect(row("identity")).toContainText("原会话身份未核对");
    await expect(row("identity")).not.toContainText("原执行已完成");
    await expect(row("missing")).toContainText("缺少可识别的原执行状态");
    await expect(list).not.toContainText(/attempt body| · same| · foreign/);
    assert.ok(await status.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    const clickWithoutFetch=async button=>{
      const recorded=await button.evaluate(button=>{
        const originalFetch=window.fetch,made=[];
        window.fetch=(...args)=>{made.push(String(args[0]));return originalFetch(...args);};
        try{button.click();return made;}finally{window.fetch=originalFetch;}
      });
      assert.deepEqual(recorded,[]);
    };
    for(const id of ["pending","done"]){
      await clickWithoutFetch(pick(id));
      await expect(page.locator(".team-attempt").filter({has:page.getByText("attempt body: "+id,{exact:true})}).locator(":scope > h3[tabindex=\"-1\"]")).toBeFocused();
    }
    const capture=status.getByRole("button",{name:"记录停止核对检查点",exact:true});
    const update=status.getByRole("button",{name:"更新停止核对检查点",exact:true});
    const comparison=status.getByRole("region",{name:"停止核对对照",exact:true});
    const compared=id=>comparison.getByRole("listitem").filter({has:page.getByText(id,{exact:true})});
    const refresh=page.getByRole("button",{name:"刷新工作",exact:true});
    await expect(comparison).toHaveCount(0);
    await expect(capture).toBeEnabled();
    await clickWithoutFetch(capture);
    await expect(compared("pending")).toContainText("原执行仍待核对终态");
    attempts=[
      item("pending","running","confirmed"),item("done","cancelled","unknown"),
      item("identity","succeeded","pending",{continuationError:"unverified"}),
      item("missing","future_state","awaiting_original"),
      item("transition","succeeded","unknown"),
      item("ambiguous","succeeded","confirmed"),item("ambiguous","running","pending",{stop:undefined}),
      item("new","failed","confirmed"),
      item("foreign","succeeded","confirmed",{runId:otherRun.runId}),
    ];
    await refresh.press("Enter");
    await expect(row("pending")).toContainText("取消操作已确认，仍以原执行终态为准");
    await expect(compared("pending")).toContainText("原执行仍待核对终态");
    await expect(compared("pending")).toContainText("取消记录变化 · 取消请求已记录，正在核对回应 → 取消操作已确认，仍以原执行终态为准");
    await expect(compared("transition")).toContainText("核实终态变化 · 原执行终态待核对 → 原执行已完成");
    await expect(compared("transition")).not.toContainText("取消记录变化");
    await expect(compared("done")).toContainText("终态未变 · 原执行已取消");
    await expect(compared("new")).toContainText("新纳入核对 · 原执行失败");
    for(const id of ["ambiguous","gone","identity","missing","same"]){
      await expect(compared(id)).toHaveText(id+" · 原执行证据不可用或不明确");
    }
    await expect(comparison).not.toContainText(/attempt body|request-|foreign/);
    assert.ok(await status.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    const frozen=await comparison.innerText();
    attempts=[item("pending","failed","confirmed")];
    outage=true;
    await refresh.press("Enter");
    await expect(status).toContainText("上次核对的停止记录，当前未核实");
    await expect(pick("pending")).toBeDisabled();
    await expect(update).toBeDisabled();
    assert.equal(await comparison.innerText(),frozen);
    outage=false;
    await refresh.press("Enter");
    await expect(pick("pending")).toBeEnabled();
    await expect(compared("pending")).toContainText("核实终态变化 · 原执行终态待核对 → 原执行失败");
    await expect(update).toBeEnabled();
    await clickWithoutFetch(update);
    await expect(compared("pending")).toContainText("终态未变 · 原执行失败");
    await expect(compared("transition")).toHaveCount(0);
    await status.getByRole("button",{name:"清除停止核对检查点",exact:true}).press("Enter");
    await expect(comparison).toHaveCount(0);
    await expect(capture).toBeFocused();
    await clickWithoutFetch(capture);
    await expect(comparison).toBeVisible();
    await runPicker.selectOption(otherRun.runId);
    await expect(row("other")).toHaveCount(1);
    await expect(comparison).toHaveCount(0);
    await expect(capture).toBeEnabled();
    await runPicker.selectOption(run.runId);
    await expect(row("pending")).toHaveCount(1);
    await expect(comparison).toHaveCount(0);
    assert.ok(!calls.some(m=>m==="team.stopRun"||m==="team.execute"||m==="teams.cancel"||m==="team.closeRun"));
    assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
  } finally {await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamStopTriage};