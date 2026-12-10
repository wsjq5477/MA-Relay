const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkMarkdownNotePreview(browser,url){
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
  await page.getByText("检查本地记忆 Markdown",{exact:true}).press("Enter");
  const box=page.getByRole("region",{name:"记忆 Markdown 文件检查",exact:true});
  const picker=box.locator("input[type=file]"), status=box.getByRole("status");
  const load=raw=>picker.setInputFiles({name:"PRIVATE-FILENAME.md",mimeType:"text/markdown",buffer:Buffer.from(raw)});
  const value={id:"a".repeat(64),spaceId:"PRIVATE-SPACE",state:"published",author:"PRIVATE-AUTHOR"};
  const raw=JSON.stringify(value), doc=h=>"---\n"+h+"\n---\nPRIVATE-CONTENT 中🙂";
  await load(doc(raw));
  await expect(box.getByText("文件记录状态",{exact:true})).toBeVisible();
  await expect(box.getByText("已发布",{exact:true})).toBeVisible();
  await expect(box.getByText(String(Buffer.byteLength(doc(raw))),{exact:true})).toBeVisible();
  await expect(box.getByText("未声明",{exact:true})).toBeVisible();
  await load(doc(JSON.stringify({...value,sourceRef:"https://example.invalid/PRIVATE-SOURCE"})));
  await expect(box.getByText("已声明，未验证",{exact:true})).toBeVisible();
  await expect(box.getByText("未声明",{exact:true})).toHaveCount(0);
  await expect(box).not.toContainText(/PRIVATE-|中🙂/);
  await load(doc(raw.replace('"state"','"state":"published","\\u0073tate"')));
  await expect(status).toHaveText("无法预览此文件。");
  await expect(box.getByText("已发布",{exact:true})).toHaveCount(0);
  await expect(box.getByText("已声明，未验证",{exact:true})).toHaveCount(0);
  await load(doc(raw).padEnd(32769));await expect(status).toHaveText("文件超过 32 KiB。");
  await load(doc(JSON.stringify({...value,state:"pending"})));
  await expect(box.getByText("其他状态",{exact:true})).toBeVisible();
  await expect(box.getByText("未声明",{exact:true})).toBeVisible();
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkMarkdownNotePreview};
