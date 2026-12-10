const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkInventoryAdapterView(browser,url){
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:840},serviceWorkers:"block"});
 const machine=(id,name)=>({machineId:id,name,kind:"windows",platform:"win32",online:true});
 const a=machine("adapter-a","Adapter machine"),b=machine("adapter-b","Adapter machine");
 const n=(m,id,name,adapter,status="connected")=>({machineId:m.machineId,nodeId:id,name,adapter,status,
  online:true,connected:status==="connected",executionSupported:true,healthy:true,available:true,busy:false});
 const rows=[n(a,"Exact-A","Codex on A","codex"),n(a,"exact-a","DSH on A","dsh","needs_check"),n(b,"Exact-A-plus","Codex on B","codex"),n(b,"b-u","Unknown on B",undefined)];
 const unexpected=[],errors=[];
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method}=req.postDataJSON();
   if(method==="preview.preferences")return route.fulfill({json:{ok:true,result:{directory:"",platform:"win32",theme:"dark",distribution:""}}});
   if(method==="snapshot")return route.fulfill({json:{ok:true,result:{directory:"",configured:true,machines:[a,b],nodes:rows,agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]}}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  const inv=page.locator(".inventory-list"),filter=inv.getByRole("combobox",{name:"Agent 类型",exact:true});
  await expect(filter).toBeVisible();
  let cards=inv.locator(".inventory-node");
  await expect(cards).toHaveCount(4);
  await filter.press("Home");
  await filter.selectOption("adapter:codex");
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({hasText:"Codex on A"})).toBeVisible();
  await expect(cards.filter({hasText:"Codex on B"})).toBeVisible();
  await expect(cards.filter({hasText:"DSH on A"})).toHaveCount(0);
  const search=page.getByRole("searchbox",{name:"搜索机器与 Agent"});
  await search.fill("DSH on A");
  await expect(cards).toHaveCount(0);
  await expect(inv.getByText(/类型.*没有|没有.*类型/).first()).toBeVisible();
  await filter.selectOption("adapter:dsh");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("DSH on A");
  await search.fill("");
  await filter.selectOption("unknown");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Unknown on B");
  await filter.selectOption({label:"全部适配器"});
  await search.fill("Machine-ID:adapter-a");
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({hasText:"Codex on B"})).toHaveCount(0);
  await search.fill("agent-id:Exact-A");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Codex on A");
  await search.fill("agent-id:exact-a");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("DSH on A");
  await filter.selectOption("adapter:codex");
  await expect(cards).toHaveCount(0);
  await search.fill("agent-id:");
  await expect(cards).toHaveCount(0);
  await search.fill("Codex on B");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Codex on B");

  await search.fill("");
  const machineFilters = page.locator(".inventory-toolbar").getByRole("button", {name:a.name,exact:true});
  await expect(machineFilters).toHaveCount(2);
  await machineFilters.first().click();
  await expect(cards).toHaveCount(1);
  const selectedId = await cards.first().getAttribute("data-inventory-node-id");
  assert.ok(selectedId === "Exact-A" || selectedId === "Exact-A-plus");
  const otherId = selectedId === "Exact-A" ? "Exact-A-plus" : "Exact-A";
  const clearAgentFilters = inv.getByRole("button",{name:"清除 Agent 筛选",exact:true});
  await filter.selectOption("adapter:dsh");
  await search.fill(`agent-id:${otherId}`);
  await expect(cards).toHaveCount(0);
  await expect(clearAgentFilters).toHaveCount(0);
  await search.fill(`agent-id:${selectedId}`);
  await expect(cards).toHaveCount(0);
  await clearAgentFilters.press("Enter");
  await expect(filter).toBeFocused();
  await expect(filter).toHaveValue("all");
  await expect(search).toHaveValue(`agent-id:${selectedId}`);
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toHaveAttribute("data-inventory-node-id",selectedId);
  await search.fill("");
  await expect(cards).toHaveCount(2);

  assert.ok(await filter.evaluate(el=>el.getBoundingClientRect().right <= innerWidth));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkInventoryAdapterView};
