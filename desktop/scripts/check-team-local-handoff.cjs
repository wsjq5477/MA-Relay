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
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  const current=page.getByRole("combobox",{name:"当前工作",exact:true});
  const draft=page.locator(".team-local-handoff");
  const field=draft.getByRole("textbox",{name:"本机交接备注",exact:true});
  const save=draft.getByRole("button",{name:"保存到本机",exact:true});
  const clear=draft.getByRole("button",{name:"清除本机草稿",exact:true});
  const recover=draft.getByText("查看并手动复制已保存的备注",{exact:true});
  const savedField=draft.getByRole("textbox",{name:"已保存的交接备注",exact:true});
  async function select(id){await current.selectOption(id);await draft.locator(":scope > summary").press("Enter");await expect(field).toBeEditable();}
  await select(a.runId);
  await expect(field).toHaveAccessibleDescription("本机暂无草稿。");
  await field.fill("甲的草稿");
  await expect(field).toHaveAccessibleDescription("尚未保存。");
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key(d1,a.runId)),null);
  await save.press("Enter");
  await expect(draft.getByRole("status")).toHaveText("已保存到本机。");
  await select(b.runId);
  await expect(field).toHaveValue("");
  await expect(recover).toHaveCount(0);
  await field.fill("乙的草稿");
  await save.press("Enter");
  await select(a.runId);
  await expect(field).toHaveValue("甲的草稿");
  await expect(field).toHaveAccessibleDescription("已保存到本机。");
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
  const newer=JSON.stringify({version:1,text:"另一标签页的草稿"});
  await compete(newer);
  await expect(field).toHaveAccessibleDescription("尚未保存。");
  await save.press("Enter");
  await expect(keep).toBeVisible();
  await expect(field).toHaveValue("仅编辑，不自动保存");
  await expect(savedField).toHaveValue("另一标签页的草稿");
  assert.equal(await readDraft(),newer);
  outage=true;
  await expect(field).toHaveAttribute("readonly","");
  await expect(save).toBeDisabled();
  await expect(clear).toBeDisabled();
  await expect(draft.getByRole("status")).toContainText("暂时只读");
  await expect(recover).toHaveCount(0);
  await expect(keep).toHaveCount(0);
  await expect(load).toHaveCount(0);
  assert.equal(await readDraft(),newer);
  outage=false;
  await expect(field).toBeEditable();
  await expect(field).toHaveValue("仅编辑，不自动保存");
  await keep.press("Enter");
  await expect(field).toHaveValue("仅编辑，不自动保存");
  assert.equal(await readDraft(),newer);
  await save.press("Enter");
  await expect(draft.getByRole("status")).toHaveText("已保存到本机。");
  assert.equal(JSON.parse(await readDraft()).text,"仅编辑，不自动保存");
  directory=d2;
  await expect(current).toHaveValue("");
  await select(a.runId);
  await expect(field).toHaveValue("");
  await expect(recover).toHaveCount(0);
  directory=d1;
  await expect(current).toHaveValue("");
  await select(a.runId);
  await expect(field).toHaveValue("仅编辑，不自动保存");
  const newest=JSON.stringify({version:1,text:"再次更新的草稿"});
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
  assert.equal(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),key(d1,b.runId))).text,"乙的草稿");
  assert.deepEqual(unplanned,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await context.close();}
}
module.exports={checkTeamLocalHandoff};
