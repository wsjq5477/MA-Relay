const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkDelegationActivityBoard(browser,url,routeFocus=false){
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const dir="E:/Synthetic-Activity-Board",errors=[],unexpected=[],reads=[];
 const m=(id,name)=>({machineId:id,name,kind:"windows",platform:"win32",online:true});
 const a=m("board-from","发送端"),b=m("board-to","执行端");
 const n=(id,machine,name)=>({nodeId:id,machineId:machine.machineId,name,adapter:"codex",online:true,connected:true,available:true,healthy:true,status:"connected",activeTasks:0,workspace:"",executionSupported:true});
 const from=n("board-from-node",a,"调用者"),to=n("board-to-node",b,"执行者");
 const make=(i,state,machine=b)=>({machineId:machine.machineId,nodeId:to.nodeId,taskId:"board-task-"+i,requestId:"req-"+i,executionId:"execution-"+i,
  conversationId:"conv-"+i,status:state,message:"模拟执行 "+i,lastSummary:"",lastSeq:1,targetAgent:"board",
  createdAt:"2031-04-10T08:00:00Z",updatedAt:"2031-04-10T08:00:00Z"});
 const second={...to,nodeId:"board-to-node-second"};
 const additional={...make(15,"succeeded"),nodeId:second.nodeId};
 const local={...to,nodeId:"board-local-node",machineId:a.machineId};
 const sameMachine={...make(16,"succeeded",a),nodeId:local.nodeId};
 const task1=make(11,"running"),task2=make(12,"running"),task3=make(13,"succeeded"),wrong=make(14,"running",a);
 const receipt=t=>({delegationId:"delegation-"+t.taskId,requestId:t.requestId,taskId:t.taskId,leaderId:from.nodeId,memberId:t.nodeId,
  parentRequestId:"fixture-origin",message:"fixture private prompt",state:"accepted",conversationId:t.conversationId,createdAt:t.createdAt});
 const tasks=[task1,task2,task3,wrong,...(routeFocus?[additional,sameMachine]:[])],delegations=tasks.map(receipt);
 let mode="normal";
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot"){
    if(mode==="stale")return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"fixture"}}});
    const target=mode==="disconnected"||mode==="wait-disconnected"?{...to,connected:false}:to;
    const observed=mode==="waiting"||mode==="wait-disconnected" ? tasks.map(task => task===task1||task===task2 ? {...task,waiting:{kind:task===task1?"permission":"input",summary:"do not display pending details",requestIds:["private-fixture-id"]}} : task) : tasks;
    result={directory:dir,configured:true,machines:[a,b],nodes:[from,target,...(routeFocus?[second,local]:[])],agents:{items:[],revision:1,connected:true},tasks:mode==="duplicate"?[...tasks,{...task1,executionId:"replacement"}]:observed,conversations:[],delegations,
     collaboration:{revision:1,leaderId:from.nodeId,memberIds:[to.nodeId,...(routeFocus&&mode!=="route-removed"?[second.nodeId,local.nodeId]:[])]}};
    if(mode==="reissued")result.delegations=[{...delegations[0],delegationId:"fixture-reissued"},...delegations.slice(1)];
   }
   if(method==="preview.preferences")result={directory:dir,platform:"win32",theme:"dark",distribution:""};
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:7,groups:{[a.machineId]:{x:60,y:65},[b.machineId]:{x:300,y:80}},nodes:{[from.nodeId]:{x:30,y:60},[to.nodeId]:{x:35,y:130},...(routeFocus?{[second.nodeId]:{x:35,y:280},[local.nodeId]:{x:35,y:240}}:{})},viewport:{x:45,y:45,zoom:0.85}};
   if(method==="ipc"&&params.op==="task"){
    reads.push([params.machineId,params.taskId]);result=tasks.find(t=>t.machineId===params.machineId&&t.taskId===params.taskId);
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method+":"+params.op);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"关系与授权",exact:true}).press("Enter");
  await page.getByText("委派活动看板",{exact:true}).press("Enter");
  const board=page.getByRole("region",{name:"委派活动看板",exact:true});
  const lookup=board.getByRole("searchbox",{name:"原请求 ID",exact:true});
  const drawer=page.getByRole("dialog",{name:"任务详情",exact:true});
  const disabledButtons=board.getByRole("button",{name:/^打开委派原执行：/,disabled:true});
  const navigate=async(first,...steps)=>{
    const before=reads.length;
    await lookup.focus();
    for(const [key,task] of [["Tab",first],...steps]){
      await page.keyboard.press(key);
      await expect(board.getByRole("button",{name:"打开委派原执行："+task.taskId,exact:true})).toBeFocused();
    }
    await expect(drawer).toHaveCount(0);
    assert.equal(reads.length,before);
  };
  const only=task=>navigate(task,["ArrowUp",task],["ArrowDown",task],["Home",task],["End",task]);
  if(routeFocus){
    const direction=board.getByRole("combobox",{name:"委派方向",exact:true});
    const stage=board.getByRole("combobox",{name:"执行阶段",exact:true});
    const boundary=board.getByRole("combobox",{name:"机器边界",exact:true});
    const rows=board.getByRole("listitem");
    const label="发送端 / 调用者 → 执行端 / 执行者";
    await expect(direction.getByRole("option")).toHaveText(["全部方向","1. 发送端 / 调用者 → 发送端 / 执行者","2. "+label,"3. "+label]);
    await expect(board).toContainText("同一登记机器 ID 1 条，不同登记机器 ID 4 条");
    await expect(board).toContainText("仅凭不同的登记机器 ID 无法确认端点位于独立物理主机");
    await stage.focus();
    await page.keyboard.press("Tab");
    await expect(boundary).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(boundary).toHaveValue("same");
    await expect(rows).toHaveText([/board-task-16/]);
    await page.keyboard.press("ArrowDown");
    await expect(boundary).toHaveValue("distinct");
    await expect(rows).toHaveCount(4);
    await page.keyboard.press("Tab");
    await expect(direction).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(lookup).toBeFocused();
    await direction.selectOption({label:"3. "+label});
    await expect(rows).toHaveCount(1);
    await lookup.fill(task3.requestId);
    await expect(rows).toHaveCount(0);
    await expect(board.getByRole("button",{name:/^打开委派原执行：/})).toHaveCount(0);
    await lookup.fill(additional.requestId);
    await expect(rows).toHaveText([/board-task-15/]);
    await boundary.selectOption("same");
    await expect(rows).toHaveCount(0);
    await expect(direction).toHaveValue("3");
    await expect(lookup).toHaveValue(additional.requestId);
    await boundary.selectOption("distinct");
    await expect(rows).toHaveText([/board-task-15/]);
    await stage.selectOption("active");
    await expect(board.getByRole("listitem")).toHaveCount(0);
    await expect(direction).toHaveValue("3");
    await stage.selectOption("all");
    await boundary.selectOption("all");
    const refresh=()=>page.getByRole("button",{name:"刷新数据",exact:true}).press("Enter");
    mode="route-removed";await refresh();
    await expect(direction).toHaveCount(0);
    await expect(rows).toHaveCount(0);
    for(const value of ["req-1",task1.requestId.toUpperCase(),` ${task1.requestId} `,task1.taskId,wrong.requestId]){
      await lookup.fill(value);
      await expect(rows).toHaveCount(0);
    }
    await lookup.fill(task1.requestId);
    await expect(rows).toHaveText([/board-task-11 · 实时执行/]);
    await expect(page.getByRole("dialog",{name:"任务详情",exact:true})).toHaveCount(0);
    assert.deepEqual(reads,[]);
    await lookup.fill("");
    await expect(board.getByRole("listitem")).toHaveCount(3);
    mode="normal";await refresh();
    await expect(direction).toHaveValue("");
    await expect(rows).toHaveCount(5);
    await navigate(task1,["ArrowDown",task2],["ArrowDown",task3],["ArrowDown",additional],["ArrowDown",sameMachine]);
    await lookup.fill(additional.requestId);
    await only(additional);
    await lookup.fill("");
    await boundary.selectOption("distinct");
    await navigate(task1,["End",additional]);
    await direction.selectOption("3");
    await only(additional);
    mode="stale";await refresh();
    await expect(direction).toHaveCount(0);
    await expect(boundary).toHaveCount(0);
    await expect(board).not.toContainText("同一登记机器 ID 1 条");
    await expect(rows).toHaveCount(5);
    await expect(disabledButtons).toHaveCount(5);
    mode="normal";await refresh();
    await expect(direction).toHaveValue("");
    await expect(boundary).toHaveValue("distinct");
    await expect(rows).toHaveCount(4);
    assert.deepEqual(reads,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);

    const sidebar=page.locator(".sidebar");
    const machineView=sidebar.getByRole("button",{name:"接入配置",exact:true});
    const graphView=sidebar.getByRole("button",{name:"关系与授权",exact:true});
    const summary=page.locator(".delegation-activity-board > summary:visible");
    const activate=(control,input)=>
      input==="keyboard" ? control.press("Enter") : control.click();
    for(const [input,value,task,machineBoundary,routeRows] of [
      ["keyboard","3",additional,"distinct",1],
      ["pointer","2",task2,"distinct",3],
      ["pointer","3",additional,"distinct",1],
      ["keyboard","2",task2,"distinct",3],
      ["keyboard","1",sameMachine,"same",1],
    ]){
      await expect(drawer).toHaveCount(0);
      await boundary.selectOption(machineBoundary);
      await direction.selectOption(value);
      await expect(rows).toHaveCount(routeRows);
      await lookup.fill(task.requestId);
      await expect(rows).toHaveCount(1);
      const beforeOpen=reads.length;
      const openOriginal=board.getByRole("button",{name:"打开委派原执行："+task.taskId,exact:true});
      await activate(openOriginal,input);
      await expect(drawer).toHaveCount(1);
      await expect(drawer).toContainText(task.message);
      await expect.poll(()=>reads.length).toBeGreaterThan(beforeOpen);
      assert.ok(reads.slice(beforeOpen).every(([machineId,taskId])=>
        machineId===task.machineId&&taskId===task.taskId));

      await activate(drawer.getByRole("button",{name:"关闭任务详情",exact:true}),input);
      await expect(drawer).toHaveCount(0);
      const beforeSwitch=reads.length;
      await activate(machineView,input);
      await expect(summary).toHaveCount(0);
      await expect(drawer).toHaveCount(0);
      await activate(graphView,input);
      await expect(summary).toHaveCount(1);
      await activate(summary,input);
      await expect(board).toHaveCount(1);
      await expect(board.locator("ul:visible")).toHaveCount(3);
      await expect(rows).toHaveCount(5);
      await expect(drawer).toHaveCount(0);
      assert.deepEqual(reads.slice(beforeSwitch),[]);
    }
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    return;
  }
  await expect(board.getByRole("heading")).toHaveText("发送端 / 调用者 → 执行端 / 执行者");
  await expect(board.getByRole("listitem")).toHaveCount(3);
  const running=board.getByRole("listitem").filter({hasText:"实时执行"});
  const inconclusive=board.getByRole("listitem").filter({hasText:"终态未确认"});
  await expect(running).toHaveText([/board-task-11/,/board-task-12/]);
  await expect(board.locator('[data-observed-running="true"]')).toHaveCount(2);
  await expect(board).not.toContainText("board-task-14");
  await expect(board).not.toContainText("fixture private prompt");
  const coverage=board.getByRole("region",{name:"看板证据覆盖",exact:true});
  await expect(coverage).toContainText("已核对 1 个方向、3 条原执行");
  await expect(coverage).toContainText("1 条记录未通过原执行核对");
  await expect(coverage).not.toContainText("board-task-14");
  const filter=board.getByRole("combobox",{name:"执行阶段"});
  await navigate(task1,["ArrowDown",task2],["ArrowDown",task3],["ArrowUp",task2],
    ["Shift+Tab",task1],["Tab",task2]);
  await filter.selectOption("terminal");
  await expect(board.getByRole("listitem")).toHaveCount(1);
  await expect(running).toHaveCount(0);
  await expect(board).toContainText("board-task-13");
  await expect(coverage).toContainText("已核对 1 个方向、3 条原执行");
  await only(task3);
  await filter.selectOption("active");
  await expect(board.getByRole("listitem")).toHaveCount(2);
  await navigate(task1,["ArrowUp",task1],["End",task2],["ArrowDown",task2],
    ["Home",task1]);
  const refreshButton=page.getByRole("button",{name:"刷新数据",exact:true});
  const refresh=()=>refreshButton.press("Enter");
  // Deliver a snapshot without transferring keyboard focus to the refresh button.
  const refreshInPlace=()=>refreshButton.evaluate(button=>button.click());
  mode="duplicate";await refreshInPlace();
  await expect(board.getByRole("listitem")).toHaveCount(1);
  await expect(board).not.toContainText("board-task-11");
  await expect(board).toContainText("同一登记机器 ID 0 条，不同登记机器 ID 2 条");
  await expect(lookup).toBeFocused();
  await expect(filter).toHaveValue("active");
  await only(task2);
  mode="normal";await refreshInPlace();await expect(board.getByRole("listitem")).toHaveCount(2);
  const openOriginal=board.getByRole("button",{name:"打开委派原执行：board-task-12",exact:true});
  await expect(openOriginal).toBeFocused();
  await lookup.fill(task1.requestId);
  await only(task1);
  mode="reissued";await refreshInPlace();
  await expect(lookup).toBeFocused();
  await expect(lookup).toHaveValue(task1.requestId);
  await page.keyboard.press("Tab");
  await expect(board.getByRole("button",{name:"打开委派原执行："+task1.taskId,exact:true})).toBeFocused();
  await filter.focus();
  mode="waiting";await refreshInPlace();
  await expect(board).toContainText("board-task-11 · 原执行等待许可");
  await expect(filter).toBeFocused();
  await lookup.fill("");
  await expect(board).toContainText("board-task-12 · 原执行等待输入");
  await expect(board).not.toContainText(/do not display pending details|private-fixture-id/);
  await expect(board.locator('[data-observed-running="true"]')).toHaveCount(0);
  mode="wait-disconnected";await refresh();
  await expect(board).not.toContainText(/原执行等待许可|原执行等待输入/);
  await expect(inconclusive).toHaveText([/board-task-11/,/board-task-12/]);
  await expect(running).toHaveCount(0);
  await expect(board.locator('[data-observed-running="true"]')).toHaveCount(0);
  await navigate(task1,["End",task2]);
  mode="stale";await refreshInPlace();
  await expect(board).toContainText("当前快照未验证");
  await expect(coverage).toContainText("证据数量未知");
  await expect(inconclusive).toHaveCount(0);
  await expect(running).toHaveCount(0);
  await expect(board.locator('[data-observed-running="true"]')).toHaveCount(0);
  await expect(disabledButtons).toHaveCount(2);
  await expect(lookup).toBeFocused();
  await expect(drawer).toHaveCount(0);
  assert.deepEqual(reads,[]);
  mode="normal";await refreshInPlace();
  await expect(openOriginal).toBeEnabled();
  await expect(lookup).toBeFocused();
  for(const [stage,task,key] of [["all",task3,"Enter"],["all",task3,"Space"],["active",task2,"Enter"]]){
    await filter.selectOption(stage);
    const beforeOpen=reads.length;
    await navigate(task1,["End",task]);
    await page.keyboard.press(key);
    await expect(drawer).toContainText(task.message);
    await expect.poll(()=>reads.length).toBeGreaterThan(beforeOpen);
    for(const read of reads.slice(beforeOpen))assert.deepEqual(read,[b.machineId,task.taskId]);
    await drawer.getByRole("button",{name:"关闭任务详情",exact:true}).press("Enter");
    await expect(drawer).toHaveCount(0);
  }
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkDelegationActivityBoard,checkDelegationRouteFocus:(browser,url)=>checkDelegationActivityBoard(browser,url,true)};
