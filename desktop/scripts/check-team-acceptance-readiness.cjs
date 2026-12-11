const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTeamAcceptanceReadiness(browser,url) {
  const origin=new URL(url).origin;
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
  const member={agentId:"approval-fixture-member",kind:"mcp",entryKey:"fixture-member",name:"模拟成员",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
  const run={runId:"approval-fixture",teamId:"approval-team",name:"验收状态测试",goal:"核对",acceptance:"完成标准",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
  const item=(workItemId,title,state)=>({workItemId,title,state,description:"合成描述",ownerId:member.agentId,kind:"delivery",dependsOn:[],revision:1,round:1,reports:[]});
  const items=[item("accepted","已通过复验","completed"),item("review","复核测试报告","review"),
    item("blocked","暂未拿到产物","blocked"),item("wait","等待前置的任务","waiting"),item("unknown","状态未识别","undefined-stage")];
  const deliveryReport={
    reportId:"delivery-r1",round:1,outcome:"submitted",summary:"合成交付",
    artifact:{artifactId:"fixture-artifact-a",version:"fixture-v1",reference:"fixture:artifact"},
  };
  const verificationReport={
    reportId:"verification-r1",round:1,outcome:"passed",summary:"合成复验",
    targetArtifactId:"fixture-artifact-a",targetVersion:"fixture-v1",evidenceReference:"fixture:evidence",accessConfirmed:true,
  };
  const nextReport={
    ...verificationReport,reportId:"verification-r2",round:2,evidenceReference:undefined,
  };
  const delivery={
    ...item("evidence-delivery","原交付","completed"),
    currentReportId:deliveryReport.reportId,reports:[deliveryReport],
  };
  const verification={
    ...item("evidence-verification","独立复验当前版本","review"),kind:"verification",
    sourceTaskId:delivery.workItemId,currentReportId:verificationReport.reportId,
    reports:[verificationReport],
  };
  const evidenceItems={
    "dependency-path":[
      delivery,verification,
      item("dependency-completed","已验收前置任务","completed"),
      item("dependency-leaf","更上游任务","ready"),
      item("dependency-later","后列前置任务","ready"),
      {...item("dependency-first","首个未验收前置任务","waiting"),dependsOn:["dependency-leaf"]},
      {...item("dependency-root","等待交付","waiting"),
        dependsOn:["dependency-completed","dependency-missing","dependency-first","dependency-later"]},
      {...item("dependency-unavailable","前置不可定位","waiting"),dependsOn:["dependency-completed","dependency-missing"]},
    ],
    "evidence-ready":[delivery,verification],
    "evidence-completed":[delivery,{...verification,state:"completed"}],
    "evidence-filter":[delivery,verification,{
      ...verification,workItemId:"evidence-needs-review",title:`补核 ${verification.workItemId}`,
      round:2,currentReportId:nextReport.reportId,reports:[verificationReport,nextReport],
    }],
    "evidence-duplicate-source":[delivery,{...delivery,title:"重复原交付"},verification],
    "evidence-wrong-id":[delivery,{...verification,reports:[{...verificationReport,targetArtifactId:"fixture-unrelated"}]}],
    "evidence-wrong-version":[delivery,{
      ...verification,reports:[{...verificationReport,targetVersion:"fixture-v2"}],
    }],
    "evidence-missing-fields":[
      {...delivery,reports:[{...deliveryReport,artifact:{artifactId:" ",version:" ",reference:" "}}]},
      {...verification,reports:[{
        ...verificationReport,targetArtifactId:undefined,targetVersion:undefined,
        evidenceReference:" ",accessConfirmed:false,
      }]},
    ],
    "evidence-wrong-round":[{...delivery,round:2},{...verification,round:2}],
    "evidence-pending":[delivery,{
      ...verification,round:2,revision:2,currentReportId:nextReport.reportId,
      reports:[verificationReport,nextReport],
    }],
  };
  const unexpected=[],errors=[],teamReads=[];let series="normal";
  try {
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
      if(u.pathname!=="/rpc")return route.continue();
      const {method,params={}}=req.postDataJSON();let result;
      if(method==="team.snapshot"||method==="team.refresh")teamReads.push(method);
      if(method==="snapshot")result={directory:"",configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
      if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
      if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[run]};
      if(method==="team.refresh"&&params.runId===run.runId){
        if(series==="stale")return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"fixture unavailable"}}});
        result={run,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],
          workItems:series==="all" ? items.map(x=>({...x,state:"completed"})) : (evidenceItems[series] ?? items),
          handoffGrants:[],handoffs:[],acceptance:null};
      }
      if(result!==undefined)return route.fulfill({json:{ok:true,result}});
      unexpected.push(method);return route.abort();
    });
    // This fixture drives refresh explicitly. Defer only the Team passive polling interval.
    await page.addInitScript(() => {
      const startInterval = window.setInterval.bind(window);
      window.setInterval = (callback, delay, ...args) =>
        startInterval(callback, delay === 2500 ? 1_000_000 : delay, ...args);
    });
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
    const team=page.locator(".team-workspace");
    await team.getByRole("combobox",{name:"当前工作",exact:true}).selectOption(run.runId);
    const board=team.getByRole("region",{name:"任务板",exact:true});
    const status=board.getByRole("region",{name:"总工作验收进度",exact:true});
    const locate=status.getByRole("button",{name:"定位待验收任务",exact:true});
    const search=board.getByRole("searchbox",{name:"搜索小队任务",exact:true});
    await expect(status).toContainText("等待依赖 1 项");
    await expect(status).toContainText("待验收 1 项");
    await expect(status).toContainText("受阻 1 项");
    await expect(status).toContainText("状态未确认 1 项");
    await expect(status).toContainText("此处只查看任务验收记录。");
    const followUp=status.getByRole("checkbox",{name:"只看待验收或受阻任务",exact:true});
    await followUp.check();
    await expect(board.getByRole("article",{name:"任务：复核测试报告",exact:true})).toBeVisible();
    await expect(board.getByRole("article",{name:"任务：暂未拿到产物",exact:true})).toBeVisible();
    await expect(board.getByRole("article",{name:"任务：已通过复验",exact:true})).toHaveCount(0);
    await expect(board.getByRole("article",{name:"任务：等待前置的任务",exact:true})).toHaveCount(0);
    await expect(board.getByRole("button",{name:"验收总工作",exact:true})).toHaveCount(0);
    await locate.press("Enter");
    await expect(board.getByRole("heading",{name:"复核测试报告",exact:true})).toBeFocused();
    await search.fill("暂未拿到产物");
    await locate.press("Enter");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("暂未拿到产物");
    await expect(status).toContainText("当前搜索隐藏了待验收任务。");
    assert.ok(await status.evaluate(x=>x.scrollWidth<=x.clientWidth+1));
    const refresh=team.getByRole("button",{name:"刷新工作",exact:true});
    await search.fill("");
    const verificationRow=board.getByRole("article",{name:"任务：独立复验当前版本",exact:true});
    const ready=verificationRow.getByText("当前版本的证据引用齐备，可供人工验收核对。",{exact:true});
    const candidate=verificationRow.getByText("候选结果，当前版本的原始证据待补齐或核对。",{exact:true});
    const locateArtifact=verificationRow.getByRole("button",{name:"定位原交付产物",exact:true});
    const deliveryRow=board.getByRole("article",{name:"任务：原交付",exact:true});

    const gaps=board.getByRole("list",{name:"当前复验证据缺项",exact:true});
    const breakdown=status.getByText(/^交付任务已验收 /);

    series="evidence-ready";
    await refresh.press("Enter");
    await expect(ready).toBeVisible();
    await expect(candidate).toHaveCount(0);
    await expect(gaps).toHaveCount(0);
    await expect(deliveryRow).toHaveCount(0);
    await expect(breakdown).toHaveText("交付任务已验收 1 / 1 · 独立复验任务已验收 0 / 1");
    await expect(locateArtifact).toHaveCount(0);
    await followUp.uncheck();
    await search.fill(verification.workItemId);
    await expect(verificationRow).toBeVisible();
    await expect(deliveryRow).toHaveCount(0);
    await expect(locateArtifact).toHaveCount(0);
    await search.fill(member.name);
    const artifact=deliveryRow.locator("p").filter({hasText:"产物引用：fixture:artifact"});
    await expect(artifact).toHaveText(/^当前版本：fixture-v1\s*产物引用：fixture:artifact$/);
    const readsBeforeJump=teamReads.length;
    await locateArtifact.press("Enter");
    await expect(artifact).toBeFocused();
    await expect(search).toHaveValue(member.name);
    assert.deepEqual(teamReads.slice(readsBeforeJump),[]);
    await search.fill("");

    for(const [fixture,reasons] of [
      ["evidence-duplicate-source",["原交付任务引用对应多条记录。"]],
      ["evidence-wrong-id",["复验目标产物 ID 与当前交付产物不一致。"]],
      ["evidence-wrong-version",["复验目标版本与当前交付产物版本不一致。"]],
      ["evidence-missing-fields",[
        "复验报告缺少目标产物 ID。",
        "复验报告缺少目标版本。",
        "复验报告缺少证据引用。",
        "复验报告缺少明确的产物访问确认。",
        "当前交付产物缺少引用。",
        "当前交付产物缺少 ID。",
        "当前交付产物缺少版本。",
      ]],
      ["evidence-wrong-round",[
        "复验任务的当前报告不属于当前轮次。",
        "原交付任务的当前报告不属于当前轮次。",
      ]],
    ]) {
      series=fixture;
      await refresh.press("Enter");
      await expect(candidate).toBeVisible();
      await expect(ready).toHaveCount(0);
      await expect(locateArtifact).toHaveCount(0);
      await expect(gaps.getByRole("listitem")).toHaveText(reasons);
      if(fixture==="evidence-duplicate-source") await expect(breakdown).toHaveCount(0);
    }

    series="evidence-pending";
    await refresh.press("Enter");
    await expect(candidate).toBeVisible();
    await expect(ready).toHaveCount(0);
    await expect(gaps.getByRole("listitem")).toHaveText(["复验报告缺少证据引用。"]);
    await expect(verificationRow.getByText("待验收",{exact:true})).toBeVisible();
    await verificationRow.getByText("完整报告历史（2）",{exact:true}).press("Enter");
    await expect(verificationRow.getByText("证据：fixture:evidence",{exact:true})).toBeVisible();
    await expect(gaps.getByRole("listitem")).toHaveText(["复验报告缺少证据引用。"]);
    await expect(ready).toHaveCount(0);
    await expect(locateArtifact).toHaveCount(0);

    series="evidence-filter";
    await refresh.press("Enter");
    const evidenceFilter=board.getByRole("combobox",{name:"按当前复验证据筛选",exact:true});
    const evidenceLocator=board.getByRole("button",{name:/^定位当前复验证据结果/});
    const evidenceReturn=board.getByRole("button",{name:"返回复验证据筛选区",exact:true});
    const pendingRow=board.getByRole("article",{name:`任务：补核 ${verification.workItemId}`,exact:true});
    await expect(pendingRow).toBeVisible();
    const readsBeforeEvidenceFilter=teamReads.length;
    await evidenceFilter.focus();
    await evidenceFilter.selectOption("ready");
    await expect(evidenceFilter).toBeFocused();
    await expect(ready).toBeVisible();
    await expect(pendingRow).toHaveCount(0);
    await expect(deliveryRow).toHaveCount(0);
    await expect(evidenceLocator).toHaveText("定位当前复验证据结果（1 项）");
    await evidenceFilter.selectOption("gaps");
    await expect(pendingRow).toBeVisible();
    await expect(verificationRow).toHaveCount(0);
    await search.fill("补核");
    await evidenceLocator.press("Enter");
    await expect(evidenceReturn).toBeFocused();
    await expect(search).toHaveValue("补核");
    await expect(evidenceFilter).toHaveValue("gaps");
    await evidenceReturn.press("Enter");
    await expect(evidenceLocator).toBeFocused();
    await search.fill(verification.workItemId);
    await expect(pendingRow).toHaveCount(0);
    await expect(evidenceLocator).toHaveCount(0);
    await locate.press("Enter");
    await expect(evidenceFilter).toBeFocused();
    await expect(search).toHaveValue(verification.workItemId);
    await search.fill("");
    await evidenceLocator.press("Enter");
    await expect(evidenceReturn).toBeFocused();
    assert.deepEqual(teamReads.slice(readsBeforeEvidenceFilter),[]);
    series="evidence-ready";
    await refresh.evaluate(button=>button.click());
    await expect(evidenceLocator).toHaveCount(0);
    await expect(evidenceFilter).toBeFocused();
    await expect(evidenceFilter).toHaveValue("gaps");
    await evidenceFilter.selectOption("");

    series="dependency-path";
    await refresh.press("Enter");
    await expect(locateArtifact).toBeVisible();
    await search.fill(member.name);
    const dependencyRow=board.getByRole("article",{name:"任务：等待交付",exact:true});
    const path=dependencyRow.getByRole("region",{name:"依赖路径",exact:true});
    const locatePredecessor=path.getByRole("button",{name:"定位首个未验收前置任务：首个未验收前置任务 · dependency-first",exact:true});
    await dependencyRow.getByText("追踪未完成的依赖路径",{exact:true}).press("Enter");
    await expect(path.getByRole("button",{name:"定位依赖任务：更上游任务 · dependency-leaf",exact:true})).toBeVisible();
    const readsBeforePredecessor=teamReads.length;
    await locatePredecessor.press("Enter");
    await expect(board.getByRole("heading",{name:"首个未验收前置任务",exact:true})).toBeFocused();
    await expect(search).toHaveValue(member.name);
    assert.deepEqual(teamReads.slice(readsBeforePredecessor),[]);
    const unavailable=board.getByRole("article",{name:"任务：前置不可定位",exact:true});
    await unavailable.getByText("追踪未完成的依赖路径",{exact:true}).press("Enter");
    await expect(unavailable.getByText("依赖未找到。",{exact:true})).toBeVisible();
    await expect(unavailable.getByRole("button",{name:/^定位首个未验收前置任务：/})).toHaveCount(0);
    await search.fill("");
    await expect(locatePredecessor).toBeVisible();
    const readsBeforeEvidenceJump=teamReads.length;
    await evidenceFilter.selectOption("ready");
    await board.getByText("当前工作依赖总览",{exact:true}).press("Enter");
    await board.getByRole("region",{name:"共同阻塞任务",exact:true})
      .getByRole("button",{name:"定位依赖任务：更上游任务 · dependency-leaf",exact:true}).press("Enter");
    const jump=board.getByRole("region",{name:"依赖任务定位",exact:true});
    const clearEvidence=jump.getByRole("button",{name:"清除复验证据筛选",exact:true});
    await expect(clearEvidence).toBeFocused();
    await clearEvidence.press("Enter");
    const jumpToTask=jump.getByRole("button",{name:"定位依赖任务",exact:true});
    await expect(jumpToTask).toBeFocused();
    await jumpToTask.press("Enter");
    await expect(board.getByRole("heading",{name:"更上游任务",exact:true})).toBeFocused();
    assert.deepEqual(teamReads.slice(readsBeforeEvidenceJump),[]);
    await evidenceFilter.selectOption("ready");
    await evidenceFilter.focus();
    series="stale";
    await refresh.evaluate(button=>button.click());
    await expect(status).toContainText("无法确认最新验收进度");
    await expect(breakdown).toHaveCount(0);
    await expect(evidenceFilter).toHaveCount(0);
    await expect(search).toBeFocused();
    await expect(dependencyRow).toBeVisible();
    await expect(locatePredecessor).toHaveCount(0);
    await expect(candidate).toHaveCount(0);
    await expect(gaps).toHaveCount(0);
    await expect(locateArtifact).toHaveCount(0);
    await expect(status.getByRole("list")).toHaveCount(0);
    await expect(locate).toHaveCount(0);
    await expect(followUp).toHaveCount(0);
    series="dependency-path";
    await team.getByRole("button",{name:"重试读取",exact:true}).press("Enter");
    await expect(evidenceFilter).toHaveValue("");
    series="all";
    await refresh.press("Enter");
    await expect(status).toContainText("所有任务均已验收，仍需人工核对总工作完成标准。");
    await expect(status.getByText("当前工作没有独立复验任务",{exact:true})).toBeVisible();
    series="evidence-completed";
    await refresh.press("Enter");
    await expect(breakdown).toHaveText("交付任务已验收 1 / 1 · 独立复验任务已验收 1 / 1");
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  } finally {
    await page.unrouteAll({behavior:"wait"});
    await page.close();
  }
}
module.exports={checkTeamAcceptanceReadiness};
