const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkAuditFocus(browser,origin) {
 for(const width of [800,390]){
  const page=await browser.newPage({viewport:{width:800,height:600}});
  const unexpected=[];
  try {
   await page.route("**/*", route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin){unexpected.push(url.origin);return route.abort();}
    if(url.pathname==="/rpc"){
      const {method,params}=route.request().postDataJSON();
      if(["saveGraphLayout","saveCollaboration","nodeRequest","team.execute","cancelTask","replyPermission"].includes(method)||(method==="ipc"&&["cancel","reply","continue","submit"].includes(params?.op))){
        unexpected.push(method);return route.abort();
      }
    }
    return route.continue();
   });
   await page.goto(origin);
   const nav=page.locator(".sidebar");
   const board=nav.getByRole("button",{name:/执行审计/});
   await board.click();
   await page.setViewportSize({width,height:600});
   const search=page.getByRole("searchbox",{name:"搜索任务"});
   await search.fill("preview-task-1");
   const row=page.getByRole("list",{name:"原任务列表"}).getByRole("button");
   const modal=page.getByRole("dialog",{name:"任务详情"});
   await row.press("Enter");
   await expect(modal).toBeVisible();
   await page.keyboard.press("Escape");
   await expect(row).toBeFocused();
   await row.press("Enter");
   await modal.getByRole("button",{name:"查看原会话审计"}).press("Enter");
   const heading=page.getByRole("heading",{level:1,name:"会话审计",exact:true});
   await expect(modal).toHaveCount(0);
   await expect(heading).toBeFocused();
   const conversationSearch=page.getByRole("searchbox",{name:"搜索会话"});
   await conversationSearch.focus();
   await page.waitForResponse(response=>response.url()===origin+"/rpc"&&response.request().method()==="POST"&&response.request().postDataJSON()?.method==="snapshot");
   await expect(conversationSearch).toBeFocused();
   await page.setViewportSize({width:800,height:600});
   await board.press("Enter");
   await expect(heading).toHaveCount(0);
   const direct=nav.getByRole("button",{name:/会话审计/});
   await direct.press("Enter");
   await expect(heading).toBeVisible();
   await expect(direct).toBeFocused();
   assert.deepEqual(unexpected,[]);
  } finally {await page.close();}
 }
}
module.exports={checkAuditFocus};