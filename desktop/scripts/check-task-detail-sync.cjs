// Production renderer, disposable Coordinator and a read-only synthetic task.
const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");

async function checkTaskDetailSync(browser, url) {
 const page = await browser.newPage({viewport:{width:800,height:600}});
 const origin = new URL(url).origin;
 const errors=[], writes=[];
 let offline=false, held=false, failed=0, sourceUnavailable=false;
 let resume;
 const gate=new Promise(r=>{resume=r;});
 try {
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(), url=new URL(req.url());
   if(url.origin!==origin){ writes.push(url.origin);return route.abort();}
   if(url.pathname!=="/rpc")return route.continue();
   const {method,params}=req.postDataJSON();
   if(method==="snapshot" && offline){
    failed++;
    return route.fulfill({json:{ok:false,error:{code:"TEST_OFFLINE",message:"受控快照失败"}}});
   }
   if(method==="ipc" && params?.op==="task" && params.taskId==="preview-task-1"){
    if(sourceUnavailable)return route.fulfill({json:{ok:false,error:{code:"TEST_SOURCE_ERROR",message:"受控来源详情读取失败"}}});
    const response=await route.fetch(),body=await response.json();
    const {waiting,result,error,...task}=body.result;
    if(held)await gate;
    return route.fulfill({response,json:{ok:true,result:{...task,status:"running",events:[],lastSeq:0}}});
   }
   if(["saveGraphLayout","saveCollaboration","nodeRequest","team.execute","cancelTask","replyPermission"].includes(method)||(method==="ipc"&&["cancel","reply","submit","continue"].includes(params?.op))){writes.push(method);return route.abort();}
   return route.continue();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true}).click();
  await page.getByRole("searchbox",{name:"搜索任务"}).fill("preview-task-1");
  await page.getByRole("list",{name:"原任务列表"}).getByRole("button").click();
  const drawer=page.getByRole("dialog",{name:"任务详情"});
  await expect(drawer.getByText("Agent 正在处理需求",{exact:true})).toBeVisible();
  offline=true;
  await expect.poll(()=>failed).toBeGreaterThan(0);
  await expect(drawer.getByText("工作台同步中断",{exact:true})).toBeVisible({timeout:2300});
  await expect(drawer.getByText("Agent 正在处理需求",{exact:true})).toHaveCount(0);
  await expect(drawer.locator(".task-audit-request-id code")).toContainText("preview-request-1");
  held=true; offline=false;
  await expect(drawer.getByText("工作台已恢复同步，等待更新原任务详情。",{exact:true})).toBeVisible();
  held=false;resume();
  await expect(drawer.getByText("Agent 正在处理需求",{exact:true})).toBeVisible();
  sourceUnavailable=true;
  await expect(drawer.getByText("任务详情暂不可用",{exact:true})).toBeVisible();
  await expect(drawer.getByText("工作台同步中断",{exact:true})).toHaveCount(0);
  await expect(drawer.getByText("Agent 正在处理需求",{exact:true})).toHaveCount(0);
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log("Task detail freshness: outage and recovery verified");
 }finally{resume();await page.close();}
}

module.exports = { checkTaskDetailSync };
