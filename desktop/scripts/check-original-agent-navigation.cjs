const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkOriginalAgentNavigation(browser,url) {
  const origin=new URL(url).origin;
  const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
  const m=(machineId,name)=>({machineId,name,kind:"windows",platform:"win32",online:false});
  const a=m("locate-machine-a","定位机器甲"), b=m("locate-machine-b","定位机器乙");
  const n=(machine,nodeId,name)=>({machineId:machine.machineId,nodeId,name,adapter:"codex",status:"offline",
    online:false,connected:false,healthy:false,available:false,busy:false,activeTasks:0,executionSupported:true});
  const nodes=[n(a,"same-node","甲机同 ID Agent"),n(b,"same-node","乙机原 Agent")];
  const task=(id,machine,nodeId,message)=>({taskId:id,machineId:machine.machineId,nodeId,requestId:"req-"+id,message,status:"succeeded",
    updatedAt:"2031-01-10T00:00:00.000Z",createdAt:"2031-01-10T00:00:00.000Z"});
  const known=task("locate-known",b,"same-node","乙机已记录原任务"), unknown=task("locate-unknown",b,undefined,"乙机无节点记录原任务");
  const tasks=[known,{...unknown,targetAgent:"fixture-adapter-agent"}],reads=[],unexpected=[],errors=[];
  try {
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
      if(u.pathname!=="/rpc")return route.continue();
      const {method,params={}}=req.postDataJSON();let result;
      if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
      if(method==="snapshot")result={directory:"",configured:true,machines:[a,b],nodes,tasks,conversations:[],agents:{revision:1,connected:true,items:[{agentId:"fixture-adapter-agent",adapter:"codex",name:"Fixture adapter"}]}};
      if(method==="ipc"&&params.op==="task"){
        reads.push([params.machineId,params.taskId]);
        result=tasks.find(t=>t.machineId===params.machineId&&t.taskId===params.taskId);
      }
      if(result)return route.fulfill({json:{ok:true,result}});
      unexpected.push(method+":"+(params.op||""));return route.abort();
    });
    await page.goto(url);
    const q=page.getByRole("searchbox",{name:"搜索机器与 Agent",exact:true});
    const nav=page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true});
    await q.fill("排除全部机器的查询");
    await nav.press("Enter");
    const audit=page.locator(".execution-audit");
    const detail=page.getByRole("dialog",{name:"任务详情"});
    const locate=detail.getByRole("button",{name:"在机器清单中定位原 Agent",exact:true});
    await audit.getByRole("button",{name:/乙机无节点记录原任务/}).press("Enter");
    await expect(locate).toHaveCount(0);
    await expect(detail.getByText("原任务缺少完整的 Agent 安装标识。",{exact:true})).toBeVisible();
    await expect(detail).not.toContainText("乙机原 Agent");
    await expect.poll(()=>reads.at(-1)).toEqual([b.machineId,unknown.taskId]);
    await page.keyboard.press("Escape");
    await audit.getByRole("button",{name:/乙机已记录原任务/}).press("Enter");
    await expect(detail).toContainText("乙机原 Agent");
    await expect(detail).not.toContainText("甲机同 ID Agent");
    await expect.poll(()=>reads.at(-1)).toEqual([b.machineId,known.taskId]);
    await locate.press("Enter");
    await expect(detail).toHaveCount(0);
    const cards=page.locator(".inventory-node");
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText("乙机原 Agent");
    await expect(cards.first()).toBeFocused();
    await expect(q).toHaveValue("排除全部机器的查询");
    await expect(page.getByText("仅显示原 Agent，清单筛选未改变。",{exact:true})).toBeVisible();
    const restore=page.getByRole("button",{name:"返回清单筛选结果",exact:true});
    await restore.press("Enter");
    await expect(q).toBeFocused();
    await expect(q).toHaveValue("排除全部机器的查询");
    await expect(cards).toHaveCount(0);
    assert.deepEqual(reads,[[b.machineId,unknown.taskId],[b.machineId,known.taskId]]);
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  } finally {
    await page.unrouteAll({behavior:"wait"});
    await page.close();
  }
}
module.exports={checkOriginalAgentNavigation};
