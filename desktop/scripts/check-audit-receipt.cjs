const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkAuditReceipt(browser,url){
 const page=await browser.newPage({viewport:{width:390,height:750},serviceWorkers:"block"});
 const origin=new URL(url).origin, reads=[],other=[],errors=[];
 const machine={machineId:"omit-machine-id",name:"omit-machine-name",kind:"windows",platform:"win32",online:true};
 const t={taskId:"same-audit-id",requestId:"req-701",status:"unknown",historical:true,
  message:"Old task secret-prompt",lastSummary:"omit-summary",workspace:"C:/omit-workspace",
  updatedAt:"2031-01-02T00:00:00Z",createdAt:"2031-01-01T23:59:00Z",
  result:{message:"omit-result"},error:{message:"omit-error",code:"omit-error-code"},native:{sessionId:"omit-native-session"}};
 const bound={...t,machineId:machine.machineId,requestId:"req-702",message:"Named task secret-prompt",status:"succeeded",historical:false};
 try{
  await page.addInitScript(()=>{
   window.receiptFixture={mode:"success",calls:[],reject:null};
   Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
    writeText: text=>{
     const f=window.receiptFixture;f.calls.push(text);
     if(f.mode==="reject")return Promise.reject(new Error("clipboard denied"));
     if(f.mode==="hold")return new Promise((_,reject)=>{f.reject=reject;});
     return Promise.resolve();
    }
   }});
  });
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){other.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="snapshot")result={directory:"",configured:true,machines:[machine],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[t,bound],conversations:[]};
   if(method==="ipc"&&params.op==="task"){
    reads.push(params.machineId);assert.equal(params.machineId,machine.machineId);assert.equal(params.taskId,bound.taskId);result=bound;
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   other.push(method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true}).click();
  const audit=page.locator(".execution-audit");
  const drawer=page.getByRole("dialog",{name:"任务详情"});
  const details=drawer.locator("details.task-audit-receipt");
  const box=details.getByRole("textbox",{name:"审计回执内容"});
  const copy=details.getByRole("button",{name:"复制审计回执",exact:true});
  await audit.getByRole("button",{name:/Old task secret-prompt/}).click();
  await expect(box).not.toBeVisible();
  assert.deepEqual(await page.evaluate(()=>window.receiptFixture.calls),[]);
  await details.locator("summary").press("Enter");await expect(box).toBeVisible();
  const old=await box.inputValue();
  assert.match(old,/req-701/);assert.match(old,/来源机器未记录/);assert.match(old,/保留/);
  assert.deepEqual(reads,[]);
  assert.ok(await details.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  if(process.env.AUDIT_RECEIPT_SCREENSHOT) await page.screenshot({path:process.env.AUDIT_RECEIPT_SCREENSHOT});
  assert.doesNotMatch(old,/secret-prompt|omit-|C:\//);
  await copy.press("Enter");await expect(details.getByRole("status")).toHaveText("已复制审计回执。");
  await page.evaluate(()=>window.receiptFixture.mode="reject");
  await copy.press("Enter");await expect(details.getByRole("status")).toContainText("复制失败");
  await details.getByRole("button",{name:"选择回执文本",exact:true}).press("Enter");
  assert.equal(await box.evaluate(el=>el.selectionEnd-el.selectionStart),old.length);
  await page.evaluate(()=>window.receiptFixture.mode="hold");await copy.press("Enter");
  await page.keyboard.press("Escape");await expect(drawer).toHaveCount(0);
  await audit.getByRole("button",{name:/Named task secret-prompt/}).click();
  await details.locator("summary").press("Enter");await expect(box).toBeVisible();
  await expect.poll(()=>reads.length).toBeGreaterThan(0);
  const current=await box.inputValue();
  assert.match(current,/req-702/);assert.match(current,/已从来源读取/);assert.doesNotMatch(current,/omit-|secret-prompt/);
  await page.evaluate(()=>window.receiptFixture.reject(new Error("old drawer denial")));
  await expect(details.getByRole("status")).toHaveText("");
  assert.deepEqual(await page.evaluate(()=>window.receiptFixture.calls),[old,old,old]);
  assert.deepEqual(other,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkAuditReceipt};
