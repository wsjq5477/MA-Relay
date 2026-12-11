const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkExactTaskLocator(browser,url) {
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const origin=new URL(url).origin,calls=[],unexpected=[],errors=[];
 const machine={machineId:"locator-task-machine",name:"定位机器",kind:"windows",platform:"win32",online:true};
 const directory="E:\\Synthetic-Private-Locator";
 const task={machineId:machine.machineId,nodeId:"loc-node",taskId:"loc-task",conversationId:"loc-conv",requestId:"req-741",executionId:"loc-exec",
  status:"succeeded",message:"带隐私的模拟原任务",lastSummary:"示例原文",lastSeq:1,targetAgent:"mock",
  createdAt:"2031-02-01T00:00:00Z",updatedAt:"2031-02-01T00:00:00Z"};
 const expected=JSON.stringify(["ma-relay-task/v1",machine.machineId,task.nodeId,task.taskId,task.requestId,task.executionId,task.conversationId]);
 const replacement={...task,executionId:"loc-exec-different",message:"不能打开替代任务"};
 const otherMachine={...machine,machineId:"locator-other-machine",name:"另一台定位机器"};
 const otherTask={...task,machineId:otherMachine.machineId};
 let mode="valid",badReply=false;
 try{
  await page.addInitScript(()=>{
   // Keep unrelated polling out of this explicit locator/read fixture.
   const fixtureInterval=window.setInterval.bind(window);
   window.setInterval=(callback,delay,...args)=>fixtureInterval(callback,delay===1500?3600000:delay,...args);
   window.locatorCopies=[];window.locatorClipboardBad=false;
   Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async value=>{
    if(window.locatorClipboardBad)throw Error("fixture");window.locatorCopies.push(value);
   }}});
  });
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
   if(method==="snapshot"){
    if(mode==="stale")return route.fulfill({json:{ok:false,error:{code:"BACKEND_UNAVAILABLE",message:"locator fixture outage"}}});
    const snapshot={directory,configured:true,machines:[machine],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:mode==="duplicate"?[task,replacement]:[task],conversations:[]};
    result=mode==="other-machine"?{...snapshot,machines:[otherMachine],tasks:[otherTask]}:snapshot;
   }
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
   if(method==="ipc"&&params.op==="task"){
    calls.push([params.machineId,params.taskId]);
    result=badReply?replacement:task;
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method+":"+params.op);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true}).press("Enter");
  const audit=page.locator(".execution-audit"), drawer=page.getByRole("dialog",{name:"任务详情"});
  await audit.getByRole("button",{name:"任务定位码",exact:true}).press("Enter");
  const panel=audit.getByRole("region",{name:"任务定位码",exact:true});
  const entry=panel.getByRole("textbox",{name:"粘贴任务定位码",exact:true});
  const open=panel.getByRole("button",{name:"打开任务审计",exact:true});
  const source=panel.getByRole("textbox",{name:"当前任务定位码",exact:true});
  const copy=panel.getByRole("button",{name:"复制任务定位码",exact:true});
  const reuse=panel.getByRole("button",{name:"填入当前任务定位码",exact:true});
  await audit.getByRole("button",{name:"生成定位码："+machine.machineId+" / "+task.taskId,exact:true}).press("Enter");
  await expect(source).toHaveValue(expected);
  await copy.press("Enter");
  assert.deepEqual(await page.evaluate(()=>window.locatorCopies),[expected]);
  await page.evaluate(()=>{window.locatorClipboardBad=true;});
  await copy.press("Enter");
  await expect(source).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(reuse).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue(expected);
  await expect(reuse).toHaveCount(0);
  assert.deepEqual(await page.evaluate(()=>window.locatorCopies),[expected]);
  assert.deepEqual(calls,[]);
  await entry.fill(expected.replace("ma-relay-task/v1","ma-relay-task/v9"));
  await open.press("Enter");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveAttribute("aria-invalid","true");
  await expect(entry).toHaveAccessibleDescription("任务定位码格式无效。");
  await page.keyboard.press("Tab");
  await expect(open).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(reuse).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue(expected);
  await expect(entry).toHaveAttribute("aria-invalid","false");
  await expect(entry).toHaveAccessibleDescription("");
  assert.deepEqual(calls,[]);
  await entry.fill("a".repeat(1601));
  await expect(entry).toHaveValue("");
  await expect(panel).toContainText("任务定位码过长");
  await entry.fill("  "+expected+"  ");
  assert.deepEqual(calls,[]);
  const refresh=page.getByRole("button",{name:"刷新数据",exact:true});
  mode="duplicate";await refresh.press("Enter");
  await expect(source).toHaveCount(0);
  await open.press("Enter");
  await expect(panel).toContainText("找到可唯一核对的原任务");
  assert.deepEqual(calls,[]);
  const returnToEntry=panel.getByRole("button",{name:"返回定位码输入",exact:true});
  await expect(returnToEntry).toHaveCount(0);
  mode="stale";await refresh.press("Enter");
  await expect(open).toBeDisabled();
  mode="valid";await refresh.press("Enter");
  await expect(open).toBeEnabled();
  badReply=true;
  await open.press("Enter");
  await expect(drawer).toContainText("未打开替代记录");
  await expect(drawer).not.toContainText(replacement.message);
  await page.keyboard.press("Escape");
  badReply=false;await open.press("Enter");
  await expect(drawer).toContainText(task.message);
  assert.ok(calls.length&&calls.every(c=>c[0]===machine.machineId&&c[1]===task.taskId));
  const callsBeforeScopeChange=calls.slice();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  const pasted="  "+expected+"  ";
  await returnToEntry.press("Enter");
  await expect(entry).toBeFocused();
  await expect(entry).toHaveValue(pasted);
  assert.deepEqual(await entry.evaluate(node=>[node.selectionStart,node.selectionEnd]),[0,pasted.length]);
  await expect(returnToEntry).toHaveCount(0);
  await expect(drawer).toBeHidden();
  assert.deepEqual(calls,callsBeforeScopeChange);
  mode="other-machine";await refresh.press("Enter");
  await expect(audit.getByRole("button",{name:"生成定位码："+otherMachine.machineId+" / "+otherTask.taskId,exact:true})).toBeVisible();
  await expect(source).toHaveCount(0);
  await entry.fill(expected);
  await expect(open).toBeEnabled();
  await open.press("Enter");
  await expect(panel.getByRole("status")).toContainText("当前列表未确认原机器");
  await expect(panel.getByRole("button",{name:"检查机器范围",exact:true})).toBeVisible();
  await expect(entry).toBeFocused();
  await expect(reuse).toHaveCount(0);
  await expect(drawer).toBeHidden();
  assert.deepEqual(calls,callsBeforeScopeChange);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkExactTaskLocator};
