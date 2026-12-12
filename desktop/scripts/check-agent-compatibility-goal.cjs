const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkAgentCompatibilityGoal(browser,url){
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const machine={machineId:"capability-goal-machine",name:"能力测试机",kind:"windows",platform:"win32",online:true};
 const base={machineId:machine.machineId,adapter:"codex",online:true,connected:true,executionSupported:true,status:"connected"};
 const nodes=[
  {...base,nodeId:"yes",name:"确认支持",connectionCapabilities:{execution:true,bridgeMcp:true,delegation:true}},
  {...base,nodeId:"no",name:"确认不支持",connectionCapabilities:{execution:true,delegation:false,resume:false}},
  {...base,nodeId:"unknown",name:"能力未知"},
  {...base,nodeId:"execution-missing",name:"执行能力缺证据",connectionCapabilities:{bridgeMcp:true,delegation:true}},
 ];
 nodes.push({...nodes[0],connectionCapabilities:{...nodes[0].connectionCapabilities,resume:true}});
 let snapshotNodes=nodes;
 const unexpected=[],errors=[];let stale=false,reads=0;
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>{
   const request=route.request(),u=new URL(request.url());if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method}=request.postDataJSON();let result;
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="snapshot"){reads++;if(stale)return route.abort();result={directory:"",configured:true,machines:[machine],nodes:snapshotNodes,agents:{items:[],connected:true,revision:1},tasks:[],conversations:[]};}
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  const card=page.locator(".agent-capability-comparison");
  await card.locator("summary").press("Enter");
  const goal=card.getByRole("region",{name:"按能力目标筛选",exact:true});
  const select=goal.getByRole("combobox",{name:"能力目标",exact:true});
  const delegation="接收 Bridge 委派";
  const mcp="调用 Bridge MCP";
  const fact=(name,field)=>card.getByRole("listitem").filter({hasText:name})
   .locator("dl > div")
   .filter({has:page.getByText(field,{exact:true})}).locator("dd");
  const missing="未确认（缺少能力声明）";

  await select.selectOption("1");
  await expect(goal).toContainText("已记录支持 1 · 已记录不支持 1 · 未确认 2");
  await expect(fact("确认不支持",delegation)).toHaveText("已记录不支持");
  await expect(fact("能力未知",delegation)).toHaveText(missing);
  await expect(fact("确认不支持",mcp)).toHaveText("未确认");
  const only=goal.getByRole("combobox",{name:"能力证据状态",exact:true});
  await only.selectOption("supported");
  await expect(card.getByRole("listitem")).toHaveCount(1);
  await only.selectOption("unknown");
  await expect(card.getByRole("listitem")).toHaveCount(2);
  await expect(goal).toContainText("已记录支持 1 · 已记录不支持 1 · 未确认 2");
  await only.selectOption("unsupported");
  await expect(card.getByRole("listitem")).toHaveCount(1);
  await expect(card.getByRole("listitem")).toContainText("确认不支持");
  await only.selectOption("supported");
  await expect(card.getByRole("listitem")).toContainText("确认支持");

  await select.selectOption("0");
  await expect(only).toHaveValue("all");
  await expect(fact("确认不支持",delegation)).toHaveText("已记录不支持");
  await expect(fact("确认不支持",mcp)).toHaveText(missing);
  await expect(fact("确认不支持",mcp)).toBeVisible();
  await expect(fact("能力未知",delegation)).toHaveText("未确认");
  await expect(fact("执行能力缺证据",mcp)).toHaveText(missing);
  assert.ok(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await only.selectOption("supported");
  await expect(card.getByRole("listitem")).toHaveCount(1);

  await select.selectOption("2");
  const empty=card.getByText(/^当前能力目标没有已记录支持的 Agent。/);
  await expect(goal).toContainText("已记录支持 0 · 已记录不支持 1 · 未确认 3");
  await expect(empty).toHaveCount(0);
  await only.selectOption("supported");
  await expect(card.getByRole("listitem")).toHaveCount(0);
  await expect(empty).toHaveText("当前能力目标没有已记录支持的 Agent。已记录不支持 1 · 未确认 3（其中缺少能力声明 2）");

  const before=reads;stale=true;await page.getByRole("button",{name:"刷新数据",exact:true}).press("Enter");
  await expect.poll(()=>reads).toBeGreaterThan(before);
  await expect(goal).toContainText("不按旧能力筛选");
  await expect(only).toHaveCount(0);
  await expect(card.getByRole("listitem")).toHaveCount(4);
  await expect(card.getByText(missing,{exact:true})).toHaveCount(0);
  await expect(empty).toHaveCount(0);
  assert.ok(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1));

  stale=false;
  for (const [nodeId, message] of [
   ["no","已记录不支持 1 · 未确认 0"],
   ["yes","已记录不支持 0 · 未确认 1"],
  ]) {
   snapshotNodes=nodes.filter(node=>node.nodeId===nodeId);
   await page.reload();
   await card.locator("summary").press("Enter");
   await select.selectOption("2");
   await only.selectOption("supported");
   await expect(card.getByRole("listitem")).toHaveCount(0);
   await expect(empty).toHaveText(`当前能力目标没有已记录支持的 Agent。${message}`);
  }
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkAgentCompatibilityGoal};
