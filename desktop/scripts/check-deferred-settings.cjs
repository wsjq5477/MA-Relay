const assert=require("node:assert/strict");
const zlib=require("node:zlib");
const {expect}=require("../node_modules/@playwright/test");
async function visit(browser,origin,entry,{hold=false,fail=false,deep=false,leave=false}={}){
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
 const scripts=new Map(),jobs=[],requests=[],external=[],errors=[];
 let release,started=false;
 const gate=new Promise(resolve=>{release=resolve;});
 const bytes=(kind)=>[...scripts.values()].reduce((a,b)=>a+b[kind],0);
 page.on("response",r=>{
   if(r.ok()&&r.request().resourceType()==="script"){
    jobs.push(r.body().then(b=>scripts.set(new URL(r.url()).pathname,{raw:b.length,gzip:zlib.gzipSync(b).length})));
   }
 });
 page.on("pageerror",e=>errors.push(e.message));
 if(deep)await page.addInitScript(()=>{
  window.fixtureRecoveryScroll=0;const original=Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView=function(...args){
   if(this.getAttribute("aria-labelledby")==="settings-recovery")window.fixtureRecoveryScroll++;
   return original.apply(this,args);
  };
 });
 await page.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin){external.push(url.origin);return route.abort();}
   if(hold&&/\/(?:SettingsPage|BrowserSettings)-[^/]+\.js$/.test(url.pathname)){
     started=true;await gate;return fail?route.abort():route.continue();
   }
   if(deep&&url.pathname==="/preview-preload.js"){
     const res=await route.fetch();const source=await res.text();
     const needle="pending: async () => []";
     assert.ok(source.includes(needle));
     const item={id:"settings-deep-original",machineId:"fixture-only",op:"submit",params:{},state:"unknown",time:"2030-03-01T00:00:00Z"};
     return route.fulfill({response:res,body:source.replace(needle,"pending: async () => "+JSON.stringify([item]))});
   }
   if(url.pathname==="/rpc"){
     const {method,params}=req.postDataJSON();
     if(method.startsWith("browser.")){
       requests.push({method,params});
       if(method!=="browser.status")return route.abort();
       return route.fulfill({json:{ok:true,result:{ready:true,pairs:[]}}});
     }
   }
   return route.continue();
 });
 try {
   await page.goto(entry);
   await expect(page.locator(".inventory-toolbar")).toBeVisible();
   await Promise.all(jobs);
   const before=bytes("raw"), gzip=bytes("gzip");
   const startup=[...scripts.keys()];
   assert.deepEqual(requests,[]);
   const settings=page.locator(".sidebar").getByRole("button",{name:"\u8bbe\u7f6e",exact:true});
   if(deep)await page.getByRole("button",{name:"\u67e5\u770b\u64cd\u4f5c",exact:true}).click();
   else await settings.click();
   if(hold){
     await expect.poll(()=>started).toBe(true);
     await expect(page.getByRole("status").filter({hasText:/\u6b63\u5728\u52a0\u8f7d/})).toBeVisible();
     assert.deepEqual(requests,[]);
     if(leave)await page.locator(".sidebar .nav-item").first().click();
     release();
   }
   if(leave){
     await expect(page.locator(".inventory-toolbar")).toBeVisible();
     await settings.click();
     await expect(page.locator("#settings-recovery")).toBeVisible();
     assert.equal(await page.evaluate(()=>window.fixtureRecoveryScroll),0);
     assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
     return;
   }
   if(fail){
     await expect(page.getByRole("alert").filter({hasText:/\u65e0\u6cd5\u52a0\u8f7d/})).toBeVisible();
     assert.deepEqual(requests,[]);
     await page.locator(".sidebar .nav-item").first().click();
     await expect(page.locator(".inventory-toolbar")).toBeVisible();
     assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
     return;
   }
   const browserCard=page.locator('section[aria-labelledby="settings-browser"]');
   await expect(browserCard).toBeVisible();
   await expect(browserCard.getByText("\u672c\u673a\u7f51\u9875\u901a\u9053\u5df2\u5c31\u7eea",{exact:true})).toBeVisible();
   await expect(browserCard.getByText("\u8fd9\u53f0\u673a\u5668\u5c1a\u65e0\u6d4f\u89c8\u5668\u914d\u5bf9\u3002",{exact:true})).toBeVisible();
   await expect(page.locator("#settings-recovery")).toBeVisible();
   assert.ok(requests.length>=1&&requests.every(r=>r.method==="browser.status"&&r.params.machineId));
   await Promise.all(jobs);
   if(deep)await expect.poll(()=>page.evaluate(()=>window.fixtureRecoveryScroll)).toBe(1);
   const after=bytes("raw"), count=scripts.size;
   await page.locator(".sidebar .nav-item").first().click();await settings.click();
   await expect(browserCard).toBeVisible();await Promise.all(jobs);
   assert.equal(scripts.size,count);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   return {before,gzip,after,startup,added:[...scripts.keys()].filter(p=>!startup.includes(p))};
 }finally{release();await page.close();}
}
async function checkDeferredSettings(browser,origin) {
  const result=await visit(browser,origin,origin,{hold:true});
  assert.ok(result.startup.every(asset=>!asset.includes("SettingsPage-")));
  assert.ok(result.added.some(asset=>asset.includes("SettingsPage-")));
  await visit(browser,origin,origin,{hold:true,fail:true});
  await visit(browser,origin,origin,{hold:true,deep:true});
  await visit(browser,origin,origin,{hold:true,deep:true,leave:true});
}
module.exports={checkDeferredSettings};
