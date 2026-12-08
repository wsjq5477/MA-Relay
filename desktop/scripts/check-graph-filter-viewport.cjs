const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");

async function checkGraphFilterViewport(browser, origin) {
 let page;
 try{
  page=await browser.newPage({viewport:{width:1440,height:960},serviceWorkers:"block"});
  const id="drag-fixture-machine", directory="E:/AgentBridge/SyntheticLayout/filter";
  const machine={machineId:id,name:"Drag fixture machine",kind:"windows",platform:"win32",online:true};
  let layout={version:1,layoutRevision:7,groups:{[id]:{x:85,y:65}},nodes:{},viewport:{x:45,y:45,zoom:0.85}};
  const second={...machine,machineId:"graph-filter-second",name:"Second graph filter machine"};
  layout.groups[second.machineId]={x:620,y:450};
  const writes=[],unexpected=[],receipts=new Map();
  let hold=false, release;
  const waiting=new Promise(resolve=>{release=resolve;});
  await page.route("**/*", async route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.origin!==origin) {unexpected.push(url.href);return route.abort();}
    if(url.pathname!=="/rpc") return req.method()==="GET"?route.continue():route.abort();
    const {method,params={}}=req.postDataJSON(); let result;
    if(method==="preview.preferences")result={directory,theme:"light",distribution:"",platform:"win32"};
    if(method==="snapshot")result={configured:true,directory,machines:[machine,second],nodes:[],collaboration:{leaderId:null,memberIds:[],revision:1},agents:{items:[],revision:1,connected:true},tasks:[],conversations:[]};
    if(method==="graphLayout")result=layout;
    if(method==="graphPending")result=[];
    if(method==="graphLayoutOperation")result=hold&&receipts.has(params.operationId)?{operationId:params.operationId,state:"unknown"}:receipts.get(params.operationId);
    if(method==="saveGraphLayout"){
      writes.push(params);
      layout={...params.layout,layoutRevision:params.expectedLayoutRevision+1};
      result={operationId:params.operationId,state:"confirmed",data:layout};
      receipts.set(params.operationId,result);
      if(hold)await waiting;
    }
    if(result===undefined){unexpected.push(method); return route.abort();}
    return route.fulfill({json:{ok:true,result}});
  });
  await page.goto(origin);
  await page.locator(".sidebar").getByRole("button",{name:/关系|授权/}).click();
  await expect(page.getByRole("button",{name:"自动整理"})).toBeEnabled();
  const canvas=page.locator(".react-flow__viewport");
  const camera=()=>canvas.evaluate(el=>getComputedStyle(el).transform);
  await expect(canvas).toBeVisible();
  const start=await camera();
  const filter=page.locator(".machine-filterbar");
  const a=filter.getByRole("button",{name:machine.name,exact:true});
  const b=filter.getByRole("button",{name:second.name,exact:true});
  const all=filter.getByRole("button",{name:"全部机器",exact:true});
  await b.click();
  await expect(b).toHaveAttribute("aria-pressed","true");
  await expect.poll(camera).not.toBe(start);
  await page.waitForTimeout(900);
  assert.equal(writes.length,0,"Machine focus must not schedule persistence");
  await a.click();await b.click();await all.click();
  await expect.poll(camera).toBe(start);
  await page.waitForTimeout(900);
  assert.equal(writes.length,0,"Rapid scope cycle must not schedule persistence");
  await page.getByRole("button",{name:"放大节点图",exact:true}).click();
  await expect.poll(()=>writes.length).toBe(1);
  await expect.poll(camera).not.toBe(start);
  assert.equal(writes[0].expectedLayoutRevision,7);
  assert.ok(writes[0].layout.viewport.zoom>.85);
  hold=true;
  await page.getByRole("button",{name:"放大节点图",exact:true}).click();
  await expect.poll(()=>writes.length).toBe(2);
  const beforeScope=await camera();
  await b.click();
  await expect.poll(camera).not.toBe(beforeScope);
  const scoped=await camera();
  hold=false; release();
  await expect(page.getByRole("button",{name:"自动整理"})).toBeEnabled();
  await expect.poll(camera).toBe(scoped);
  await all.click();
  const confirmed=writes[1].layout.viewport;
  const expected=[confirmed.zoom,0,0,confirmed.zoom,confirmed.x,confirmed.y];
  await expect.poll(async()=>{
    const matrix=await canvas.evaluate(el=>Array.from(getComputedStyle(el).transform.matchAll(/-?[\d.]+/g),m=>Number(m[0])));
    return matrix.length===6&&matrix.every((value,i)=>Math.abs(value-expected[i])<.01);
  }).toBe(true);
  await page.waitForTimeout(900);
  assert.equal(writes.length,2,"A receipt during scoped focus must not schedule an extra save");
  assert.deepEqual(unexpected,[]);

 }finally {await page?.close()}
}

module.exports = { checkGraphFilterViewport };
