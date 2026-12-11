const assert = require("node:assert/strict");
const {expect} = require("../node_modules/@playwright/test");
async function checkTeamStopTriage(browser, url) {
  const origin = new URL(url).origin;
  const page = await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
  const member = {agentId:"triage-leader",kind:"mcp",entryKey:"triage-member", name:"同名执行者",purpose:"受控",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
  const run = {runId:"triage-run",teamId:"triage-team",name:"停止核对",goal:"仅定位",acceptance:"需复验",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"stopping",paused:true,revision:1};
  const item = (attemptId,state,stopState,extra={}) => ({attemptId,runId:run.runId,agentId:member.agentId,nodeId:"fixture-node",requestId:"request-"+attemptId,message:"attempt body: "+attemptId,state,stop:{state:stopState},...extra});
  const attempts = [
    item("pending","unknown","confirmed"),item("done","cancelled","unknown"),
    item("identity","succeeded","pending",{continuationError:"unverified"}),
    item("missing","future_state","awaiting_original"),
    item("same","running","pending"),item("same","running","pending"),
    item("foreign","running","pending",{runId:"other-run"}),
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
      if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[run]};
      if(method==="team.refresh"&&params.runId===run.runId&&outage)return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"controlled"}}});
      if(method==="team.refresh"&&params.runId===run.runId)result={run,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts,workItems:[],handoffGrants:[],handoffs:[],acceptance:null,stopSupported:true,stop:{requestedAt:"2030-01-01T00:00:00Z",total:4,unresolved:2,externalCount:1}};
      if(result===undefined){outside.push(method);return route.abort();}
      return route.fulfill({json:{ok:true,result}});
    });
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
    await page.locator(".team-workspace").getByRole("combobox",{name:"当前工作",exact:true}).selectOption(run.runId);
    const status=page.getByRole("region",{name:"工作停止进度",exact:true});
    const list=status.getByRole("list");
    await expect(list.getByRole("listitem")).toHaveCount(4);
    const pick=id=>page.getByRole("button",{name:"定位原执行 同名执行者 · "+id,exact:true});
    const row=id=>list.getByRole("listitem").filter({has:pick(id)});
    await expect(row("pending")).toContainText("原执行终态待核对");
    await expect(row("pending")).toContainText("取消操作已确认，仍以原执行终态为准");
    await expect(row("done")).toContainText("原执行已取消");
    await expect(row("done")).toContainText("取消回应待核对，只查询原操作");
    await expect(row("identity")).toContainText("原会话身份未核对");
    await expect(row("identity")).not.toContainText("原执行已完成");
    await expect(row("missing")).toContainText("缺少可识别的原执行状态");
    await expect(list).not.toContainText(/attempt body| · same| · foreign/);
    assert.ok(await status.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    for(const id of ["pending","done"]){
      const recorded=await pick(id).evaluate(button=>{
        const originalFetch=window.fetch,made=[];
        window.fetch=(...args)=>{made.push(String(args[0]));return originalFetch(...args);};
        try{button.click();return made;}finally{window.fetch=originalFetch;}
      });
      assert.deepEqual(recorded,[]);
      await expect(page.locator(".team-attempt").filter({hasText:"attempt body: "+id}).getByRole("heading")).toBeFocused();
    }
    outage=true;
    await page.getByRole("button",{name:"刷新工作",exact:true}).press("Enter");
    await expect(status).toContainText("上次核对的停止记录，当前未核实");
    await expect(pick("pending")).toBeDisabled();
    outage=false;
    await page.getByRole("button",{name:"刷新工作",exact:true}).press("Enter");
    await expect(pick("pending")).toBeEnabled();
    assert.ok(!calls.some(m=>m==="team.stopRun"||m==="team.execute"||m==="teams.cancel"||m==="team.closeRun"));
    assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
  } finally {await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamStopTriage};