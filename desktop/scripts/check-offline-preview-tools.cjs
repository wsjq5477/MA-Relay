const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");

async function settingsFixture(browser,url,run) {
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const origin=new URL(url).origin, writes=[], errors=[];
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());if(u.origin!==origin){writes.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method}=req.postDataJSON();
   if(["snapshot","preview.preferences","graphPending","graphLayout","preview.settings","browser.status"].includes(method))return route.continue();
   writes.push(method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"设置",exact:true}).press("Enter");
  await run(page);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}

async function checkAcpBundlePeek(browser,url){
 await settingsFixture(browser,url,async page=>{
  const value={schemaVersion:1,kind:"agentbridge.acp-source",manifest:{schemaVersion:1,id:"fixture.acp",version:"1.2.3",adapter:"acp",name:"私有名字"},
   files:{"adapter.cjs":"SECRET-EMBEDDED-SOURCE","launch.example.json":"SECRET-PATH","README.md":"private note","smoke.cjs":"private smoke"}};
  await page.getByText("预览 ACP 源码包",{exact:true}).press("Enter");
  const box=page.getByRole("region",{name:"ACP 源码包离线预览",exact:true});
  const picker=box.getByLabel("选择 ACP 源码包",{exact:true});
  const go=box.getByRole("button",{name:"预览源码包",exact:true});
  const view=async raw=>{await picker.setInputFiles({name:"acp.synthetic.json",mimeType:"application/json",buffer:Buffer.from(raw)});await go.press("Enter");};
  const valid=JSON.stringify(value,null,2);
  await view(valid);
  await expect(box).toContainText("仅显示包内声明，来源未验证");
  await expect(box).toContainText("fixture.acp");
  await expect(box.getByRole("listitem")).toHaveCount(4);
  await expect(box).not.toContainText(/SECRET-|私有名字|private smoke/);
  const duplicate=valid.replace('"schemaVersion": 1,','"schemaVersion": 1,\n  "schemaVersion": 1,');
  await view(duplicate);await expect(box).toContainText("格式或文件清单");
  await expect(box.getByRole("listitem")).toHaveCount(0);
  await view(JSON.stringify({...value,files:{...value.files,"../unsafe.sh":"x"}},null,2));
  await expect(box).toContainText("格式或文件清单");
  await view(JSON.stringify({...value,schemaVersion:2},null,2));
  await expect(box).toContainText("当前仅预览 ACP v1");
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 });
}

async function checkWorkflowRecipePreview(browser,url){
 await settingsFixture(browser,url,async page=>{
  const value={schemaVersion:1,id:"release-flow",version:"1.0.0",name:"SECRET-FLOW",
    inputs:[{id:"mode",name:"SECRET-INPUT",choices:["alpha","beta"]}],
    roles:[{id:"runner",name:"SECRET-ROLE",binding:"team"}],
    steps:[
      {id:"build",role:"runner",name:"SECRET-BUILD",prompt:"SECRET-PROMPT",output:"artifact"},
      {id:"check",role:"runner",name:"SECRET-CHECK",prompt:"SECRET-PROMPT",output:"artifact-check",artifactSource:"build"},
      {id:"report",role:"runner",name:"SECRET-REPORT",prompt:"SECRET-PROMPT",when:{input:"mode",equals:"alpha"},checkedArtifact:"check",artifactRoot:"C:/SECRET-PATH"},
    ]};
  await page.getByText("预览工作流定义",{exact:true}).press("Enter");
  const box=page.getByRole("region",{name:"工作流离线预览",exact:true});
  const input=box.getByRole("textbox",{name:"粘贴工作流 JSON",exact:true});
  const paste=raw=>input.evaluate((el,text)=>{const dt=new DataTransfer();dt.setData("text/plain",text);el.dispatchEvent(new ClipboardEvent("paste",{clipboardData:dt,bubbles:true,cancelable:true}));},raw);
  const valid=JSON.stringify(value);
  await paste(valid);
  await expect(box.getByRole("status")).toContainText("已预览定义结构");
  await expect(box).toContainText("2 项选择");
  await expect(box).toContainText("产物与 SHA-256");
  await expect(box).toContainText("核对前序产物");
  await expect(box).not.toContainText(/SECRET-|alpha|beta/);
  await expect(input).toHaveValue("");
  await paste(valid.replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1'));
  await expect(box.getByRole("status")).toContainText("无法预览");
  await expect(box).not.toContainText("2 项选择");
  await paste(JSON.stringify({...value,steps:[...value.steps,{...value.steps[0],id:"new",role:"no-such-role"}]}));
  await expect(box.getByRole("status")).toContainText("无法预览");
  await paste(JSON.stringify(value,null,2));
  await expect(box.getByRole("status")).toContainText("已预览定义结构");
  await box.getByRole("button",{name:"清空预览",exact:true}).press("Enter");
  await expect(box.getByRole("status")).toHaveCount(0);
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 });
}
module.exports={checkAcpBundlePeek,checkWorkflowRecipePreview};
