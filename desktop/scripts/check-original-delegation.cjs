const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkOriginalDelegation(browser,origin){
const preview={url:origin};
for(const reverse of [false,true]){
const page=await browser.newPage({viewport:{width:1200,height:800},serviceWorkers:"block"});
try{
 const directory="E:/Synthetic/DelegationEvidence";
 const machines=["A","B"].map(id=>({machineId:"machine-"+id,name:"Fixture machine "+id,online:true,kind:"windows",platform:"win32"}));
 const now="2030-03-01T00:00:00Z";
 function task(id,host,request,nodeId="same-receiver",status="succeeded"){return{taskId:id,machineId:"machine-"+host,requestId:request,nodeId,conversationId:"conversation-fixture",message:id+" result "+host,status,updatedAt:now};}
 function receipt(id,taskId,requestId,memberId="same-receiver"){return{delegationId:id,requestId,taskId,leaderId:"fixture-leader",memberId,parentRequestId:"parent-fixture",message:id,state:"accepted",conversationId:"conversation-fixture",createdAt:now};}
 const ambiguous=[task("ambiguous","A","old-a","same-receiver","running"),task("ambiguous","B","old-b")];
 const modern=[task("modern","A","request-a"),task("modern","B","request-b","same-receiver","running")];
 const tasks=reverse?[...ambiguous,...modern].reverse():[...ambiguous,...modern];
 let records=[receipt("Old duplicate","ambiguous"),receipt("Wrong receiver","modern","request-a","other"),receipt("Exact result","modern","request-b")];
 const reads=[],writes=[],errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==preview.url){writes.push(url.origin);return route.abort();}
   if(url.pathname!=="/rpc")return route.continue();
   const {method,params}=req.postDataJSON();let result;
   if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
   if(method==="snapshot")result={directory,configured:true,machines,agents:{revision:1,connected:true,items:[]},nodes:[],tasks,conversations:[],delegations:records};
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{"machine-A":{x:24,y:40},"machine-B":{x:345,y:40}},nodes:{},viewport:{x:0,y:0,zoom:1}};
   if(method==="ipc"&&params.op==="task"){reads.push(params);result=tasks.find(t=>t.taskId===params.taskId&&t.machineId===params.machineId);}
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   writes.push(method);return route.abort();
 });
 await page.goto(origin);
 const guide=page.locator(".access-guide");
 await expect(guide).toBeVisible();
 await expect(guide).not.toContainText("\u5df2\u8bb0\u5f55\u4e00\u6761\u6210\u529f\u7684\u59d4\u6d3e");
 await page.locator(".sidebar").getByRole("button",{name:"\u5173\u7cfb\u4e0e\u6388\u6743",exact:true}).click();
 const recordsUi=page.locator(".network-topology");
 const old=recordsUi.getByRole("button",{name:/Old duplicate/});
 await expect(recordsUi.getByRole("button",{name:/Wrong receiver/})).toBeDisabled();
   await expect(old).toBeDisabled();
   await expect(old.locator("small")).toHaveText("\u65e0\u6cd5\u786e\u8ba4\u539f\u4efb\u52a1\u5f52\u5c5e");
   assert.deepEqual(reads,[]);
   await recordsUi.getByRole("button",{name:/Exact result/}).click();
   await expect.poll(()=>reads[0]?.machineId).toBe("machine-B");
     // An open detail refreshes on the 1.5 s snapshot cadence. Every read must
    // still address the exact original task on the original machine.
    assert.ok(reads.length >= 1);
    for (const read of reads) assert.deepEqual([read.taskId,read.machineId],["modern","machine-B"]);
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
 console.log("delegation","candidate",reverse?"reversed":"normal",reads[0].machineId);
}finally{await page.close();}
}
}
module.exports={checkOriginalDelegation};
