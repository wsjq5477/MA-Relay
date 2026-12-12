const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTeamAcceptanceReceipt(browser,url) {
  const origin=new URL(url).origin;
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
  const member={agentId:"approval-fixture-member",kind:"mcp",entryKey:"fixture-member",name:"模拟成员",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
  const run={runId:"approval-fixture",teamId:"approval-team",name:"验收状态测试",goal:"核对",acceptance:"完成标准",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
  const otherRun={...run,runId:"approval-fixture-other",name:"另一项工作",acceptance:"核对另一项工作的交付清单"};
  const item=(workItemId,title,state)=>({workItemId,title,state,description:"合成描述",ownerId:member.agentId,kind:"delivery",dependsOn:[],revision:1,round:1,reports:[]});
  const items=[item("accepted","已通过复验","completed"),item("review","复核测试报告","review"),
    item("blocked","暂未拿到产物","blocked"),item("wait","等待前置的任务","waiting"),
    item("ready","就绪的任务","ready"),item("running","正在执行的任务","running"),item("unknown","状态未识别","undefined-stage")];
  const priorArtifact={artifactId:"receipt-artifact",version:"v1",reference:"fixture/v1.md"};
  const currentArtifact={...priorArtifact,version:"v2",reference:"fixture/v2.md"};
  Object.assign(items[0],{round:2,currentReportId:"report-v2",reports:[
    {reportId:"report-v1",round:1,outcome:"submitted",summary:"上一轮产出",reporterId:member.agentId,artifact:priorArtifact},
    {reportId:"report-v2",round:2,outcome:"submitted",summary:"本轮产出",reporterId:member.agentId,artifact:currentArtifact},
  ]});
  const artifactRow=artifact=>({...artifact,workItemId:items[0].workItemId,access:"reference-not-checked"});
  const filterDocument={documentId:"filter-document",title:"筛选测试文档",revision:1,contentSha256:"0".repeat(64)};
  const otherArtifact=artifactRow({artifactId:"other-fixture-artifact",version:"v1",reference:"fixture/other.md"});
  let artifacts=[artifactRow(currentArtifact)];
  let documents=[];
  let materialReads=0;
  let wrongIndexRun=false;
  const unexpected=[],errors=[];let series="normal";
  try {
    await page.addInitScript(()=>{ window.teamReceiptCopies=[];window.blockTeamClipboard=false;Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText: async text=>{ if(window.blockTeamClipboard)throw Error("fixture denied");
        if(window.holdTeamClipboard)await new Promise((resolve,reject)=>{
          window.releaseTeamClipboard=denied=>denied?reject(Error("fixture denied")):resolve();
        });
        window.teamReceiptCopies.push(text);  }}}); });
    page.on("pageerror",e=>errors.push(e.message));
    let rpcCalls=0;
    await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
      if(u.pathname!=="/rpc")return route.continue();
      rpcCalls++;
      const {method,params={}}=req.postDataJSON();let result;
      const requestedRun=[run,otherRun].find(candidate=>candidate.runId===params.runId);
      if(method==="snapshot")result={directory:"",configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
      if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
      if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[run,otherRun]};
      if(method==="team.refresh"&&requestedRun){
        if(series==="stale")return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"fixture unavailable"}}});
        result={run:requestedRun,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],
          workItems:requestedRun===otherRun?[]:series==="dupe"?[items[0],items[0]]:series==="valid"?items.slice(0,-1):items,handoffGrants:[],handoffs:[],acceptance: requestedRun===run&&series==="valid"?{acceptedAt:"2031-01-10T00:00:00Z",acceptedBy:"fixture private member",summary:"fixture private summary only"}:null};
      }
      if(method==="team.materials"&&requestedRun){
        materialReads++;
        const indexRun=wrongIndexRun?run:requestedRun;
        result={schema:1,readOnly:true,snapshotId:"receipt-fixture-index",markdown:"",run:{runId:indexRun.runId,name:indexRun.name,state:indexRun.state},
          documents:{items:documents,total:documents.length,hasMore:false,next:null},artifacts:indexRun===run?artifacts:[otherArtifact]};
      }
      if(result!==undefined)return route.fulfill({json:{ok:true,result}});
      unexpected.push(method);return route.abort();
    });
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
    const team=page.locator(".team-workspace");
    await team.getByRole("combobox",{name:"当前工作",exact:true}).selectOption(run.runId);
    const board=team.getByRole("region",{name:"任务板",exact:true});
    const status=board.getByRole("region",{name:"总工作验收进度",exact:true});
    const copy=status.getByRole("button",{name:"复制验收摘要",exact:true});
    const refresh=team.getByRole("button",{name:"刷新工作",exact:true});
    const openLedger=status.getByText("查看验收条目清单",{exact:true});
    await expect(status).toContainText("暂不能复制验收摘要");
    await expect(copy).toHaveCount(0);
    await expect(openLedger).toHaveCount(0);
    await expect(status.locator(".team-acceptance-receipt")).toHaveCount(0);
    series="valid";
    await refresh.press("Enter");
    await expect(copy).toBeVisible();
    await board.getByRole("searchbox",{name:"搜索小队任务",exact:true}).fill("暂未拿到产物");
    await copy.press("Enter");
    const expected=[
      "小队工作验收摘要","总任务：6",
      "已验收：1（交付任务 1，独立复验任务 0，类型未确认 0）",
      "待验收：1（交付任务 1，独立复验任务 0，类型未确认 0）",
      "受阻：1（交付任务 1，独立复验任务 0，类型未确认 0）",
      "等待、就绪或进行中：3","总工作验收记录：已记录",
    ].join("\n");
    await expect(status).toContainText("fixture private summary only");

    const receipt=status.locator(".team-acceptance-receipt");
    const missingVerification="当前快照：未见明确标为独立复验的已验收任务。";
    const verificationNote=receipt.locator(":scope > p").filter({hasText:"当前快照："});
    await expect(verificationNote).toHaveText(missingVerification);
    const receiptFeedback=receipt.locator(":scope > [role=status]");
    const receiptText=receipt.locator('textarea[aria-label="小队验收摘要文本"]');
    const preview=receipt.getByText("预览验收摘要",{exact:true});
    await expect(receiptFeedback).toHaveText("已复制小队验收摘要。");
    assert.deepEqual(await page.evaluate(()=>window.teamReceiptCopies),[expected]);
    await preview.press("Enter");
    await expect(receiptText).toBeVisible();
    await expect(receiptText).toHaveValue(expected);
    const ledger=openLedger.locator("..");
    const ledgerCopy=ledger.getByRole("button",{name:"复制条目元数据",exact:true});
    const ledgerText=ledger.locator('textarea[aria-label="验收条目元数据文本"]');
    const locatorForm=ledger.locator("form");
    const locate=locatorForm.getByRole("textbox",{name:"任务 ID",exact:true});
    const locateFeedback=locatorForm.getByRole("status");
    const ledgerHeader="任务 ID\t记录类型\t记录状态";
    const expectedLedger=[ledgerHeader,"review\tdelivery\treview","blocked\tdelivery\tblocked","accepted\tdelivery\tcompleted"].join("\n");
    await expect(openLedger).toBeVisible();
    await expect(ledgerCopy).toHaveCount(0);
    await expect(ledgerText).toHaveCount(0);
    await expect(locatorForm).toHaveCount(0);
    await openLedger.press("Enter");
    await expect(ledgerText).toBeVisible();
    await expect(ledgerText).toHaveValue(expectedLedger);
    for(const [id,state] of [["review","review"],["blocked","blocked"],["accepted","completed"]]){
      await locate.fill(id);
      await expect(locate).toBeFocused();
      await expect(locateFeedback).toBeEmpty();
      await locate.press("Enter");
      await expect(ledgerText).toBeFocused();
      assert.equal(await ledgerText.evaluate(box=>box.value.slice(box.selectionStart,box.selectionEnd)),`${id}\tdelivery\t${state}`);
      await expect(locateFeedback).toHaveText("已定位当前清单中的任务。");
    }
    await locate.fill("fixture/private.md");
    await locate.press("Enter");
    await expect(locateFeedback).toHaveText("任务 ID 须为 1–128 个英文字母、数字、下划线或连字符。");
    for(const id of ["accept","Accepted","running"]){
      await locate.fill(id);
      await locate.press("Enter");
      await expect(locate).toBeFocused();
      await expect(locateFeedback).toHaveText("当前验收条目清单中没有此任务 ID。");
    }
    await openLedger.press("Enter");
    await expect(locatorForm).toHaveCount(0);
    await openLedger.press("Enter");
    await expect(locate).toHaveValue("");
    await expect(locateFeedback).toBeEmpty();
    await expect(ledgerText).toHaveValue(expectedLedger);
    await ledgerCopy.press("Enter");
    await expect(ledger.locator(":scope > [role=status]")).toHaveText("已复制验收条目元数据。");
    assert.deepEqual(await page.evaluate(()=>window.teamReceiptCopies),[expected,expectedLedger]);
    await page.evaluate(()=>{window.blockTeamClipboard=true;});
    await ledgerCopy.press("Enter");
    await expect(ledgerText).toBeFocused();
    assert.deepEqual(await ledgerText.evaluate(box=>[box.selectionStart,box.selectionEnd]),[0,expectedLedger.length]);
    assert.deepEqual(await page.evaluate(()=>window.teamReceiptCopies),[expected,expectedLedger]);
    await page.evaluate(()=>{window.blockTeamClipboard=false;});
    await page.evaluate(()=>{window.holdTeamClipboard=true;});
    await copy.press("Enter");
    await expect.poll(()=>page.evaluate(()=>typeof window.releaseTeamClipboard)).toBe("function");
    items[1].state="completed";
    await refresh.press("Enter");
    await expect(receiptText).toHaveValue(expected
      .replace("已验收：1（交付任务 1","已验收：2（交付任务 2")
      .replace("待验收：1（交付任务 1","待验收：0（交付任务 0"));
    await page.evaluate(async ()=>{
      window.releaseTeamClipboard(true);
      window.holdTeamClipboard=false;
      delete window.releaseTeamClipboard;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    await expect(receiptFeedback).toHaveCount(0);
    await expect(preview.locator("..")).toHaveJSProperty("open",false);
    await expect(ledgerText).toHaveCount(0);
    items[1].state="review";
    await refresh.press("Enter");
    await expect(receiptText).toHaveValue(expected);
    await openLedger.press("Enter");
    await expect(ledgerText).toHaveValue(expectedLedger);
    const verificationOnly=ledger.getByRole("checkbox",{name:"仅看独立复验任务",exact:true});
    await verificationOnly.check();
    await expect(ledger.getByRole("status")).toHaveText("当前筛选下没有验收条目。");
    await expect(ledgerCopy).toHaveCount(0);
    await expect(receiptText).toHaveValue(expected);
    items[1].workItemId="review-current";
    const currentLedger=expectedLedger.replace("review\tdelivery\treview","review-current\tdelivery\treview");
    await refresh.press("Enter");
    await expect(ledgerText).toHaveCount(0);
    await expect(ledger).toHaveJSProperty("open",false);
    await openLedger.press("Enter");
    await expect(verificationOnly).not.toBeChecked();
    await expect(ledgerText).toHaveValue(currentLedger);
    await openLedger.press("Enter");
    await expect(ledgerText).toHaveCount(0);

    const materials=team.getByRole("region",{name:"公共材料阅读",exact:true});
    const indexDetails=materials.getByText("当前产物引用（未检查可达性）",{exact:true});
    const currentReference=materials.getByText("当前报告中的产物引用 · 已通过复验",{exact:true});
    const refreshMaterials=materials.getByRole("button",{name:"刷新材料索引",exact:true});
    const openMaterials=materials.getByRole("button",{name:"打开材料索引",exact:true});
    const checklist=materials.getByRole("region",{name:"本次工作复核清单",exact:true});
    const criterion=checklist.getByRole("checkbox",{name:"已对照本次完成标准",exact:true});
    const reviewCopy=checklist.getByRole("button",{name:"复制复核摘要",exact:true});
    await openMaterials.press("Enter");
    await indexDetails.press("Enter");
    await expect(currentReference).toBeVisible();
    await expect(checklist).toContainText("当前报告与所读索引一致的产物引用：1 条");
    await expect(checklist).toContainText(currentArtifact.reference);
    await expect(checklist).toContainText("产物文件可达性未知（未检查）。");
    await expect(checklist.getByText(run.acceptance,{exact:true})).toBeVisible();
    await criterion.check();
    await expect(criterion).toBeChecked();
    const expectedReview="当前报告与所读索引一致的产物引用：1 条\n复核清单勾选：1/4";
    await reviewCopy.press("Enter");
    await expect(checklist.getByRole("status")).toHaveText("已复制复核摘要。");
    assert.deepEqual(await page.evaluate(()=>window.teamReceiptCopies),[expected,expectedLedger,expectedReview]);

    const ledgerStatus=ledger.getByRole("combobox",{name:"记录状态",exact:true});
    const ledgerFeedback=ledger.locator(":scope > [role=status]");
    await openLedger.press("Enter");
    await ledgerStatus.selectOption("review");
    await locate.fill("review-current");
    await locate.press("Enter");
    await expect(locateFeedback).toHaveText("已定位当前清单中的任务。");
    await page.evaluate(()=>{window.blockTeamClipboard=true;});
    await ledgerCopy.press("Enter");
    await expect(ledgerFeedback).toHaveText("剪贴板不可用，可从清单字段手动复制。");
    await page.evaluate(()=>{window.blockTeamClipboard=false;});
    run.revision++;
    await refresh.press("Enter");
    await expect(reviewCopy).toBeVisible();
    await expect(criterion).not.toBeChecked();
    await expect(checklist.getByRole("status")).toHaveCount(0);
    await expect(locatorForm).toHaveCount(0);
    await openLedger.press("Enter");
    await expect(ledgerStatus).toHaveValue("all");
    await expect(locate).toHaveValue("");
    await expect(locateFeedback).toBeEmpty();
    await expect(ledgerFeedback).toHaveCount(0);
    assert.equal(await ledgerText.evaluate(box=>box.selectionEnd-box.selectionStart),0);
    await openLedger.press("Enter");
    await page.evaluate(()=>{window.holdTeamClipboard=true;});
    await reviewCopy.press("Enter");
    await expect.poll(()=>page.evaluate(()=>typeof window.releaseTeamClipboard)).toBe("function");

    series="stale";
    await refresh.press("Enter");
    await expect(checklist.getByRole("status")).toHaveText("当前工作记录未确认，请刷新工作后继续复核。");
    await expect(checklist.getByRole("checkbox")).toHaveCount(0);
    await expect(reviewCopy).toHaveCount(0);
    await expect(checklist).not.toContainText(currentArtifact.reference);
    series="valid";
    await refresh.press("Enter");
    await expect(checklist).toContainText(currentArtifact.reference);
    await expect(criterion).not.toBeChecked();
    await page.evaluate(()=>{window.releaseTeamClipboard();window.holdTeamClipboard=false;delete window.releaseTeamClipboard;});
    const expectedResetReview="当前报告与所读索引一致的产物引用：1 条\n复核清单勾选：0/4";
    await expect.poll(()=>page.evaluate(()=>window.teamReceiptCopies)).toEqual([expected,expectedLedger,expectedReview,expectedResetReview]);
    await expect(checklist.getByRole("status")).toHaveCount(0);

    artifacts=[artifactRow(priorArtifact)];
    await refreshMaterials.press("Enter");
    await expect(materials.getByText("查看来源 · 已通过复验",{exact:true})).toHaveCount(1);
    await expect(currentReference).toHaveCount(0);
    await expect(reviewCopy).toHaveCount(0);
    await expect(checklist).toContainText("未声明产物引用的交付任务有 复核测试报告、暂未拿到产物、等待前置的任务、就绪的任务、正在执行的任务。");
    await expect(checklist).toContainText("产物引用待确认的交付任务有 已通过复验。");
    await expect(checklist.getByText("查看当前报告摘要 · 已通过复验",{exact:true})).toHaveCount(0);
    await expect(checklist).not.toContainText(priorArtifact.reference);

    artifacts=[artifactRow({...currentArtifact,reference:"fixture/mismatch.md"})];
    await refreshMaterials.press("Enter");
    await expect(materials.getByText("查看关联任务 · 已通过复验",{exact:true})).toHaveCount(1);
    await expect(currentReference).toHaveCount(0);
    await expect(checklist).toContainText("当前报告与所读索引一致的产物引用：0 条");
    await expect(checklist).not.toContainText("fixture/mismatch.md");

    artifacts=[artifactRow(currentArtifact),artifactRow({...currentArtifact,reference:"fixture/conflict.md"})];
    await refreshMaterials.press("Enter");
    await expect(materials).toContainText("索引中的产物引用：2 条（未检查文件可达性）");
    await expect(checklist).toContainText("当前报告与所读索引一致的产物引用：0 条");
    await expect(checklist).not.toContainText(currentArtifact.reference);

    artifacts=[];
    await refreshMaterials.press("Enter");
    await expect(materials).toContainText("索引中的产物引用：0 条（未检查文件可达性）");
    await expect(indexDetails).toHaveCount(0);
    await expect(currentReference).toHaveCount(0);
    await expect(reviewCopy).toHaveCount(0);
    await page.evaluate(()=>{window.blockTeamClipboard=true});
    await copy.press("Enter");
    const box=status.getByRole("textbox",{name:"小队验收摘要文本",exact:true});
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(expected);
    assert.ok(await status.evaluate(x=>x.scrollWidth<=x.clientWidth+1));
    series="dupe";
    await refresh.press("Enter");
    await expect(copy).toHaveCount(0);
    await expect(receipt).toHaveCount(0);
    await expect(openLedger).toHaveCount(0);
    await expect(status).toContainText("暂不能复制验收摘要");
    series="valid";
    items[1].workItemId="fixture/private.md";
    await refresh.press("Enter");
    await expect(copy).toBeVisible();
    await expect(receiptText).toHaveValue(expected);
    await expect(openLedger).toHaveCount(0);
    await expect(ledgerText).toHaveCount(0);
    items[1].workItemId="review-current";
    await refresh.press("Enter");
    await expect(openLedger).toBeVisible();
    await openLedger.press("Enter");
    await expect(ledgerText).toHaveValue(currentLedger);
    await page.evaluate(()=>{window.blockTeamClipboard=false;window.holdTeamClipboard=true;});
    await copy.press("Enter");
    await expect.poll(()=>page.evaluate(()=>typeof window.releaseTeamClipboard)).toBe("function");
    series="stale";
    await refresh.press("Enter");
    await expect(status).toContainText("无法确认最新验收进度");
    await expect(verificationNote).toHaveCount(0);
    await expect(copy).toHaveCount(0);
    await expect(box).toHaveCount(0);
    await expect(openLedger).toHaveCount(0);
    await expect(ledgerCopy).toHaveCount(0);
    await expect(ledgerText).toHaveCount(0);
    await page.evaluate(()=>{window.releaseTeamClipboard();window.holdTeamClipboard=false;});
    await expect.poll(()=>page.evaluate(()=>window.teamReceiptCopies.length)).toBe(5);
    await expect(status).not.toContainText("已复制小队验收摘要");
    await expect(box).toHaveCount(0);
    assert.deepEqual(await page.evaluate(()=>window.teamReceiptCopies),[expected,expectedLedger,expectedReview,expectedResetReview,expected]);

    series="valid";
    artifacts=[artifactRow(currentArtifact)];
    documents=[filterDocument];
    await refresh.press("Enter");
    await expect(copy).toBeVisible();
    await refreshMaterials.press("Enter");
    await expect(checklist).toContainText(currentArtifact.reference);
    await criterion.check();
    const typeFilter=materials.getByRole("combobox",{name:"引用类型",exact:true});
    const overview=materials.getByRole("region",{name:"材料交接概览",exact:true});
    const readFixtureDocument=materials.getByRole("button",{name:`阅读文档：${filterDocument.title}`,exact:true});
    await expect(typeFilter).toHaveValue("all");
    await expect(readFixtureDocument).toBeVisible();
    await expect(indexDetails).toBeVisible();
    const readsBeforeFilter=materialReads;
    const counts=await overview.locator("p").allTextContents();
    await typeFilter.selectOption("document");
    await expect(readFixtureDocument).toBeVisible();
    await expect(indexDetails).toBeHidden();
    await expect(overview.locator("p")).toHaveText(counts);
    await typeFilter.selectOption("artifact");
    await expect(readFixtureDocument).toBeHidden();
    await expect(indexDetails).toBeVisible();
    await expect(overview.locator("p")).toHaveText(counts);
    await expect(checklist).toContainText("当前报告与所读索引一致的产物引用：1 条");
    assert.equal(materialReads,readsBeforeFilter);
    await refreshMaterials.press("Enter");
    await expect(typeFilter).toHaveValue("all");
    await typeFilter.selectOption("artifact");
    await expect(readFixtureDocument).toBeHidden();
    const reviewEvidence=checklist.getByText("查看当前报告摘要 · 已通过复验",{exact:true});
    const currentSummary=checklist.getByText("本轮产出",{exact:true});
    const readsBeforeEvidence=materialReads;
    await expect(currentSummary).toBeHidden();
    await reviewEvidence.press("Enter");
    await expect(currentSummary).toBeVisible();
    assert.equal(materialReads,readsBeforeEvidence);
    const runPicker=team.getByRole("combobox",{name:"当前工作",exact:true});
    await runPicker.selectOption(otherRun.runId);
    await expect(team.getByRole("heading",{name:otherRun.name,exact:true})).toBeVisible();
    await expect(checklist).toHaveCount(0);
    await expect(copy).toBeVisible();
    await preview.press("Enter");
    await expect(receiptText).toBeVisible();
    await expect(verificationNote).toHaveText(missingVerification);
    await expect(receiptText).toHaveValue([
      "小队工作验收摘要","总任务：0",
      "已验收：0（交付任务 0，独立复验任务 0，类型未确认 0）",
      "待验收：0（交付任务 0，独立复验任务 0，类型未确认 0）",
      "受阻：0（交付任务 0，独立复验任务 0，类型未确认 0）",
      "等待、就绪或进行中：0","总工作验收记录：未记录",
    ].join("\n"));
    await expect(ledgerText).toHaveCount(0);
    await openLedger.press("Enter");
    await expect(receipt.getByText("当前没有符合条件的任务。",{exact:true})).toBeVisible();
    await expect(ledgerCopy).toHaveCount(0);
    wrongIndexRun=true;
    await openMaterials.press("Enter");
    await expect(materials.getByRole("alert")).toContainText("后台未返回本工作的材料索引");
    await expect(checklist.getByRole("checkbox")).toHaveCount(0);
    await expect(checklist).not.toContainText(currentArtifact.reference);
    wrongIndexRun=false;
    await refreshMaterials.press("Enter");
    await expect(checklist.getByText(otherRun.acceptance,{exact:true})).toBeVisible();
    await expect(typeFilter).toHaveValue("all");
    await expect(readFixtureDocument).toBeVisible();
    await expect(indexDetails).toBeVisible();
    await expect(checklist).toContainText("当前报告与所读索引一致的产物引用：0 条");
    await expect(reviewCopy).toHaveCount(0);
    await expect(checklist.getByText(run.acceptance,{exact:true})).toHaveCount(0);
    await expect(checklist).not.toContainText(currentArtifact.reference);
    await expect(criterion).not.toBeChecked();
    await expect(reviewEvidence).toHaveCount(0);
    await expect(currentSummary).toHaveCount(0);
    await runPicker.selectOption(run.runId);
    await expect(checklist).toHaveCount(0);
    await openMaterials.press("Enter");
    await expect(reviewEvidence).toBeVisible();
    await expect(currentSummary).toBeHidden();

    const verification=(id,state,outcome)=>({
      ...item(id,id,state),kind:"verification",currentReportId:id+"-report",
      reports:[{reportId:id+"-report",round:1,outcome,summary:"合成复验报告",reporterId:member.agentId}],
    });
    const legacy=verification("legacy-kind","completed","passed");
    delete legacy.kind;
    items.splice(-1,0,
      verification("verification-completed","completed","passed"),
      verification("verification-review","review","passed"),
      verification("verification-blocked","blocked","failed"),
      {...verification("unknown-kind","review","passed"),kind:"legacy-verification"},
      legacy,
    );
    const expectedMixed=[
      "小队工作验收摘要","总任务：11",
      "已验收：3（交付任务 1，独立复验任务 1，类型未确认 1）",
      "待验收：3（交付任务 1，独立复验任务 1，类型未确认 1）",
      "受阻：2（交付任务 1，独立复验任务 1，类型未确认 0）",
      "等待、就绪或进行中：3","总工作验收记录：已记录",
    ].join("\n");
    await refresh.press("Enter");
    await expect(receiptText).toHaveValue(expectedMixed);
    await expect(verificationNote).toHaveText("当前快照：独立复验任务受阻 1 项。");
    await expect(ledgerText).toHaveCount(0);
    await openLedger.press("Enter");
    const reviewRows=[
      "review-current\tdelivery\treview",
      "verification-review\tverification\treview",
      "unknown-kind\tunknown\treview",
    ];
    const blockedRows=[
      "blocked\tdelivery\tblocked",
      "verification-blocked\tverification\tblocked",
    ];
    const acceptedRows=[
      "accepted\tdelivery\tcompleted",
      "verification-completed\tverification\tcompleted",
      "legacy-kind\tunknown\tcompleted",
    ];
    const mixedLedger=[ledgerHeader,...reviewRows,...blockedRows,...acceptedRows].join("\n");
    await expect(ledgerText).toHaveValue(mixedLedger);
    await preview.press("Enter");
    await expect(receiptText).toBeVisible();
    await copy.press("Enter");
    await expect(receiptFeedback).toHaveText("已复制小队验收摘要。");
    const copyHistory=[
      expected,expectedLedger,expectedReview,expectedResetReview,expected,expectedMixed,
    ];
    assert.deepEqual(await page.evaluate(()=>window.teamReceiptCopies),copyHistory);
    await expect(ledgerStatus).toHaveValue("all");
    await ledgerStatus.selectOption("review");
    const filteredLedger=[ledgerHeader,...reviewRows].join("\n");
    await expect(ledgerText).toHaveValue(filteredLedger);
    await ledgerCopy.press("Enter");
    await expect(ledgerFeedback).toHaveText("已复制验收条目元数据。");
    assert.deepEqual(await page.evaluate(()=>window.teamReceiptCopies),[...copyHistory,filteredLedger]);
    await locate.fill("unknown-kind");
    await locate.press("Enter");
    assert.equal(await ledgerText.evaluate(box=>box.value.slice(box.selectionStart,box.selectionEnd)),reviewRows[2]);
    await expect(locateFeedback).toHaveText("已定位当前清单中的任务。");
    await ledgerStatus.selectOption("blocked");
    await expect(ledgerText).toHaveValue([ledgerHeader,...blockedRows].join("\n"));
    await expect(ledgerFeedback).toHaveCount(0);
    await expect(locateFeedback).toBeEmpty();
    assert.equal(await ledgerText.evaluate(box=>box.selectionEnd-box.selectionStart),0);
    await locate.press("Enter");
    await expect(locateFeedback).toHaveText("此任务 ID 在当前状态筛选下不可见。");
    await locate.fill("Unknown-kind");
    await locate.press("Enter");
    await expect(locateFeedback).toHaveText("当前验收条目清单中没有此任务 ID。");
    await page.evaluate(()=>{window.holdTeamClipboard=true;delete window.releaseTeamClipboard;});
    await ledgerCopy.press("Enter");
    await expect.poll(()=>page.evaluate(()=>typeof window.releaseTeamClipboard)).toBe("function");
    await ledgerStatus.selectOption("completed");
    await expect(ledgerText).toHaveValue([ledgerHeader,...acceptedRows].join("\n"));
    await page.evaluate(async ()=>{
      window.releaseTeamClipboard(true);
      window.holdTeamClipboard=false;
      delete window.releaseTeamClipboard;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    await expect(ledgerFeedback).toHaveCount(0);
    assert.equal(await ledgerText.evaluate(box=>box.selectionEnd-box.selectionStart),0);
    await ledgerStatus.selectOption("all");
    await expect(ledgerText).toHaveValue(mixedLedger);
    const callsBeforeVerification=rpcCalls;
    await verificationOnly.check();
    await expect(ledgerText).toHaveValue([ledgerHeader,reviewRows[1],blockedRows[1],acceptedRows[1]].join("\n"));
    await ledgerStatus.selectOption("review");
    const verificationReview=[ledgerHeader,reviewRows[1]].join("\n");
    await expect(ledgerText).toHaveValue(verificationReview);
    await locate.fill("unknown-kind");
    await locate.press("Enter");
    await expect(locateFeedback).toHaveText("此任务 ID 在当前筛选下不可见。");
    await ledgerCopy.press("Enter");
    await expect(ledgerFeedback).toHaveText("已复制验收条目元数据。");
    assert.deepEqual(await page.evaluate(()=>window.teamReceiptCopies),[...copyHistory,filteredLedger,verificationReview]);
    await expect(receiptText).toHaveValue(expectedMixed);
    await verificationOnly.uncheck();
    await expect(ledgerText).toHaveValue(filteredLedger);
    await expect(locateFeedback).toBeEmpty();
    await expect(ledgerFeedback).toHaveCount(0);
    assert.equal(rpcCalls,callsBeforeVerification);
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  } finally {
    await page.unrouteAll({behavior:"wait"});
    await page.close();
  }
}
module.exports={checkTeamAcceptanceReceipt};
