const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkMcpCopyIdentity(browser,origin){
 const page=await browser.newPage({viewport:{width:800,height:600}});
 let hold=false, awaiting=false,release;
 const gate=new Promise(r=>{release=r;});
 const seen=[];
 try{
  await page.addInitScript(()=>{
   const state={calls:[],complete:null};
   window.__mcpClipboard=state;
   Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:text=>{state.calls.push(text);return new Promise(resolve=>{state.complete=resolve});}}});
  });
  await page.route("**/*",async route=>{
   const q=route.request(),u=new URL(q.url());
   if(u.origin!==origin){seen.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params}=q.postDataJSON();
   if(!method.startsWith("mcp."))return route.continue();
   seen.push(method);
   if(method!=="mcp.status")return route.abort();
   const delayed=hold;
   if(delayed){awaiting=true;await gate;}
   return route.fulfill({json:{ok:true,result:{nodeId:params.nodeId,adapter:params.adapter,
    installed:true,enabled:true,conflict:false,state:"installed",configPath:delayed?"E:/Synthetic/path-B.toml":"E:/Synthetic/path-A.toml",
    facts:{config:"present",nativeLoad:"loaded",connection:"connected",tools:"available",authorization:"valid",ownership:"bridge"},
   }}});
  });
  await page.goto(origin);
  await page.locator(".inventory-configure").first().click();
  const dialog=page.getByRole("dialog"),row=dialog.locator(".mcp-config-path");
  const success=dialog.getByText("已复制原生配置路径。",{exact:true});
  await expect(row.locator("code")).toHaveText("E:/Synthetic/path-A.toml");
  hold=true;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect.poll(()=>awaiting).toBe(true);
  await row.getByRole("button",{name:"复制",exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>window.__mcpClipboard.calls)).toEqual(["E:/Synthetic/path-A.toml"]);
  release();
  await expect(row.locator("code")).toHaveText("E:/Synthetic/path-B.toml");
  await page.evaluate(()=>window.__mcpClipboard.complete());
  await page.waitForTimeout(120);
  assert.equal(await success.count(),0,"copy result for A must not be shown next to B");
  await row.getByRole("button",{name:"复制",exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>window.__mcpClipboard.calls)).toEqual(["E:/Synthetic/path-A.toml","E:/Synthetic/path-B.toml"]);
  await page.evaluate(()=>window.__mcpClipboard.complete());
  await expect(success).toBeVisible();
  assert.deepEqual(seen.filter(method=>method!=="mcp.status"),[]);
 }finally{release();await page.close();}
}
module.exports={checkMcpCopyIdentity};