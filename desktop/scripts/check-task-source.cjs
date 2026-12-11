const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTaskSource(browser,url,{baseline=false}={}){
 const page=await browser.newPage({viewport:{width:1150,height:780},serviceWorkers:"block"});
 const origin=new URL(url).origin,reads=[],other=[],errors=[];
 let snapshots=0;
 const directory=baseline?"":"E:\\MA-Relay-fixture\\task-source";
 const a={machineId:"task-source-a",kind:"windows",name:"Fixture machine A",platform:"win32",online:true};
 const b={...a,machineId:"task-source-b",name:"Fixture machine B"};
 const id="shared-original-task",stamp="2031-01-02T00:00:00Z";
 const retained={taskId:id,requestId:"retained-request",message:"Legacy task without source",status:"succeeded",historical:true,lastSummary:"Retained detail only",updatedAt:stamp,createdAt:stamp};
 const remote={...retained,machineId:b.machineId,nodeId:"bound-node",requestId:"bound-request",executionId:"bound-execution",conversationId:"bound-conversation",message:"Task on its named machine",lastSummary:"Bound source summary",historical:false};
 const unrelated={...retained,machineId:a.machineId,requestId:"wrong-request",message:"Same ID local result",lastSummary:"Unrelated local detail"};
 try {
   page.on("pageerror",e=>errors.push(e.message));
   await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin){other.push(u.origin);return route.abort();}
      if(u.pathname!=="/rpc")return route.continue();
      const {method,params={}}=req.postDataJSON();let result;
      if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
      if(method==="snapshot"){snapshots++;result={directory,configured:true,machines:[a,b],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:baseline?[retained,remote]:[retained,remote,unrelated],conversations:[]};}
      if(method==="ipc"&&params.op==="task"){reads.push(params.machineId);assert.equal(params.taskId,id);result=params.machineId===b.machineId?remote:unrelated;}
      if(method==="graphPending")result=[];
      if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
      if(result!==undefined)return route.fulfill({json:{ok:true,result}});
      other.push(method);return route.abort();
   });
   await page.goto(url);
   await page.locator(".sidebar").getByRole("button",{name:"\u6267\u884c\u5ba1\u8ba1",exact:true}).click();
   const audit=page.locator(".execution-audit");
   const detail=page.getByRole("dialog",{name:"\u4efb\u52a1\u8be6\u60c5"});
   const code=detail.locator(".task-audit-origin code");
   await audit.getByRole("button",{name:/Legacy task without source/}).click();
   if(baseline){
      await expect(code.filter({hasText:"wrong-request"})).toBeVisible();
      assert.ok(reads.length>0&&reads.every(value=>value===undefined));
   }else{
      await expect(code.filter({hasText:"retained-request"})).toBeVisible();
      await expect(detail.getByText("\u539f\u4efb\u52a1\u672a\u8bb0\u5f55\u6765\u6e90\u673a\u5668\uff0c\u53ea\u663e\u793a\u5df2\u4fdd\u7559\u7684\u8bb0\u5f55\u3002",{exact:true})).toBeVisible();
      const previousSnapshot=snapshots;
      await page.getByRole("button",{name:"\u5237\u65b0\u6570\u636e",exact:true}).evaluate(button=>button.click());
      await expect.poll(()=>snapshots).toBeGreaterThan(previousSnapshot);
      await expect(code.filter({hasText:"retained-request"})).toBeVisible();
      assert.deepEqual(reads,[]);
   }
   await page.keyboard.press("Escape");await expect(detail).toHaveCount(0);
   const previous=reads.length;
   await audit.getByRole("button",{name:/Task on its named machine/}).click();
   await expect(code.filter({hasText:"bound-request"})).toBeVisible();
   await expect.poll(()=>reads.length).toBeGreaterThan(previous);
   assert.ok(reads.slice(previous).every(value=>value===b.machineId));
   if(!baseline){
      await page.keyboard.press("Escape");
      await expect(detail).toHaveCount(0);
      const scope=audit.getByRole("group",{name:"机器范围",exact:true});
      const machineA=scope.getByRole("button",{name:a.name,exact:true});
      const machineB=scope.getByRole("button",{name:b.name,exact:true});
      await audit.getByRole("button",{name:"任务定位码",exact:true}).click();
      const locator=audit.getByRole("region",{name:"任务定位码",exact:true});
      await audit.getByRole("button",{name:`生成定位码：${b.machineId} / ${id}`,exact:true}).click();
      const input=locator.getByRole("textbox",{name:"粘贴任务定位码",exact:true});
      const open=locator.getByRole("button",{name:"打开任务审计",exact:true});
      await input.fill(await locator.getByRole("textbox",{name:"当前任务定位码",exact:true}).inputValue());
      await machineA.press("Enter");
      await expect(machineA).toHaveAttribute("aria-pressed","true");
      const before=reads.length;
      await expect(audit.getByRole("button",{name:/Same ID local result/})).toBeVisible();
      await open.click();
      const missing="当前列表未确认原机器";
      await expect(locator.getByRole("status")).toContainText(missing);
      await locator.getByRole("button",{name:"检查机器范围",exact:true}).click();
      await expect(scope).toBeFocused();
      await expect(machineA).toHaveAttribute("aria-pressed","true");
      const beforeRefresh=snapshots;
      await page.getByRole("button",{name:"刷新数据",exact:true}).click();
      await expect.poll(()=>snapshots).toBeGreaterThan(beforeRefresh);
      await open.click();
      await expect(locator.getByRole("status")).toContainText(missing);
      await expect(detail).toHaveCount(0);
      assert.equal(reads.length,before);
      await machineB.press("Enter");
      await expect(locator.getByRole("status")).toHaveText("已核对原任务，可以打开任务审计。");
      await expect(detail).toHaveCount(0);
      assert.equal(reads.length,before);
      await open.click();
      await expect(code.filter({hasText:"bound-request"})).toBeVisible();
      await expect.poll(()=>reads.length).toBeGreaterThan(before);
      assert.ok(reads.slice(before).every(value=>value===b.machineId));
   }
   assert.deepEqual(other,[]);assert.deepEqual(errors,[]);
   console.log("source",baseline?"baseline":"candidate",previous,reads.slice(previous).join(","));
 }finally{await page.close();}
}
module.exports={checkTaskSource};
