const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkMachineObservations(page,origin,setSnapshot){
 const onlineWarning="在线标记与断开记录不一致";
 const offlineWarning="离线标记与在线阶段不一致";
 const machines=[
  {machineId:"online-flag",name:"Shared SSH",online:true,connectionState:"disconnected",stage:"online"},
  {machineId:"consistent-online",name:"Shared SSH",online:true,connectionState:"online",stage:"disconnected"},
  {machineId:"offline-flag",name:"Offline flag",online:false,connectionState:"online",stage:"disconnected"},
  {machineId:"fallback",name:"Stage fallback",online:true,stage:"disconnected_manual"},
  {machineId:"consistent-offline",name:"Consistent offline",online:false,connectionState:"disconnected"},
  {machineId:"transition",name:"Reconnecting",online:true,connectionState:"reconnecting"},
  {machineId:"missing-stage",name:"Missing stage",online:true},
  {machineId:"unknown-stage",name:"Unknown stage",online:true,connectionState:"unknown",stage:"disconnected"},
  {machineId:"local",name:"Local machine",kind:"linux",online:true,stage:"disconnected"},
  {machineId:"removed",name:"Removed SSH",online:true,removed:true,stage:"disconnected"},
 ].map(machine=>({kind:"ssh",platform:"linux",...machine}));
 const list=page.locator(".inventory-list");
 const region=name=>list.getByRole("region",{name,exact:true});
 const warnings=row=>row.locator(".inventory-machine-meta .ui-status[data-tone=warning]");
 const labels=[onlineWarning,offlineWarning,onlineWarning];
 const counts=list.locator(".inventory-status-filter > p[role=status]").last();
 const actions=()=>list.locator(".inventory-machine-actions button").evaluateAll(buttons=>
  buttons.map(button=>[button.textContent.trim(),button.disabled]),
 );

 setSnapshot({machines,nodes:[]});
 await page.goto(origin);
 await expect(warnings(list)).toHaveText(labels,{timeout:14000});
 await expect(list.locator(".inventory-machine")).toHaveCount(machines.length-1);
 const duplicates=region("Shared SSH");
 await expect(duplicates).toHaveCount(2);
 await expect(warnings(duplicates.nth(0))).toHaveText(onlineWarning);
 await expect(warnings(duplicates.nth(1))).toHaveCount(0);
 await expect(warnings(region("Offline flag"))).toHaveText(offlineWarning);
 await expect(warnings(region("Stage fallback"))).toHaveText(onlineWarning);
 await expect(region("Removed SSH")).toHaveCount(0);
 const initialCounts=await counts.innerText();
 const initialActions=await actions();

 setSnapshot(null);
 await expect(warnings(list)).toHaveText(labels.map(label=>"上次记录："+label),{timeout:14000});

 const conflicts=new Set(["online-flag","offline-flag","fallback"]);
 setSnapshot({nodes:[],machines:machines.map(machine=>conflicts.has(machine.machineId)
  ? {...machine,connectionState:machine.online?"online":"disconnected"}
  : machine)});
 await expect(warnings(list)).toHaveCount(0,{timeout:14000});
 await expect(counts).toHaveText(initialCounts);
 await expect.poll(actions).toEqual(initialActions);
}

async function checkInventoryReveal(browser,origin,baseline=false){
 const page=await browser.newPage({viewport:{width:800,height:600}});
 const unexpected=[];
 const machines=Array.from({length:12},(_,i)=>({machineId:"scale-m-"+i,name:"Scale machine "+i,kind:"linux",platform:"linux",online:true}));
 const nodes=machines.flatMap((m,i)=>Array.from({length:60},(_,j)=>({
  nodeId:"scale-"+i+"-"+j,machineId:m.machineId,name:"Scale Agent "+i+"/"+j,adapter:"acp",status:"connected",
  online:true,connected:true,healthy:true,available:true,busy:false,activeTasks:0,executionSupported:true,
 })));
 let operational=false;
 let observationSnapshot;
 try{
  await page.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin){unexpected.push(url.origin);return route.abort();}
   if(url.pathname!=="/rpc")return route.continue();
   const {method}=req.postDataJSON();
   if(method==="preview.preferences")return route.continue();
   if(method==="graphPending")return route.fulfill({json:{ok:true,result:[]}});
   if(method==="graphLayout")return route.fulfill({json:{ok:true,result:{version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}}}});
   if(method!=="snapshot"){unexpected.push(method);return route.abort();}
   if(observationSnapshot===null)return route.abort();
   const response=await route.fetch(),reply=await response.json();
   const fields=operational?{unconfirmed:1,waiting:1,activeTasks:1}:{};
   const nextNodes=operational?nodes.map((n,i)=>i===59?{...n,...fields}:i===58?{...n,status:"needs_check"}:n):nodes;
   Object.assign(reply.result,{directory:"E:/AgentBridge/SyntheticInventory/Reveal",machines,nodes:nextNodes,collaboration:{revision:1,leaderId:null,memberIds:[]}},observationSnapshot);
   return route.fulfill({response,json:reply});
  });
  if(!baseline){
   await checkMachineObservations(page,origin,snapshot=>{observationSnapshot=snapshot;});
   observationSnapshot=undefined;
  }
  await page.goto(baseline ? origin+"/__before/" : origin);
  const list=page.locator(".inventory-list");
  const rows=page.locator(".inventory-node");
  const first=page.getByRole("region",{name:"Scale machine 0",exact:true});
  const firstRows=first.locator(".inventory-node");
  await expect.poll(()=>rows.count(),{timeout:14000}).toBeGreaterThan(0);
  try { await expect(rows).toHaveCount(baseline ? 720 : 144,{timeout:14000}); }
  catch(e) {
    console.log(JSON.stringify({unexpected,first:await rows.first().ariaSnapshot(),buttons:await rows.first().getByRole("button").evaluateAll(els=>els.map(el=>[el.textContent,el.title]))}));
    throw e;
  }
  const initial={rows:await rows.count(),elements:await list.locator("*").count()};
  if (baseline) { assert.deepEqual(unexpected,[]); return initial; }
  assert.ok(initial.elements<8500,JSON.stringify(initial));
  await expect(page.locator(".inventory-status-filter").getByRole("status")).toContainText("匹配 720 个");
  const more=first.getByRole("button",{name:/再显示.*Agent/});
  await more.press("Enter");
  await expect(firstRows).toHaveCount(24);
  await expect(more).toBeFocused();
  operational=true;
  await expect(first.getByRole("heading",{name:"Scale Agent 0/59",exact:true})).toBeVisible();
  await expect(first.getByRole("heading",{name:"Scale Agent 0/58",exact:true})).toBeVisible();
  await expect(more).toBeFocused();
  const search=page.getByRole("searchbox",{name:"搜索机器与 Agent"});
  await search.fill("Scale Agent 11/59");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Scale Agent 11/59");
  const filter=page.locator(".inventory-toolbar");
  await filter.getByRole("button",{name:"Scale machine 0",exact:true}).click();
  await expect(rows).toHaveCount(0);
  await search.fill("");
  await expect(firstRows).toHaveCount(14);
  await page.getByRole("button",{name:"待设置或异常",exact:true}).click();
  await expect(firstRows).toHaveCount(1);
  await expect(first.getByRole("heading",{name:"Scale Agent 0/58",exact:true})).toBeVisible();
  assert.deepEqual(unexpected,[]);
  return initial;
 }finally{await page.close();}
}
module.exports={checkInventoryReveal};