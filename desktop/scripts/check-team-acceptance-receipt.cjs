const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTeamAcceptanceReceipt(browser,url) {
  const origin=new URL(url).origin;
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
  const member={agentId:"approval-fixture-member",kind:"mcp",entryKey:"fixture-member",name:"模拟成员",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
  const run={runId:"approval-fixture",teamId:"approval-team",name:"验收状态测试",goal:"核对",acceptance:"完成标准",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
  const item=(workItemId,title,state)=>({workItemId,title,state,description:"合成描述",ownerId:member.agentId,kind:"delivery",dependsOn:[],revision:1,round:1,reports:[]});
  const items=[item("accepted","已通过复验","completed"),item("review","复核测试报告","review"),
    item("blocked","暂未拿到产物","blocked"),item("wait","等待前置的任务","waiting"),item("unknown","状态未识别","undefined-stage")];
  const priorArtifact={artifactId:"receipt-artifact",version:"v1",reference:"fixture/v1.md"};
  const currentArtifact={...priorArtifact,version:"v2",reference:"fixture/v2.md"};
  Object.assign(items[0],{round:2,currentReportId:"report-v2",reports:[
    {reportId:"report-v1",round:1,outcome:"submitted",summary:"上一轮产出",reporterId:member.agentId,artifact:priorArtifact},
    {reportId:"report-v2",round:2,outcome:"submitted",summary:"本轮产出",reporterId:member.agentId,artifact:currentArtifact},
  ]});
  const artifactRow=artifact=>({...artifact,workItemId:items[0].workItemId,access:"reference-not-checked"});
  let artifacts=[artifactRow(currentArtifact)];
  const unexpected=[],errors=[];let series="normal";
  try {
    await page.addInitScript(()=>{ window.teamReceiptCopies=[];window.blockTeamClipboard=false;Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText: async text=>{ if(window.blockTeamClipboard)throw Error("fixture denied");
        if(window.holdTeamClipboard)await new Promise(resolve=>{window.releaseTeamClipboard=resolve;});
        window.teamReceiptCopies.push(text);  }}}); });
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
          workItems:series==="dupe"?[items[0],items[0]]:series==="valid"?items.slice(0,4):items,handoffGrants:[],handoffs:[],acceptance: series==="valid"?{acceptedAt:"2031-01-10T00:00:00Z",acceptedBy:"fixture private member",summary:"fixture private summary only"}:null};
      }
      if(method==="team.materials"&&params.runId===run.runId)
        result={schema:1,readOnly:true,snapshotId:"receipt-fixture-index",markdown:"",run:{runId:run.runId,name:run.name,state:run.state},
          documents:{items:[],total:0,hasMore:false,next:null},artifacts};
      if(result!==undefined)return route.fulfill({json:{ok:true,result}});
      unexpected.push(method);return route.abort();
    });
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
    const team=page.locator(".team-workspace");
    await team.getByRole("combobox",{name:"当前工作",exact:true}).selectOption(run.runId);
    const board=team.getByRole("region",{name:"任务板",exact:true});
    const status=board.getByRole("region",{name:"总工作验收进度",exact:true});
    const copy=status.getByRole("button",{name:"复制验收摘要",exact:true});
    const refresh=team.getByRole("button",{name:"刷新工作",exact:true});
    await expect(status).toContainText("暂不能复制验收摘要");
    await expect(copy).toHaveCount(0);
    series="valid";
    await refresh.press("Enter");
    await expect(copy).toBeVisible();
    await board.getByRole("searchbox",{name:"搜索小队任务",exact:true}).fill("暂未拿到产物");
    await copy.press("Enter");
    const expected=["小队工作验收摘要","总任务：4","已验收：1","待验收：1","受阻：1","总工作验收记录：已记录"].join("\n");
    assert.deepEqual(await page.evaluate(()=>window.teamReceiptCopies),[expected]);
    await expect(status).toContainText("fixture private summary only");
    const materials=team.getByRole("region",{name:"公共材料阅读",exact:true});
    const indexDetails=materials.getByText("当前产物引用（未检查可达性）",{exact:true});
    const currentReference=materials.getByText("当前报告中的产物引用 · 已通过复验",{exact:true});
    const refreshMaterials=materials.getByRole("button",{name:"刷新材料索引",exact:true});
    await materials.getByRole("button",{name:"打开材料索引",exact:true}).press("Enter");
    await indexDetails.press("Enter");
    await expect(currentReference).toBeVisible();

    artifacts=[artifactRow(priorArtifact)];
    await refreshMaterials.press("Enter");
    await expect(materials.getByText("查看来源 · 已通过复验",{exact:true})).toHaveCount(1);
    await expect(currentReference).toHaveCount(0);

    artifacts=[artifactRow({...currentArtifact,reference:"fixture/mismatch.md"})];
    await refreshMaterials.press("Enter");
    await expect(materials.getByText("查看关联任务 · 已通过复验",{exact:true})).toHaveCount(1);
    await expect(currentReference).toHaveCount(0);

    artifacts=[];
    await refreshMaterials.press("Enter");
    await expect(materials).toContainText("索引中的产物引用：0 条（未检查文件可达性）");
    await expect(indexDetails).toHaveCount(0);
    await expect(currentReference).toHaveCount(0);
    await page.evaluate(()=>{window.blockTeamClipboard=true});
    await copy.press("Enter");
    const box=status.getByRole("textbox",{name:"小队验收摘要文本",exact:true});
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(expected);
    assert.ok(await status.evaluate(x=>x.scrollWidth<=x.clientWidth+1));
    series="dupe";
    await refresh.press("Enter");
    await expect(copy).toHaveCount(0);
    await expect(status).toContainText("暂不能复制验收摘要");
    series="valid";
    await refresh.press("Enter");
    await expect(copy).toBeVisible();
    await page.evaluate(()=>{window.blockTeamClipboard=false;window.holdTeamClipboard=true;});
    await copy.press("Enter");
    await expect.poll(()=>page.evaluate(()=>typeof window.releaseTeamClipboard)).toBe("function");
    series="stale";
    await refresh.press("Enter");
    await expect(status).toContainText("无法确认最新验收进度");
    await expect(copy).toHaveCount(0);
    await expect(box).toHaveCount(0);
    await page.evaluate(()=>{window.releaseTeamClipboard();window.holdTeamClipboard=false;});
    await expect.poll(()=>page.evaluate(()=>window.teamReceiptCopies.length)).toBe(2);
    await expect(status).not.toContainText("已复制小队验收摘要");
    await expect(box).toHaveCount(0);
    assert.deepEqual(await page.evaluate(()=>window.teamReceiptCopies),[expected,expected]);
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  } finally {
    await page.unrouteAll({behavior:"wait"});
    await page.close();
  }
}
module.exports={checkTeamAcceptanceReceipt};
