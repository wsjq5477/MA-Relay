const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkDeferredGraphCanvas(browser,origin){
 const page=await browser.newPage({viewport:{width:800,height:600}});
 const unexpected=[];
 const machines=Array.from({length:2},(_,i)=>({machineId:"scale-m-"+i,name:"Scale machine "+i,kind:"linux",platform:"linux",online:true}));
 const nodes=machines.flatMap((m,i)=>Array.from({length:5},(_,j)=>({
  nodeId:"scale-"+i+"-"+j,machineId:m.machineId,name:"Scale Agent "+i+"/"+j,adapter:"acp",status:"connected",
  online:true,connected:true,healthy:true,available:true,busy:false,activeTasks:0,executionSupported:true,
 })));
 try{
  await page.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin){unexpected.push(url.origin);return route.abort();}
   if(url.pathname!=="/rpc")return route.continue();
   const {method}=req.postDataJSON();
   if(method==="preview.preferences")return route.continue();
   if(method==="graphPending")return route.fulfill({json:{ok:true,result:[]}});
   if(method==="graphLayout")return route.fulfill({json:{ok:true,result:{version:1,layoutRevision:1,groups:Object.fromEntries(machines.map((m,i)=>[m.machineId,{x:i*610,y:0}])),nodes:Object.fromEntries(nodes.map((n,i)=>[n.nodeId,{x:32,y:44+(i%5)*144}])),viewport:{x:45,y:45,zoom:.85}}}});
   if(method!=="snapshot"){unexpected.push(method);return route.abort();}
   const response=await route.fetch(),reply=await response.json();
   Object.assign(reply.result,{directory:"E:/AgentBridge/SyntheticInventory/Reveal",machines,nodes,collaboration:{revision:1,leaderId:null,memberIds:[]}});
   return route.fulfill({response,json:reply});
  });
  await page.goto(origin);
  const rows=page.locator(".inventory-node");
  await expect(rows).toHaveCount(10);
  const initial={cards:await rows.count(),hiddenGraphRoots:await page.locator(".graph-workspace .react-flow, .graph-canvas .react-flow").count(),flowNodes:await page.locator(".react-flow__node").count(),flowEdges:await page.locator(".react-flow__edge").count()};
  assert.equal(initial.hiddenGraphRoots,0);
  assert.equal(initial.flowNodes,0);
  const nav=page.locator(".sidebar");
  const graph=nav.getByRole("button",{name:/关系与授权/});
  await graph.click();
  const canvas=page.locator(".graph-canvas .react-flow").first();
  await expect(canvas).toBeVisible({timeout:30000});
  await expect.poll(()=>page.locator(".react-flow__node").count(),{timeout:30000}).toBe(12);
  await canvas.evaluate(el=>{el.dataset.fixtureCanvas="same";});
  await nav.getByRole("button",{name:/接入配置/}).click();
  await expect(canvas).toBeHidden();
  await graph.click();
  await expect(canvas).toHaveAttribute("data-fixture-canvas","same");
  await expect(canvas).toBeVisible();
  assert.deepEqual(unexpected,[]);
  console.log(JSON.stringify({...initial,firstReveal:12,sameCanvas:true}));
  return initial;
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkDeferredGraphCanvas};