const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkGraphNeighborLens(browser,url) {
 const page=await browser.newPage({viewport:{width:390,height:800},serviceWorkers:"block"});
 const origin=new URL(url).origin, calls=[],errors=[];
 const m=(id,name)=>({machineId:id,name,kind:"windows",platform:"win32",online:true});
 const a=m("lens-m-a","源机器"),b=m("lens-m-b","目标机器");
 const n=(id,machine,name)=>({nodeId:id,machineId:machine.machineId,name,adapter:"codex",available:true,online:true,connected:true,workspace:"",capabilities:{execute:true}});
 const nodeA=n("lens-a",a,"同名"),nodeB=n("lens-b",b,"同名"),nodeC=n("lens-c",b,"未授权节点");
 const directory="E:\\Synthetic-Graph-Lens";let mode="current";
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const rq=route.request(),u=new URL(rq.url()); if(u.origin!==origin){calls.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=rq.postDataJSON();let result;
   if(method==="snapshot"){
    if(mode==="offline")return route.fulfill({json:{ok:false,error:{code:"BACKEND_UNAVAILABLE",message:"fixture"}}});
    const nodes=mode==="duplicate"?[nodeA,nodeB,nodeC,{...nodeB,machineId:a.machineId}]:mode==="moved"?[nodeA,{...nodeB,machineId:a.machineId},nodeC]:[nodeA,nodeB,nodeC];
    result={directory,configured:true,machines:[a,b],nodes,agents:{items:[],revision:1,connected:true},tasks:[],conversations:[],
    collaboration:{leaderId:"lens-a",memberIds:mode==="saved-removed"?[]:["lens-b"],revision:mode==="saved-removed"?2:1}};
   }
   if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:7,groups:{[a.machineId]:{x:60,y:65},[b.machineId]:{x:300,y:80}},nodes:{"lens-a":{x:30,y:60},"lens-b":{x:35,y:70},"lens-c":{x:40,y:180}},viewport:{x:45,y:45,zoom:0.85}};
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   calls.push(method+":"+params.op);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"关系与授权",exact:true}).press("Enter");
  await page.getByText("已保存授权列表",{exact:true}).press("Enter");
  await page.getByText("按节点查看授权方向",{exact:true}).press("Enter");
  const panel=page.getByRole("region",{name:"已保存的直接关系",exact:true});
  const picker=panel.getByRole("combobox",{name:"查看节点",exact:true});
  const refresh=()=>page.getByRole("button",{name:"刷新数据",exact:true}).press("Enter");
  await picker.selectOption("lens-a");
  await expect(panel.getByRole("listitem")).toHaveText("目标机器 / 同名 (lens-b)");
  await picker.selectOption("lens-b");
  await expect(panel.getByRole("listitem")).toHaveText("源机器 / 同名 (lens-a)");
  await picker.selectOption("lens-c");
  await expect(panel.getByRole("listitem")).toHaveCount(0);
  await picker.selectOption("lens-a");
  mode="moved";await refresh();
  await expect(panel.getByRole("listitem")).toContainText("无法核对节点与机器");
  mode="duplicate";await refresh();
  await expect(panel.getByRole("listitem")).toHaveAttribute("aria-disabled","true");
  mode="offline";await refresh();
  await expect(picker).toBeDisabled();
  await expect(panel).toContainText("当前快照未验证");
  mode="saved-removed";await refresh();
  await expect(panel.getByRole("listitem")).toHaveCount(0);
  assert.ok(await panel.evaluate(x=>x.scrollWidth<=x.clientWidth+1));
  assert.deepEqual(calls,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkGraphNeighborLens};
