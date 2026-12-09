const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkMcpReadinessCopy(browser,url){
 const origin=new URL(url).origin;
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 let stale=false;
 const mcp=[],unexpected=[],errors=[];
 try{
  await page.addInitScript(()=>{
   window.fixtureMcpReadinessCopies=[];window.fixtureMcpReadinessBlock=false;
   Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{
    if(window.fixtureMcpReadinessBlock)throw Error("fixture clipboard denied");
    window.fixtureMcpReadinessCopies.push(text);
   }}});
  });
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const q=route.request(),u=new URL(q.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=q.postDataJSON();
   if(!method.startsWith("mcp."))return route.continue();
   mcp.push(method);
   if(method!=="mcp.status")return route.abort();
   return route.fulfill({json:{ok:true,result:{nodeId:params.nodeId,adapter:params.adapter,
    configPath:"E:/Private-fixture/token.toml",installed:true,enabled:true,conflict:false,state:"installed",
    facts:{config:"present",nativeLoad:"loaded",connection:"connected",tools:"available",authorization:"valid",ownership:"bridge"},
    evidence:{observation:{freshness:stale?"stale":"current",observedAt:new Date(Date.now()-(stale?120000:1000)).toISOString(),reason:"fixture raw diagnostic text"}},
   }}});
  });
  await page.goto(url);
  await page.locator(".inventory-configure").first().press("Enter");
  const dialog=page.getByRole("dialog");
  await expect(dialog.locator(".mcp-config-path code")).toHaveText("E:/Private-fixture/token.toml");
  await dialog.locator(".mcp-advanced > summary").press("Enter");
  const area=dialog.locator(".mcp-readiness-copy");
  await area.locator("summary").press("Enter");
  const field=area.getByRole("textbox",{name:"MCP 脱敏就绪摘要",exact:true});
  const copy=area.getByRole("button",{name:"复制 MCP 就绪状态",exact:true});
  const safe="Bridge MCP 就绪状态\n整体：接入正常\n原生观测：当前";
  await expect(field).toHaveValue(safe);
  await copy.press("Enter");
  await expect(area.getByText("已复制 Bridge MCP 就绪状态。",{exact:true})).toBeVisible();
  assert.deepEqual(await page.evaluate(()=>window.fixtureMcpReadinessCopies),[safe]);
  await page.evaluate(()=>{window.fixtureMcpReadinessBlock=true});
  await copy.press("Enter");
  await expect(field).toBeFocused();
  assert.ok(await field.evaluate(el=>el.selectionStart===0&&el.selectionEnd===el.value.length));
  stale=true;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await expect(field).toHaveValue("Bridge MCP 就绪状态\n整体：未确认\n原生观测：已过期或失效");
  assert.ok(mcp.length>0&&mcp.every(method=>method==="mcp.status"));
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkMcpReadinessCopy};
