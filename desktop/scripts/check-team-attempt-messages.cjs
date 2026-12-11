const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
const member={agentId:"member-fixture",kind:"mcp",entryKey:"fixture-team",name:"合成小队成员",purpose:"回归",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
const run=id=>({runId:id,teamId:"team-fixture-"+id,name:"测试工作 "+id,goal:"本地合成",acceptance:"只读回归",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1});
const id="same-attempt",nextId="next-attempt";
const msg=(runId,seq,content,attemptId)=>({runId,seq,messageId:runId+"-"+seq,senderId:member.agentId,createdAt:"2031-01-02T00:00:00Z",notifyIds:[],content,attemptId});
const attempt=runId=>({attemptId:id,runId,agentId:member.agentId,nodeId:"synthetic-n",requestId:"req-807",message:"本轮合成执行",state:"unknown",continuationError:"SYNTHETIC_CHANGED_SESSION",waiting:{kind:"permission",requestCount:1}});
async function checkTeamAttemptMessages(browser,url){
 const origin=new URL(url).origin;
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const unexpected=[],remoteReads=[],errors=[];
 let advanced=false,historyReads=0,automationStale=false;
 const activationInput=[["no_progress","expired"],...Array.from({length:14},()=>["task_ready","handled"]),["user_start","pending"],["native_terminal","consumed"],["task_report","expired"],["fixture-unknown-kind","pending"],["attention","fixture-unknown-state"],["task_ready","handled"]];
 const activationEvents=activationInput.map(([kind,state],i)=>({eventId:"fixture-activation-id-"+i,agentId:member.agentId,kind,state}));
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const request=route.request(),u=new URL(request.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=request.postDataJSON();let result;
   if(method==="snapshot")result={directory:"",configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="team.snapshot"){
    if(automationStale)return route.fulfill({json:{ok:false,error:{code:"FIXTURE_OFFLINE",message:"test"}}});
    result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[run("A"),run("B")]};
   }
   if((method==="team.refresh"||method==="team.messages")&&["A","B"].includes(params.runId)){
    const r=params.runId,other=r==="A"?"B":"A";
    const messages=[
     msg(r,2,r+" 发送通知",id),
     msg(r,4,r+" 同组他轮","different-attempt"),
     msg(r,5,r+" 等待提醒",id),
     msg(r,8,r+" 无关联消息"),
    ];
    if(method==="team.refresh"){
     remoteReads.push(r);
     const moved=r==="A"&&advanced;
     const attempts=moved?[
      {...attempt(r),state:"failed",waiting:undefined},
      {attemptId:nextId,runId:r,agentId:member.agentId,nodeId:"synthetic-n",requestId:"req-808",message:"下一轮合成执行",state:"running"},
     ]:[attempt(r)];
     const tail=moved?[msg(r,12,r+" 新近无关联消息")]:messages;
     tail.push(msg(other,7,"其他工作同 ID",moved?nextId:id));
     result={run:run(r),members:[member],documents:[],messages:tail,hasOlderMessages:true,deliveries:[],attempts,workItems:[],handoffGrants:[],handoffs:[],acceptance:null,automation:{policy:null,capabilities:[],events:r==="A"?activationEvents:[],pending:2,limitReached:false,runningMessages:false}};
    }else if(r==="A"&&params.after===0){
     historyReads++;
     result={items:[msg(r,1,"A 上轮历史消息",id)],cursor:1,hasMore:true};
    }else if(r==="A"&&params.after===1){
     historyReads++;
     result={items:messages,cursor:8,hasMore:false};
    }
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  const team=page.locator(".team-workspace"),picker=team.getByRole("combobox",{name:"当前工作"});
  const card=team.locator(".team-attempt").filter({has:page.getByText("本轮合成执行",{exact:true})});
  const links=card.locator(".team-attempt-messages");
  const shown=links.locator("li pre");
  const incomplete="当前读取范围可能有缺口，无法确认本轮是否还有关联消息。";
  await picker.selectOption("A");
  await expect(card.getByText(/原生权限等待/)).toBeVisible();
  await expect(card.getByText(/会话身份异常/)).toBeVisible();
  await expect(links.locator("summary")).toBeVisible();
  await expect(links.locator("summary")).toHaveText("本轮已读取的关联群消息 · 2 条");
  await expect(card.getByText(incomplete,{exact:true})).toBeVisible();
  await expect(shown.first()).not.toBeVisible();
  const before=remoteReads.length;
  await links.locator("summary").press("Enter");
  await expect(shown).toHaveText(["A 发送通知","A 等待提醒"]);
  await expect(shown.first()).toBeVisible();
  await expect(links.getByRole("button")).toHaveCount(0);
  assert.ok(await links.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  if(process.env.TEAM_ATTEMPT_SCREENSHOT)await links.screenshot({path:process.env.TEAM_ATTEMPT_SCREENSHOT});
  assert.ok(remoteReads.slice(before).every(x=>x==="A"));
  assert.equal(historyReads,0);
  await team.getByRole("button",{name:"读取更早消息",exact:true}).click();
  const previousEvidence=["A 上轮历史消息","A 发送通知","A 等待提醒"];
  await expect(shown).toHaveText(previousEvidence);
  await expect(links.locator("summary")).toHaveText("本轮已读取的关联群消息 · 3 条");
  await expect(card.getByText(incomplete,{exact:true})).toHaveCount(0);
  advanced=true;
  const current=team.locator(".team-attempt").filter({has:page.getByText("下一轮合成执行",{exact:true})});
  await expect(current.getByText("本轮已读取的关联群消息 · 0 条",{exact:true})).toBeVisible({timeout:10000});
  await expect(current.getByText(incomplete,{exact:true})).toBeVisible();
  await expect(current.locator(".team-attempt-messages")).toHaveCount(0);
  await expect(links.locator("summary")).toHaveText("本轮已读取的关联群消息 · 3 条");
  await expect(shown).toHaveText(previousEvidence);
  await expect(shown.first()).toBeVisible();
  await picker.selectOption("B");
  await expect(team.getByRole("button",{name:"读取更早消息",exact:true})).toBeVisible();
  await expect(links.locator("summary")).toBeVisible();
  await expect(links.locator("summary")).toHaveText("本轮已读取的关联群消息 · 2 条");
  await expect(shown.first()).not.toBeVisible();
  await links.locator("summary").press("Enter");
  await expect(shown).toHaveText(["B 发送通知","B 等待提醒"]);
  await expect(shown.first()).toBeVisible();
  assert.equal(historyReads,2);
  const activation=team.getByRole("region",{name:"持续协作",exact:true}).locator("details").filter({hasText:"最近激活事件"});
  await activation.getByText("最近激活事件",{exact:true}).press("Enter");
  await expect(activation).toContainText("暂无激活事件。");
  await picker.selectOption("A");
  await activation.getByText("最近激活事件",{exact:true}).press("Enter");
  const filter=activation.getByRole("combobox",{name:"激活事件状态",exact:true});
  const rows=activation.locator("p:not([role])");
  const coverage=activation.getByRole("status");
  await expect(coverage).toHaveText("本次读取 21 条激活事件，最多显示最近 20 条。");
  await expect(rows).toHaveCount(20);
  for(const [state,wanted] of [["handled",15],["pending",2],["consumed",1],["expired",1],["unknown",1]]){
    await filter.selectOption(state);
    await expect(rows).toHaveCount(wanted);
  }
  await expect(rows).toHaveText(["合成小队成员 · 明确请求协调 · 未知状态"]);
  await expect(activation).not.toContainText(/fixture-activation-id|fixture-unknown/);
  automationStale=true;
  await team.getByRole("button",{name:"刷新工作",exact:true}).press("Enter");
  await expect(coverage).toHaveText("当前显示上次读取的激活事件。");
  await expect(rows).toHaveText(["合成小队成员 · 明确请求协调 · 未知状态"]);
  automationStale=false;
  await team.getByRole("button",{name:"刷新工作",exact:true}).press("Enter");
  await expect(coverage).toHaveText("本次读取 21 条激活事件，最多显示最近 20 条。");
  await expect(filter).toHaveValue("unknown");
  assert.ok(await activation.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  assert.equal(historyReads,2);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamAttemptMessages};
