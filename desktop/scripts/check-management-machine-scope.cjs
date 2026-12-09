
const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkManagementMachineScope(browser, origin, { baseline=false }={}) {
  for (const scenario of ["disconnect", "remove", "rejected"]) {
    const page=await browser.newPage({viewport:{width:1200,height:780},serviceWorkers:"block"});
    const directory="E:/MA-Relay-Synthetic/OperationScope-"+scenario;
    const a={machineId:"fixture-scope-ssh",connectionId:"fixture-scope-connection",name:"Managed fixture source",
      kind:"ssh",platform:"linux",online:true,connectionState:"online",revision:3};
    const b={machineId:"fixture-scope-other",name:"Other fixture source",kind:"windows",platform:"win32",online:true};
    const tasks=[a,b].map((m,i)=>({machineId:m.machineId,taskId:"scope-task-"+i,requestId:"scope-request-"+i,
      message:"Fixture task for "+m.name,status:"succeeded",updatedAt:"2030-03-01T00:00:00Z"}));
    let snapshotState="live", finalReceipt;
    const writes=[], unexpected=[],errors=[];
    try{
      page.on("pageerror",e=>errors.push(e.message));
      await page.route("**/*",async route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==origin){unexpected.push(url.origin);return route.abort();}
        if(url.pathname!=="/rpc")return route.continue();
        const {method,params={}}=req.postDataJSON();let result;
        if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
        if(method==="snapshot")result={directory,configured:true,machineManagement:true,agents:{revision:1,connected:true,items:[]},
          machines:[snapshotState==="removed"?{...a,removed:true,online:false}:snapshotState==="offline"?{...a,online:false,connectionState:"disconnected_manual"}:a,b],nodes:[],tasks,conversations:[]};
        if(method==="graphPending")result=[];
        if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
        if(method==="machine.operation"&&params.operationId===finalReceipt?.operationId)result=finalReceipt;
        if(method==="machine."+(scenario==="rejected"?"disconnect":scenario)){
          writes.push({method,params});assert.equal(params.machineId,a.machineId);assert.equal(params.connectionId,a.connectionId);
          assert.equal(params.expectedRevision,3);assert.ok(params.operationId);
          if(scenario==="remove")snapshotState="removed";if(scenario==="disconnect")snapshotState="offline";
          result=finalReceipt={operationId:params.operationId,state:scenario==="rejected"?"rejected":"confirmed",
            data:{machineId:a.machineId,connectionId:a.connectionId},
            ...(scenario==="rejected"?{error:{code:"MACHINE_BUSY",message:"Synthetic original rejection"}}:{})};
        }
        if(result!==undefined)return route.fulfill({json:{ok:true,result}});
        unexpected.push(method);return route.abort();
      });
      await page.goto(origin);
      const inventory=page.locator(".inventory-toolbar");
      const filter=()=>inventory.getByRole("button",{name:a.name,exact:true});
      const all=()=>page.locator(".machine-tabs").getByRole("button",{name:"全部机器",exact:true});
      const dialog=page.getByRole("dialog",{name:"机器操作确认"});
      const notice=page.locator(".machine-scope-notice");
      await filter().click();await expect(filter()).toHaveAttribute("aria-pressed","true");
      const section=page.getByRole("region",{name:a.name,exact:true});
      const menu=section.locator("details.inventory-menu");
      async function showOperation(){
        if(!(await menu.evaluate(e=>e.open)))await menu.locator("summary").press("Enter");
        await section.getByRole("button",{name:scenario==="remove"?"移除机器":"断开连接",exact:true}).press("Enter");
        await expect(dialog).toBeVisible();
      }
      await showOperation();
      if(baseline)console.log("focus-in-dialog",scenario,await dialog.evaluate(el=>el.contains(document.activeElement)));
      await dialog.getByRole("button",{name:"返回",exact:true}).click();
      await expect(dialog).toHaveCount(0);assert.deepEqual(writes,[]);
      if(baseline)console.log("focus-after-cancel",scenario,await menu.locator("summary").evaluate(el=>el===document.activeElement));
      await showOperation();
      await dialog.getByRole("button",{name:scenario==="remove"?"确认移除机器":"确认断开机器",exact:true}).click();
      await expect(dialog).toHaveCount(0);
      assert.equal(writes.length,1);
      if(scenario==="remove")await expect(filter()).toHaveCount(0);
      if(scenario==="disconnect")await expect(section.locator(".inventory-machine-name .ui-status")).toHaveText("已断开");
      if(scenario==="rejected")await expect(page.getByText("Synthetic original rejection",{exact:true})).toBeVisible();
      const actual=await all().getAttribute("aria-pressed");
      if(!baseline){
        await expect(all()).toHaveAttribute("aria-pressed","false");
        if(scenario==="remove")await expect(notice).toContainText("仍保留当前范围");
        else{await expect(filter()).toHaveAttribute("aria-pressed","true");await expect(notice).toHaveCount(0);}
      }
      await page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true}).click();
      const items=page.locator(".execution-audit .audit-record");
      await expect(items).toHaveCount(baseline?2:1);
      if(!baseline){
        await expect(items).toContainText(tasks[0].message);
        await all().click();
        await expect(items).toHaveCount(2);
      }
      assert.equal(writes.length,1);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);console.log("scope",scenario,actual);
    }finally{await page.close();}
  }
}
module.exports={checkManagementMachineScope};
