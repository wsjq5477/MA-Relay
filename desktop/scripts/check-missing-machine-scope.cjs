const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkMissingMachineScope(browser,origin){
 const page=await browser.newPage({viewport:{width:800,height:600}});
 const unexpected=[];
 let selected,mode="live",readMode;
 try{
  await page.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin){unexpected.push(url.origin);return route.abort();}
   if(url.pathname!=="/rpc")return route.continue();
   const {method}=req.postDataJSON();
   if(method==="preview.preferences")return route.continue();
   if(method!=="snapshot"){unexpected.push(method);return route.abort();}
   const response=await route.fetch(),reply=await response.json(),data=reply.result;
   data.directory="";
   const machine=data.machines.find(m=>m.name==="Windows 测试机");
   if(machine)selected=machine.machineId;
   if(mode==="offline"&&machine)machine.online=false;
   if(mode==="missing"){
    assert.ok(selected);
    data.machines=data.machines.filter(m=>m.machineId!==selected);
    data.nodes=data.nodes.filter(n=>n.machineId!==selected);
   }
   readMode=mode;
   return route.fulfill({response,json:reply});
  });
  await page.goto(origin);
  const chip=page.locator(".inventory-toolbar").getByRole("button",{name:"Windows 测试机",exact:true});
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed","true");
  const notice=page.locator(".machine-scope-notice");
  mode="offline";
  await expect.poll(()=>readMode).toBe("offline");
  await expect(chip).toBeVisible();
  await expect(notice).toHaveCount(0);
  const search=page.getByRole("searchbox",{name:"搜索机器与 Agent"});
  await search.fill("no unrelated scope");
  mode="missing";
  await expect(chip).toHaveCount(0);
  const all=page.locator(".inventory-toolbar").getByRole("button",{name:"全部机器",exact:true});
  await expect(all).toHaveAttribute("aria-pressed","false");
  await expect(notice).toContainText("所选机器已不在");
  await expect(page.locator(".inventory-machine")).toHaveCount(0);
  await expect(page.getByRole("heading",{name:"从一台机器开始"})).toHaveCount(0);
  await page.locator(".sidebar").getByRole("button",{name:/执行审计/}).click();
  await expect(notice).toContainText("仍保留当前范围");
  await page.locator(".sidebar").getByRole("button",{name:/接入配置/}).click();
  await all.click();
  await expect(all).toHaveAttribute("aria-pressed","true");
  await expect(notice).toHaveCount(0);
  await expect(search).toHaveValue("no unrelated scope");
  await search.fill("");
  await expect.poll(()=>page.locator(".inventory-machine").count()).toBeGreaterThan(0);
  assert.deepEqual(unexpected,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close()}
}
module.exports={checkMissingMachineScope};