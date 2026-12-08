const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");

async function checkGraphDrag(browser, origin) {
 let page;
 try{
  page=await browser.newPage({viewport:{width:1440,height:960},serviceWorkers:"block"});
  const id="drag-fixture-machine", directory="E:/AgentBridge/SyntheticLayout/drag";
  const machine={machineId:id,name:"Drag fixture machine",kind:"windows",platform:"win32",online:true};
  let layout={version:1,layoutRevision:7,groups:{[id]:{x:85,y:65}},nodes:{},viewport:{x:45,y:45,zoom:0.85}};
  const writes=[],unexpected=[],receipts=new Map();
  await page.route("**/*", async route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.origin!==origin) {unexpected.push(url.href);return route.abort();}
    if(url.pathname!=="/rpc") return req.method()==="GET"?route.continue():route.abort();
    const {method,params={}}=req.postDataJSON(); let result;
    if(method==="preview.preferences")result={directory,theme:"light",distribution:"",platform:"win32"};
    if(method==="snapshot")result={configured:true,directory,machines:[machine],nodes:[],collaboration:{leaderId:null,memberIds:[],revision:1},agents:{items:[],revision:1,connected:true},tasks:[],conversations:[]};
    if(method==="graphLayout")result=layout;
    if(method==="graphPending")result=[];
    if(method==="graphLayoutOperation")result=receipts.get(params.operationId);
    if(method==="saveGraphLayout"){
      writes.push(params);
      layout={...params.layout,layoutRevision:params.expectedLayoutRevision+1};
      result={operationId:params.operationId,state:"confirmed",data:layout};
      receipts.set(params.operationId,result);
    }
    if(result===undefined){unexpected.push(method); return route.abort();}
    return route.fulfill({json:{ok:true,result}});
  });
  await page.goto(origin);
  await page.locator(".sidebar").getByRole("button",{name:/关系|授权/}).click();
  await expect(page.getByRole("button",{name:"自动整理"})).toBeEnabled();
  const card=page.locator(".graph-machine-title").filter({hasText:machine.name});
  const a=await card.boundingBox(); assert.ok(a&&a.width>=15&&a.height>=15);
  const pre=writes.length; assert.equal(pre,0);
  await page.mouse.move(a.x+18,a.y+a.height/2);
  await page.mouse.down();
  await page.mouse.move(a.x+57,a.y+a.height/2+21,{steps:8});
  await expect.poll(async()=>Math.abs((await card.boundingBox()).x-a.x)).toBeGreaterThan(10);
  await page.waitForTimeout(1250);
  assert.equal(writes.length,0,"A held pointer drag must not write a new layout operation");
  await page.mouse.move(a.x+74,a.y+a.height/2+28,{steps:4});
  await page.mouse.up();
  await expect.poll(()=>writes.length).toBe(1);
  assert.ok(writes[0].layout.groups[id].x>125);
  assert.deepEqual(unexpected,[]);

 }finally {await page?.close()}
}

module.exports = { checkGraphDrag };
