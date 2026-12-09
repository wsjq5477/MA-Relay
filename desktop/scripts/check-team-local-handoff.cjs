const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTeamLocalHandoff(browser,url){
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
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
  async function select(id){await current.selectOption(id);await draft.locator("summary").press("Enter");await expect(field).toBeEditable();}
  await select(a.runId);
  await expect(field).toHaveAccessibleDescription("本机暂无草稿。");
  await field.fill("甲的草稿");
  await expect(field).toHaveAccessibleDescription("尚未保存。");
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key(d1,a.runId)),null);
  await save.press("Enter");
  await expect(draft.getByRole("status")).toHaveText("已保存到本机。");
  await select(b.runId);
  await expect(field).toHaveValue("");
  await field.fill("乙的草稿");
  await save.press("Enter");
  await select(a.runId);
  await expect(field).toHaveValue("甲的草稿");
  await expect(field).toHaveAccessibleDescription("已保存到本机。");
  await field.fill("仅编辑，不自动保存");
  outage=true;
  await expect(field).toHaveAttribute("readonly","");
  await expect(save).toBeDisabled();
  await expect(clear).toBeDisabled();
  await expect(draft.getByRole("status")).toContainText("暂时只读");
  assert.equal(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),key(d1,a.runId))).text,"甲的草稿");
  outage=false;
  await expect(field).toBeEditable();
  directory=d2;
  await expect(current).toHaveValue("");
  await select(a.runId);
  await expect(field).toHaveValue("");
  directory=d1;
  await expect(current).toHaveValue("");
  await select(a.runId);
  await expect(field).toHaveValue("甲的草稿");
  await clear.press("Enter");
  await expect(field).toHaveValue("");
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key(d1,a.runId)),null);
  assert.equal(JSON.parse(await page.evaluate(k=>localStorage.getItem(k),key(d1,b.runId))).text,"乙的草稿");
  assert.deepEqual(unplanned,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamLocalHandoff};
