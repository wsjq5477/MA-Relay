const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTaskStageReceipt(browser,url){
 const origin=new URL(url).origin;
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const machine={machineId:"observed-time-fixture",name:"时间合成机器",kind:"windows",platform:"win32",online:true};
 const zero="2031-01-09T10:00:00.000Z",start="2031-01-09T10:00:01.250Z",end="2031-01-09T10:01:02.257Z";
 const row=(seq,kind,timestamp)=>({seq,timestamp,event:{kind,text:"合成 "+kind}});
 const accepted=row(1,"accepted",zero),begun=row(2,"started",start),terminal=row(4,"completed",end);
 const fixtures=[
   ["重新排序但记录完整",[terminal,accepted,row(3,"progress",start),begun]],
   ["重复序号与终态",[accepted,begun,row(2,"progress",start),terminal,row(5,"failed",end)]],
   ["倒退且开始时间无效",[accepted,row(2,"started","2031-02-30T10:00:00.000Z"),row(4,"completed","2030-01-01T10:00:00.000Z")]],
   ["没有开始事件",[accepted,terminal]],
   ["任务记录为终态且缺少终态事件",[accepted],"succeeded",accepted.seq],
   ["任务记录为运行中且缺少终态事件",[accepted],"running",accepted.seq],
   ["已有开始事件且缺少终态事件",[accepted,begun],"running",begun.seq],
   ["再次接收后才记录终态",[accepted,begun,row(3,"accepted","2031-01-09T10:00:02.000Z"),terminal]],
   ["阶段内缺少事件时间",[accepted,begun,row(3,"progress",""),terminal]],
   ["阶段内事件时间倒退",[row(4,"progress","2031-01-09T10:00:02.000Z"),accepted,begun,row(3,"progress","2031-01-09T10:00:03.000Z"),row(5,"completed",end)]],
 ];
 const tasks=fixtures.map(([message,events,status="succeeded",lastSeq=5],i)=>({taskId:"observed-fixture-task-"+i,requestId:"observed-fixture-req-"+i,executionId:"fixture-exec-"+i,
   machineId:machine.machineId,message,events,status,updatedAt:end,createdAt:zero,lastSeq}));
 const errors=[],unexpected=[],taskReads=[];let outage=false;
 try{
  await page.addInitScript(()=>{window.stageCopies=[];window.stageClipboardBad=false;Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async value=>{if(window.stageClipboardBad)throw Error("fixture error");window.stageCopies.push(value);}}});});
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot"&&outage)return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"fixture"}}});
   if(method==="snapshot")result={directory:"",configured:true,machines:[machine],nodes:[],tasks,conversations:[],agents:{revision:1,connected:true,items:[]}};
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="ipc"&&params.op==="task"&&params.machineId===machine.machineId){
    taskReads.push(params.taskId);
    result=tasks.find(task=>task.taskId===params.taskId);
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true}).press("Enter");
  const audit=page.locator(".execution-audit"),dialog=page.getByRole("dialog",{name:"任务详情",exact:true});
  const timeline=dialog.getByRole("region",{name:"执行事件",exact:true});
  const spans=timeline.locator(".task-timeline-spans");
  async function open(i){
    await audit.getByRole("button",{name:new RegExp(tasks[i].message)}).press("Enter");
    await dialog.getByRole("button",{name:/^执行过程/}).press("Enter");
    await expect(timeline.locator(".event")).toHaveCount(tasks[i].events.length);
  }
  async function close(){
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
  await open(0);
  const comparisonReadStart=taskReads.length;
  await spans.locator("summary").press("Enter");
  await expect(spans.locator("dt")).toHaveText(["接收到开始","开始到终态","接收到终态"]);
  await expect(spans.locator("dd")).toHaveText(["1.25 秒","1 分 1.007 秒","1 分 2.257 秒"]);
  const copy=spans.getByRole("button",{name:"复制阶段间隔",exact:true});
  const field=spans.getByRole("textbox",{name:"阶段间隔摘要",exact:true});
  await expect(copy).toBeVisible();
  const jump=spans.getByRole("group",{name:"定位阶段端点",exact:true});
  await jump.getByRole("button",{name:"定位接收到开始起点",exact:true}).press("Enter");
  await expect(timeline.locator('[data-timeline-seq="1"]')).toBeFocused();
  await jump.getByRole("button",{name:"定位开始到终态终点",exact:true}).press("Enter");
  await expect(timeline.locator('[data-timeline-seq="4"]')).toBeFocused();
  const sourceLimitation="仅根据已记录事件计算，不代表实际运行或计费时长。记录可能不完整，无法确认端点属于同一次执行尝试。";
  const expected=["已记录的阶段间隔（已观测 3 项，未测得 0 项）","接收到开始：1250 毫秒","开始到终态：61007 毫秒","接收到终态：62257 毫秒",sourceLimitation].join("\n");
  const preview=spans.getByRole("button",{name:"查看可复制的阶段间隔",exact:true});
  await preview.press("Enter");
  await expect(field).toHaveValue(expected);
  assert.deepEqual(await page.evaluate(()=>window.stageCopies),[]);
  await preview.press("Enter");
  await expect(field).toHaveCount(0);
  await copy.press("Enter");
  assert.deepEqual(await page.evaluate(()=>window.stageCopies),[expected]);
  await page.evaluate(()=>{window.stageClipboardBad=true});
  await copy.press("Enter");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(expected);
  outage=true;
  await expect(copy).toHaveCount(0);
  await expect(field).toHaveCount(0);
  await expect(jump).toHaveCount(0);
  assert.deepEqual(await page.evaluate(()=>window.stageCopies),[expected]);
  outage=false;
  await expect(copy).toBeVisible();
  await timeline.getByRole("combobox",{name:"筛选事件类型",exact:true}).selectOption("outcomes");
  await expect(jump).toHaveCount(0);
  await expect(spans).toContainText("部分端点不在当前筛选或页内");
  await expect(spans.locator("dd")).toHaveText(["1.25 秒","1 分 1.007 秒","1 分 2.257 秒"]);
  await preview.press("Enter");
  await expect(field).toHaveValue(expected);
  assert.deepEqual(await page.evaluate(()=>window.stageCopies),[expected]);
  assert.ok(taskReads.slice(comparisonReadStart).every(taskId=>taskId===tasks[0].taskId), "Stage review requested an unrelated task");
  await close();
  await open(1);
  const coverage=timeline.getByRole("list",{name:"未计算的阶段间隔",exact:true});
  async function expandCoverage(){await timeline.getByText("查看未计算的阶段间隔",{exact:true}).press("Enter");}
  await expandCoverage();
  await expect(coverage).toContainText("序号与其他事件重复");
  await expect(coverage).toContainText("有多条候选记录");
  await expect(spans).toHaveCount(0);
  await expect(copy).toHaveCount(0);
  await close();
  await open(2);
  await expandCoverage();await expect(coverage).toContainText("序号或时间无效");
  await expect(spans).toHaveCount(0);
  await expect(copy).toHaveCount(0);
  await close();
  await open(3);
  await expandCoverage();await expect(coverage).toContainText("缺少记录");
  await spans.locator("summary").press("Enter");
  await expect(spans.locator("dt")).toHaveText(["接收到终态"]);
  await expect(spans.locator("dd")).toHaveText(["1 分 2.257 秒"]);
  await preview.press("Enter");
  await expect(field).toHaveValue([
    "已记录的阶段间隔（已观测 1 项，未测得 2 项）",
    "接收到终态：62257 毫秒",
    "未测得的间隔：接收到开始、开始到终态",
    sourceLimitation,
  ].join("\n"));
  const missingTerminalEvidence=timeline.getByText(
    "当前任务记录为终态，执行记录中缺少终态事件。",
    {exact:true}
  );
  await expect(missingTerminalEvidence).toHaveCount(0);
  await close();

  await open(4);
  await expect(missingTerminalEvidence).toBeVisible();
  await expect(timeline.locator('.event[data-timeline-seq="1"]')).toHaveCount(1);
  await expect(spans).toHaveCount(0);
  outage=true;
  await expect(missingTerminalEvidence).toHaveCount(0);
  outage=false;
  await expect(missingTerminalEvidence).toBeVisible();
  await close();

  await open(5);
  await expect(missingTerminalEvidence).toHaveCount(0);
  await expect(timeline.locator('.event[data-timeline-seq="1"]')).toHaveCount(1);
  await expect(spans).toHaveCount(0);
  await close();

  await open(6);
  await spans.locator("summary").press("Enter");
  const partialExpected=[
    "已记录的阶段间隔（已观测 1 项，未测得 2 项）",
    "接收到开始：1250 毫秒",
    "未测得的间隔：开始到终态、接收到终态",
    sourceLimitation,
  ].join("\n");
  await page.evaluate(()=>{window.stageClipboardBad=false});
  await copy.press("Enter");
  assert.deepEqual(await page.evaluate(()=>window.stageCopies),[expected,partialExpected]);
  await page.evaluate(()=>{window.stageClipboardBad=true});
  await copy.press("Enter");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(partialExpected);
  const copyStatus=spans.getByRole("status");
  await expect(copyStatus).toHaveText("剪贴板不可用，可以手动复制阶段间隔。");
  Object.assign(tasks[6], {
    events:[accepted,begun,row(3,"progress",start),terminal],status:"succeeded",lastSeq:terminal.seq,
  });
  await expect(field).toHaveValue(expected);
  await expect(copyStatus).toHaveCount(0);
  assert.deepEqual(await page.evaluate(()=>window.stageCopies),[expected,partialExpected]);
  await close();

  await open(7);
  await expandCoverage();
  await expect(coverage).toContainText("开始到终态");
  await expect(spans).toHaveCount(0);
  await close();

  for (const i of [8,9]) {
    await open(i);
    await expandCoverage();
    await expect(coverage).toContainText("开始到终态");
    await spans.locator("summary").press("Enter");
    await expect(spans.locator("dt")).toHaveText(["接收到开始"]);
    await preview.press("Enter");
    await expect(field).toHaveValue(partialExpected);
    await close();
  }
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTaskStageReceipt};
