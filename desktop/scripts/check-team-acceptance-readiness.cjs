const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTeamAcceptanceReadiness(browser,url) {
  const origin=new URL(url).origin;
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
  const member={agentId:"approval-fixture-member",kind:"mcp",entryKey:"fixture-member",name:"模拟成员",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
  const run={runId:"approval-fixture",teamId:"approval-team",name:"验收状态测试",goal:"核对",acceptance:"完成标准",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
  const item=(workItemId,title,state)=>({workItemId,title,state,description:"合成描述",ownerId:member.agentId,kind:"delivery",dependsOn:[],revision:1,round:1,reports:[]});
  const items=[item("accepted","已通过复验","completed"),item("review","复核测试报告","review"),
    item("blocked","暂未拿到产物","blocked"),item("wait","等待前置的任务","waiting"),item("unknown","状态未识别","undefined-stage")];
  const unexpected=[],errors=[];let series="normal";
  try {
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
        if(series==="stale")return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"fixture unavailable"}}});
        result={run,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],
          workItems:series==="all" ? items.map(x=>({...x,state:"completed"})) : items,handoffGrants:[],handoffs:[],acceptance:null};
      }
      if(result!==undefined)return route.fulfill({json:{ok:true,result}});
      unexpected.push(method);return route.abort();
    });
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
    const team=page.locator(".team-workspace");
    await team.getByRole("combobox",{name:"当前工作",exact:true}).selectOption(run.runId);
    const board=team.getByRole("region",{name:"任务板",exact:true});
    const status=board.getByRole("region",{name:"总工作验收进度",exact:true});
    const locate=status.getByRole("button",{name:"定位待验收任务",exact:true});
    const search=board.getByRole("searchbox",{name:"搜索小队任务",exact:true});
    await expect(status).toContainText("等待依赖 1 项");
    await expect(status).toContainText("待验收 1 项");
    await expect(status).toContainText("受阻 1 项");
    await expect(status).toContainText("状态未确认 1 项");
    await expect(status).toContainText("此处只查看任务验收记录。");
    const followUp=status.getByRole("checkbox",{name:"只看待验收或受阻任务",exact:true});
    await followUp.check();
    await expect(board.getByRole("article",{name:"任务：复核测试报告",exact:true})).toBeVisible();
    await expect(board.getByRole("article",{name:"任务：暂未拿到产物",exact:true})).toBeVisible();
    await expect(board.getByRole("article",{name:"任务：已通过复验",exact:true})).toHaveCount(0);
    await expect(board.getByRole("article",{name:"任务：等待前置的任务",exact:true})).toHaveCount(0);
    await expect(board.getByRole("button",{name:"验收总工作",exact:true})).toHaveCount(0);
    await locate.press("Enter");
    await expect(board.getByRole("heading",{name:"复核测试报告",exact:true})).toBeFocused();
    await search.fill("暂未拿到产物");
    await locate.press("Enter");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("暂未拿到产物");
    await expect(status).toContainText("当前搜索隐藏了待验收任务。");
    assert.ok(await status.evaluate(x=>x.scrollWidth<=x.clientWidth+1));
    series="stale";
    const refresh=team.getByRole("button",{name:"刷新工作",exact:true});
    await refresh.press("Enter");
    await expect(status).toContainText("无法确认最新验收进度");
    await expect(status.getByRole("list")).toHaveCount(0);
    await expect(locate).toHaveCount(0);
    await expect(followUp).toHaveCount(0);
    series="all";
    await team.getByRole("button",{name:"重试读取",exact:true}).press("Enter");
    await expect(status).toContainText("所有任务均已验收，仍需人工核对总工作完成标准。");
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  } finally {
    await page.unrouteAll({behavior:"wait"});
    await page.close();
  }
}
module.exports={checkTeamAcceptanceReadiness};
