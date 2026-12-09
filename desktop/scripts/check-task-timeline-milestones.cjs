const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTaskTimelineMilestones(browser,url){
 const origin=new URL(url).origin;
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const machine={machineId:"timeline-fixture-machine",name:"时间线合成机器",kind:"windows",platform:"win32",online:true};
 const stamp="2031-01-09T10:00:00Z";
 const task={taskId:"timeline-fixture-task",requestId:"timeline-fixture-request",machineId:machine.machineId,
   message:"关键节点合成任务",status:"failed",updatedAt:stamp,createdAt:stamp,lastSeq:207};
 const events=[{kind:"accepted",text:"明确接收"},
   ...Array.from({length:204},(_,i)=>({kind:"progress",text:"常规输出 "+i+" （不是失败）"})),
   {kind:"waiting",text:"明确等待人工核对"},{kind:"failed",text:"确定的失败事件"}]
   .map((event,i)=>({event,seq:i+1,timestamp:stamp}));
 const unexpected=[],errors=[];
 try {
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot")result={directory:"",configured:true,machines:[machine],nodes:[],tasks:[task],conversations:[],agents:{revision:1,connected:true,items:[]}};
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="ipc"&&params.op==="task"&&params.taskId===task.taskId&&params.machineId===machine.machineId)result={...task,events};
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true}).press("Enter");
  await page.locator(".execution-audit").getByRole("button",{name:/关键节点合成任务/}).press("Enter");
  const dialog=page.getByRole("dialog",{name:"任务详情",exact:true});
  await dialog.getByRole("button",{name:/^执行过程/}).press("Enter");
  const timeline=dialog.getByRole("region",{name:"执行事件",exact:true});
  const jumps=timeline.getByRole("group",{name:"执行里程碑",exact:true});
  const row=timeline.locator(".event");
  await expect(row).toHaveCount(200);
  await jumps.getByRole("button",{name:"定位终态事件",exact:true}).press("Enter");
  await expect(row.last()).toContainText("确定的失败事件");
  await expect(row.last()).toBeFocused();
  await jumps.getByRole("button",{name:"定位首次等待",exact:true}).press("Enter");
  await expect(row.filter({hasText:"明确等待人工核对"})).toBeFocused();
  await jumps.getByRole("button",{name:"定位首次接收",exact:true}).press("Enter");
  await expect(row.first()).toContainText("明确接收");
  await expect(row.first()).toBeFocused();
  await timeline.getByRole("combobox",{name:"筛选事件类型",exact:true}).selectOption("activity");
  await expect(jumps).toHaveCount(0);
  await expect(row.first()).toContainText("不是失败");
  await expect(timeline.getByRole("combobox",{name:"筛选事件类型",exact:true})).toHaveValue("activity");
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTaskTimelineMilestones};
