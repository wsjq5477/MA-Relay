const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkMachinePins(browser,url) {
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const origin=new URL(url).origin, unexpected=[],errors=[];
 const make=(n)=>({machineId:"pin-fixture-"+n,name:n===1||n===2?"同名机器":"测试机 "+n,kind:"windows",platform:"win32",online:true});
 const allMachines=[1,2,3,4,5].map(make), d1="E:\\Machine-Pins-1",d2="E:\\Machine-Pins-2";
 const pinnedId=make(2).machineId, replacement={...make(6),name:make(2).name};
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
    let machines=allMachines;
    if(mode==="missing"||mode==="same-name"){
     machines=allMachines.filter(m=>m.name!==replacement.name);
     if(mode==="same-name")machines.push(replacement);
    }
    if(mode==="duplicate")machines=[...allMachines,make(2)];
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
  const all=tabs.getByRole("button",{name:"全部机器",exact:true});
  const missing=group.getByRole("button",{name:`${pinnedId} (已不在当前机器清单)`,exact:true});
  const unknown=group.getByRole("button",{name:`${pinnedId} (机器清单未更新，状态未知)`,exact:true});
  const sameName=group.getByRole("button",{name:`${pinnedId} (原 ID 已不在当前机器清单，发现同名机器（ID 不同）)`,exact:true});
  const toggle=group.getByRole("button",{name:"固定当前机器",exact:true});
  const refresh=()=>page.getByRole("button",{name:"刷新数据",exact:true}).press("Enter");
  const guidance=group.getByText("待确认项会继续保留。如不再需要，请使用对应的「取消固定」。",{exact:true});
  await open();
  await expect(summary).toHaveText("常用机器");
  await tabs.getByRole("button",{name:"同名机器",exact:true}).nth(1).press("Enter");
  await toggle.press("Enter");
  const otherId=make(3).machineId;
  await tabs.getByRole("button",{name:make(3).name,exact:true}).press("Enter");
  await toggle.press("Enter");
  await expect(summary).toHaveText("常用机器（可选 2，待确认 0）");
  await expect(guidance).toHaveCount(0);
  const stored=await read();
  assert.deepEqual(JSON.parse(stored),[pinnedId,otherId]);
  await all.press("Enter");
  await choose.press("Enter");
  await expect(tabs.getByRole("button",{name:"同名机器",exact:true}).nth(1)).toHaveAttribute("aria-pressed","true");
  await all.press("Enter");
  mode="missing"; await refresh();
  await expect(missing).toBeDisabled();
  await expect(summary).toHaveText("常用机器（可选 1，待确认 1）");
  await expect(guidance).toBeVisible();
  mode="same-name"; await refresh();
  await expect(sameName).toBeDisabled();
  await expect(sameName).toHaveAttribute("aria-pressed","false");
  await sameName.scrollIntoViewIfNeeded();
  const box=await sameName.boundingBox();
  assert.ok(box);
  await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
  await expect(all).toHaveAttribute("aria-pressed","true");
  await expect(tabs.getByRole("button",{name:replacement.name,exact:true})).toHaveAttribute("aria-pressed","false");
  mode="stale"; await refresh();
  await expect(unknown).toBeDisabled();
  await expect(sameName).toHaveCount(0);
  await expect(summary).toHaveText("常用机器（可选 0，待确认 2）");
  mode="duplicate"; await refresh();
  await expect(group.getByRole("button",{name:/机器 ID 重复/})).toBeDisabled();
  await expect(summary).toHaveText("常用机器（可选 1，待确认 1）");
  mode="valid"; await refresh();
  await expect(choose).toBeEnabled();
  await expect(summary).toHaveText("常用机器（可选 2，待确认 0）");
  await expect(guidance).toHaveCount(0);
  await choose.press("Enter");
  await expect(tabs.getByRole("button",{name:"同名机器",exact:true}).nth(1)).toHaveAttribute("aria-pressed","true");
  assert.equal(await read(),stored);
  directory=d2;await open();
  await expect(choose).toHaveCount(0);
  directory=d1;mode="same-name";await open();
  await expect(tabs.getByRole("button",{name:replacement.name,exact:true})).toBeVisible();
  await expect(missing).toBeDisabled();
  await expect(sameName).toHaveCount(0);
  assert.equal(await read(),stored);
  await group.getByRole("button",{name:`取消固定 ${pinnedId}`,exact:true}).press("Enter");
  await expect(missing).toHaveCount(0);
  await expect(summary).toHaveText("常用机器（可选 1，待确认 0）");
  await group.getByRole("button",{name:`取消固定 ${otherId}`,exact:true}).press("Enter");
  await expect(summary).toHaveText("常用机器");
  assert.deepEqual(JSON.parse(await read()),[]);
  await page.evaluate(k=>localStorage.setItem(k,"bad-storage"),key(d1));
  await page.reload();
  await expect(page.getByText("固定机器存储不可用",{exact:true})).toBeVisible();
  assert.equal(await read(),"bad-storage");
  assert.deepEqual(unexpected,[]); assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkMachinePins};
