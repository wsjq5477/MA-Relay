const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkLocalAgentAliases(browser,url) {
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const directory="E:/Synthetic/Alias-A",other="E:/Synthetic/Alias-B";
 const key="agentbridge.inventory.aliases.v1:"+JSON.stringify(directory);
 let active=directory;
 const mk=(machineId,name)=>({machineId,name,online:true,kind:"windows",platform:"win32"});
 const a=mk("alias-machine-a","别名测试机甲"),b=mk("alias-machine-b","别名测试机乙");
 const make=(m,name)=>({machineId:m.machineId,nodeId:"same-agent",name,adapter:"codex",status:"offline",
   online:false,connected:false,healthy:false,available:false,busy:false,activeTasks:0,executionSupported:true});
 const nodes=[make(a,"原生甲 Codex"),make(b,"原生乙 Codex")];
 const unexpected=[],errors=[];
 try{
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
  await page.goto(url);
  const inv=page.locator(".inventory-list"),cards=inv.locator(".inventory-node");
  const source=(name)=>cards.filter({has:page.getByRole("heading",{name,exact:true})});
  const first=source(nodes[0].name),second=source(nodes[1].name);
  const editor=first.locator(".inventory-alias-editor");
  const menu=first.getByLabel(a.name+" / "+nodes[0].name+" 的更多操作",{exact:true});
  const field=editor.getByRole("textbox",{name:"只在此工作区显示",exact:true});
  await expect(cards).toHaveCount(2);
  await menu.press("Enter");
  await editor.locator("summary").press("Enter");
  await field.fill("我的本机重命名");
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null);
  await editor.getByRole("button",{name:"保存别名",exact:true}).press("Enter");
  await expect(first.locator(".inventory-agent-alias")).toHaveText("别名：我的本机重命名");
  await expect(second.locator(".inventory-agent-alias")).toHaveCount(0);
  assert.deepEqual(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),key)),[["alias-machine-a","same-agent","我的本机重命名"]]);
  const search=page.getByRole("searchbox",{name:"搜索机器与 Agent",exact:true});
  await search.fill("本机重命名");
  await expect(cards).toHaveCount(1);
  await expect(first).toBeVisible();
  await search.fill("");
  await page.reload();
  await expect(first.locator(".inventory-agent-alias")).toHaveCount(1);
  active=other;
  await page.getByRole("button",{name:"刷新数据",exact:true}).press("Enter");
  await expect(first.locator(".inventory-agent-alias")).toHaveCount(0);
  active=directory;
  await page.getByRole("button",{name:"刷新数据",exact:true}).press("Enter");
  await expect(first.locator(".inventory-agent-alias")).toHaveCount(1);
  await page.evaluate(k=>localStorage.setItem(k,"invalid-alias-fixture"),key);
  await page.reload();
  await expect(first.locator(".inventory-agent-alias")).toHaveCount(0);
  await menu.press("Enter");
  await expect(editor).toHaveCount(0);
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),"invalid-alias-fixture");
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkLocalAgentAliases};
