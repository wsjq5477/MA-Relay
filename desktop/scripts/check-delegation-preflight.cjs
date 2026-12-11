const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkDelegationPreflight(browser,origin){
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
 const directory="E:/MA-Relay-Synthetic/DelegationCheck";
 const a={machineId:"preflight-a",name:"Fixture machine A",kind:"windows",platform:"win32",online:true};
 const b={machineId:"preflight-b",name:"Fixture machine B",kind:"linux",platform:"linux",online:true};
 const agent=(m,id,name)=>({machineId:m.machineId,nodeId:id,name,adapter:"codex",online:true,connected:true,
  status:"connected",executionSupported:true,healthy:true,busy:false,
  connectionCapabilities:{execution:true,bridgeMcp:true,delegation:true}});
 const one=agent(a,"preflight-node-a","Agent A"),two=agent(b,"preflight-node-b","Agent B");
 const forward={relationId:"fixture-forward",leaderId:one.nodeId,memberIds:[two.nodeId],revision:1,enabled:true};
 let state="forward",snapshots=0;
 const left=JSON.stringify([a.machineId,one.nodeId]),right=JSON.stringify([b.machineId,two.nodeId]), other=[],errors=[];
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){other.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method}=req.postDataJSON();let result;
   if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
   if(method==="snapshot"){
    snapshots++;
    if(state==="offline")return route.abort();
    const nodes=state==="ambiguous"?[one,two,{...two,machineId:a.machineId,name:"Duplicate Agent"}]
     :state==="capability"?[one,{...two,connectionCapabilities:{execution:true,bridgeMcp:true,delegation:false}}]
     :state==="renamed-source"?[{...one,name:"Renamed Agent A"},two]
     :state==="removed-source"?[two]
     :[one,two];
    const relations=state==="reverse"?[{...forward,leaderId:two.nodeId,memberIds:[one.nodeId]}]:state==="disabled"?[{...forward,enabled:false}]:state==="duplicated-relation"?[forward,{...forward,relationId:"fixture-forward-2",enabled:false}]:[forward];
    result={directory,configured:true,machines:[a,b],nodes,agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[],collaboration:forward};
    if(state!=="legacy")result.relations=relations;
   }
   if(method==="graphPending"){
    if(state==="pending")return route.abort();
    result=[];
   }
   if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:100,y:25,zoom:.85}};
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   other.push(method);return route.abort();
  });
  await page.goto(origin);
  const section=page.locator(".delegation-preflight");
  const status=section.getByRole("status"),source=section.getByRole("combobox",{name:"主 Agent",exact:true}),target=section.getByRole("combobox",{name:"子 Agent",exact:true});
  const swap=section.getByRole("button",{name:"交换方向",exact:true});
  const compare=section.getByRole("button",{name:"比较两个方向",exact:true});
  const comparison=section.locator(".delegation-preflight-comparison");
  await expect(section.locator("summary")).toBeVisible();await expect(source).not.toBeVisible();
  await section.locator("summary").press("Enter");
  await expect(source).toBeVisible();await expect(target).toBeVisible();
  await expect(swap).toBeDisabled();
  await expect(compare).toHaveCount(0);
  await source.press("Home");await source.press("ArrowDown");await target.press("End");
  await expect(source).toHaveValue(left);await expect(target).toHaveValue(right);
  const ready="此方向已有启用的授权";
  await expect(status).toContainText(ready);
  await expect(compare).toHaveAttribute("aria-expanded","false");
  await expect(comparison).toBeHidden();
  assert.ok(await section.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  if(process.env.DELEGATION_PREFLIGHT_SCREENSHOT)await section.screenshot({path:process.env.DELEGATION_PREFLIGHT_SCREENSHOT});
  await expect(swap).toBeEnabled();
  await swap.press("Enter");
  await expect(swap).toBeFocused();
  await expect(source).toHaveValue(right);await expect(target).toHaveValue(left);
  await expect(status).toContainText("所选方向：Agent B · Fixture machine B → Agent A · Fixture machine A");
  await expect(status).toContainText("反向授权已启用");
  await swap.press("Space");
  await expect(swap).toBeFocused();
  await expect(source).toHaveValue(left);await expect(target).toHaveValue(right);
  await expect(status).toContainText("所选方向：Agent A · Fixture machine A → Agent B · Fixture machine B");
  await expect(status).toContainText(ready);
  async function update(next,expected){
   const n=snapshots;state=next;
   await page.getByRole("button",{name:"刷新数据",exact:true}).click();
   await expect.poll(()=>snapshots,{timeout:15000}).toBeGreaterThan(n);
   await expect(status).toContainText(expected,{timeout:15000});
   if(expected!==ready)await expect(status).not.toContainText(ready);
  }
  await update("disabled","已保存授权未启用");
  await expect(status).toContainText("请授权管理者核对并按需启用");
  await update("reverse","反向授权已启用");
  await expect(status).toContainText("核对主、子 Agent 是否选反");
  await expect(source).toHaveValue(left);await expect(target).toHaveValue(right);
  await swap.press("Enter");
  await expect(swap).toBeFocused();
  await expect(source).toHaveValue(right);await expect(target).toHaveValue(left);
  await expect(status).toContainText("所选方向：Agent B · Fixture machine B → Agent A · Fixture machine A");
  await expect(status).toContainText(ready);
  await swap.press("Enter");
  await expect(source).toHaveValue(left);await expect(target).toHaveValue(right);
  await update("legacy","当前快照未提供已保存的授权关系数据。");
  await expect(swap).toBeDisabled();
  await expect(compare).toHaveCount(0);
  await expect(status).not.toContainText("此方向无已保存授权");
  await expect(status).not.toContainText("已保存授权未启用");
  await update("duplicated-relation","多条授权关系");
  await expect(swap).toBeDisabled();
  await expect(compare).toHaveCount(0);
  await update("capability","接收委派能力当前不可用");
  const forwardResult=comparison.getByRole("region",{name:"Agent A · Fixture machine A → Agent B · Fixture machine B",exact:true});
  const reverseResult=comparison.getByRole("region",{name:"Agent B · Fixture machine B → Agent A · Fixture machine A",exact:true});
  await swap.focus();
  await page.keyboard.press("Tab");
  await expect(compare).toBeFocused();
  await page.keyboard.press("Space");
  await expect(compare).toBeFocused();
  await expect(compare).toHaveAttribute("aria-expanded","true");
  await expect(forwardResult).toContainText(ready);
  await expect(forwardResult).toContainText("接收委派能力当前不可用");
  await expect(reverseResult).toContainText("此方向无已保存授权，反向授权已启用。");
  await expect(reverseResult.getByRole("list")).toHaveCount(0);
  await expect(source).toHaveValue(left);await expect(target).toHaveValue(right);
  assert.ok(await comparison.evaluate(el=>el.scrollWidth<=el.clientWidth+1 &&
   el.children[1].getBoundingClientRect().top>=el.children[0].getBoundingClientRect().bottom));
  await swap.press("Enter");
  await expect(compare).toHaveAttribute("aria-expanded","false");
  await expect(status).toContainText("反向授权已启用");
  await expect(status).not.toContainText("接收委派能力当前不可用");
  await swap.press("Enter");
  await compare.press("Enter");
  await expect(comparison).toBeVisible();
  await update("renamed-source",ready);
  await expect(status).toContainText("Renamed Agent A · Fixture machine A");
  await expect(compare).toHaveAttribute("aria-expanded","false");
  await compare.press("Enter");
  await expect(comparison.getByRole("region",{name:/^Renamed Agent A/})).toBeVisible();
  await update("removed-source","无法唯一确认");
  await expect(compare).toHaveCount(0);
  await update("ambiguous","无法唯一确认");
  await expect(swap).toBeDisabled();
  await expect(compare).toHaveCount(0);
  await expect(target.locator("option:checked")).toHaveText("原选择已不可用");
  await update("pending","授权关系待核对");
  await expect(swap).toBeDisabled();
  await expect(compare).toHaveCount(0);
  await update("forward",ready);
  await compare.press("Enter");
  await expect(comparison).toBeVisible();
  await update("offline","快照当前不可确认");
  await expect(swap).toBeDisabled();
  await expect(compare).toHaveCount(0);
  await expect(status).toContainText("重新读取当前快照");
  await update("forward",ready);
  await expect(swap).toBeEnabled();
  await expect(source).toHaveValue(left);await expect(target).toHaveValue(right);
  await expect(status).not.toContainText("下一步：");
  await expect(compare).toHaveAttribute("aria-expanded","false");
  await expect(comparison).toBeHidden();
  await compare.press("Enter");
  await expect(forwardResult).toContainText(ready);
  await expect(reverseResult).toContainText("此方向无已保存授权");
  assert.deepEqual(other,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkDelegationPreflight};
