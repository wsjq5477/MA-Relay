const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkMachinePins(browser,url) {
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const origin=new URL(url).origin, unexpected=[],errors=[];
 const make=(n)=>({machineId:"pin-fixture-"+n,name:n===1||n===2?"同名机器":"测试机 "+n,kind:"windows",platform:"win32",online:true});
 const allMachines=[1,2,3,4,5].map(make), d1="E:\\Machine-Pins-1",d2="E:\\Machine-Pins-2";
 let directory=d1, mode="valid";
 const key=(d)=>"agentbridge.machine-pins.v1:"+JSON.stringify(d);
 const read=()=>page.evaluate(k=>localStorage.getItem(k),key(directory));
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const rq=route.request(),u=new URL(rq.url());if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=rq.postDataJSON();let result;
   if(method==="snapshot"){
    if(mode==="stale")return route.fulfill({json:{ok:false,error:{code:"BACKEND_UNAVAILABLE",message:"fixture"}}});
    const machines=mode==="missing"?allMachines.filter(m=>m.machineId!==make(2).machineId):mode==="duplicate"?[...allMachines,make(2)]:allMachines;
    result={directory,configured:true,machines,nodes:[],agents:{items:[],revision:1,connected:true},tasks:[],conversations:[]};
   }
   if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method+":"+params.op);return route.abort();
  });
  const tabs=page.locator(".inventory-toolbar .machine-tabs");
  const summary=page.locator(".inventory-toolbar .machine-pins > summary");
  const open=async()=>{await page.goto(url);await summary.press("Enter");};
  const group=page.getByRole("group",{name:"固定机器",exact:true});
  const choose=group.getByRole("button",{name:/同名机器 \(pin-fixture-2\)/});
  const toggle=group.getByRole("button",{name:"固定当前机器",exact:true});
  const refresh=()=>page.getByRole("button",{name:"刷新数据",exact:true}).press("Enter");
  await open();
  await tabs.getByRole("button",{name:"同名机器",exact:true}).nth(1).press("Enter");
  await toggle.press("Enter");
  assert.deepEqual(JSON.parse(await read()),[make(2).machineId]);
  await tabs.getByRole("button",{name:"全部机器",exact:true}).press("Enter");
  await choose.press("Enter");
  await expect(tabs.getByRole("button",{name:"同名机器",exact:true}).nth(1)).toHaveAttribute("aria-pressed","true");
  mode="missing"; await refresh();
  await expect(group.getByRole("button",{name:/已不在机器清单/})).toBeDisabled();
  mode="duplicate"; await refresh();
  await expect(group.getByRole("button",{name:/机器 ID 重复/})).toBeDisabled();
  mode="stale"; await refresh();
  await expect(group.getByRole("button",{name:/等待机器清单/})).toBeDisabled();
  mode="valid"; await refresh();
  await expect(choose).toBeEnabled();
  directory=d2;await open();
  await expect(choose).toHaveCount(0);
  directory=d1;await open();
  await expect(choose).toBeEnabled();
  await page.evaluate(k=>localStorage.setItem(k,"bad-storage"),key(d1));
  await page.reload();
  await expect(page.getByText("固定机器存储不可用",{exact:true})).toBeVisible();
  assert.equal(await read(),"bad-storage");
  assert.deepEqual(unexpected,[]); assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkMachinePins};
