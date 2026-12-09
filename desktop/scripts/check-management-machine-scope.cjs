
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
    let releaseReceipt, releaseSnapshot;
    let awaitingSnapshot=false;
    const receiptGate=new Promise(resolve=>{releaseReceipt=resolve;});
    const snapshotGate=new Promise(resolve=>{releaseSnapshot=resolve;});
    try{
      page.on("pageerror",e=>errors.push(e.message));
      await page.route("**/*",async route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==origin){unexpected.push(url.origin);return route.abort();}
        if(url.pathname!=="/rpc")return route.continue();
        const {method,params={}}=req.postDataJSON();let result;
        if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
        if(method==="snapshot"){
          if(!baseline&&snapshotState==="removed"){awaitingSnapshot=true;await snapshotGate;}
          result={directory,configured:true,machineManagement:true,agents:{revision:1,connected:true,items:[]},
            machines:[snapshotState==="removed"?{...a,removed:true,online:false}:snapshotState==="offline"?{...a,online:false,connectionState:"disconnected_manual"}:a,b],nodes:[],tasks,conversations:[]};
        }
        if(method==="graphPending")result=[];
        if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
        if(method==="machine.operation"&&params.operationId===finalReceipt?.operationId)result=finalReceipt;
        if(method==="machine."+(scenario==="rejected"?"disconnect":scenario)){
          writes.push({method,params});assert.equal(params.machineId,a.machineId);assert.equal(params.connectionId,a.connectionId);
          assert.equal(params.expectedRevision,3);assert.ok(params.operationId);
          if(!baseline)await receiptGate;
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
      const summary=menu.locator("summary");
      const back=dialog.getByRole("button",{name:"返回",exact:true});
      const close=dialog.getByRole("button",{name:"关闭机器操作确认",exact:true});
      const confirm=dialog.getByRole("button",{name:scenario==="remove"?"确认移除机器":"确认断开机器",exact:true});
      async function showOperation(){
        await summary.focus();
        await page.keyboard.press("Enter");
        await expect(menu).toHaveAttribute("open","");
        const action=section.getByRole("button",{name:scenario==="remove"?"移除机器":"断开连接",exact:true});
        if(baseline)await action.press("Enter");
        else{
          for(let i=0;i<5 && !(await action.evaluate(e=>e===document.activeElement));i++)await page.keyboard.press("Tab");
          await expect(action).toBeFocused();
          await page.keyboard.press("Enter");
        }
        await expect(dialog).toBeVisible();
      }
      await showOperation();
      if(baseline)console.log("focus-in-dialog",scenario,await dialog.evaluate(el=>el.contains(document.activeElement)));
      if(baseline)await back.click();
      else{
        await expect(back).toBeFocused();
        await page.keyboard.press("Shift+Tab");await expect(close).toBeFocused();
        await page.keyboard.press("Shift+Tab");await expect(confirm).toBeFocused();
        await page.keyboard.press("Tab");await expect(close).toBeFocused();
        await page.keyboard.press("Tab");await expect(back).toBeFocused();
        await page.keyboard.press("Enter");
      }
      await expect(dialog).toHaveCount(0);assert.deepEqual(writes,[]);
      if(baseline)console.log("focus-after-cancel",scenario,await menu.locator("summary").evaluate(el=>el===document.activeElement));
      if(!baseline){
        await expect(summary).toBeFocused();
        assert.equal(await menu.evaluate(e=>e.open),false);
        await showOperation();
        await page.keyboard.press("Escape");await expect(dialog).toHaveCount(0);
        await expect(summary).toBeFocused();assert.deepEqual(writes,[]);
      }
      await showOperation();
      if(baseline)await confirm.click();
      else{
        await expect(back).toBeFocused();await page.keyboard.press("Tab");
        await expect(confirm).toBeFocused();await page.keyboard.press("Enter");
        await expect.poll(()=>writes.length).toBe(1);
        await expect(back).toBeDisabled();await expect(close).toBeDisabled();await expect(confirm).toBeDisabled();
        await expect(dialog).toBeFocused();
        for(const key of ["Escape","Tab","Shift+Tab","Enter"]){
          await page.keyboard.press(key);
          await expect(dialog).toBeVisible();await expect(dialog).toBeFocused();
        }
        assert.equal(writes.length,1); releaseReceipt();
        if(scenario==="remove"){
          await expect.poll(()=>awaitingSnapshot).toBe(true);
          await expect(dialog).toBeVisible();await expect(dialog).toBeFocused();
          await expect(confirm).toBeDisabled();await expect(summary).toBeVisible();
          releaseSnapshot();
        }
      }
      await expect(dialog).toHaveCount(0);
      if(!baseline){
        if(scenario==="remove")await expect(inventory.getByRole("searchbox",{name:"搜索机器与 Agent"})).toBeFocused();
        else await expect(summary).toBeFocused();
      }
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
    }finally{releaseReceipt();releaseSnapshot();await page.close();}
  }
}
module.exports={checkManagementMachineScope};
