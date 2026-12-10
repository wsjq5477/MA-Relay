const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkInventoryFavorites(browser,url) {
  const origin=new URL(url).origin;
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
  const directory="E:/Synthetic/FavoritesScopeA", other="E:/Synthetic/FavoritesScopeB";
  const mainKey="agentbridge.inventory.favorites.v1:"+directory;
  let active=directory;
  const mk=(machineId,name)=>({machineId,name,online:true,kind:"windows",platform:"win32"});
  const a=mk("favorite-A","收藏测试机器甲"),b=mk("favorite-B","收藏测试机器乙");
  const agent=(m,nodeId,name,adapter)=>({machineId:m.machineId,nodeId,name,adapter,status:"offline",
    online:false,connected:false,healthy:false,available:false,busy:false,activeTasks:0,executionSupported:true});
  const nodes=[agent(a,"same-agent","源甲 Codex","codex"),agent(b,"same-agent","源乙 Codex","codex"),agent(a,"dsh","另一种 DSH","dsh")];
  const unexpected=[],errors=[];
  try {
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
      if(u.pathname!=="/rpc")return route.continue();
      const {method}=req.postDataJSON();let result;
      if(method==="snapshot")result={directory:active,configured:true,machines:[a,b],nodes,tasks:[],conversations:[],agents:{revision:1,connected:true,items:[]}};
      if(method==="preview.preferences")result={directory:active,platform:"win32",theme:"dark",distribution:""};
      if(method==="graphPending")result=[];
      if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
      if(result!==undefined)return route.fulfill({json:{ok:true,result}});
      unexpected.push(method);return route.abort();
    });
    const inv=page.locator(".inventory-list");
    const cards=inv.locator(".inventory-node");
    const only=inv.getByRole("button",{name:"仅显示收藏",exact:true});
    const menu=(label)=>inv.locator(".inventory-node").filter({hasText:label}).getByLabel((label.includes("甲")?a.name:b.name)+" / "+label+" 的更多操作",{exact:true});
    const refresh=page.getByRole("button",{name:"刷新数据",exact:true});
    const scope=name=>page.locator(".inventory-toolbar").getByRole("button",{name,exact:true});
    await page.goto(url);
    await expect(cards).toHaveCount(3);
    await expect(only).toHaveAttribute("aria-pressed","false");
    await menu("源甲 Codex").press("Enter");
    await inv.getByRole("button",{name:"收藏 Agent",exact:true}).press("Enter");
    assert.deepEqual(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),mainKey)),[["favorite-A","same-agent"]]);
    await only.press("Enter");
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("源甲 Codex");
    await scope(b.name).press("Enter");
    await expect(cards).toHaveCount(0);
    await expect(inv.getByText("当前机器范围和筛选下没有收藏的 Agent。",{exact:true})).toBeVisible();
    await scope("全部机器").press("Enter");
    const adapter=inv.getByRole("combobox",{name:"Agent 类型",exact:true});
    await adapter.selectOption("adapter:dsh");
    await expect(cards).toHaveCount(0);
    await adapter.selectOption("all");
    await expect(cards).toHaveCount(1);
    await page.reload();
    await expect(only).toHaveAttribute("aria-pressed","false");
    await expect(cards).toHaveCount(3);
    await only.press("Enter");
    await expect(cards).toHaveCount(1);
    active=other;
    await refresh.press("Enter");
    await expect(only).toHaveAttribute("aria-pressed","false");
    await only.press("Enter");
    await expect(cards).toHaveCount(0);
    active=directory;
    await refresh.press("Enter");
    await expect(only).toHaveAttribute("aria-pressed","false");
    await only.press("Enter");
    await expect(cards).toHaveCount(1);
    const source=nodes.shift();
    await refresh.press("Enter");
    await expect(cards).toHaveCount(0);
    await only.press("Enter");
    await expect(cards).toHaveCount(2);

    nodes.unshift({...source,nodeId:"replacement-agent"});
    await refresh.press("Enter");
    await expect(cards).toHaveCount(3);
    await expect(cards.filter({hasText:source.name})).toHaveCount(1);
    await only.press("Enter");
    await expect(cards).toHaveCount(0);
    assert.deepEqual(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),mainKey)),[["favorite-A","same-agent"]]);

    nodes[0]=source;
    await refresh.press("Enter");
    await expect(cards).toHaveCount(1);
    await menu("源甲 Codex").press("Enter");
    await inv.getByRole("button",{name:"取消收藏 Agent",exact:true}).press("Enter");
    await expect(only).toBeFocused();
    await expect(cards).toHaveCount(0);
    await page.evaluate(k=>localStorage.setItem(k,"broken fixture"),mainKey);
    await page.reload();
    await expect(only).toBeDisabled();
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),mainKey),"broken fixture");
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkInventoryFavorites};
