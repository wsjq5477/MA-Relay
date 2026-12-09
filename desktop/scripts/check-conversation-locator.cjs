const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
const token=(machine,session,node)=>JSON.stringify(["ma-relay-audit/v1",machine,session,node]);
async function checkConversationLocator(browser,url){
  const origin=new URL(url).origin;
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
  const ma=(machineId,name)=>({machineId,name,online:true,kind:"windows",platform:"win32"});
  const a=ma("locator-a","定位码机器甲"),b=ma("locator-b","定位码机器乙");
  const session=(machineId,conversationId,nodeId,title,extra={})=>({machineId,conversationId,nodeId,title,
    targetAgent:"fixture",items:[],turns:0,updatedAt:"2031-01-10T00:00:00Z",canContinue:false,...extra});
  const left=session(a.machineId,"same-id","left-node","甲原会话");
  const right=session(b.machineId,"same-id","right-node","乙原会话",{canContinue:true});
  const verification=session(b.machineId,"check-id","right-node","乙核对记录",{kind:"verification"});
  const code=token(b.machineId,right.conversationId,right.nodeId);
  let repeated=false,wrongDetail=false,stale=false,directory='';
  const reads=[],unexpected=[],errors=[];
  try{
    await page.addInitScript(()=>{
      window.fixtureLocatorClipboard=[];
      window.fixtureLocatorClipboardBlocked=false;
      Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async s=>{
        if(window.fixtureLocatorClipboardBlocked)throw Error("fixture clipboard unavailable");
        window.fixtureLocatorClipboard.push(s);
      }}});
    });
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
      if(u.pathname!=="/rpc")return route.continue();
      const {method,params={}}=req.postDataJSON();let result;
      if(method==="snapshot"&&stale)return route.fulfill({json:{ok:false,error:{code:"OFFLINE",message:"fixture offline"}}});
      if(method==="snapshot")result={directory,configured:true,machines:[a,b],nodes:[],
        agents:{revision:1,connected:true,items:[]},tasks:[],conversations:repeated?[left,right,verification,{...right,nodeId:"other-node",title:"乙 ID 多义"}]:[left,right,verification]};
      if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
      if(method==="ipc"&&params.op==="conversation"){
        reads.push([params.machineId,params.conversationId]);
        result=[left,right,verification].find(x=>x.machineId===params.machineId&&x.conversationId===params.conversationId);
        if(wrongDetail&&result?.machineId===b.machineId)result={...result,nodeId:"different-node",title:"不应展示的错误来源"};
      }
      if(method==="graphPending")result=[];
      if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
      if(result!==undefined)return route.fulfill({json:{ok:true,result}});
      unexpected.push(method);return route.abort();
    });
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button",{name:"会话审计",exact:true}).press("Enter");
    const app=page.locator(".workspace-conversations");
    const locator=app.locator(".conversation-locator");
    await locator.locator("summary").press("Enter");
    const input=locator.getByRole("textbox",{name:"粘贴会话定位码",exact:true});
    const button=locator.getByRole("button",{name:"打开对应会话审计",exact:true});
    await input.fill("https://fixture.invalid/not-a-token");
    await expect(locator).toContainText("定位码格式无效");
    await expect(button).toBeDisabled();
    await input.fill(code);
    await expect(button).toBeEnabled();
    assert.deepEqual(reads,[]);
    await page.locator(".machine-tabs").getByRole("button",{name:a.name,exact:true}).press("Enter");
    await expect(locator).toContainText("当前机器范围内没有这个会话");
    await expect(button).toBeDisabled();
    await page.locator(".machine-tabs").getByRole("button",{name:"全部机器",exact:true}).press("Enter");
    await input.fill(token(b.machineId,verification.conversationId,verification.nodeId));
    await expect(locator).toContainText("隐藏的连接验证记录");
    await expect(button).toBeDisabled();
    await input.fill(token(b.machineId,right.conversationId,"wrong-node"));
    await expect(locator).toContainText("Agent 来源与定位码不符");
    await expect(button).toBeDisabled();
    assert.deepEqual(reads,[]);
    await input.fill(code);
    await button.press("Enter");
    await expect(app.getByRole("heading",{name:"乙原会话",exact:true})).toBeVisible();
    await expect.poll(()=>reads.length).toBeGreaterThan(0);
    assert.ok(reads.every(([machine,id])=>machine===b.machineId&&id===right.conversationId));
    await expect(app.locator(".workspace-followup textarea")).toHaveCount(0);
    const copy=locator.getByRole("button",{name:"复制会话定位码",exact:true});
    await copy.press("Enter");
    assert.deepEqual(await page.evaluate(()=>window.fixtureLocatorClipboard),[code]);
    assert.ok(await locator.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
    const direct=app.getByRole("button",{name:"复制原会话定位码",exact:true});
    await expect(direct).toBeVisible();
    await direct.press("Enter");
    assert.deepEqual(await page.evaluate(()=>window.fixtureLocatorClipboard),[code,code]);
    await page.evaluate(()=>{window.fixtureLocatorClipboardBlocked=true;});
    await copy.press("Enter");
    await expect(locator.getByRole("textbox",{name:"当前所选会话定位码",exact:true})).toBeFocused();
    await expect(locator).toContainText("复制失败");
    const refresh=page.getByRole("button",{name:"刷新数据",exact:true});
    wrongDetail=true;
    await button.press("Enter");
    await expect(app).toContainText("详情来源与定位码不一致");
    await expect(direct).toHaveCount(0);
    await expect(app.getByRole("heading",{name:"不应展示的错误来源",exact:true})).toHaveCount(0);
    wrongDetail=false;
    stale=true;
    await refresh.press("Enter");
    await expect(locator).toContainText("当前会话快照不可确认");
    await expect(button).toBeDisabled();
    await expect(copy).toHaveCount(0);
    stale=false;
    repeated=true;
    await refresh.press("Enter");
    await expect(locator).toContainText("无法唯一定位");
    await expect(button).toBeDisabled();
    await expect(copy).toHaveCount(0);
    repeated=false;
    directory="E:/Synthetic/LocatorChangedDirectory";
    await refresh.press("Enter");
    await expect(locator.locator("summary")).toBeVisible();
    await expect(locator).not.toHaveAttribute("open","");
    await locator.locator("summary").press("Enter");
    await expect(input).toHaveValue("");
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkConversationLocator};
