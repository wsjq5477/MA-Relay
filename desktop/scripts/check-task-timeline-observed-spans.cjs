const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTaskTimelineObservedSpans(browser,url){
 const origin=new URL(url).origin;
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const machine={machineId:"observed-time-fixture",name:"时间合成机器",kind:"windows",platform:"win32",online:true};
 const zero="2031-01-09T10:00:00.000Z",start="2031-01-09T10:00:01.250Z",end="2031-01-09T10:01:02.250Z";
 const row=(seq,kind,timestamp)=>({seq,timestamp,event:{kind,text:"合成 "+kind}});
 const accepted=row(1,"accepted",zero),begun=row(2,"started",start),terminal=row(4,"completed",end);
 const fixtures=[
   ["重新排序但记录完整",[terminal,accepted,row(3,"progress",start),begun]],
   ["重复序号与终态",[accepted,begun,row(2,"progress",start),terminal,row(5,"failed",end)]],
   ["倒退且开始时间无效",[accepted,row(2,"started","2031-02-30T10:00:00.000Z"),row(4,"completed","2030-01-01T10:00:00.000Z")]],
   ["没有开始事件",[accepted,terminal]],
   ["开始时间晚于终态",[accepted,row(2,"started","2031-01-09T11:00:00.125Z"),terminal]],
 ];
 const tasks=fixtures.map(([message,events],i)=>({taskId:"observed-fixture-task-"+i,requestId:"observed-fixture-req-"+i,
   machineId:machine.machineId,message,events,status:"succeeded",updatedAt:end,createdAt:zero,lastSeq:5}));
 const errors=[],unexpected=[];
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot")result={directory:"",configured:true,machines:[machine],nodes:[],tasks,conversations:[],agents:{revision:1,connected:true,items:[]}};
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="ipc"&&params.op==="task"&&params.machineId===machine.machineId)result=tasks.find(task=>task.taskId===params.taskId);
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
  await spans.locator("summary").press("Enter");
  await expect(spans.locator("dt")).toHaveText(["接收到开始","开始到终态","接收到终态"]);
  await expect(spans.locator("dd")).toHaveText(["1.25 秒","1 分 1 秒","1 分 2.25 秒"]);
  await timeline.getByRole("combobox",{name:"筛选事件类型",exact:true}).selectOption("activity");
  await expect(spans.locator("dd")).toHaveText(["1.25 秒","1 分 1 秒","1 分 2.25 秒"]);
  await close();
  await open(1);
  await expect(spans).toHaveCount(0);
  await close();
  await open(2);
  await expect(spans).toHaveCount(0);
  await close();
  await open(3);
  await spans.locator("summary").press("Enter");
  await expect(spans.locator("dt")).toHaveText(["接收到终态"]);
  await expect(spans.locator("dd")).toHaveText(["1 分 2.25 秒"]);
  await close();
  await open(4);
  await spans.locator("summary").press("Enter");
  await expect(spans.locator("dt")).toHaveText(["接收到开始"]);
  await expect(spans.locator("dd")).toHaveText(["1 小时 0 分 0.125 秒"]);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTaskTimelineObservedSpans};
