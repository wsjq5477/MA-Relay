const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkConversationTurnFinder(browser,url){
 const origin=new URL(url).origin;
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const errors=[],unplanned=[],reads=[];
 const machine=(machineId,name)=>({machineId,name,kind:"windows",platform:"win32",online:true});
 const a=machine("turn-finder-a","轮次机器甲"),b=machine("turn-finder-b","轮次机器乙");
 const id="same-recorded-conversation";
 const build=(m,title,length)=>({machineId:m.machineId,nodeId:"agent-for-"+m.machineId,conversationId:id,
  title,updatedAt:"2031-01-01T01:00:00.000Z",turns:length,canContinue:false,items:Array.from({length},(_,index)=>{
    const turn=index+1, taskId="fixture-task-"+turn;
    return {taskId,requestId:"fixture-request-"+turn,executionId:"fixture-execution-"+turn,
      conversationId:id,machineId:m.machineId,turn,status:"succeeded",
      message:turn<=25||turn===length?"同一条关键词":"合成问题 "+turn,
      result:{message:"回执："+m.machineId+" / "+turn},updatedAt:"2031-01-01T01:00:00.000Z"};
  })});
 const first=build(a,"甲的原会话",118),second=build(b,"乙的原会话",2);
 const conversations=[first,second];
 const listed=conversations.map(({items,...row})=>row);
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unplanned.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="snapshot")result={directory:"",configured:true,machines:[a,b],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:listed};
   if(method==="ipc"&&params.op==="conversation"){
     reads.push([params.machineId,params.conversationId]);
     result=conversations.find(c=>c.machineId===params.machineId&&c.conversationId===params.conversationId);
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unplanned.push(method+":"+ (params.op||""));return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"会话审计",exact:true}).press("Enter");
  const list=page.locator(".workspace-conversation-choices");
  await list.getByRole("button",{name:/甲的原会话/}).press("Enter");
  const finder=page.locator(".conversation-turn-finder");
  const turns=page.locator(".workspace-turns .workspace-turn");
  await expect(turns).toHaveCount(118);
  await finder.locator("summary").press("Enter");
  const input=finder.getByRole("searchbox",{name:"搜索当前会话文字",exact:true});
  assert.ok(reads.length>0);
  assert.ok(reads.every(([machineId,conversationId])=>machineId===a.machineId&&conversationId===id));
  const readsBeforeSearch=reads.slice();
  await input.fill(" 同一条关键词 ");
  const result=finder.getByRole("list",{name:"匹配轮次"}).getByRole("button");
  await expect(result).toHaveCount(25);
  const navigation=finder.getByRole("group",{name:"匹配轮次导航",exact:true});
  await navigation.getByRole("button",{name:"定位最后一个匹配轮次",exact:true}).press("Enter");
  await expect(turns.nth(117)).toBeFocused();
  await expect(turns.nth(117)).toContainText("回执：turn-finder-a / 118");
  await navigation.getByRole("button",{name:"定位第一个匹配轮次",exact:true}).press("Enter");
  await expect(turns.first()).toBeFocused();
  await expect(turns.first()).toContainText("回执：turn-finder-a / 1");
  await expect(turns).toHaveCount(118);
  assert.deepEqual(reads.slice(0,readsBeforeSearch.length),readsBeforeSearch);
  assert.ok(reads.slice(readsBeforeSearch.length).every(([machineId,conversationId])=>machineId===a.machineId&&conversationId===id)); // The mounted conversation may poll its existing source.
  await list.getByRole("button",{name:/乙的原会话/}).press("Enter");
  await expect(turns).toHaveCount(2);
  await finder.locator("summary").press("Enter");
  await expect(input).toHaveValue("");
  await input.fill("同一条关键词");
  await result.first().press("Enter");
  await expect(turns.first()).toBeFocused();
  await expect(turns.first()).toContainText("回执：turn-finder-b / 1");
  assert.ok(reads.some(([machineId,conversationId])=>machineId===b.machineId&&conversationId===id));
  assert.deepEqual(unplanned,[]);
  assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkConversationTurnFinder};
