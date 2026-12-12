const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkDelegationEvidenceExplain(browser,url) {
  const origin=new URL(url).origin;
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
  const directory=""; // This read-only fixture does not mount the separate graph layout subsystem.
  const machines=["A","B"].map(id=>({machineId:"history-"+id,name:"历史机器 "+id,online:true,kind:"windows",platform:"win32"}));
  const stamp="2031-03-01T00:00:00Z";
  const task=(id,h,request,status)=>({taskId:id,machineId:"history-"+h,requestId:request,nodeId:"receiver",conversationId:"fixture-history",message:"合成原结果 "+h,status,updatedAt:stamp});
  const tasks=[task("same-task","A","known-a","succeeded"),task("same-task","B","known-b","failed"),
    task("legacy-duplicate","A","legacy-a","running"),task("legacy-duplicate","B","legacy-b","succeeded")];
  const receipt=(delegationId,message,state,taskId,requestId)=>({delegationId,requestId,taskId,leaderId:"leader",memberId:"receiver",
    parentRequestId:"history-parent",message,state,conversationId:"fixture-history",createdAt:stamp});
  const delegations=[
    receipt("known-exact","已有原执行","accepted","same-task","known-b"),
    receipt("wait-exact","等待的委派","pending"),
    receipt("reject-exact","拒绝的委派","rejected"),
    receipt("unknown-exact","归属不明的委派","accepted","legacy-duplicate"),
    receipt("missing-exact","未关联到执行记录","accepted","absent-task"),
  ];
  const reads=[],unexpected=[],errors=[];let outage=false;
  try{
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
      if(u.pathname!=="/rpc")return route.continue();
      const {method,params={}}=req.postDataJSON();let result;
      if(method==="snapshot"&&outage)return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"fixture unavailable"}}});
      if(method==="snapshot")result={directory,configured:true,machines,nodes:[],agents:{revision:1,connected:true,items:[]},tasks,conversations:[],delegations};
      if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
      if(method==="graphPending")result=[];
      if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
      if(method==="ipc"&&params.op==="task"){
        reads.push(params.machineId);
        result=tasks.find(t=>t.taskId===params.taskId&&t.machineId===params.machineId);
      }
      if(result!==undefined)return route.fulfill({json:{ok:true,result}});
      unexpected.push(method);return route.abort();
    });
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button",{name:"关系与授权",exact:true}).press("Enter");
    const history=page.getByRole("region",{name:"最近委派",exact:true});
    const rows=history.locator(".network-delegation");
    const status=history.getByRole("combobox",{name:"委派记录状态",exact:true});
    const search=history.getByRole("searchbox",{name:"搜索最近委派",exact:true});
    await expect(rows).toHaveCount(5);
    await status.selectOption("pending");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("等待的委派");
    const explanation=history.getByText("为什么找不到原执行",{exact:true});
    const received=history.getByText("原委派回执显示已接收，仅凭回执无法确认执行结果。",{exact:true});
    const scope=history.getByText("只能核对当前快照中可见的记录，无法确认是否覆盖了所有来源。",{exact:true});
    await explanation.press("Enter");
    await expect(history).toContainText("已记录待委派状态");
    await expect(received).toHaveCount(0);
    await expect(scope).toBeVisible();
    await expect(rows.first()).toBeDisabled();
    await search.fill("known-b");
    await expect(rows).toHaveCount(0);
    await expect(history.getByRole("status")).toContainText("隐藏了 ID 完全匹配");
    await history.getByRole("button",{name:"清除委派筛选",exact:true}).press("Enter");
    await expect(search).toBeFocused();
    await status.selectOption("ambiguous");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("无法确认原任务归属");
    await explanation.press("Enter");
    await expect(history).toContainText("有多条记录符合当前委派证据");
    await expect(received).toBeVisible();
    await expect(scope).toBeVisible();
    await expect(rows.first()).toBeDisabled();
    await status.selectOption("missing");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("原任务未读取");
    await explanation.press("Enter");
    await expect(history).toContainText("这不代表执行未发生");
    await expect(received).toBeVisible();
    await expect(scope).toBeVisible();
    outage=true;
    await expect(history).toContainText("当前没有新快照");
    await expect(history).not.toContainText("这不代表执行未发生");
    await expect(received).toHaveCount(0);
    await expect(scope).toHaveCount(0);
    outage=false;
    await expect(history).toContainText("这不代表执行未发生");
    await expect(received).toHaveCount(1);
    await expect(scope).toHaveCount(1);
    await expect(rows.first()).toBeDisabled();
    assert.deepEqual(reads,[]);
    assert.ok(await history.evaluate(x=>x.scrollWidth<=x.clientWidth+1));
    await status.selectOption("execution");
    await search.fill("known-b");
    await expect(rows).toHaveCount(1);
    await expect(explanation).toHaveCount(0);
    await expect(received).toHaveCount(0);
    await expect(scope).toHaveCount(0);
    outage=true;
    await expect(rows.first()).toContainText("上次读取：");
    const historical = history.getByText("原执行读取状态",{exact:true});
    await historical.press("Enter");
    await expect(history).toContainText("不能用来确认当前执行状态");
    assert.deepEqual(reads,[]);
    outage=false;
    await expect(historical).toHaveCount(0);
    await expect(rows.first()).not.toContainText("上次读取：");
    await rows.first().press("Enter");
    await expect.poll(()=>reads[0]).toBe("history-B");
    assert.ok(reads.length > 0 && reads.every(source => source === "history-B"), "periodic refresh may reread only the explicitly selected source");
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkDelegationEvidenceExplain};
