const assert = require("node:assert/strict");
const { expect } = require("../node_modules/@playwright/test");
async function checkAuditComparison(browser, url) {
  const origin = new URL(url).origin;
  const page = await browser.newPage({ viewport: { width:390,height:850 }, serviceWorkers:"block" });
  const m = (machineId,name) => ({ machineId,name,kind:"windows",platform:"win32",online:true });
  const a = m("compare-audit-east","对比本机甲"), b = m("compare-audit-west","对比本机乙");
  const row = (machineId, taskId, status, extra) => ({
    machineId, taskId, status, requestId: "request-" + machineId + "-" + taskId,
    updatedAt: "2031-01-10T23:59:59.750Z", createdAt: "2031-01-10T08:00:00.000Z",
    message:"SENSITIVE-FIXTURE-ONLY-PROMPT", result:{ message:"SENSITIVE-FIXTURE-ONLY-RESULT" }, ...extra,
  });
  const first = row(a.machineId,"equal-task","succeeded");
  const second = row(b.machineId,"equal-task","failed",{historical:true});
  const missing = row(undefined,"no-source","succeeded");
  const other = row(a.machineId,"another-task","succeeded",{updatedAt:"2031-01-11T00:00:00.250Z"});
  const repeated = row(a.machineId,"ambiguous-task","succeeded");
  const errors=[], unexpected=[];
  let change=false, snapshotReads=0, rpcCalls=0;
  let currentOther=[other];
  let includeSecond=true;
  try {
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",async route=>{
      const request=route.request(),u=new URL(request.url());
      if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
      if(u.pathname!=="/rpc")return route.continue();
      const {method,params={}}=request.postDataJSON();
      rpcCalls++;
      let result;
      if(method==="preview.preferences")result={directory:"E:/Synthetic-Audit-Comparison",platform:"win32",theme:"dark",distribution:""};
      if(method==="snapshot"){
        snapshotReads++;
        const secondRecord=change?{...second,status:"cancelled",historical:false}:second;
        result={directory:"E:/Synthetic-Audit-Comparison",configured:true,machines:[a,b],nodes:[],agents:{revision:1,connected:currentOther.length>0,items:[]},
          tasks:[first,...(includeSecond?[secondRecord]:[]),missing,...currentOther,repeated,{...repeated}],conversations:[]};
      }
      if(method==="graphPending")result=[];
      if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
      if(result)return route.fulfill({json:{ok:true,result}});
      unexpected.push(method+(params.op?": "+params.op:""));return route.abort();
    });
    await page.addInitScript(()=>{
      window.auditComparisonCopies=[];
      window.auditComparisonSettlements=[];
      Object.defineProperty(navigator,"clipboard",{
        configurable:true,
        value:{
          writeText:text=>{
            window.auditComparisonCopies.push(text);
            return new Promise((resolve,reject)=>{
              window.auditComparisonSettlements.push(succeeded=>{
                if(succeeded) resolve();
                else reject(new Error("Synthetic clipboard failure"));
              });
            });
          },
        },
      });
    });
    // Pause before navigation, before the application schedules polling.
    const now=Date.now();
    await page.clock.install({time:new Date(now-60_000)});
    await page.clock.pauseAt(new Date(now));
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true}).press("Enter");
    const audit=page.locator(".execution-audit");
    const list=audit.getByRole("list",{name:"原任务列表",exact:true});
    const panel=audit.getByRole("region",{name:"执行记录对比",exact:true});
    const control=audit.getByRole("button",{name:"对比审计记录",exact:true});
    await expect(list.getByRole("button")).toHaveCount(6);
    await control.press("Enter");
    await expect(panel.locator(".audit-comparison-title").getByRole("status")).toContainText("0/2");
    const locate=panel.getByRole("button",{name:/^定位记录 [AB]$/});
    await expect(locate).toHaveCount(0);
    const choose=(machineId,id)=>list.getByRole("button",{name:"选入对比："+machineId+" / "+id,exact:true});
    await expect(choose(a.machineId,"ambiguous-task")).toHaveCount(0);
    await expect(list.getByRole("button",{name:/选入对比：.*no-source/})).toHaveCount(0);
    await choose(a.machineId,"equal-task").press("Enter");
    await expect(panel.locator(".audit-comparison-title").getByRole("status")).toContainText("1/2");
    await choose(b.machineId,"equal-task").press("Enter");
    await expect(panel.locator(".audit-comparison-title").getByRole("status")).toContainText("2/2");
    await expect(panel).toContainText(a.machineId);
    await expect(panel).toContainText(b.machineId);
    await expect(panel).toContainText("历史快照");
    await expect(panel).toContainText("2031-01-10");
    await expect(panel).not.toContainText("SENSITIVE-FIXTURE-ONLY");
    const delta=panel.getByText(/^记录更新时间差（UTC）：/);
    await expect(delta).toHaveText("记录更新时间差（UTC）：未知");
    const filters=panel.getByRole("group",{name:"筛选对比字段"});
    const table=panel.getByRole("table",{name:"所选记录字段"});
    await filters.getByRole("button",{name:"不同",exact:true}).press("Enter");
    await expect(table.getByRole("rowheader")).toHaveText(["机器 ID","来源","状态"]);
    await filters.getByRole("button",{name:"相同",exact:true}).press("Enter");
    await expect(table.getByRole("rowheader")).toHaveText(["原任务 ID","更新（UTC）"]);
    await filters.getByRole("button",{name:"未知",exact:true}).press("Enter");
    await expect(table).toHaveCount(0);
    await expect(panel).toContainText("没有符合此筛选的字段");
    await filters.getByRole("button",{name:"全部",exact:true}).press("Enter");
    await expect(choose(a.machineId,"another-task")).toBeDisabled();
    const copy=panel.getByRole("button",{name:"复制对比收据",exact:true});
    const focusBlocked=async (slot,reason)=>{
      const target=panel.getByRole("group",{name:"记录 "+slot,exact:true});
      await expect(copy).toBeDisabled();
      await expect(copy).toHaveAccessibleDescription(reason);
      await expect(locate).toHaveAccessibleName("定位记录 "+slot);
      const before=rpcCalls;
      assert.equal(snapshotReads,1);
      await locate.press("Enter");
      await page.clock.runFor(32);
      await expect(target).toBeFocused();
      await expect(target).toHaveAccessibleDescription(reason);
      await expect(target.getByRole("button",{name:"移除记录 "+slot,exact:true})).toHaveCount(1);
      assert.equal(snapshotReads,1);
      assert.equal(rpcCalls,before);
    };
    await focusBlocked("B","记录 B 为历史快照，无法生成当前收据");
    await choose(b.machineId,"equal-task").press("Enter");
    await choose(a.machineId,"another-task").press("Enter");
    const summaryLine=async (field,result)=>{
      const cells=table.getByRole("row")
        .filter({has:page.getByRole("rowheader",{name:field,exact:true})})
        .getByRole("cell");
      await expect(cells.nth(2)).toHaveText(result);
      const [valueA,valueB]=await cells.allTextContents();
      return `${field}：${result}（A ${valueA}，B ${valueB}）`;
    };
    const expectedReceipt=async (statusResult,timestampResult,deltaMs)=>[
      "执行记录对比收据",
      "新鲜度：已核对两条当前记录",
      await summaryLine("状态",statusResult),
      await summaryLine("更新（UTC）",timestampResult),
      ...(deltaMs === undefined ? [] : [`记录更新时间差（UTC，B − A，毫秒）：${deltaMs}`]),
    ].join("\n");
    const receiptText=await expectedReceipt("相同","不同","+500");
    const copied=panel.getByText("已复制对比收据。",{exact:true});
    const failed=panel.getByText("复制失败，请从下方字段手动复制。",{exact:true});
    const fallback=panel.getByRole("textbox",{name:"对比收据",exact:true});
    const search=audit.getByRole("searchbox",{name:"搜索任务",exact:true});
    const remove=slot=>panel.getByRole("button",{name:"移除记录 "+slot,exact:true});
    const held=(slot,text)=>panel.getByText("记录 "+slot+"："+text,{exact:true});
    const refresh=async ()=>{
      const count=snapshotReads;
      await page.getByRole("button",{name:"刷新数据",exact:true}).press("Enter");
      await expect.poll(()=>snapshotReads).toBeGreaterThan(count);
    };
    const settleCopy=(index,succeeded)=>page.evaluate(async ({index,succeeded})=>{
      window.auditComparisonSettlements[index](succeeded);
      // Let the clipboard continuation and React update run before checking absence.
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    },{index,succeeded});
    const filteredCoverage="已加载，当前筛选未显示";
    const sameMachineCoverage="该机器已有任务，已加载记录中未见此项";
    const uncoveredMachineCoverage="已加载记录未覆盖该机器";
    const coverage=(slot,text=/已加载/)=>remove(slot).locator("xpath=..").getByText(text,{exact:true});

    await expect(delta).toHaveText("记录更新时间差（UTC）：B 晚于 A 500 毫秒");
    assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    await expect(copy).toBeEnabled();
    await expect(locate).toHaveCount(0);
    await search.fill(other.requestId);
    await expect(search).toBeFocused();
    await focusBlocked("A","记录 A 不在当前筛选结果中");
    await expect(search).toHaveValue(other.requestId);
    await search.clear();
    await expect(copy).toBeEnabled();
    await page.clock.resume();
    await copy.press("Enter");
    await copy.press("Enter");
    assert.deepEqual(await page.evaluate(()=>window.auditComparisonCopies),[receiptText,receiptText]);

    await settleCopy(1,false);
    await expect(failed).toBeVisible();
    await expect(fallback).toHaveValue(receiptText);
    await expect(fallback).toBeFocused();
    assert.deepEqual(await fallback.evaluate(e=>[e.selectionStart,e.selectionEnd]),[0,receiptText.length]);
    await settleCopy(0,true);
    await expect(copied).toHaveCount(0);
    await expect(fallback).toBeFocused();

    await copy.press("Enter");
    await expect(fallback).toHaveCount(0);
    await search.focus();
    await settleCopy(2,false);
    await expect(fallback).toHaveValue(receiptText);
    await expect(search).toBeFocused();

    await copy.press("Enter");
    await search.fill("compare-audit-east-another-task");
    await expect(panel.locator(".audit-comparison-title").getByRole("status")).toContainText("2/2");
    await expect(held("A","暂无法核对")).toBeVisible();
    await expect(remove("B")).toBeVisible();
    await expect(table).toHaveCount(0);
    await expect(copy).toBeDisabled();
    await expect(copy).toHaveAccessibleDescription("记录 A 不在当前筛选结果中");
    await search.clear();
    await expect(held("A","暂无法核对")).toHaveCount(0);
    await expect(copy).toBeEnabled();
    await expect(delta).toHaveText("记录更新时间差（UTC）：B 晚于 A 500 毫秒");
    await settleCopy(3,true);
    await expect(copied).toHaveCount(0);
    await expect(failed).toHaveCount(0);
    await expect(fallback).toHaveCount(0);

    await copy.press("Enter");
    await settleCopy(4,true);
    await expect(copied).toBeVisible();
    await choose(a.machineId,"another-task").press("Enter");
    await choose(b.machineId,"equal-task").press("Enter");
    await expect(copy).toBeDisabled();
    assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1));

    await search.fill(first.requestId);
    await expect(choose(b.machineId,"equal-task")).toHaveCount(0);
    await expect(coverage("B")).toHaveCount(0);
    await search.clear();

    change=true;
    await refresh();
    await expect(held("B","记录已变化")).toBeVisible();
    await expect(copy).toBeDisabled();
    await expect(copy).toHaveAccessibleDescription("记录 B 已变化，请移除后重新选择");
    await remove("B").press("Enter");
    await expect(choose(b.machineId,"equal-task")).toBeEnabled();
    await choose(b.machineId,"equal-task").press("Enter");
    await expect(panel.locator(".audit-comparison-title").getByRole("status")).toContainText("2/2");
    await expect(delta).toHaveText("记录更新时间差（UTC）：相同（0 毫秒）。跨机器时钟可能有偏差。");
    await expect(copy).toBeEnabled();
    await search.fill(other.requestId);
    await expect(coverage("A",filteredCoverage)).toBeVisible();
    includeSecond=false;
    await refresh();
    await expect(coverage("A",filteredCoverage)).toBeVisible();
    await expect(coverage("B",uncoveredMachineCoverage)).toBeVisible();
    await expect(copy).toBeDisabled();
    includeSecond=true;
    await refresh();
    await search.clear();
    await expect(copy).toBeEnabled();
    await expect(panel.getByText(/已加载/)).toHaveCount(0);
    await choose(b.machineId,"equal-task").press("Enter");

    await expect(panel.locator(".audit-comparison-title").getByRole("status")).toContainText("1/2");
    await search.fill(other.requestId);
    await expect(coverage("A",filteredCoverage)).toBeVisible();
    await expect(copy).toBeDisabled();
    await search.clear();
    await expect(coverage("A")).toHaveCount(0);

    await choose(a.machineId,"another-task").press("Enter");
    await expect(copy).toBeEnabled();
    await copy.press("Enter");
    await page.locator(".machine-tabs").getByRole("button",{name:a.name,exact:true}).press("Enter");
    await expect(panel).toHaveCount(0);
    await control.press("Enter");
    await expect(panel.locator(".audit-comparison-title").getByRole("status")).toContainText("0/2");
    await expect(copy).toBeDisabled();
    await settleCopy(5,false);
    await expect(copied).toHaveCount(0);
    await expect(failed).toHaveCount(0);
    await expect(fallback).toHaveCount(0);
    await expect(control).toBeFocused();

    await choose(a.machineId,"equal-task").press("Enter");
    await choose(a.machineId,"another-task").press("Enter");
    await expect(copy).toBeEnabled();
    const refreshWithOther=async (...next)=>{
      currentOther=next;
      await refresh();
    };

    await refreshWithOther({...other,status:"failed",updatedAt:first.updatedAt});
    await expect(held("B","记录已变化")).toBeVisible();
    await expect(copy).toBeDisabled();
    await remove("B").press("Enter");
    await choose(a.machineId,"another-task").press("Enter");
    await expect(copy).toBeEnabled();
    await expect(delta).toHaveText("记录更新时间差（UTC）：相同（0 毫秒）");
    const changedReceiptText=await expectedReceipt("不同","相同","0");
    await copy.press("Enter");
    assert.equal(await page.evaluate(()=>window.auditComparisonCopies[6]),changedReceiptText);
    await settleCopy(6,true);
    await expect(copied).toBeVisible();

    await refreshWithOther(other);
    await expect(held("B","记录已变化")).toBeVisible();
    await panel.getByRole("button",{name:"清空对比",exact:true}).press("Enter");
    await choose(a.machineId,"another-task").press("Enter");
    await choose(a.machineId,"equal-task").press("Enter");
    await expect(delta).toHaveText("记录更新时间差（UTC）：B 早于 A 500 毫秒");
    const earlierReceiptText=await expectedReceipt("相同","不同","-500");
    await expect(copy).toBeEnabled();
    await copy.press("Enter");
    assert.equal(await page.evaluate(()=>window.auditComparisonCopies[7]),earlierReceiptText);

    await refreshWithOther({...other,updatedAt:other.updatedAt.replace("Z","+00:00")});
    await expect(held("A","记录已变化")).toBeVisible();
    await expect(table).toHaveCount(0);
    await expect(copy).toBeDisabled();
    await settleCopy(7,false);
    await expect(fallback).toHaveCount(0);

    const invalidOther={...other,requestId:"request-invalid-audit-fixture",updatedAt:"2031-02-30T00:00:00.000Z"};
    await search.fill(invalidOther.requestId);
    await refreshWithOther(invalidOther);
    await expect(choose(a.machineId,"another-task")).toBeDisabled();
    await search.clear();
    await remove("A").press("Enter");
    await choose(a.machineId,"another-task").press("Enter");
    await expect(delta).toHaveText("记录更新时间差（UTC）：未知");
    const unknownReceiptText=await expectedReceipt("相同","未知");
    await expect(copy).toBeEnabled();
    await copy.press("Enter");
    assert.equal(await page.evaluate(()=>window.auditComparisonCopies[8]),unknownReceiptText);
    await settleCopy(8,true);
    await expect(copied).toBeVisible();

    await refreshWithOther();
    await expect(held("A","暂无法核对")).toBeVisible();
    await expect(remove("B")).toBeVisible();
    await expect(coverage("A",sameMachineCoverage)).toBeVisible();
    await expect(copy).toBeDisabled();
    await expect(choose(a.machineId,"another-task")).toHaveCount(0);
    await expect(copied).toHaveCount(0);
    await expect(delta).toHaveCount(0);
    await refreshWithOther(invalidOther);
    await expect(copy).toBeEnabled();
    await expect(delta).toHaveText("记录更新时间差（UTC）：未知");

    await search.fill(invalidOther.requestId);
    await expect(choose(a.machineId,"another-task")).toBeVisible();
    await refreshWithOther(invalidOther,{...invalidOther,requestId:"collision-request"});
    await expect(choose(a.machineId,"another-task")).toHaveCount(0);
    const conflict=coverage("A","已加载的多条记录指向同一任务，已暂停核对");
    await expect(conflict).toBeVisible();
    await search.fill(first.requestId);
    await expect(conflict).toBeVisible();
    await expect(coverage("A",filteredCoverage)).toHaveCount(0);
    await search.clear();
    await expect(conflict).toBeVisible();
    await expect(held("A","暂无法核对")).toBeVisible();
    await expect(copy).toBeDisabled();
    await expect(copy).toHaveAccessibleDescription("记录 A 存在重复匹配，无法唯一核对");
    await refreshWithOther(invalidOther);
    await expect(copy).toBeEnabled();
    await expect(conflict).toHaveCount(0);

    await refreshWithOther({...invalidOther,requestId:"changed-request"});
    await expect(held("A","记录已变化")).toBeVisible();
    await expect(copy).toBeDisabled();
    await expect(table).toHaveCount(0);
    await expect(choose(a.machineId,"another-task")).toBeDisabled();
    await search.fill("changed-request");
    await expect(coverage("B",filteredCoverage)).toBeVisible();
    await expect(coverage("A")).toHaveCount(0);
    await page.locator(".machine-tabs").getByRole("button",{name:b.name,exact:true}).press("Enter");
    await expect(panel).toHaveCount(0);
    await search.clear();
    await control.press("Enter");
    await expect(panel.locator(".audit-comparison-title").getByRole("status")).toContainText("0/2");
    await expect(panel.getByText(/已加载/)).toHaveCount(0);
    assert.equal(await page.evaluate(()=>window.auditComparisonCopies.length),9);
    assert.doesNotMatch((await page.evaluate(()=>window.auditComparisonCopies)).join("\n"),
      /SENSITIVE-FIXTURE-ONLY|compare-audit-(?:east|west)|equal-task|another-task|request-/);
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  } finally {
    await page.unrouteAll({behavior:"wait"});
    await page.close();
  }
}
module.exports={checkAuditComparison};
