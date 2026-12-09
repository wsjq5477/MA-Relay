const assert = require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
const agent={agentId:"fixture-team-agent",kind:"mcp",entryKey:"fixture-team",name:"合成小队成员",purpose:"回归测试",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
const run=id=>({runId:id,teamId:"fixture-team",name:"测试工作 "+id,goal:"本地回归",acceptance:"合成数据",charter:"",leaderId:agent.agentId,memberIds:[agent.agentId],state:"active",paused:false,revision:1});
function msg(runId,seq,content="合成消息 "+runId+"-"+seq){return {runId,seq,messageId:runId+"-"+seq,senderId:agent.agentId,createdAt:"2026-12-08T20:00:00Z",notifyIds:[],content};}

async function checkTeamMessageHistory(browser,url) {
  const origin=new URL(url).origin;
  assert.ok(["127.0.0.1","localhost","[::1]"].includes(new URL(url).hostname));
  const page=await browser.newPage({serviceWorkers:"block"});
  const seen=[],unexpected=[],errors=[];
  let releaseA,releaseB,attempt=0,newB=false;
  const a=new Promise(r=>releaseA=r),b=new Promise(r=>releaseB=r);
  const ok=(route,result)=>route.fulfill({json:{ok:true,result}});
  const lateA={ok:false,error:{code:"FIXTURE_DELAYED_A",message:"合成 A 历史读取迟到错误"}};
  page.on("pageerror",e=>errors.push(e.message));
  try {
    await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
      if(u.pathname!=="/rpc")return route.continue();
      const {method,params}=req.postDataJSON();
      if(method==="preview.preferences")return route.continue();
      if(method==="snapshot"){const response=await route.fetch({maxRedirects:0}),json=await response.json();json.result.directory="";return route.fulfill({response,json});}
      if(method==="team.snapshot")return ok(route,{stage:"I07C1",automaticCoordination:false,agents:[agent],teams:[],runs:[run("A"),run("B")]});
      if(method==="team.refresh"&&["A","B"].includes(params.runId)){
        const id=params.runId, messages=[msg(id,2)];
        if(id==="B"&&newB)messages.push(msg(id,3));
        return ok(route,{run:run(id),members:[agent],documents:[],messages,hasOlderMessages:true,deliveries:[],attempts:[],workItems:[],handoffGrants:[],handoffs:[],acceptance:null});
      }
      if(method==="team.messages"&&["A","B"].includes(params.runId)){
        const {runId:id,after}=params;seen.push([id,after]);
        if(id==="A"&&after===0)return ok(route,{items:[msg("A",1)],cursor:1,hasMore:true});
        if(id==="A"&&after===1){await a;return route.fulfill({json:lateA});}
        if(id==="B"&&after===0&&++attempt===1){await b;return ok(route,{items:[],cursor:0,hasMore:true});}
        if(id==="B"&&after===0&&attempt===2)return ok(route,{items:[msg("B",1),msg("B",2,"较旧的重复消息")],cursor:2,hasMore:false});
      }
      unexpected.push(method);return route.abort();
    });
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
    const team=page.locator(".team-workspace"),picker=team.getByRole("combobox",{name:"当前工作"});
    const section=team.locator("section.team-card").filter({has:page.getByRole("heading",{name:"公共群消息",exact:true})});
    const older=section.getByRole("button",{name:"读取更早消息",exact:true}),loading=section.getByRole("button",{name:"正在读取更早消息…",exact:true});
    const retry=section.getByRole("button",{name:"重试读取更早消息",exact:true}),rows=section.locator(".team-message pre");
    const failed=section.getByText("暂无法读取更早消息。当前显示最近消息。",{exact:true});
    await picker.selectOption("A");
    await expect(rows).toHaveText(["合成消息 A-2"]);
    await older.evaluate(el=>{el.click();el.click();});
    await expect.poll(()=>seen).toEqual([["A",0],["A",1]]);
    await expect(loading).toBeDisabled();
    await picker.selectOption("B");
    await expect(rows).toHaveText(["合成消息 B-2"]);
    await older.click();
    await expect.poll(()=>seen).toEqual([["A",0],["A",1],["B",0]]);
    const late=page.waitForResponse(response=>response.url().endsWith("/rpc")&&response.request().postDataJSON()?.method==="team.messages"&&response.request().postDataJSON()?.params?.runId==="A"&&response.request().postDataJSON()?.params?.after===1);
    releaseA();await late;
    await expect(loading).toBeDisabled();
    releaseB();
    await expect(failed).toBeVisible();
    await expect(retry).toBeEnabled();
    await expect(rows).toHaveText(["合成消息 B-2"]);
    assert.equal(await team.getByText("合成 A 历史读取迟到错误",{exact:false}).count(),0);
    await retry.click();
    await expect(rows).toHaveText(["合成消息 B-1","合成消息 B-2"]);
    await expect(failed).toHaveCount(0);
    newB=true;
    await expect(rows).toHaveText(["合成消息 B-1","合成消息 B-2","合成消息 B-3"],{timeout:10_000});
    assert.deepEqual(seen,[["A",0],["A",1],["B",0],["B",0]]);
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  }finally{releaseA();releaseB();await page.close();}
}
module.exports={checkTeamMessageHistory};
