const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkTeamContextCoverage(browser,url) {
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const member={agentId:"coverage-leader",kind:"mcp",entryKey:"coverage-member",name:"模拟成员",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
 const run={runId:"coverage-run",teamId:"coverage-team",name:"接收确认测试",goal:"核对",acceptance:"完成标准",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
 const other={...run,runId:"coverage-other",name:"其他工作"};
 const stamp="2031-01-10T00:00:00Z";
 function receipt(id,receiver,ack){
  return {schema:1,transferId:id,runId:run.runId,packetId:"a".repeat(64),senderId:member.agentId,senderName:member.name,targetAgentId:receiver,targetName:"同名成员",createdAt:stamp,stage:ack?"acknowledged":"pending_receipt",recipientAuthorized:receiver!=="receiver-b",materials:{documents:1,messages:0,tasks:0,artifacts:0},executionStarted:false,grantsAccess:false,businessAccepted:false,evidence:ack?"recipient_acknowledgement":"durable_packet",...(ack?{acknowledgedAt:stamp}:{})};
 }
 const unexpected=[], errors=[], receiptReads=[];
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>{
   const req=route.request(),u=new URL(req.url());if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot")result={directory:"",configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[run,other]};
   if(method==="team.refresh"&&[run.runId,other.runId].includes(params.runId)) result={run:params.runId===run.runId?run:other,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],workItems:[],handoffGrants:[],handoffs:[],acceptance:null};
   if(method==="team.contextTransfers"){
    receiptReads.push([params.runId,params.after]);
    if(params.runId!==run.runId){unexpected.push("wrong run");return route.abort();}
    const items=params.after?[receipt("x3","receiver-a",true)]:[receipt("x1","receiver-a",true),receipt("x2","receiver-b",false)];
    result={schema:1,readOnly:true,runId:run.runId,items,next:items.at(-1).transferId,hasMore:!params.after};
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  const team=page.locator(".team-workspace");
  const selected=team.getByRole("combobox",{name:"当前工作",exact:true});
  await selected.selectOption(run.runId);
  const panel=team.locator(".team-context-receipts");
  await panel.locator("summary").first().press("Enter");
  await panel.getByRole("button",{name:"读取传递审计",exact:true}).press("Enter");
  const grouped=panel.getByRole("region",{name:"接收方确认覆盖",exact:true});
  await expect(grouped.getByRole("listitem")).toHaveText(["同名成员（同名项 1）：1 / 1","同名成员（同名项 2）：0 / 1"]);
  await panel.getByRole("button",{name:"读取后续传递记录",exact:true}).press("Enter");
  await expect(grouped.getByRole("listitem")).toHaveText(["同名成员（同名项 1）：2 / 2","同名成员（同名项 2）：0 / 1"]);
  await expect(grouped).toContainText("仅统计已核对的页，不代表业务验收");
  const filtered=panel.getByRole("region",{name:"筛选后的传递明细",exact:true});
  const reference=filtered.getByRole("searchbox",{name:"精确查找已核对记录",exact:true});
  const kind=filtered.getByRole("combobox",{name:"原传递引用类型",exact:true});
  const articles=filtered.getByRole("article");
  const initialReads=receiptReads.length;
  await reference.fill("x");
  await expect(articles).toHaveCount(0);
  await reference.fill("x3");
  await expect(articles).toHaveCount(1);
  await articles.getByText("原传递引用",{exact:true}).press("Enter");
  await expect(articles.getByText("x3",{exact:true})).toBeVisible();
  await kind.selectOption("packetId");
  await expect(reference).toHaveValue("");
  await reference.fill("A".repeat(64));
  await expect(articles).toHaveCount(0);
  await reference.fill("a".repeat(64));
  await expect(articles).toHaveCount(3);
  assert.equal(receiptReads.length,initialReads);
  const mode=filtered.getByRole("combobox",{name:"接收状态",exact:true});
  await mode.selectOption("pending_receipt");
  await expect(filtered.getByRole("article")).toHaveCount(1);
  await expect(filtered).toContainText("显示 1 / 3 条已核对记录");
  await filtered.getByRole("checkbox",{name:"仅看记录中已无访问权的传递",exact:true}).check();
  await expect(filtered.getByRole("article")).toHaveCount(1);
  await mode.selectOption("acknowledged");
  await expect(filtered.getByRole("article")).toHaveCount(0);
  await expect(grouped.getByRole("listitem")).toHaveText(["同名成员（同名项 1）：2 / 2","同名成员（同名项 2）：0 / 1"]);
  assert.ok(await grouped.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await selected.selectOption(other.runId);
  await expect(grouped).toHaveCount(0);
  await expect(reference).toHaveCount(0);
  await selected.selectOption(run.runId);
  await panel.locator("summary").first().press("Enter");
  await panel.getByRole("button",{name:"读取传递审计",exact:true}).press("Enter");
  await expect(reference).toHaveValue("");
  await expect(kind).toHaveValue("transferId");
  assert.deepEqual(receiptReads,[[run.runId,undefined],[run.runId,"x2"],[run.runId,undefined]]);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamContextCoverage};
