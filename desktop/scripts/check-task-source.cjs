const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTaskSource(browser,url,{baseline=false}={}){
 const page=await browser.newPage({viewport:{width:1150,height:780},serviceWorkers:"block"});
 const origin=new URL(url).origin,reads=[],other=[],errors=[];
 let snapshots=0;
 const a={machineId:"task-source-a",kind:"windows",name:"Fixture machine A",platform:"win32",online:true};
 const b={...a,machineId:"task-source-b",name:"Fixture machine B"};
 const id="shared-original-task",stamp="2031-01-02T00:00:00Z";
 const retained={taskId:id,requestId:"retained-request",message:"Legacy task without source",status:"succeeded",historical:true,lastSummary:"Retained detail only",updatedAt:stamp,createdAt:stamp};
 const remote={...retained,machineId:b.machineId,requestId:"bound-request",message:"Task on its named machine",lastSummary:"Bound source summary"};
 const unrelated={...retained,machineId:a.machineId,requestId:"wrong-request",message:"Same ID local result",lastSummary:"Unrelated local detail"};
 try {
   page.on("pageerror",e=>errors.push(e.message));
   await page.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin){other.push(u.origin);return route.abort();}
      if(u.pathname!=="/rpc")return route.continue();
      const {method,params={}}=req.postDataJSON();let result;
      if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
      if(method==="snapshot"){snapshots++;result={directory:"",configured:true,machines:[a,b],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[retained,remote],conversations:[]};}
      if(method==="ipc"&&params.op==="task"){reads.push(params.machineId);assert.equal(params.taskId,id);result=params.machineId===b.machineId?remote:unrelated;}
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
   assert.deepEqual(other,[]);assert.deepEqual(errors,[]);
   console.log("source",baseline?"baseline":"candidate",previous,reads.slice(previous).join(","));
 }finally{await page.close();}
}
module.exports={checkTaskSource};
