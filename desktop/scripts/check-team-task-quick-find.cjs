const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
const member={agentId:"dependency-owner",kind:"mcp",entryKey:"dependency-fixture",name:"回归成员",purpose:"模拟",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
const run={runId:"dependency-run",teamId:"fixture-team",name:"任务定位测试",goal:"本地",acceptance:"模拟",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
const item=(id,title,state,dependsOn=[])=>({workItemId:id,title,description:"合成描述",ownerId:member.agentId,kind:"delivery",dependsOn,state,revision:1,round:1,reports:[]});
async function checkTeamTaskQuickFind(browser,url){
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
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
    result={run,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],workItems:[
      item("accepted","已交付编译产物","completed"),item("wait","等待上板复验","review"),item("unknown","状态未明确的依赖","novel"),
      item("consumer","集成目标","waiting",["wait","missing","accepted","unknown"]),
    ],handoffGrants:[],handoffs:[],acceptance:null};
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  const team=page.locator(".team-workspace");await team.getByRole("combobox",{name:"当前工作"}).selectOption(run.runId);
  const card=team.getByRole("article",{name:"任务：集成目标"});
  const board=team.getByRole("region",{name:"任务板",exact:true});
  const search=board.getByRole("searchbox",{name:"搜索小队任务",exact:true});
  const cards=board.locator(".team-task:visible");
  await expect(cards).toHaveCount(4);
  const evidence=card.locator(".team-dependency-evidence");
  await evidence.locator("summary").press("Enter");
  await expect(evidence).toHaveAttribute("open","");
  await search.fill("等待上板");
  await expect(cards).toHaveCount(1);await expect(cards.first()).toContainText("等待上板复验");
  await search.fill("consumer");
  await expect(cards).toHaveCount(1);await expect(card).toBeVisible();
  await expect(card.locator(".team-dependency-evidence summary")).toContainText("4");
  await search.fill("fixture-private-search-no-match");
  await expect(cards).toHaveCount(0);
  await expect(board.getByText(/没有匹配|未找到匹配/).first()).toBeVisible();
  await search.press("Escape");
  await expect(cards).toHaveCount(4);
  await expect(search).toBeFocused();
  await expect(evidence).toHaveAttribute("open","");
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamTaskQuickFind};
