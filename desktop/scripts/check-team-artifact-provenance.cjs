const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTeamArtifactProvenance(browser,url) {
  const origin=new URL(url).origin;
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
  const member={agentId:"artifact-member",kind:"mcp",entryKey:"artifact-fixture-member",name:"测试成员",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
  const run={runId:"artifact-fixture",teamId:"artifact-team",name:"产物追溯测试",goal:"核对",acceptance:"完成条件",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
  const ref1="E:/only-synthetic/"+"LongBuildArtifact".repeat(6)+"/deliverable.exe";
  const ref2="E:/only-synthetic/v2.zip";
  const report=(reportId,round,artifactId,version,reference,summary)=>({reportId,round,outcome:"submitted",summary,reporterId:member.agentId,artifact:{artifactId,version,reference}});
  const old=report("exact-old-r1",1,"mat-a1","v1",ref1,"第一版的交付结果");
  const newest=report("new-r2",2,"mat-a2","v2",ref2,"第二版内容不应冒充第一版");
  const sameMetadata=report("same-metadata-r1",1,"mat-a3","v1","E:/only-synthetic/another-file.zip","相同版本和轮次的报告");
  const other=report("other-work-r1",1,"mat-b1","v1",ref1,"重名任务不是来源");
  const item=(workItemId,reports,currentReportId)=>({workItemId,title:"重名的交付任务",description:"合成描述",ownerId:member.agentId,kind:"delivery",dependsOn:[],state:"review",revision:1,round:2,reports,currentReportId});
  const items=[item("origin-a",[old,newest,sameMetadata],newest.reportId),item("origin-b",[other],other.reportId)];
  const art=(artifactId,workItemId,version,reference)=>({artifactId,workItemId,version,reference,access:"reference-not-checked"});
  const artifacts=[art("mat-a1","origin-a","v1",ref1),art("mat-a2","origin-a","v2","E:/only-synthetic/wrong-reference.zip"),art("unknown-art","missing-item","v3","E:/only-synthetic/missing.zip")];
  let stale=false,materialReads=0;
  const unexpected=[],errors=[];
  try{
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
      if(u.pathname!=="/rpc")return route.continue();
      const {method,params={}}=req.postDataJSON();let result;
      if(method==="snapshot")result={directory:"",configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
      if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
      if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[run]};
      if(method==="team.refresh"&&params.runId===run.runId){
        if(stale)return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"fixture unavailable"}}});
        result={run,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],workItems:items,handoffGrants:[],handoffs:[],acceptance:null};
      }
      if(method==="team.materials"&&params.runId===run.runId){
        materialReads++;
        result={schema:1,readOnly:true,snapshotId:"fixture-index",markdown:"# only synthetic",run:{runId:run.runId,name:run.name,state:run.state},documents:{items:[],total:0,hasMore:false,next:null},artifacts};
      }
      if(result!==undefined)return route.fulfill({json:{ok:true,result}});
      unexpected.push(method);return route.abort();
    });
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
    const team=page.locator(".team-workspace");
    await team.getByRole("combobox",{name:"当前工作",exact:true}).selectOption(run.runId);
    const panel=team.getByRole("region",{name:"公共材料阅读",exact:true});
    await panel.getByRole("button",{name:"打开材料索引",exact:true}).press("Enter");
    await panel.getByText("当前产物引用（未检查可达性）",{exact:true}).press("Enter");
    const handoff=panel.getByRole("region",{name:"材料交接概览",exact:true});
    await expect(handoff).toContainText("本页 0 份，共 0 份");
    await expect(handoff).toContainText("索引中的产物引用：3 条");
    await expect(handoff).toContainText("可核对的独立产出报告：1 份");
    await expect(handoff).not.toContainText("E:/only-synthetic");
    assert.ok(await handoff.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    const refs=panel.locator(".team-artifact-sources > li");
    await expect(refs).toHaveCount(3);
    const exact=refs.nth(0);
    await exact.getByText("查看来源 · 重名的交付任务",{exact:true}).press("Enter");
    await expect(exact).toContainText("报告 ID：exact-old-r1");
    await expect(exact).toContainText("第一版的交付结果");
    await expect(exact).not.toContainText("第二版内容不应冒充第一版");
    await expect(exact).not.toContainText("重名任务不是来源");
    await expect(exact.getByRole("link")).toHaveCount(0);
    assert.ok(await exact.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    const mismatch=refs.nth(1);
    await mismatch.getByText("查看关联任务 · 重名的交付任务",{exact:true}).press("Enter");
    await expect(mismatch).toContainText("当前记录无法确认产出报告。");
    await expect(refs.nth(2)).toContainText("当前记录无法确认关联任务。");
    await exact.getByText("对比此任务的产物版本",{exact:true}).press("Enter");
    const comparison=exact.locator(".team-artifact-comparison");
    const a=comparison.getByRole("combobox",{name:"产物对比版本 A",exact:true});
    const b=comparison.getByRole("combobox",{name:"产物对比版本 B",exact:true});
    await a.selectOption({label:"v1 · exact-old-r1"});
    await b.selectOption({label:"v1 · exact-old-r1"});
    await expect(comparison).toContainText("请选择两个不同的报告。");
    await b.selectOption({label:"v2 · new-r2"});
    const recordA=comparison.getByRole("region",{name:"版本 A 记录",exact:true});
    const recordB=comparison.getByRole("region",{name:"版本 B 记录",exact:true});
    await expect(recordA).toContainText("当前材料索引一致");
    await expect(recordB).toContainText("当前索引未确认");
    await expect(recordA.getByText("轮次：1",{exact:true})).toBeVisible();
    await expect(recordB.getByText("轮次：2",{exact:true})).toBeVisible();
    await expect(comparison.getByRole("status")).toHaveText("记录差异：版本、轮次");
    await b.selectOption({label:"v1 · same-metadata-r1"});
    await expect(comparison.getByRole("status")).toHaveText("版本和轮次的记录一致。");
    await expect(recordB).toContainText("当前索引未确认");
    await expect(comparison.getByText("仅核对报告和索引记录。文件和内容是否相同、引用是否可达均未核验。",{exact:true})).toBeVisible();
    await expect(comparison).not.toContainText("E:/only-synthetic");
    assert.equal(materialReads,1);
    stale=true;
    await team.getByRole("button",{name:"刷新工作",exact:true}).press("Enter");
    await expect(panel.getByText("当前工作记录未确认，暂无法核对产物来源。",{exact:true})).toBeVisible();
    await expect(handoff).toContainText("暂不统计产出报告");
    await expect(handoff).not.toContainText("可核对的独立产出报告：1 份");
    await expect(handoff).toContainText("索引中的产物引用：3 条");
    await expect(panel.getByText("第一版的交付结果",{exact:true})).toHaveCount(0);
    await expect(comparison).toHaveCount(0);
    assert.equal(materialReads,1);
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamArtifactProvenance};
