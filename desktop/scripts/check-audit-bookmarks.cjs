const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");
async function checkAuditBookmarks(browser,url) {
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const a={machineId:"audit-bookmark-a",name:"甲机",kind:"windows",platform:"win32",online:true};
 const b={...a,machineId:"audit-bookmark-b",name:"乙机"};
 const task=(m,n)=>({machineId:m.machineId,nodeId:m.machineId+"-node",taskId:"same-task",requestId:"req-"+n,executionId:"execution-"+n,
  conversationId:"conversation-"+n,status:"succeeded",message:"本机模拟记录"+n,lastSummary:"",lastSeq:0,targetAgent:"fixture",
  createdAt:"2031-01-01T00:00:00Z",updatedAt:"2031-01-01T00:00:00Z"});
 const one=task(a,701),two=task(b,702),replacement={...one,requestId:"req-799",executionId:"execution-799",message:"不要打开替代任务"};
 const dir1="E:\\Synthetic-Audit-Bookmark-1", dir2="E:\\Synthetic-Audit-Bookmark-2";
 let directory=dir1,outage=false,replace=false,ambiguous=false,badReply=false,snapshotTasks=null,historical=false;
 const calls=[],external=[],errors=[];
 try{
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(origin!==u.origin){external.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
   if(method==="snapshot"){
    if(outage)return route.fulfill({json:{ok:false,error:{code:"BACKEND_UNAVAILABLE",message:"bookmark fixture outage"}}});
    const first=replace?replacement:one;
    result={directory,configured:true,machines:[a,b],nodes:[],agents:{revision:1,connected:true,items:[]},
      tasks:snapshotTasks??(ambiguous?[one,two,replacement]:[historical?{...first,historical:true}:first,two]),conversations:[]};
   }
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
   if(method==="ipc"&&params.op==="task"){
    calls.push({machineId:params.machineId,taskId:params.taskId});
    if(params.machineId===a.machineId)result=badReply?replacement:one;
    if(params.machineId===b.machineId)result=two;
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   external.push(method+":"+params.op);return route.abort();
  });
  const audit=page.locator(".execution-audit");
  const library=audit.getByRole("region",{name:"已保存的执行记录",exact:true});
  const drawer=page.getByRole("dialog",{name:"任务详情"});
  const label=one.machineId+" / "+one.taskId;
  const saved=library.getByRole("button",{name:"打开收藏："+label,exact:true});
  const enter=async()=>{await page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true}).press("Enter");
    await audit.getByRole("button",{name:"本机收藏",exact:true}).press("Enter");};
  const refresh=()=>page.getByRole("button",{name:"刷新数据",exact:true}).press("Enter");
  await page.goto(url);
  await enter();
  await audit.getByRole("button",{name:"收藏记录："+label,exact:true}).press("Enter");
  await expect(saved).toBeEnabled();
  await expect(library).toContainText("原记录已核对");
  await expect(library).not.toContainText(/本机模拟记录|req-701|execution-701/);
  const storageKey="agentbridge.audit-bookmarks.v1:"+JSON.stringify(dir1);
  assert.deepEqual(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),storageKey)),
   [[dir1,one.machineId,one.nodeId,one.taskId,one.requestId,one.executionId,one.conversationId]]);
  assert.ok(await library.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await saved.press("Enter");
  await expect(drawer.getByText(one.message,{exact:true})).toBeVisible();
  await expect.poll(()=>calls.length).toBeGreaterThan(0);
  assert.ok(calls.every(call=>call.machineId===a.machineId&&call.taskId===one.taskId));
  await page.keyboard.press("Escape");
  badReply=true;
  await saved.press("Enter");
  await expect(drawer.getByText("返回记录与本机收藏不一致，未打开替代记录。",{exact:true})).toBeVisible();
  await expect(drawer).not.toContainText(replacement.message);
  await page.keyboard.press("Escape");
  badReply=false;
  ambiguous=true;
  await refresh();
  await expect(saved).toBeDisabled();
  ambiguous=false; replace=true;
  await refresh();
  await expect(saved).toBeDisabled();
  await expect(library).toContainText("同一机器和任务编号下有记录，原引用无法核对");
  const removeSaved=library.getByRole("button",{name:"移除收藏："+label,exact:true});
  const taskReadsBeforeScopeChange=calls.length;
  replace=false; historical=true;
  await refresh();
  await expect(library.getByText("已匹配历史记录，原记录当前不可用",{exact:true})).toBeVisible();
  await expect(saved).toBeDisabled();
  replace=true;
  await refresh();
  await expect(library.getByText("同一机器和任务编号下有记录，原引用无法核对",{exact:true})).toBeVisible();
  replace=false; historical=false; snapshotTasks=[two];
  await refresh();
  await expect(library.getByText("当前快照未包含原机器的任务",{exact:true})).toBeVisible();
  await expect(saved).toBeDisabled();
  snapshotTasks=[{...one,taskId:"other-task"},two];
  await refresh();
  await expect(library.getByText("当前快照有原机器的其他任务，未见该任务",{exact:true})).toBeVisible();
  await expect(saved).toBeDisabled();
  await removeSaved.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(saved).not.toBeFocused();
  snapshotTasks=null; outage=true;
  await refresh();
  await expect(library).toContainText("当前快照未验证");
  await expect(saved).toBeDisabled();
  outage=false;
  await refresh();
  await expect(saved).toBeEnabled();
  await expect(library.getByText("原记录已核对",{exact:true})).toBeVisible();
  await removeSaved.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(saved).toBeFocused();
  await expect(drawer).toBeHidden();
  assert.equal(calls.length,taskReadsBeforeScopeChange);
  directory=dir2;
  await page.reload();
  await enter();
  await expect(saved).toHaveCount(0);
  directory=dir1;
  await page.reload();
  await enter();
  await expect(saved).toBeEnabled();
  await library.getByRole("button",{name:"移除收藏："+label,exact:true}).press("Enter");
  await expect(saved).toHaveCount(0);
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkAuditBookmarks};
