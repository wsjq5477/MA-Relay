const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkMemoryManifestPreview(browser,url){
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const origin=new URL(url).origin,unexpected=[],errors=[];
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push("outside");return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   if(["snapshot","preview.preferences","graphPending","graphLayout","preview.settings","browser.status"].includes(req.postDataJSON().method))return route.continue();
   unexpected.push(req.postDataJSON().method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"设置",exact:true}).press("Enter");
  await page.getByText("预览记忆提供方清单",{exact:true}).press("Enter");
  const box=page.getByRole("region",{name:"记忆提供方清单离线预览",exact:true});
  const picker=box.locator("input[type=file]"), status=box.getByRole("status");
  const load=raw=>picker.setInputFiles({name:"private-name.synthetic.json",mimeType:"application/json",buffer:Buffer.from(raw)});
  const value={schemaVersion:1,kind:"memory",id:"fixture-memory",name:'PRIVATE: "DISPLAY"',version:"1.2.3",protocol:"basic-memory-v1"};
  const raw=JSON.stringify(value);
  await load(raw.padEnd(4096));
  await expect(status).toContainText("实际安装状态未知");
  await expect(box).toContainText("basic-memory-v1");
  await box.getByText("查看提供方接入前准备",{exact:true}).press("Enter");
  const readiness=box.getByRole("region",{name:"提供方接入前准备",exact:true});
  await expect(readiness).toContainText("专用配置目录和项目名称");
  await expect(readiness).toContainText("bm_search");
  await expect(readiness).not.toContainText("note_search");
  await expect(box).not.toContainText(/PRIVATE|private-name/);
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await load(raw.replace('"protocol"','"protocol":"basic-memory-v1","\\u0070rotocol"'));
  await expect(status).toContainText("无法预览");
  await expect(box).not.toContainText("fixture-memory");
  await expect(readiness).toHaveCount(0);
  await load(JSON.stringify({...value,command:"PRIVATE-COMMAND"}));
  await expect(status).toContainText("无法预览");
  await expect(box).not.toContainText("PRIVATE-COMMAND");
  await load(raw.padEnd(4097));await expect(status).toContainText("超过 4 KiB");
  await load(JSON.stringify({...value,protocol:"agentbridge-memory-v1"},null,2));
  await expect(box).toContainText("agentbridge-memory-v1");
  await box.getByText("查看提供方接入前准备",{exact:true}).press("Enter");
  await expect(readiness).toContainText("参数列表（最多 16 项）");
  await expect(readiness).toContainText("note_search");
  await expect(readiness).not.toContainText("bm_search");
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkMemoryManifestPreview};
