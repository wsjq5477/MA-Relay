const {expect}=require("../node_modules/@playwright/test");
async function checkCopyFallback(browser,origin) {
 for(const width of [800,390]){
  const page=await browser.newPage({viewport:{width:800,height:600}});
  try{
   await page.addInitScript(()=>{
    const state={mode:"denied",calls:[],pending:null};
    window.__clipboardFixture=state;
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:text=>{
     state.calls.push(text);
     if(state.mode==="success")return Promise.resolve();
     if(state.mode==="delayed")return new Promise((resolve,reject)=>{state.pending=reject;});
     return Promise.reject(new DOMException("Fixture denies clipboard","NotAllowedError"));
    }}});
   });
   await page.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
   await page.goto(origin);
   await page.locator(".sidebar").getByRole("button",{name:/执行审计/}).click();
   await page.setViewportSize({width,height:600});
   await page.getByRole("searchbox",{name:"搜索任务"}).fill("preview-task-1");
   await page.getByRole("list",{name:"原任务列表"}).getByRole("button").press("Enter");
   const drawer=page.getByRole("dialog",{name:"任务详情"});
   const copy=drawer.getByRole("button",{name:"复制原请求 ID",exact:true});
   const original=drawer.locator(".task-audit-request-id code");
   await copy.press("Enter");
   await expect(drawer.getByText(/复制失败/)).toBeVisible();
   await expect(original).toBeFocused();
   await expect.poll(()=>page.evaluate(()=>window.getSelection()?.toString())).toBe("preview-request-1");
   await page.evaluate(()=>window.__clipboardFixture.mode="success");
   await copy.press("Enter");
   await expect(drawer.getByText("已复制原请求 ID。",{exact:true})).toBeVisible();
   await expect(copy).toBeFocused();
   await page.evaluate(()=>window.__clipboardFixture.mode="delayed");
   await copy.press("Enter");
   const close=drawer.getByRole("button",{name:"关闭任务详情"});
   await close.focus();
   await page.evaluate(()=>window.__clipboardFixture.pending(new DOMException("Delayed denial","NotAllowedError")));
   await expect(drawer.getByText(/复制失败/)).toBeVisible();
   await expect(close).toBeFocused();
   await expect.poll(()=>page.evaluate(()=>window.__clipboardFixture.calls)).toEqual(["preview-request-1","preview-request-1","preview-request-1"]);
  }finally{await page.close()}
 }
}
module.exports={checkCopyFallback};
