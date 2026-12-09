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
  const load = (raw, name = "private-name.synthetic.json") => picker.setInputFiles({
   name,
   mimeType: "application/json",
   buffer: Buffer.from(raw),
  });
  const value={schemaVersion:1,kind:"memory",id:"fixture-memory",name:'PRIVATE: "DISPLAY"',version:"1.2.3",protocol:"basic-memory-v1"};
  const raw=JSON.stringify(value);
  const disclosure = box.getByText("查看接入准备与最少工具", {exact:true});
  const readiness = box.getByRole("region", {name:"提供方接入前准备", exact:true});
  const matrix = readiness.getByRole("table");
  const expectTools = async (label, tools) => {
   const row = matrix.getByRole("row").filter({
    has: page.getByRole("rowheader", {name:label, exact:true}),
   });
   await expect(row.getByRole("cell")).toHaveText(tools);
  };

  await load(raw.padEnd(4096));
  await expect(status).toContainText("实际安装状态未知");
  await expect(box).toContainText("basic-memory-v1");
  await expect(readiness).toHaveCount(0);
  await disclosure.press("Enter");
  await expect(readiness).toContainText("专用配置目录和项目名称");
  await expect(readiness).toContainText("工具要求来自清单声明的协议");
  await expect(readiness).toContainText("实际可用性与授权状态未知");
  await expect(matrix.getByRole("row")).toHaveCount(4);
  await expectTools("查找（搜索和读取）", "bm_search、bm_read");
  await expectTools("贡献（写入）", "bm_write");
  await expectTools("移除（删除）", "bm_delete");
  await expect(readiness).not.toContainText("note_");
  await expect(box).not.toContainText(/PRIVATE|private-name/);
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));

  const replacement = {...value, id:"replacement-memory", protocol:"agentbridge-memory-v1"};
  await load(JSON.stringify(replacement,null,2),"new-private-name.synthetic.json");
  await expect(box).toContainText("replacement-memory");
  await expect(box).toContainText("agentbridge-memory-v1");
  await expect(box).not.toContainText(/fixture-memory|basic-memory-v1|PRIVATE|private-name/);
  await expect(readiness).toHaveCount(0);
  await disclosure.press("Enter");
  await expect(readiness).toContainText("参数列表（最多 16 项）");
  await expect(readiness).toContainText("实际可用性与授权状态未知");
  await expect(matrix.getByRole("row")).toHaveCount(4);
  await expectTools("查找（搜索和读取）", "note_search、note_read");
  await expectTools("贡献（写入）", "note_write");
  await expectTools("移除（删除）", "note_delete");
  await expect(readiness).not.toContainText("bm_");
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));

  await load(raw.replace('"protocol"','"protocol":"basic-memory-v1","\\u0070rotocol"'));
  await expect(status).toContainText("无法预览");
  await expect(box).not.toContainText(/fixture-memory|replacement-memory|agentbridge-memory-v1/);
  await expect(disclosure).toHaveCount(0);
  await load(raw);
  await expect(box).toContainText("fixture-memory");
  await load(JSON.stringify({...value,command:"PRIVATE-COMMAND"}));
  await expect(status).toContainText("无法预览");
  await expect(box).not.toContainText("PRIVATE-COMMAND");
  await load(raw);
  await expect(box).toContainText("fixture-memory");
  await load(JSON.stringify({...value,body:"PRIVATE-NOTE-BODY"}));
  await expect(status).toContainText("无法预览");
  await expect(box).not.toContainText("PRIVATE-NOTE-BODY");
  await load(raw.padEnd(4097));
  await expect(status).toContainText("超过 4 KiB");
  await expect(disclosure).toHaveCount(0);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkMemoryManifestPreview};
