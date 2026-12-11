const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTeamLocalHandoff(browser,url){
 const origin=new URL(url).origin,context=await browser.newContext({viewport:{width:390,height:850},serviceWorkers:"block"});
 const page=await context.newPage();
 const member={agentId:"draft-member",entryKey:"draft-fixture",name:"合成队员",kind:"mcp",role:"leader",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false};
 const run=(runId)=>({runId,name:"同名工作",state:"active",paused:false,teamId:"draft-team",goal:"合成目标",acceptance:"完结条件",charter:"",leaderId:member.agentId,memberIds:[member.agentId],revision:1});
 const a=run("local-draft-a"),b=run("local-draft-b"),runs=[a,b];
 const d1="E:\\Synthetic-Team-1",d2="E:\\Synthetic-Team-2";
 let directory=d1,outage=false;
 const unplanned=[],errors=[];
 const storagePrefix="agentbridge.team.handoff-draft.v1:";
 const key=(d,id)=>storagePrefix+JSON.stringify([d,id]);
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unplanned.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot")result={directory,configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
   if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
   if(method==="team.snapshot"){
    if(outage)return route.fulfill({json:{ok:false,error:{code:"BACKEND_UNAVAILABLE",message:"Synthetic outage"}}});
    result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs};
   }
   if(method==="team.refresh"){
    const current=runs.find(item=>item.runId===params.runId);
    if(current)result={run:current,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],workItems:[],handoffGrants:[],handoffs:[],acceptance:null};
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unplanned.push(method);return route.abort();
  });
  await page.clock.install();
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  const current=page.getByRole("combobox",{name:"当前工作",exact:true});
  const draft=page.locator(".team-local-handoff");
  const field=draft.getByRole("textbox",{name:"本机交接备注",exact:true});
  const save=draft.getByRole("button",{name:"保存到本机",exact:true});
  const clear=draft.getByRole("button",{name:"清除本机草稿",exact:true});
  const undoName="撤销上次本机更改";
  const undo=draft.getByRole("button",{name:undoName,exact:true});
  const summary=draft.locator(":scope > summary");
  const recover=draft.getByText("查看并手动复制已保存的备注",{exact:true});
  const savedField=draft.getByRole("textbox",{name:"已保存的交接备注",exact:true});
  async function select(id){await current.selectOption(id);await summary.press("Enter");await expect(field).toBeEditable();}
  await select(a.runId);
  await expect(field).toHaveAccessibleDescription("本机暂无草稿。");
  await field.fill("甲的草稿");
  await expect(field).toHaveAccessibleDescription("尚未保存。");
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key(d1,a.runId)),null);
  await save.press("Enter");
  await expect(draft.getByRole("status")).toHaveText("已保存到本机。");
  await expect(undo).toBeVisible();
  await field.fill("未保存的编辑");
  await expect(undo).toHaveCount(0);
  await field.fill("甲的草稿");
  await expect(undo).toBeVisible();
  assert.ok(await draft.evaluate(card=>card.scrollWidth<=card.clientWidth));
  await clear.focus();
  await page.keyboard.press("Tab");
  await expect(undo).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  await expect(draft.getByRole("status")).toHaveText("已撤销上次本机更改。");
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key(d1,a.runId)),null);
  await expect(undo).toHaveCount(0);
  await field.fill("甲的草稿");
  await save.press("Enter");
  await expect(undo).toBeVisible();
  await summary.press("Enter");
  await expect(undo).toBeHidden();
  await draft.locator("button").filter({hasText:undoName}).evaluate(button=>button.click());
  assert.equal(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),key(d1,a.runId))).text,"甲的草稿");
  await summary.press("Enter");
  await expect(undo).toBeVisible();
  await select(b.runId);
  await expect(field).toHaveValue("");
  await expect(recover).toHaveCount(0);
  await expect(undo).toHaveCount(0);
  await field.fill("乙的草稿");
  await save.press("Enter");
  await expect(undo).toBeVisible();
  await select(a.runId);
  await expect(field).toHaveValue("甲的草稿");
  await expect(field).toHaveAccessibleDescription("已保存到本机。");
  await expect(undo).toHaveCount(0);
  await field.fill("仅编辑，不自动保存");
  await page.evaluate(()=>{
   Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
    writeText:async()=>{throw new DOMException("Synthetic clipboard denial","NotAllowedError");},
   }});
   const focus=HTMLElement.prototype.focus;
   HTMLElement.prototype.focus=function(...args){
    if(!this.matches(".team-local-handoff textarea[readonly]"))focus.apply(this,args);
   };
  });
  await expect(field).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(save).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(clear).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(recover).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(savedField).toBeFocused();
  await expect(savedField).toHaveAttribute("readonly","");
  await page.keyboard.press("Control+a");
  const selection=await savedField.evaluate(input=>[input.value,input.selectionStart,input.selectionEnd]);
  assert.deepEqual(selection,["甲的草稿",0,"甲的草稿".length]);
  await expect(field).toHaveValue("仅编辑，不自动保存");
  await expect(field).toHaveAccessibleDescription("尚未保存。");
  const peer=await context.newPage();
  await peer.route("**/*",route=>route.fulfill({contentType:"text/html",body:""}));
  await peer.goto(`${origin}/handoff-draft-fixture`);
  const draftKey=key(d1,a.runId);
  const readDraft=()=>page.evaluate(k=>localStorage.getItem(k),draftKey);
  const compete=raw=>peer.evaluate(({k,raw})=>localStorage.setItem(k,raw),{k:draftKey,raw});
  const keep=draft.getByRole("button",{name:"保留当前编辑",exact:true});
  const load=draft.getByRole("button",{name:"载入并替换当前编辑",exact:true});
  const compare=draft.getByText("比较当前编辑和检测到的草稿",{exact:true});
  const edited=draft.getByRole("textbox",{name:"当前编辑",exact:true});
  const detected=draft.getByRole("textbox",{name:"检测到的已保存备注",exact:true});
  const newer=JSON.stringify({version:1,text:"另一标签页的草稿"});
  await compete(newer);
  await expect(field).toHaveAccessibleDescription("尚未保存。");
  await save.press("Enter");
  await expect(keep).toBeVisible();
  await expect(field).toHaveValue("仅编辑，不自动保存");
  await expect(recover).toHaveCount(0);
  await expect(detected).toHaveCount(0);
  await compare.press("Enter");
  await expect(edited).toHaveValue("仅编辑，不自动保存");
  await expect(detected).toHaveValue("另一标签页的草稿");
  assert.equal(await readDraft(),newer);
  outage=true;
  await expect(field).toHaveAttribute("readonly","");
  await expect(save).toBeDisabled();
  await expect(clear).toBeDisabled();
  await expect(draft.getByRole("status")).toContainText("暂时只读");
  await expect(recover).toHaveCount(0);
  await expect(compare).toHaveCount(0);
  await expect(keep).toHaveCount(0);
  await expect(load).toHaveCount(0);
  assert.equal(await readDraft(),newer);
  outage=false;
  await expect(field).toBeEditable();
  await expect(field).toHaveValue("仅编辑，不自动保存");
  const newerAgain=JSON.stringify({version:1,text:"另一标签页第二次保存的草稿"});
  await compete(newerAgain);
  await keep.press("Enter");
  await expect(field).toHaveValue("仅编辑，不自动保存");
  assert.equal(await readDraft(),newerAgain);
  await save.press("Enter");
  await expect(keep).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(detected).toHaveCount(0);
  await compare.press("Enter");
  await expect(edited).toHaveValue("仅编辑，不自动保存");
  await expect(detected).toHaveValue("另一标签页第二次保存的草稿");
  assert.equal(await readDraft(),newerAgain);
  await keep.press("Enter");
  await save.press("Enter");
  await expect(draft.getByRole("status")).toHaveText("已保存到本机。");
  assert.equal(JSON.parse(await readDraft()).text,"仅编辑，不自动保存");
  await expect(undo).toBeVisible();
  const sameText=JSON.stringify({text:"仅编辑，不自动保存",version:1});
  await undo.focus();
  await compete(sameText);
  await expect(undo).toHaveCount(0);
  await expect(keep).toBeVisible();
  await expect(field).toBeFocused();
  assert.equal(await readDraft(),sameText);
  await load.press("Enter");
  await expect(undo).toHaveCount(0);
  directory=d2;
  await expect(current).toHaveValue("");
  await select(a.runId);
  await expect(field).toHaveValue("");
  await expect(recover).toHaveCount(0);
  await expect(undo).toHaveCount(0);
  directory=d1;
  await expect(current).toHaveValue("");
  await select(a.runId);
  await expect(field).toHaveValue("仅编辑，不自动保存");
  await expect(undo).toHaveCount(0);
  const newest=JSON.stringify({text:"再次更新的草稿",version:1});
  await compete(newest);
  await clear.press("Enter");
  await expect(load).toBeVisible();
  await expect(field).toHaveValue("仅编辑，不自动保存");
  assert.equal(await readDraft(),newest);
  await load.press("Enter");
  await expect(field).toHaveValue("再次更新的草稿");
  assert.equal(await readDraft(),newest);
  await compete("{");
  await field.fill("仍在编辑");
  await save.press("Enter");
  await expect(draft.getByRole("status")).toContainText("无法核对本机草稿");
  await expect(field).toHaveValue("仍在编辑");
  assert.equal(await readDraft(),"{");
  await compete(newest);
  await clear.press("Enter");
  await expect(field).toHaveValue("");
  await expect(recover).toHaveCount(0);
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key(d1,a.runId)),null);
  await expect(undo).toBeVisible();
  await undo.press("Enter");
  await expect(field).toHaveValue("再次更新的草稿");
  await expect(field).toBeFocused();
  await expect(undo).toHaveCount(0);
  assert.equal(await readDraft(),newest);
  await clear.press("Enter");
  await expect(undo).toBeVisible();
  const late=JSON.stringify({version:1,text:"撤销前更新"});
  await undo.evaluate((button,{k,raw})=>{
   localStorage.setItem(k,raw);
   button.click();
  },{k:draftKey,raw:late});
  await expect(keep).toBeVisible();
  await expect(undo).toHaveCount(0);
  await expect(field).toHaveValue("");
  assert.equal(await readDraft(),late);
  await load.press("Enter");
  await clear.press("Enter");
  await expect(undo).toBeVisible();
  outage=true;
  await expect(field).toHaveAttribute("readonly","");
  await expect(undo).toHaveCount(0);
  assert.equal(await readDraft(),null);
  outage=false;
  await expect(field).toBeEditable();
  await expect(undo).toHaveCount(0);
  assert.equal(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),key(d1,b.runId))).text,"乙的草稿");
  const repeated="Repeat  line.\n旧   内容。\nRepeat line.\n保留   内容。";
  const markup=`<img src="/handoff-unexpected" data-handoff-probe="${"x".repeat(90)}">`;
  const changed=`Repeat line.\n保留 内容。\n${markup}`;
  await field.fill(repeated);
  await save.press("Enter");
  const reviewBaseline=await readDraft();
  assert.equal(JSON.parse(reviewBaseline).text,repeated);
  await field.fill(changed);
  const reveal=draft.getByRole("button",{name:"查看改动",exact:true});
  const changes=draft.getByRole("list",{name:"改动内容",exact:true});
  await expect(reveal).toBeVisible();
  await expect(changes).toHaveCount(0);
  await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now()+1000)));
  const requests=[];
  const recordRequest=req=>{
   // Background reads already queued before the clock paused may arrive during the assertion.
   if(req.url()===origin+"/rpc"&&req.method()==="POST"){
    let call; try{call=req.postDataJSON();}catch{}
    const {method,params={}}=call??{};
    if(params&&typeof params==="object"&&!Array.isArray(params)){
     const keys=Object.keys(params);
     if(keys.length===0&&["snapshot","graphPending","team.snapshot"].includes(method))return;
     if(method==="team.refresh"&&keys.length===1&&params.runId===a.runId)return;
    }
   }
   requests.push(req.url());
  };
  page.on("request",recordRequest);
  try{
   await reveal.press("Enter");
   await expect(changes).toBeVisible();
   assert.deepEqual(await changes.locator("li").allTextContents(),[
    "移除：旧   内容。",
    "移除：Repeat line.",
    `新增：${markup}`,
   ]);
   await expect(changes.locator("del")).toHaveCount(2);
   await expect(changes.locator("ins")).toHaveCount(1);
   await expect(changes.locator("[data-handoff-probe]")).toHaveCount(0);
   assert.ok(await draft.evaluate(card=>card.scrollWidth<=card.clientWidth));
   assert.equal(await readDraft(),reviewBaseline);
   await compete(newer);
   await expect(changes).toHaveCount(0);
   await expect(reveal).toHaveCount(0);
   await expect(field).toHaveValue(changed);
   assert.equal(await readDraft(),newer);
   assert.deepEqual(requests,[]);
  }finally{
   page.off("request",recordRequest);
   await page.clock.resume();
  }
  assert.deepEqual(unplanned,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await context.close();}
}
module.exports={checkTeamLocalHandoff};
