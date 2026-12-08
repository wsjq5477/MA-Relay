// Production renderer comparison against the supplied original build.
const assert = require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");

const {startPreview}=require("./preview-ui.cjs");
const {chromium,expect}=require("../node_modules/@playwright/test");
const baseline=process.env.AGENTBRIDGE_UI_BASELINE;
async function measure(browser,origin,url){
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const scripts=new Map(),jsJobs=[],external=[],errors=[];
 try{
  page.on("response",res=>{
   if(res.request().resourceType()==="script"&&new URL(res.url()).origin===origin)
    jsJobs.push(res.body().then(body=>scripts.set(new URL(res.url()).pathname,body.length)));
  });
  page.on("pageerror",err=>errors.push(err.message));
  await page.route("**/*",route=>{if(new URL(route.request().url()).origin!==origin){external.push(route.request().url());return route.abort();}return route.continue();});
  await page.goto(url);
  const configure=page.locator(".inventory-configure").first();
  await expect(configure).toBeVisible();
  await Promise.all(jsJobs);
  const atStartup=new Map(scripts);
  await configure.click();
  const dialog=page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".mcp-status-grid")).toBeVisible();
  assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  await Promise.all(jsJobs);
  const firstOpen=[...scripts].filter(([p])=>!atStartup.has(p));
  const beforeReopen=scripts.size;
  await page.keyboard.press("Escape");
  await expect(configure).toBeFocused();
  await configure.click();
  await expect(dialog).toBeVisible();
  await Promise.all(jsJobs);
  assert.equal(scripts.size,beforeReopen);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  return {startupBytes:[...atStartup.values()].reduce((a,b)=>a+b,0),startupRequests:atStartup.size,firstOpen};
 } finally {await page.close();}
}
async function checkDeferredFeedback(browser,origin,shouldFail) {
 const page=await browser.newPage({viewport:{width:390,height:844}});
 let started=false,release;
 const gate=new Promise(resolve=>{release=resolve;});
 try {
  await page.route("**/assets/AgentConfigurationDialog-*.js",async route=>{
   started=true;await gate;
   return shouldFail?route.abort():route.continue();
  });
  await page.goto(origin);
  const configure=page.locator(".inventory-configure").first();
  await configure.click();
  await expect.poll(()=>started).toBe(true);
  await expect(page.getByText("正在加载 Agent 配置…",{exact:true})).toBeVisible();
  release();
  if(shouldFail){
   const alert=page.getByRole("alert").filter({hasText:"无法加载 Agent 配置"});
   await expect(alert).toBeVisible();
   await alert.getByRole("button",{name:"关闭",exact:true}).click();
   await expect(alert).toHaveCount(0);
  }else{
   await expect(page.getByRole("dialog")).toBeVisible();
   await page.keyboard.press("Escape");
   await expect(configure).toBeFocused();
  }
 }finally{release();await page.close();}
}

(async()=>{
 assert.ok(baseline && fs.existsSync(path.join(baseline,"index.html")), "Set AGENTBRIDGE_UI_BASELINE to the original built renderer directory");
 const preview=await startPreview({port:0,baseline});
 const browser=await chromium.launch({executablePath:process.env.AGENTBRIDGE_TEST_CHROMIUM,headless:true});
 try{
  const before=await measure(browser,preview.url,preview.url+"/__before/");
  const after=await measure(browser,preview.url,preview.url);
  console.log(JSON.stringify({before,after,saved:before.startupBytes-after.startupBytes},null,2));
  await checkDeferredFeedback(browser,preview.url,false);
  await checkDeferredFeedback(browser,preview.url,true);
  console.log("Deferred dialog: loading, failure dismissal and keyboard close passed");
  assert.ok(after.firstOpen.some(([p])=>p.includes("AgentConfigurationDialog")));
  assert.ok(before.startupBytes-after.startupBytes>4000,"need at least a material transfer reduction to take on lazy fallback");
 }finally{await browser.close();await preview.close();}
})().catch(e=>{console.error(e);process.exitCode=1});