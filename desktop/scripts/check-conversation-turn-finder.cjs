const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkConversationTurnFinder(browser,url){
 const origin=new URL(url).origin;
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const errors=[],unplanned=[],reads=[];
 const machine=(machineId,name)=>({machineId,name,kind:"windows",platform:"win32",online:true});
 const a=machine("turn-finder-a","轮次机器甲"),b=machine("turn-finder-b","轮次机器乙");
 const c=machine("turn-finder-c","轮次机器丙");
 const id="same-recorded-conversation";
 const build=(m,title,length)=>({machineId:m.machineId,nodeId:"agent-for-"+m.machineId,conversationId:id,
  title,updatedAt:"2031-01-01T01:00:00.000Z",turns:length,canContinue:false,items:Array.from({length},(_,index)=>{
    const turn=index+1, taskId="fixture-task-"+turn, canLocate=turn!==26;
    return {taskId,requestId:canLocate?"fixture-request-"+turn:"",executionId:canLocate?"fixture-execution-"+turn:"",
      conversationId:id,machineId:m.machineId,turn,status:"succeeded",
      message:turn<=26||turn>=length-1?"同一条关键词":"合成问题 "+turn,
      result:{message:"回执："+m.machineId+" / "+turn},updatedAt:"2031-01-01T01:00:00.000Z"};
  })});
 const first=build(a,"甲的原会话",118),second=build(b,"乙的原会话",2);
 const empty=build(c,"丙的原会话",1);
 empty.items[0].turn=0;
 empty.items[0].message="";
 empty.items[0].result.message=" ";
 first.items[25].turn=25;
 first.items[26].result.message="";
 first.items[26].lastSummary="仅用于显示的摘要";
 const duplicate=first.items[39];
 first.items[40]={...first.items[40],taskId:duplicate.taskId,
  requestId:duplicate.requestId,executionId:duplicate.executionId};
 const conversations=[first,second,empty];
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
     reads.push([params.machineId,params.conversationId,JSON.stringify(params)]);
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
  const role=finder.getByRole("combobox",{name:"搜索范围",exact:true});
  await expect(role).toHaveValue("both");
  const scope=finder.getByText(/^仅搜索已加载内容。/);
  await expect(scope).toContainText(/已加载轮次 1–25、27–118。.*已加载编号之间有间隔。/);
  assert.ok(reads.length>0);
  assert.ok(reads.every(([machineId,conversationId])=>machineId===a.machineId&&conversationId===id));
  const readsBeforeSearch=reads.slice();
  await input.fill(" 同一条关键词 ");
  const result=finder.getByRole("list",{name:"匹配轮次"}).getByRole("button");
  await expect(result).toHaveCount(25);
  await expect(input).toBeFocused();
  const status=finder.getByRole("status");
  await expect(status).toContainText("27 条可定位，1 条匹配无法唯一定位");
  await expect(status).toContainText("当前显示第 1 至 25 条匹配结果");
  const navigation=finder.getByRole("group",{name:"匹配轮次分页",exact:true});
  const previous=navigation.getByRole("button",{name:"上一页",exact:true});
  const next=navigation.getByRole("button",{name:"下一页",exact:true});
  await expect(previous).toHaveAttribute("aria-disabled","true");
  await next.press("Enter");
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute("aria-disabled","true");
  await expect(result).toHaveText(["第 117 轮 · 记录 117 · 问题","第 118 轮 · 记录 118 · 问题"]);
  await expect(status).toContainText("当前显示第 26 至 28 条匹配结果");
  await expect(finder.getByRole("listitem").first()).toHaveText("第 25 轮 · 记录 26 · 问题 · 无法唯一定位");
  for(const control of [previous,next,result.first(),result.last()]){
   const bounds=await control.evaluate(element=>{
    const {left,right}=element.getBoundingClientRect();
    return {left,right,width:window.innerWidth};
   });
   assert.equal(bounds.width,390);
   assert.ok(bounds.left>=0&&bounds.right<=bounds.width,JSON.stringify(bounds));
  }
  await page.keyboard.press("Tab");
  await expect(result.first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(turns.nth(116)).toBeFocused();
  await expect(turns.nth(116)).toContainText("回执：turn-finder-a / 117");
  await page.keyboard.press("Escape");
  await expect(result.first()).toBeFocused();
  await expect(status).toContainText("当前显示第 26 至 28 条匹配结果");
  await page.keyboard.press("ArrowDown");
  await expect(result.last()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(turns.nth(117)).toBeFocused();
  await expect(turns.nth(117)).toContainText("回执：turn-finder-a / 118");
  await page.keyboard.press("Escape");
  await expect(result.last()).toBeFocused();
  await expect(result.last()).toBeInViewport();
  await expect(input).toHaveValue(" 同一条关键词 ");
  await expect(status).toContainText("当前显示第 26 至 28 条匹配结果");
  await page.keyboard.press("ArrowDown");
  await expect(result.last()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(result.first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(result.last()).toHaveText("第 25 轮 · 记录 25 · 问题");
  await expect(result.last()).toBeFocused();
  await expect(status).toContainText("当前显示第 1 至 25 条匹配结果");
  await page.keyboard.press("ArrowDown");
  await expect(result.first()).toBeFocused();
  await expect(result.first()).toHaveText("第 117 轮 · 记录 117 · 问题");
  await expect(input).toHaveValue(" 同一条关键词 ");
  await expect(status).toContainText("当前显示第 26 至 28 条匹配结果");
  await previous.press("Enter");
  await expect(result).toHaveCount(25);
  await result.first().press("Enter");
  await expect(turns.first()).toBeFocused();
  await expect(turns.first()).toContainText("回执：turn-finder-a / 1");
  await next.press("Enter");
  await expect(status).toContainText("当前显示第 26 至 28 条匹配结果");
  await role.press("ArrowDown");
  await expect(role).toHaveValue("question");
  await expect(role).toBeFocused();
  await expect(status).toContainText("当前显示第 1 至 25 条匹配结果");
  await role.press("ArrowDown");
  await expect(role).toHaveValue("answer");
  await expect(role).toBeFocused();
  await expect(input).toHaveValue(" 同一条关键词 ");
  await expect(status).toHaveText("已加载内容中没有匹配。");
  await expect(result).toHaveCount(0);
  await expect(scope).toContainText("1 条已加载记录没有可搜索的原始回答。");
  await input.fill("仅用于显示的摘要");
  await expect(status).toHaveText("已加载内容中没有匹配。");
  await expect(result).toHaveCount(0);
  await input.fill("回执：turn-finder-a / 117");
  await expect(result).toHaveText(["第 117 轮 · 记录 117 · 回答"]);
  await expect(input).toBeFocused();
  await result.first().press("Enter");
  await expect(turns.nth(116)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(result.first()).toBeFocused();
  await role.press("Home");
  await expect(role).toHaveValue("both");
  await input.fill("仅用于显示的摘要");
  await expect(result).toHaveCount(1);
  await input.fill("turn-finder-a / 26");
  await expect(status).toHaveText("已加载内容中 0 条可定位，1 条匹配无法唯一定位");
  await expect(result).toHaveCount(0);
  await expect(finder.getByRole("listitem")).toHaveText("第 25 轮 · 记录 26 · 回答 · 无法唯一定位");
  await input.fill("合成问题 40");
  await expect(status).toHaveText("已加载内容中 0 条可定位，1 条匹配无法唯一定位");
  await expect(result).toHaveCount(0);
  await expect(finder.getByRole("listitem")).toHaveText("第 40 轮 · 记录 40 · 问题 · 无法唯一定位");
  await input.fill("不存在的关键词");
  await expect(status).toHaveText("已加载内容中没有匹配。");
  await expect(turns).toHaveCount(118);
  const mode=finder.getByRole("button",{name:"按轮次编号查找",exact:true});
  const ordinal=finder.getByRole("textbox",{name:"轮次编号",exact:true});
  const direct=finder.getByRole("button",{name:/^定位第 \d+ 轮$/});
  await expect(mode).toHaveAttribute("aria-pressed","false");
  await expect(ordinal).toHaveCount(0);
  const existingReads=new Set(reads.map(([, , request])=>request));
  await mode.press("Enter");
  await expect(mode).toHaveAttribute("aria-pressed","true");
  await expect(input).toHaveCount(0);
  for(const [value,message] of [
   ["1e2","请输入正整数轮次编号。"],
   ["9007199254740992","请输入正整数轮次编号。"],
   ["26","第 26 轮未加载。"],
   ["25","第 25 轮的编号重复，无法唯一定位。"],
   ["40","第 40 轮的原记录标识重复，无法唯一定位。"],
  ]){
   await ordinal.fill(value);
   await expect(status).toHaveText(message);
   await expect(direct).toHaveCount(0);
  }
  await ordinal.fill("117");
  await expect(direct).toHaveText("定位第 117 轮");
  await ordinal.press("Enter");
  await expect(ordinal).toBeFocused();
  for(const control of [mode,ordinal,direct]){
   const bounds=await control.boundingBox();
   assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=390,JSON.stringify(bounds));
  }
  await page.keyboard.press("Tab");
  await expect(direct).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(turns.nth(116)).toBeFocused();
  await expect(turns.nth(116)).toContainText("回执：turn-finder-a / 117");
  await page.keyboard.press("Escape");
  await expect(direct).toBeFocused();
  await mode.press("Enter");
  await expect(input).toHaveValue("不存在的关键词");
  await expect(role).toHaveValue("both");
  assert.ok(reads.every(([, , request])=>existingReads.has(request)));
  await input.fill(" 同一条关键词 ");
  await result.first().press("Enter");
  await expect(turns.first()).toBeFocused();
  assert.deepEqual(reads.slice(0,readsBeforeSearch.length),readsBeforeSearch);
  assert.ok(reads.slice(readsBeforeSearch.length).every(([machineId,conversationId])=>machineId===a.machineId&&conversationId===id)); // The mounted conversation may poll its existing source.
  await list.getByRole("button",{name:/乙的原会话/}).press("Enter");
  await expect(turns).toHaveCount(2);
  await turns.first().focus();
  await page.keyboard.press("Escape");
  await expect(turns.first()).toBeFocused();
  await finder.locator("summary").press("Enter");
  await expect(input).toHaveValue("");
  await expect(scope).toContainText(/已加载轮次 1–2。.*已加载编号之间无间隔。/);
  await input.fill("同一条关键词");
  await expect(navigation).toHaveCount(0);
  await result.first().press("Enter");
  await expect(turns.first()).toBeFocused();
  await expect(turns.first()).toContainText("回执：turn-finder-b / 1");
  await page.keyboard.press("Escape");
  await expect(result.first()).toBeFocused();
  await expect(input).toHaveValue("同一条关键词");
  assert.ok(reads.some(([machineId,conversationId])=>machineId===b.machineId&&conversationId===id));
  await list.getByRole("button",{name:/丙的原会话/}).press("Enter");
  await expect(turns).toHaveCount(1);
  await finder.locator("summary").press("Enter");
  await input.fill("同一条关键词");
  await expect(status).toHaveText("当前没有已加载的问题或回答可供搜索。");
  await expect(result).toHaveCount(0);
  await role.press("End");
  await expect(role).toHaveValue("answer");
  await expect(role).toBeFocused();
  await expect(status).toHaveText("当前没有已加载的原始回答可供搜索。");
  await mode.press("Enter");
  await expect(ordinal).toHaveValue("");
  await ordinal.fill("117");
  await expect(finder.getByText(/^仅查找已加载的轮次编号。/)).toContainText("1 条已加载记录的轮次编号未知。");
  await expect(status).toHaveText("无法确认第 117 轮是否已加载，部分已加载记录的轮次编号未知。");
  await expect(direct).toHaveCount(0);
  assert.ok(reads.some(([machineId,conversationId])=>machineId===c.machineId&&conversationId===id));
  const [originalFirst,originalSecond]=first.items;
  first.items.splice(0,2,{...originalSecond,turn:1},{...originalFirst,turn:2});
  await page.reload();
  await page.locator(".sidebar").getByRole("button",{name:"会话审计",exact:true}).press("Enter");
  await list.getByRole("button",{name:/甲的原会话/}).press("Enter");
  await expect(turns).toHaveCount(118);
  await finder.locator("summary").press("Enter");
  await input.fill(" 同一条关键词 ");
  await result.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(result.nth(1)).toHaveText("第 2 轮 · 记录 2 · 问题");
  await expect(result.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(turns.nth(1)).toBeFocused();
  await expect(turns.nth(1)).toContainText("回执：turn-finder-a / 1");
  await page.keyboard.press("Escape");
  await expect(result.nth(1)).toBeFocused();
  await expect(input).toHaveValue(" 同一条关键词 ");
  assert.deepEqual(unplanned,[]);
  assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkConversationTurnFinder};
