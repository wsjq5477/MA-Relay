const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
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
  const picked=box.locator(":scope > dl");
  const picker=box.locator("input[type=file]");
  const status=box.locator(':scope > [role="status"]');
  const load = (raw, name = "private-name.synthetic.json") => picker.setInputFiles({
   name,
   mimeType: "application/json",
   buffer: Buffer.from(raw),
  });
  const value={schemaVersion:1,kind:"memory",id:"fixture-memory",name:'PRIVATE: "DISPLAY"',version:"1.2.3",protocol:"basic-memory-v1"};
  const raw=JSON.stringify(value);
  await box.getByText("查看示例清单",{exact:true}).press("Enter");
  const example=box.getByRole("region",{name:"内置示例清单",exact:true});
  const format=example.getByRole("combobox",{name:"示例协议",exact:true});
  const json=example.getByRole("textbox",{name:"示例 JSON",exact:true});
  const select=example.getByRole("button",{name:"选中示例 JSON",exact:true});
  await expect(example).toContainText("内置示例，未安装。");
  await expect(json).toHaveJSProperty("readOnly",true);
  await expect(format).toHaveValue("basic-memory-v1");
  for(const protocol of ["basic-memory-v1","agentbridge-memory-v1"]){
   await format.selectOption(protocol);
   const expected=JSON.stringify({
    schemaVersion:1,kind:"memory",id:"example-memory",name:"Example Memory",
    version:"1.0.0",protocol,
    toolMapping: protocol==="basic-memory-v1"
     ? {search:"bm_search",read:"bm_read",write:"bm_write",delete:"bm_delete"}
     : {search:"note_search",read:"note_read",write:"note_write",delete:"note_delete"},
   },null,2);
   await expect(json).toHaveValue(expected);
   await select.press("Enter");
   await expect(json).toBeFocused();
   assert.deepEqual(await json.evaluate(e=>[e.selectionStart,e.selectionEnd]),[0,expected.length]);
  }
  await expect(status).toBeEmpty();
  const comparison = example.getByRole("region", {name:"清单协议对照", exact:true});
  await expect(comparison).toHaveCount(0);
  const exampleBeforeLoad=await json.inputValue();
  const disclosure = box.getByText("对照接入准备与最少工具", {exact:true});
  const readiness = box.getByRole("region", {name:"提供方接入前准备", exact:true});
  const matrix = readiness.getByRole("table");
  const mapping = matrix.locator("tbody tr > td:last-child");
  const expectTools = async (label, ...tools) => {
   const row = matrix.getByRole("row").filter({
    has: page.getByRole("rowheader", {name:label, exact:true}),
   });
   await expect(row.getByRole("cell").locator("div")).toHaveText(tools);
  };

  await box.getByRole("button",{name:"选择清单并预览",exact:true}).focus();
  await load(raw.padEnd(4096));
  await expect(status).toContainText("工具映射审阅受阻。");
  await expect(status).toContainText("实际安装状态未知");
  await expect(status).toContainText("工具可用性未检测，操作权限未验证");
  await expect(comparison.locator("dd")).toHaveText(["Basic Memory 专用接入", "可移植适配器接入"]);
  await expect(comparison).toContainText("声明协议与示例不同。");
  await expect(comparison).not.toContainText(/fixture-memory|1\.2\.3|PRIVATE|private-name/);
  await expect(picked).toContainText("basic-memory-v1");
  await expect(readiness).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(disclosure).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(disclosure).toBeFocused();
  await expect(readiness).toContainText("清单需准备：本地程序、专用配置目录和项目名称。");
  await expect(readiness).toContainText("示例需准备：本地程序和参数列表（最多 16 项）。");
  await expect(box.getByRole("table")).toHaveCount(1);
  await expect(matrix).toHaveAccessibleName("协议要求的最少工具，清单：Basic Memory 专用接入，示例：可移植适配器接入");
  await expect(matrix.getByRole("row")).toHaveCount(4);
  await expect(mapping).toHaveText(["缺少映射", "缺少映射", "缺少映射"]);
  await expectTools("查找（搜索和读取）", "清单：bm_search、bm_read", "示例：note_search、note_read");
  await expectTools("贡献（写入）", "清单：bm_write", "示例：note_write");
  await expectTools("移除（删除）", "清单：bm_delete", "示例：note_delete");
  await expect(box).not.toContainText(/PRIVATE|private-name/);
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));

  await format.selectOption("basic-memory-v1");
  await expect(comparison.locator("dd")).toHaveText(["Basic Memory 专用接入", "Basic Memory 专用接入"]);
  await expect(comparison).toContainText("声明协议与示例一致。");
  await expect(picked).toContainText("basic-memory-v1");
  await expect(status).toContainText("工具可用性未检测，操作权限未验证");
  await expect(readiness).not.toContainText(/示例需准备|note_/);
  await expect(matrix).toHaveAccessibleName("协议要求的最少工具，清单：Basic Memory 专用接入");
  await expectTools("查找（搜索和读取）", "bm_search、bm_read");
  await expectTools("贡献（写入）", "bm_write");
  await expectTools("移除（删除）", "bm_delete");
  await format.selectOption("agentbridge-memory-v1");
  await expectTools("查找（搜索和读取）", "清单：bm_search、bm_read", "示例：note_search、note_read");
  await expect(json).toHaveValue(exampleBeforeLoad);

  const replacement = {...value, id:"replacement-memory", protocol:"agentbridge-memory-v1"};
  await load(JSON.stringify(replacement,null,2),"new-private-name.synthetic.json");
  await expect(box).toContainText("replacement-memory");
  await expect(picked).toContainText("agentbridge-memory-v1");
  await expect(comparison.locator("dd")).toHaveText(["可移植适配器接入", "可移植适配器接入"]);
  await expect(comparison).toContainText("声明协议与示例一致。");
  await expect(picked).not.toContainText(/fixture-memory|basic-memory-v1/);
  await expect(readiness).toHaveCount(0);
  await disclosure.press("Enter");
  await expect(readiness).toContainText("清单需准备：本地程序和参数列表（最多 16 项）。");
  await expect(status).toContainText("工具可用性未检测，操作权限未验证");
  await expect(matrix.getByRole("row")).toHaveCount(4);
  await expectTools("查找（搜索和读取）", "note_search、note_read");
  await expectTools("贡献（写入）", "note_write");
  await expectTools("移除（删除）", "note_delete");
  await expect(readiness).not.toContainText("bm_");
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));

  await format.selectOption("basic-memory-v1");
  await expect(readiness).toContainText("示例需准备：本地程序、专用配置目录和项目名称。");
  await expectTools("查找（搜索和读取）", "清单：note_search、note_read", "示例：bm_search、bm_read");
  await expect(picked).toContainText("agentbridge-memory-v1");
  await expect(status).toContainText("工具可用性未检测，操作权限未验证");
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await format.selectOption("agentbridge-memory-v1");

  const partial = {...replacement,id:"partial-memory",toolMapping:{
   search:"note_search",read:"note_read",delete:"PRIVATE-TOOL",
  }};
  await load(JSON.stringify(partial));
  await expect(picked).toContainText("partial-memory");
  await expect(status).toContainText("工具映射审阅受阻。");
  await disclosure.press("Enter");
  await expect(mapping).toHaveText(["可立即审阅", "缺少映射", "映射与声明协议不符"]);
  await expect(box).not.toContainText("PRIVATE-TOOL");
  const gapsOnly = box.getByRole("checkbox",{name:"仅显示映射问题",exact:true});
  const rowCount = readiness.locator('[aria-live="polite"]');
  await expect(gapsOnly).not.toBeChecked();
  await expect(rowCount).toHaveText("共 3 行，显示 3 行。");
  await page.keyboard.press("Tab");
  await expect(gapsOnly).toBeFocused();
  await page.keyboard.press("Space");
  await expect(gapsOnly).toBeChecked();
  await expect(gapsOnly).toBeFocused();
  await expect(mapping).toHaveText(["缺少映射", "映射与声明协议不符"]);
  await expect(rowCount).toHaveText("共 3 行，显示 2 行。");
  await expect(status).toContainText("本次仅审阅本地清单声明。实际安装状态未知，工具可用性未检测，操作权限未验证。");
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await page.keyboard.press("Space");
  await expect(gapsOnly).not.toBeChecked();
  await expect(mapping).toHaveText(["可立即审阅", "缺少映射", "映射与声明协议不符"]);
  await expect(rowCount).toHaveText("共 3 行，显示 3 行。");
  await page.keyboard.press("Space");
  await expect(gapsOnly).toBeChecked();

  const shared = {...partial,id:"shared-memory",toolMapping:{
   ...partial.toolMapping,write:"note_delete",delete:"note_delete",
  }};
  const sharedRaw = JSON.stringify(shared);
  await load(sharedRaw);
  await expect(picked).toContainText("shared-memory");
  await expect(readiness).toHaveCount(0);
  await disclosure.press("Enter");
  await expect(mapping).toHaveText(["可立即审阅", "同一工具映射到多个操作", "同一工具映射到多个操作"]);
  await expect(gapsOnly).not.toBeChecked();
  await expect(rowCount).toHaveText("共 3 行，显示 3 行。");
  await gapsOnly.press("Space");
  await expect(mapping).toHaveText(["同一工具映射到多个操作", "同一工具映射到多个操作"]);

  page.on("download",()=>unexpected.push("download"));
  const effects=await page.evaluateHandle(()=>{
   const calls=[];
   Object.defineProperty(navigator,"clipboard",{value:{
    write:async()=>{calls.push("clipboard.write");},
    writeText:async()=>{calls.push("clipboard.writeText");},
   }});
   const execCommand=document.execCommand.bind(document);
   document.execCommand=(command,...args)=>{
    if(!/^(copy|cut)$/i.test(command))return execCommand(command,...args);
    calls.push(command);
    return false;
   };
   for(const method of ["setItem","removeItem","clear"]){
    const original=Storage.prototype[method];
    Storage.prototype[method]=function(...args){
     calls.push(`storage.${method}`);
     return original.apply(this,args);
    };
   }
   return calls;
  });
  const mixed = {...value,id:"repair-memory",name:'  PRIVATE: "DISPLAY"  ',toolMapping:{
   search:"bm_search",read:"bm_search",delete:"PRIVATE-REPAIR-TOOL",
  }};
  const openRepair=box.getByRole("button",{name:"查看建议修正",exact:true});
  const repair=box.getByRole("region",{name:"建议修正",exact:true});
  const draft=box.locator('textarea[aria-label="修正后 JSON"]');
  await load(JSON.stringify(mixed));
  await expect(picked).toContainText("repair-memory");
  await expect(openRepair).toHaveAttribute("aria-expanded","false");
  await expect(draft).toHaveCount(0);
  await openRepair.press("Enter");
  const repairRows=repair.getByRole("table",{name:"逐项映射对照",exact:true}).locator("tbody tr");
  await expect(repairRows).toHaveCount(4);
  for(const [i,cells] of [
   ["search","同一工具映射到多个操作","bm_search","否"],
   ["read","同一工具映射到多个操作","bm_read","是"],
   ["write","缺少映射","bm_write","是"],
   ["delete","映射与声明协议不符","bm_delete","是"],
  ].entries()){
   await expect(repairRows.nth(i).locator("th, td")).toHaveText(cells);
  }
  await expect(box).not.toContainText("PRIVATE-REPAIR-TOOL");
  await expect(draft).toHaveJSProperty("readOnly",true);
  const repaired=await draft.inputValue();
  assert.deepEqual(JSON.parse(repaired),{...mixed,toolMapping:{
   search:"bm_search",read:"bm_read",write:"bm_write",delete:"bm_delete",
  }});
  const changedOnly=repair.getByRole("checkbox",{name:"仅显示需改动的映射",exact:true});
  const repairCount=repair.locator('[aria-live="polite"]');
  const repairRoles=repairRows.locator("th");
  const jumps=repair.getByRole("group",{name:"定位映射角色",exact:true}).getByRole("button");
  const focusedCells=repair.locator("tbody tr:focus > *");
  await expect(changedOnly).not.toBeChecked();
  await expect(repairCount).toHaveText("共 4 项，显示 4 项。");
  await expect(jumps).toHaveText(["定位 search","定位 read","定位 write","定位 delete"]);
  await repair.getByRole("button",{name:"定位 read",exact:true}).press("Enter");
  await expect(focusedCells).toHaveText(["read","同一工具映射到多个操作","bm_read","是"]);
  await changedOnly.press("Space");
  await expect(changedOnly).toBeChecked();
  await expect(changedOnly).toBeFocused();
  await expect(jumps).toHaveText(["定位 read","定位 write","定位 delete"]);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(repair.getByRole("button",{name:"定位 write",exact:true})).toBeFocused();
  await page.keyboard.press("Space");
  await expect(focusedCells).toHaveText(["write","缺少映射","bm_write","是"]);
  await expect(repairRoles).toHaveText(["read","write","delete"]);
  await expect(repairRows.locator("td:last-child")).toHaveText(["是","是","是"]);
  await expect(repairCount).toHaveText("共 4 项，显示 3 项。");
  await expect(draft).toHaveValue(repaired);
  await expect(repair).not.toContainText("PRIVATE-REPAIR-TOOL");
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await changedOnly.press("Space");
  await expect(repairRoles).toHaveText(["search","read","write","delete"]);
  await expect(repairCount).toHaveText("共 4 项，显示 4 项。");
  await changedOnly.press("Space");
  await box.getByRole("button",{name:"收起建议修正",exact:true}).press("Enter");
  await openRepair.press("Enter");
  await expect(changedOnly).not.toBeChecked();
  await expect(repairRows).toHaveCount(4);
  await changedOnly.press("Space");
  await repair.getByRole("button",{name:"选中修正后 JSON",exact:true}).press("Enter");
  await expect(draft).toBeFocused();
  assert.deepEqual(await draft.evaluate(e=>[e.selectionStart,e.selectionEnd]),[0,repaired.length]);
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await load(sharedRaw);
  await expect(picked).toContainText("shared-memory");
  await expect(draft).toHaveCount(0);
  await expect(jumps).toHaveCount(0);
  await openRepair.press("Enter");
  await expect(draft).toBeVisible();
  await expect(changedOnly).not.toBeChecked();
  await expect(repairRoles).toHaveText(["search","read","write","delete"]);
  await changedOnly.press("Space");
  await expect(repairRoles).toHaveText(["write"]);
  await expect(jumps).toHaveText(["定位 write"]);
  await jumps.press("Enter");
  await expect(focusedCells).toHaveText(["write","同一工具映射到多个操作","note_write","是"]);
  await expect(repairCount).toHaveText("共 4 项，显示 1 项。");
  assert.deepEqual(await effects.jsonValue(),[]);

  await load(sharedRaw.replace('"write":', '"write":"note_write","\\u0077rite":'));
  await expect(status).toHaveText("无法预览：清单不符合支持的格式。");
  await expect(disclosure).toHaveCount(0);
  await expect(comparison).toHaveCount(0);
  await expect(picked).toHaveCount(0);
  await expect(gapsOnly).toHaveCount(0);
  await expect(openRepair).toHaveCount(0);
  await expect(draft).toHaveCount(0);
  assert.deepEqual(await effects.jsonValue(),[]);

  await load(JSON.stringify(partial));
  await expect(picked).toContainText("partial-memory");
  await disclosure.press("Enter");
  await expect(gapsOnly).not.toBeChecked();
  await expect(mapping).toHaveText(["可立即审阅", "缺少映射", "映射与声明协议不符"]);
  await expect(rowCount).toHaveText("共 3 行，显示 3 行。");

  await load(exampleBeforeLoad);
  await expect(box).toContainText("example-memory");
  await expect(status).toContainText("工具映射可立即审阅。");
  await expect(status).toContainText("实际安装状态未知");
  await expect(json).toHaveValue(exampleBeforeLoad);
  await disclosure.press("Enter");
  await expect(mapping).toHaveText(["可立即审阅", "可立即审阅", "可立即审阅"]);
  await expect(gapsOnly).toHaveCount(0);
  await expect(rowCount).toHaveText("共 3 行，显示 3 行。");
  await expect(openRepair).toHaveCount(0);
  await expect(draft).toHaveCount(0);

  await load(raw.replace('"protocol"','"protocol":"basic-memory-v1","\\u0070rotocol"'));
  await expect(status).toContainText("无法预览");
  await expect(picked).toHaveCount(0);
  await expect(disclosure).toHaveCount(0);
  await expect(comparison).toHaveCount(0);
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
  await expect(comparison).toHaveCount(0);

  const paste = box.getByRole("textbox",{name:"粘贴清单 JSON",exact:true});
  const previewPaste = box.getByRole("button",{name:"预览粘贴内容",exact:true});
  await paste.fill(JSON.stringify(partial));
  await expect(status).toContainText("超过 4 KiB");
  await previewPaste.press("Enter");
  await expect(paste).toHaveValue("");
  await expect(picked).toContainText("partial-memory");
  await expect(status).toContainText("实际安装状态未知，工具可用性未检测，操作权限未验证");
  await expect(format).toHaveValue("agentbridge-memory-v1");
  await expect(readiness).toHaveCount(0);
  await disclosure.press("Enter");
  await expect(mapping).toHaveText(["可立即审阅", "缺少映射", "映射与声明协议不符"]);
  await expect(box).not.toContainText("PRIVATE");
  await gapsOnly.press("Space");
  await expect(gapsOnly).toBeChecked();

  await paste.fill(JSON.stringify({...partial,installed:true,authorized:true}));
  await expect(picked).toContainText("partial-memory");
  await expect(gapsOnly).toBeChecked();
  await previewPaste.press("Enter");
  await expect(paste).toHaveValue("");
  await expect(status).toHaveText("无法预览：清单不符合支持的格式。");
  await expect(picked).toHaveCount(0);
  await expect(disclosure).toHaveCount(0);
  await expect(comparison).toHaveCount(0);
  await expect(format).toHaveValue("agentbridge-memory-v1");

  const outbound=[];
  page.on("request",request=>{
   const pathname=new URL(request.url()).pathname;
   if(pathname!=="/rpc"){
    outbound.push(pathname);
    return;
   }
   const envelope=request.postDataJSON();
   // Snapshot and pending recovery reads run periodically, independently of the preview.
   const params=envelope?.params;
   const backgroundRead=["snapshot","graphPending"].includes(envelope?.method)
     && (params==null || (typeof params==="object" && !Array.isArray(params) && Object.keys(params).length===0));
   if(backgroundRead) return;
   outbound.push(envelope?.method ?? request.method());
  });
  const handoffBase={...value,id:"handoff-memory",toolMapping:{
   search:"bm_search",read:"PRIVATE-BASE-READ",delete:"PRIVATE-BASE-DELETE",
  }};
  const handoffNext={...handoffBase,name:"PRIVATE-NEXT-DISPLAY",version:"2.0.0",toolMapping:{
   search:"PRIVATE-NEXT-SEARCH",read:"bm_read",write:"bm_write",delete:"PRIVATE-NEXT-DELETE",
  }};
  const pin=box.getByRole("button",{name:"将当前清单设为基线",exact:true});
  const clear=box.getByRole("button",{name:"清除基线",exact:true});
  const handoffDisclosure=box.getByText("查看版本交接对照",{exact:true});
  const handoffView=box.getByRole("region",{name:"版本交接对照",exact:true});
  const changes=handoffView.getByRole("list",{name:"逐项映射状态变化",exact:true});
  const purposeChanges=handoffView.getByRole("list",{name:"用途状态变化",exact:true});
  const purposeRows=purposeChanges.getByRole("listitem");
  const purposeUnchanged=box.getByText("用途审阅状态没有变化。",{exact:true});
  const writeRecovery="贡献（写入）：缺少映射 → 可立即审阅";
  const pinned=box.getByText(/^已固定基线版本 1\.2\.3。/);
  await expect(pin).toHaveCount(0);
  await load(JSON.stringify(handoffBase));
  await expect(clear).toHaveCount(0);
  await pin.press("Enter");
  await expect(pin).toBeFocused();
  await expect(pinned).toContainText("请预览候选清单。");
  await expect(handoffDisclosure).toHaveCount(0);
  await paste.fill(JSON.stringify(handoffNext));
  await expect(handoffDisclosure).toHaveCount(0);
  await previewPaste.press("Enter");
  await expect(paste).toHaveValue("");
  await expect(handoffView).toHaveCount(0);
  await handoffDisclosure.press("Enter");
  await expect(handoffDisclosure).toBeFocused();
  await expect(pinned).toHaveText("已固定基线版本 1.2.3。");
  await expect(handoffView).toContainText("候选版本 2.0.0。");
  await expect(handoffView).toContainText("提供方标识完全一致。");
  await expect(handoffView).toContainText("声明协议一致。");
  await expect(handoffView).toContainText("实际兼容性、安装状态、工具可用性和操作权限均未知。");
  await expect(changes.getByRole("listitem")).toHaveText([
   "search：基线 可立即审阅 → 候选 映射与声明协议不符",
   "read：基线 映射与声明协议不符 → 候选 可立即审阅",
   "write：基线 缺少映射 → 候选 可立即审阅",
  ]);
  await expect(purposeRows).toHaveText([writeRecovery]);
  await expect(handoffView).not.toContainText(/PRIVATE|handoff-memory|bm_|note_/);
  await expect(box).not.toContainText(/PRIVATE|private-name/);
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));

  await load(JSON.stringify({...handoffBase,version:"2.0.1",toolMapping:{
   ...handoffBase.toolMapping,delete:"PRIVATE-OTHER-DELETE",
  }}));
  await expect(picked).toContainText("2.0.1");
  await handoffDisclosure.press("Enter");
  await expect(handoffView).toContainText("候选版本 2.0.1。");
  await expect(handoffView).toContainText("逐项映射状态没有变化。");
  await expect(changes).toHaveCount(0);
  await expect(purposeUnchanged).toBeVisible();
  await expect(purposeChanges).toHaveCount(0);

  await paste.fill("{");
  await previewPaste.press("Enter");
  await expect(status).toHaveText("无法预览：清单不符合支持的格式。");
  await expect(pin).toHaveCount(0);
  await expect(handoffDisclosure).toHaveCount(0);
  await expect(handoffView).toHaveCount(0);
  await expect(pinned).toContainText("请预览候选清单。");

  const categoryNext={...handoffBase,version:"2.0.2",toolMapping:{
   ...handoffBase.toolMapping,read:"bm_search",delete:"bm_delete",
  }};
  const categoryRaw=JSON.stringify(categoryNext);
  await load(categoryRaw);
  await handoffDisclosure.press("Enter");
  await expect(handoffView).toContainText("候选版本 2.0.2。");
  await expect(purposeRows).toHaveText([
   "查找（搜索和读取）：映射与声明协议不符 → 同一工具映射到多个操作",
   "移除（删除）：映射与声明协议不符 → 可立即审阅",
  ]);
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));

  await load(categoryRaw.padEnd(4097));
  await expect(status).toHaveText("清单超过 4 KiB。");
  await expect(handoffDisclosure).toHaveCount(0);

  await load(JSON.stringify({...handoffNext,id:"other-memory",name:handoffBase.name}));
  await handoffDisclosure.press("Enter");
  await expect(handoffView).toContainText("提供方标识不同。");
  await expect(handoffView).toContainText("声明协议一致。");
  await expect(handoffView).toContainText("无法比较逐项映射状态。");
  await expect(changes).toHaveCount(0);
  await expect(purposeChanges).toHaveCount(0);
  await expect(purposeUnchanged).toHaveCount(0);
  await load(JSON.stringify({...handoffNext,protocol:"agentbridge-memory-v1"}));
  await expect(picked).toContainText("agentbridge-memory-v1");
  await handoffDisclosure.press("Enter");
  await expect(handoffView).toContainText("提供方标识完全一致。");
  await expect(handoffView).toContainText("声明协议不同。");
  await expect(handoffView).toContainText("无法比较逐项映射状态。");
  await expect(changes).toHaveCount(0);
  await expect(purposeChanges).toHaveCount(0);
  await expect(purposeUnchanged).toHaveCount(0);

  await picker.evaluate((input, raw)=>{
   const file=new File([raw],"stale-private.synthetic.json");
   Object.defineProperty(file,"arrayBuffer",{value:()=>new Promise(resolve=>{
    window.finishManifestRead=()=>resolve(new TextEncoder().encode(raw).buffer);
   })});
   const transfer=new DataTransfer();
   transfer.items.add(file);
   input.files=transfer.files;
   input.dispatchEvent(new Event("change",{bubbles:true}));
  },categoryRaw);
  await expect(status).toHaveText("正在读取本地清单。");
  await expect(handoffDisclosure).toHaveCount(0);
  await paste.fill(JSON.stringify(handoffNext));
  await previewPaste.press("Enter");
  await handoffDisclosure.press("Enter");
  await expect(purposeRows).toHaveText([writeRecovery]);
  await page.evaluate(async()=>{
   window.finishManifestRead();
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  await expect(handoffView).toContainText("候选版本 2.0.0。");
  await expect(purposeRows).toHaveText([writeRecovery]);

  await pin.press("Enter");
  const repinned=box.getByText(/^已固定基线版本 2\.0\.0。/);
  await expect(repinned).toHaveText("已固定基线版本 2.0.0。请预览候选清单。");
  await expect(handoffDisclosure).toHaveCount(0);
  await load(JSON.stringify(handoffBase));
  await expect(picked).toContainText("1.2.3");
  await handoffDisclosure.press("Enter");
  await expect(purposeRows).toHaveText(["贡献（写入）：可立即审阅 → 缺少映射"]);
  await clear.press("Enter");
  await expect(repinned).toHaveCount(0);
  await expect(handoffDisclosure).toHaveCount(0);
  assert.deepEqual(await effects.jsonValue(),[]);
  assert.deepEqual(outbound,[]);

  const expectedDigest=createHash("sha256").update(raw).digest("hex");
  const spaced=raw.padEnd(4096);
  const spacedDigest=createHash("sha256").update(spaced).digest("hex");
  const digestFixture=await page.evaluateHandle(()=>{
   const digest=crypto.subtle.digest.bind(crypto.subtle);
   let calls=0,release,pending;
   crypto.subtle.digest=(...args)=>{
    calls++;
    const gate=new Promise(resolve=>{release=resolve;});
    pending=gate.then(()=>digest(...args));
    return pending;
   };
   return {
    count:()=>calls,
    async finish(){
     release();
     await pending;
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    },
   };
  });
  const integrity=box.getByRole("region",{name:"核对原始文件 SHA-256",exact:true});
  const expected=integrity.getByRole("textbox",{name:"预期 SHA-256（可选，64 位十六进制）",exact:true});
  const check=integrity.getByRole("button",{name:"计算文件 SHA-256",exact:true});
  const result=integrity.getByRole("status");
  const finish=()=>digestFixture.evaluate(fixture=>fixture.finish());
  const inspect=page.getByText("预览记忆提供方清单",{exact:true});

  await load(raw);
  await expect(expected).toHaveValue("");
  assert.equal(await digestFixture.evaluate(fixture=>fixture.count()),0);
  await expected.fill("g".repeat(64));
  await check.press("Enter");
  await expect(result).toHaveText("请输入 64 位十六进制 SHA-256。");
  assert.equal(await digestFixture.evaluate(fixture=>fixture.count()),0);

  await expected.fill("");
  await check.press("Enter");
  await expect(result).toHaveText("正在计算 SHA-256。");
  await finish();
  await expect(result.locator("code")).toHaveText(expectedDigest);
  await expect(result).not.toContainText("匹配");
  await expected.fill(expectedDigest.toUpperCase());
  await expect(result).toBeEmpty();
  await check.press("Enter");
  await finish();
  await expect(result).toContainText("SHA-256 完全匹配。");

  await check.press("Enter");
  await expect(result).toHaveText("正在计算 SHA-256。");
  await load(spaced);
  await expect(expected).toHaveValue("");
  await finish();
  await expect(result).toBeEmpty();
  await expected.fill(expectedDigest);
  await check.press("Enter");
  await finish();
  await expect(result.locator("code")).toHaveText(spacedDigest);
  await expect(result).toContainText("SHA-256 不匹配。");

  await check.press("Enter");
  await expect(result).toHaveText("正在计算 SHA-256。");
  await expected.fill(spacedDigest);
  await finish();
  await expect(result).toBeEmpty();
  await check.press("Enter");
  await expect(result).toHaveText("正在计算 SHA-256。");
  await inspect.press("Enter");
  await expect(integrity).toBeHidden();
  await inspect.press("Enter");
  await expect(expected).toHaveValue("");
  await finish();
  await expect(result).toBeEmpty();

  await paste.fill(raw);
  await previewPaste.press("Enter");
  await expect(picked).toContainText("fixture-memory");
  await expect(integrity).toHaveCount(0);
  await load(JSON.stringify({...value,unknown:"PRIVATE-FIELD"}));
  await expect(status).toContainText("无法预览");
  await expect(integrity).toHaveCount(0);
  await load(raw.padEnd(4097));
  await expect(status).toContainText("超过 4 KiB");
  await expect(integrity).toHaveCount(0);
  assert.equal(await digestFixture.evaluate(fixture=>fixture.count()),6);

  const byteComparison=handoffView.getByRole("status");
  await load(raw);
  await expected.fill(spacedDigest);
  await check.press("Enter");
  await finish();
  await expect(result).toContainText("SHA-256 不匹配。");
  await pin.press("Enter");

  await load(spaced);
  await handoffDisclosure.press("Enter");
  await expect(handoffView).toContainText("逐项映射状态没有变化。");
  await expect(byteComparison).toHaveText("原始文件字节：当前尚无摘要。");
  await check.press("Enter");
  await expect(byteComparison).toHaveText("原始文件字节：正在计算。");
  await finish();
  await expect(byteComparison).toHaveText("原始文件字节：不同。");
  await expect(handoffView).not.toContainText(/[0-9a-f]{64}|private/i);

  await check.press("Enter");
  await expect(byteComparison).toHaveText("原始文件字节：正在计算。");
  await load(raw,"renamed-private.synthetic.json");
  await handoffDisclosure.press("Enter");
  await finish();
  await expect(result).toBeEmpty();
  await expect(byteComparison).toHaveText("原始文件字节：当前尚无摘要。");
  await check.press("Enter");
  await finish();
  await expect(byteComparison).toHaveText("原始文件字节：一致。");

  await paste.fill(raw);
  await previewPaste.press("Enter");
  await handoffDisclosure.press("Enter");
  await expect(byteComparison).toHaveText("原始文件字节：不可用。");
  await expect(integrity).toHaveCount(0);

  await load(spaced);
  await handoffDisclosure.press("Enter");
  await check.press("Enter");
  await expect(byteComparison).toHaveText("原始文件字节：正在计算。");
  await inspect.evaluate(summary=>{
   const panel=summary.parentElement;
   panel.open=false;
   panel.open=true;
  });
  await finish();
  await expect(result).toBeEmpty();
  await expect(clear).toHaveCount(0);
  await expect(handoffDisclosure).toHaveCount(0);
  assert.equal(await digestFixture.evaluate(fixture=>fixture.count()),11);

  assert.deepEqual(await effects.jsonValue(),[]);
  assert.deepEqual(outbound,[]);

  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
async function checkMemoryManifestGapSummary(browser, url) {
  const fixture = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const origin = new URL(url).origin;
  const unexpected = [], errors = [];
  fixture.on("pageerror", error => errors.push(error.message));
  try {
    await fixture.route("**/*", route => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.origin === origin) {
        if (target.pathname !== "/rpc") return route.continue();
        const { method } = request.postDataJSON();
        if (["snapshot", "preview.preferences", "graphPending", "graphLayout", "preview.settings", "browser.status"].includes(method)) {
          return route.continue();
        }
        unexpected.push(method);
      } else {
        unexpected.push(target.origin);
      }
      return route.abort();
    });
    await fixture.addInitScript(() => {
      window.manifestClipboardWrites = 0;
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
        writeText: async () => { window.manifestClipboardWrites++; },
      } });
    });
    await fixture.goto(url);
    await fixture.locator(".sidebar").getByRole("button", { name: "设置", exact: true }).click();
    const panel = fixture.getByText("预览记忆提供方清单", { exact: true });
    await panel.press("Enter");
    const region = fixture.getByRole("region", { name: "记忆提供方清单离线预览" });
    const disclosure = region.getByRole("button", { name: "查看映射问题摘要", exact: true });
    const box = region.getByRole("textbox", { name: "映射问题摘要文本", exact: true });
    const select = region.getByRole("button", { name: "选中映射问题摘要", exact: true });
    async function paste(raw) {
      await region.getByRole("textbox", { name: "粘贴清单 JSON" }).fill(raw);
      await region.getByRole("button", { name: "预览粘贴内容" }).click();
    }
    const base = {
      schemaVersion: 1, kind: "memory", id: "fixture-private-provider",
      name: "X:/fixture-private-title", version: "9.8.7", protocol: "basic-memory-v1",
    };
    const basic = JSON.stringify({
      ...base, toolMapping: { search: "bm_search", read: "bm_search", delete: "bm_delete" },
    });
    const portable = JSON.stringify({
      ...base, protocol: "agentbridge-memory-v1",
      toolMapping: { read: "fixture-private-tool", write: "note_write", delete: "note_delete" },
    });
    const expected = [
      "search｜同一工具映射到多个操作",
      "read｜同一工具映射到多个操作",
      "write｜缺少映射",
    ].join("\n");
    await expect(disclosure).toHaveCount(0);
    await paste(basic);
    await disclosure.press("Enter");
    await expect(box).toHaveValue(expected);
    await expect(box).toHaveAttribute("readonly", "");
    await select.press("Enter");
    await expect(box).toBeFocused();
    assert.deepEqual(await box.evaluate(el => [el.selectionStart, el.selectionEnd]), [0, expected.length]);
    await region.getByText("对照接入准备与最少工具", { exact: true }).press("Enter");
    await region.getByRole("checkbox", { name: "仅显示映射问题" }).check();
    await region.getByText("查看示例清单", { exact: true }).press("Enter");
    await region.getByRole("combobox", { name: "示例协议" }).selectOption("agentbridge-memory-v1");
    await region.getByRole("button", { name: "将当前清单设为基线" }).click();
    await expect(box).toHaveValue(expected);
    await panel.press("Enter");
    await panel.press("Enter");
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await expect(box).toHaveCount(0);
    await disclosure.press("Enter");
    const picker = fixture.getByLabel("本地记忆清单文件", { exact: true });
    await picker.evaluate((input, raw) => {
      const file = new File([raw], "fixture-private-file.json");
      Object.defineProperty(file, "arrayBuffer", { value: () => new Promise(resolve => {
        window.finishManifestRead = () => resolve(new TextEncoder().encode(raw).buffer);
      }) });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, basic);
    await expect(region.locator(':scope > [role="status"]')).toHaveText("正在读取本地清单。");
    await expect(disclosure).toHaveCount(0);
    await expect(box).toHaveCount(0);
    await paste(portable);
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await disclosure.press("Enter");
    const portableExpected = "search｜缺少映射\nread｜映射与声明协议不符";
    await expect(box).toHaveValue(portableExpected);
    await fixture.evaluate(async () => {
      window.finishManifestRead();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expect(box).toHaveValue(portableExpected);
    const healthy = JSON.stringify({ ...base, toolMapping: {
      search: "bm_search", read: "bm_read", write: "bm_write", delete: "bm_delete",
    } });
    for (const raw of [healthy, "{", " ".repeat(4097)]) {
      await paste(raw);
      await expect(disclosure).toHaveCount(0);
      await expect(box).toHaveCount(0);
      await expect(select).toHaveCount(0);
    }
    assert.equal(await fixture.evaluate(() => window.manifestClipboardWrites), 0);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  } finally {
    await fixture.close();
  }
}

module.exports={checkMemoryManifestPreview:async(browser,url)=>{await checkMemoryManifestPreview(browser,url);await checkMemoryManifestGapSummary(browser,url);}};
