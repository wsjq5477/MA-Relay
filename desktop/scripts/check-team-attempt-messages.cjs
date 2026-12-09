const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
const member={agentId:"member-fixture",kind:"mcp",entryKey:"fixture-team",name:"合成小队成员",purpose:"回归",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
const run=id=>({runId:id,teamId:"team-fixture",name:"测试工作 "+id,goal:"本地合成",acceptance:"只读回归",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1});
const id="same-attempt";
const msg=(runId,seq,content,attemptId)=>({runId,seq,messageId:runId+"-"+seq,senderId:member.agentId,createdAt:"2031-01-02T00:00:00Z",notifyIds:[],content,attemptId});
const attempt=runId=>({attemptId:id,runId,agentId:member.agentId,nodeId:"synthetic-n",requestId:"req-807",message:"本轮合成执行",state:"unknown",continuationError:"SYNTHETIC_CHANGED_SESSION",waiting:{kind:"permission",requestCount:1}});
async function checkTeamAttemptMessages(browser,url){
 const origin=new URL(url).origin;
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const unexpected=[],remoteReads=[],errors=[];
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const request=route.request(),u=new URL(request.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=request.postDataJSON();let result;
   if(method==="snapshot")result={directory:"",configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[run("A"),run("B")]};
   if(method==="team.refresh"&&["A","B"].includes(params.runId)){
    const r=params.runId,other=r==="A"?"B":"A";remoteReads.push(r);
    const messages=[
     msg(r,2,r+" 发送通知",id),
     msg(r,4,r+" 同组他轮","different-attempt"),
     msg(other,7,"其他工作同 ID",id),
     msg(r,5,r+" 等待提醒",id),
     msg(r,8,r+" 无关联消息"),
    ];
    result={run:run(r),members:[member],documents:[],messages,hasOlderMessages:true,deliveries:[],attempts:[attempt(r)],workItems:[],handoffGrants:[],handoffs:[],acceptance:null};
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  const team=page.locator(".team-workspace"),picker=team.getByRole("combobox",{name:"当前工作"});
  const card=team.locator(".team-attempt"),links=card.locator(".team-attempt-messages");
  const shown=links.locator("li pre");
  await picker.selectOption("A");
  await expect(card.getByText(/原生权限等待/)).toBeVisible();
  await expect(card.getByText(/会话身份异常/)).toBeVisible();
  await expect(links.locator("summary")).toBeVisible();
  await expect(shown.first()).not.toBeVisible();
  const before=remoteReads.length;
  await links.locator("summary").press("Enter");
  await expect(shown).toHaveText(["A 发送通知","A 等待提醒"]);
  await expect(shown.first()).toBeVisible();
  await expect(links.getByRole("button")).toHaveCount(0);
  assert.ok(await links.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  if(process.env.TEAM_ATTEMPT_SCREENSHOT)await links.screenshot({path:process.env.TEAM_ATTEMPT_SCREENSHOT});
  assert.ok(remoteReads.slice(before).every(x=>x==="A"));
  await picker.selectOption("B");
  await expect(links.locator("summary")).toBeVisible();
  await expect(shown.first()).not.toBeVisible();
  await links.locator("summary").press("Enter");
  await expect(shown).toHaveText(["B 发送通知","B 等待提醒"]);
  await expect(shown.first()).toBeVisible();
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamAttemptMessages};
