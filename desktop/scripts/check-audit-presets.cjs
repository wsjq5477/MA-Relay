const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkAuditPresets(browser,url){
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"}),origin=new URL(url).origin;
 const a={machineId:"preset-source",name:"预设机器 A",kind:"windows",platform:"win32",online:true};
 const b={...a,machineId:"unrelated-source",name:"另一台机器"};
 const errors=[],unexpected=[];let alternate=false,removed=false,reads=0;
 const dir=()=>alternate?"E:/SyntheticPreset/B":"E:/SyntheticPreset/A";
 const key=directory=>"ma-relay:audit-presets:v1:"+JSON.stringify(directory);
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method}=req.postDataJSON();let result;
   if(method==="preview.preferences")result={directory:dir(),platform:"win32",theme:"dark",distribution:""};
   if(method==="snapshot"){reads++;result={directory:dir(),configured:true,machines:removed?[b]:[a,b],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};}
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  const audit=page.locator(".execution-audit");
  const search=audit.getByRole("searchbox",{name:"搜索任务"});
  const group=audit.getByRole("group",{name:"按任务状态筛选"});
  const scopes=audit.locator(".workspace-scope"),machine=scopes.getByRole("button",{name:a.name,exact:true});
  const all=scopes.getByRole("button",{name:"全部机器",exact:true});
  const panel=audit.locator(".audit-presets"),form=panel.getByRole("textbox",{name:"预设名称"});
  const save=panel.getByRole("button",{name:"保存当前筛选",exact:true});
  const apply=panel.getByRole("button",{name:"应用预设 上板检查",exact:true});
  const attention=group.getByRole("button",{name:/待处理/}),finished=group.getByRole("button",{name:/已完成/});
  await page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true}).click();
  await panel.locator(":scope > summary").press("Enter");await expect(form).toBeVisible();
  await machine.click();await attention.click();await search.fill("fixture-private-audit-query");
  await form.fill("上板检查");await save.press("Enter");
  await expect(panel.getByRole("status")).toContainText("已保存");
  const raw=await page.evaluate(k=>localStorage.getItem(k),key(dir()));
  assert.deepEqual(JSON.parse(raw),[{name:"上板检查",taskStatus:"attention",machineFilter:a.machineId}]);
  assert.doesNotMatch(raw,/fixture-private/);
  await all.click();await finished.click();
  await form.fill("上板检查");await save.press("Enter");
  await expect(panel.getByRole("status")).toContainText("未覆盖");
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key(dir())),raw);
  const renameFor=name=>panel.locator('summary[aria-label="重命名预设 '+name+'"]');
  await renameFor("上板检查").press("Enter");
  const title=panel.getByRole("textbox",{name:"新名称",exact:true});
  await expect(title).toHaveValue("上板检查");
  await title.fill(" 临时改名 ");
  await title.press("Enter");
  await expect(panel.getByRole("status")).toContainText("已重命名");
  await expect(panel.locator(":scope > summary")).toBeFocused();
  assert.deepEqual(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),key(dir()))),[{name:"临时改名",taskStatus:"attention",machineFilter:a.machineId}]);
  await expect(finished).toHaveAttribute("aria-pressed","true");
  await renameFor("临时改名").press("Enter");
  await title.fill("上板检查");
  await title.press("Enter");
  await expect(panel.getByRole("status")).toContainText("已重命名");
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key(dir())),raw);
  const range=audit.getByRole("combobox",{name:"时间范围",exact:true});
  await range.selectOption("7d");
  await search.fill("still in current search");
  const coverage=panel.getByText("缺少可核验的 UTC 覆盖区间时，无法确认某段时间的审计记录是否齐全。空结果也可能来自当前筛选。",{exact:true});
  await expect(coverage).toBeVisible();
  await expect(panel.locator("button:visible, a[href]:visible")).toHaveText(["保存当前筛选","应用","移除"]);
  const replacement=JSON.stringify([{name:"上板检查",taskStatus:"attention",machineFilter:b.machineId}]);
  await page.evaluate(({k,replacement})=>localStorage.setItem(k,replacement),{k:key(dir()),replacement});
  await expect(coverage).toBeVisible();
  await expect(all).toHaveAttribute("aria-pressed","true");
  await expect(finished).toHaveAttribute("aria-pressed","true");
  await expect(search).toHaveValue("still in current search");
  await apply.press("Enter");
  await expect(scopes.getByRole("button",{name:b.name,exact:true})).toHaveAttribute("aria-pressed","true");
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key(dir())),replacement);
  await page.evaluate(({k,raw})=>localStorage.setItem(k,raw),{k:key(dir()),raw});
  await apply.press("Enter");await expect(attention).toHaveAttribute("aria-pressed","true");await expect(machine).toHaveAttribute("aria-pressed","true");
  await expect(panel.getByRole("status")).toHaveText(
   "已应用预设「上板检查」。时间范围保留当前选择。相对范围以本机当前时钟为基准。缺少可核验的 UTC 覆盖区间，无法确认记录是否齐全。"
  );
  await expect(range).toHaveValue("7d");
  await expect(search).toHaveValue("still in current search");
  await expect(apply).toBeFocused();
  if(process.env.AUDIT_PRESET_SCREENSHOT)await panel.screenshot({path:process.env.AUDIT_PRESET_SCREENSHOT});
  const refresh=page.getByRole("button",{name:"刷新数据",exact:true});
  async function refreshSnapshot(){const before=reads;await refresh.click();await expect.poll(()=>reads).toBeGreaterThan(before);}
  alternate=true;await refreshSnapshot();
  await expect(all).toHaveAttribute("aria-pressed","true");await expect(search).toHaveValue("");
  await panel.locator(":scope > summary").press("Enter");await expect(apply).toHaveCount(0);
  alternate=false;await refreshSnapshot();await expect(all).toHaveAttribute("aria-pressed","true");
  await panel.locator(":scope > summary").press("Enter");await expect(apply).toBeVisible();
  removed=true;await refreshSnapshot();await expect(machine).toHaveCount(0);
  await apply.press("Enter");await expect(panel.getByRole("status")).toContainText("不在当前目录");
  await expect(all).toHaveAttribute("aria-pressed","true");
  await panel.getByRole("button",{name:"移除预设 上板检查",exact:true}).press("Enter");await expect(apply).toHaveCount(0);
  assert.deepEqual(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),key(dir()))),[]);
  await page.evaluate(k=>localStorage.setItem(k,"broken synthetic"),key(dir()));await page.reload();
  await page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true}).click();
  await panel.locator(":scope > summary").press("Enter");await expect(panel.getByRole("status")).toContainText("未覆盖");
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key(dir())),"broken synthetic");
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkAuditPresets};
