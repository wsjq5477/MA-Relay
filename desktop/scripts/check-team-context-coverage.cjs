const assert=require("node:assert/strict");
const {isDeepStrictEqual}=require("node:util");
const {expect}=require("../node_modules/@playwright/test");
async function checkTeamContextCoverage(browser,url) {
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const member={agentId:"coverage-leader",kind:"mcp",entryKey:"coverage-member",name:"模拟成员",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false,role:"leader"};
 const run={runId:"coverage-run",teamId:"coverage-team",name:"接收确认测试",goal:"核对",acceptance:"完成标准",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
 const other={...run,runId:"coverage-other",name:"其他工作"};
 const stamp="2031-01-10T00:00:00Z";
 const message={messageId:"coverage-message",runId:run.runId,senderId:member.agentId,seq:1,content:"模拟选材",createdAt:stamp};
 let messages=[message], hasOlderMessages=false;
 function receipt(id,receiver,ack){
  return {schema:1,transferId:id,runId:run.runId,packetId:"a".repeat(64),senderId:member.agentId,senderName:member.name,targetAgentId:receiver,targetName:"同名成员",createdAt:stamp,stage:ack?"acknowledged":"pending_receipt",recipientAuthorized:receiver!=="receiver-b",materials:{documents:1,messages:0,tasks:0,artifacts:0},executionStarted:false,grantsAccess:false,businessAccepted:false,evidence:ack?"recipient_acknowledgement":"durable_packet",...(ack?{acknowledgedAt:stamp}:{})};
 }
 const reviewGapReceipts=[
  receipt("t1","receiver-a",false),receipt("t2","receiver-a",true),
  receipt("t3","receiver-a",false),receipt("t4","receiver-a",true),
  receipt("t5","receiver-b",false),
 ];
 const longTransferId="t6-"+"a".repeat(96);
 const unexpected=[], errors=[], receiptReads=[];
 let appendResponse="valid", allAcknowledged=false, appendGate, releaseAppend, reviewGapFixture=false;
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="snapshot")result={directory:"",configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[run,other]};
   if(method==="team.refresh"&&[run.runId,other.runId].includes(params.runId)) result={run:params.runId===run.runId?run:other,members:[member],documents:[],messages:params.runId===run.runId?messages:[],hasOlderMessages:params.runId===run.runId&&hasOlderMessages,deliveries:[],attempts:[],workItems:[],handoffGrants:[],handoffs:[],acceptance:null};
   if(method==="team.contextTransfers"){
    receiptReads.push([params.runId,params.after]);
    const expectedParams=params.after===undefined?{runId:run.runId}:{runId:run.runId,after:reviewGapFixture?"t5":"x2"};
    if(!isDeepStrictEqual(params,expectedParams)){unexpected.push("team.contextTransfers params");return route.abort();}
    const items=reviewGapFixture
     ? (params.after?[receipt(longTransferId,"receiver-a",false)]:reviewGapReceipts)
     : params.after
     ? [{...receipt(appendResponse==="duplicate"?"x1":"x3","receiver-a",true),
        ...(appendResponse==="wrong-run"?{runId:other.runId}:{})},
        ...(appendResponse==="mixed"?[{...receipt("x4","receiver-c",true),packetId:"b".repeat(64)}]:[])]
     : [receipt("x1","receiver-a",true),receipt("x2","receiver-b",allAcknowledged)];
    const next=params.after&&appendResponse==="mismatched" ? params.after : items.at(-1).transferId;
    result={schema:1,readOnly:true,runId:run.runId,items,next,hasMore:!params.after};
    if(params.after&&appendGate)await appendGate;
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
  const filtered=panel.getByRole("region",{name:"筛选后的传递明细",exact:true});
  const reference=filtered.getByRole("searchbox",{name:"精确查找已核对记录",exact:true});
  const kind=filtered.getByRole("combobox",{name:"原传递引用类型",exact:true});
  const articles=filtered.getByRole("article");
  const pending=grouped.getByRole("checkbox",{name:"仅看有待接收确认的接收方",exact:true});
  const remaining=grouped.getByText("还有后续传递记录未核对。",{exact:true});
  const partialMiss=filtered.getByText("当前已核对的页中没有符合筛选条件的传递。还有后续记录可读取。",{exact:true});
  const completeMiss=filtered.getByText("已核对至列表末页，没有符合筛选条件的传递。",{exact:true});
  const loadMore=panel.getByRole("button",{name:"读取后续传递记录",exact:true});
  const retry=panel.getByRole("button",{name:"重试读取后续传递记录",exact:true});
  await pending.press("Space");
  await expect(pending).toBeChecked();
  await expect(grouped.getByRole("listitem")).toHaveText(["同名成员（同名项 2）：0 / 1"]);
  await expect(remaining).toBeVisible();
  await expect(articles).toHaveCount(2);
  await expect(articles.filter({hasText:"待接收确认"})).toContainText("历史记录保留。");
  const unreviewed=filtered.getByRole("checkbox",{name:"仅看未复核的传递",exact:true});
  const mark=article=>article.getByRole("checkbox",{name:"本次已复核",exact:true});
  const progress=(reviewed,loaded,incomplete=true)=>panel.getByText(
   `本次已复核 ${reviewed} / ${loaded} 条已核对记录。${incomplete?"后续页尚未核对，复核范围不完整。":""}`,{exact:true});
  const blockerQueue=panel.getByRole("region",{name:"验收阻碍清单",exact:true});
  const priority=article=>article.getByRole("combobox",{name:"复核分类",exact:true});
  const x1=articles.and(filtered.getByRole("article",{name:"传递 x1",exact:true}));
  const x2=articles.and(filtered.getByRole("article",{name:"传递 x2",exact:true}));
  await priority(x1).selectOption("blocked");
  await priority(x2).selectOption("informational");
  await expect(blockerQueue.getByRole("listitem")).toHaveCount(1);
  await expect(blockerQueue).toContainText("尚未核对全部传递");
  await reference.fill("x2");
  await expect(x1).toHaveCount(0);
  await blockerQueue.getByRole("button",{name:"定位原记录 x1",exact:true}).press("Enter");
  await expect(x1).toBeFocused();
  await expect(reference).toHaveValue("");
  await expect(priority(x1)).toHaveValue("blocked");
  await expect(priority(x2)).toHaveValue("informational");
  await expect(mark(x1)).not.toBeChecked();
  assert.deepEqual(receiptReads,[[run.runId,undefined]]);
  await expect(progress(0,2)).toBeVisible();
  await unreviewed.press("Space");
  await mark(articles.first()).press("Space");
  await expect(articles).toHaveCount(1);
  await expect(mark(articles.first())).toBeFocused();
  await expect(mark(articles.first())).not.toBeChecked();
  await expect(articles.first()).toContainText("历史记录保留。");
  await expect(progress(1,2)).toBeVisible();
  await mark(articles.first()).press("Space");
  await expect(articles).toHaveCount(0);
  await expect(unreviewed).toBeFocused();
  await expect(progress(2,2)).toBeVisible();
  await reference.fill("x1");
  await expect(articles).toHaveCount(0);
  await expect(filtered.getByText("已核对的记录中有此引用，但当前筛选未显示。",{exact:true})).toBeVisible();
  await reference.fill("");
  await unreviewed.press("Space");
  await expect(mark(articles.first())).toBeChecked();
  await expect(mark(articles.last())).toBeChecked();
  await mark(articles.last()).press("Space");
  await expect(mark(articles.last())).not.toBeChecked();
  await reference.fill("x3");
  await expect(articles).toHaveCount(0);
  await expect(partialMiss).toBeVisible();
  assert.deepEqual(receiptReads,[[run.runId,undefined]]);
  await loadMore.press("Enter");
  await expect(grouped.getByRole("listitem")).toHaveText(["同名成员（同名项 2）：0 / 1"]);
  await expect(grouped.getByText("已核对至列表末页。",{exact:true})).toBeVisible();
  await expect(articles).toHaveCount(1);
  await expect(mark(articles.first())).not.toBeChecked();
  await expect(blockerQueue.getByRole("listitem")).toHaveCount(1);
  await expect(progress(1,3,false)).toBeVisible();
  await pending.press("Space");
  await expect(grouped.getByRole("listitem")).toHaveText(["同名成员（同名项 1）：2 / 2","同名成员（同名项 2）：0 / 1"]);
  await expect(grouped).toContainText("仅统计已核对的页，不代表业务验收");
  const initialReads=receiptReads.length;
  await reference.fill("x");
  await expect(articles).toHaveCount(0);
  await expect(completeMiss).toBeVisible();
  await reference.fill("x3");
  await expect(articles).toHaveCount(1);
  await articles.getByText("原传递引用",{exact:true}).press("Enter");
  await expect(articles.getByText("x3",{exact:true})).toBeVisible();
  await kind.selectOption("packetId");
  await expect(reference).toHaveValue("");
  await reference.fill("A".repeat(64));
  await expect(articles).toHaveCount(0);
  await expect(completeMiss).toBeVisible();
  await reference.fill("a".repeat(64));
  await expect(articles).toHaveCount(3);
  await expect(mark(articles.first())).toBeChecked();
  await unreviewed.press("Space");
  await expect(articles).toHaveCount(2);
  await mark(articles.last()).press("Space");
  await expect(articles).toHaveCount(1);
  await expect(mark(articles.first())).toBeFocused();
  await expect(articles.first()).toContainText("历史记录保留。");
  await expect(progress(2,3,false)).toBeVisible();
  await unreviewed.press("Space");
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
  appendResponse="mismatched";
  await mode.selectOption("all");
  await filtered.getByRole("checkbox",{name:"仅看记录中已无访问权的传递",exact:true}).uncheck();
  await panel.getByRole("button",{name:"刷新传递审计",exact:true}).press("Enter");
  await expect(grouped.getByRole("listitem")).toHaveText(["同名成员（同名项 1）：1 / 1","同名成员（同名项 2）：0 / 1"]);
  await expect(progress(0,2)).toBeVisible();
  await expect(mark(articles.first())).not.toBeChecked();
  await mark(articles.first()).press("Space");
  await reference.fill("b".repeat(64));
  await expect(partialMiss).toBeVisible();
  await loadMore.press("Enter");
  await expect(panel.getByText("传递审计响应无法匹配原工作与收据，未显示未核对内容。",{exact:true})).toBeVisible();
  await expect(filtered.getByText("先前已核对的记录中没有符合筛选条件的传递。后续页读取失败，核对范围仍不完整。",{exact:true})).toBeVisible();
  await expect(completeMiss).toHaveCount(0);
  await expect(articles).toHaveCount(0);
  await expect(grouped.getByText("此次读取未完成，以下仅为先前保留的记录。",{exact:true})).toBeVisible();
  await expect(progress(1,2)).toBeVisible();
  await expect(retry).toBeFocused();
  assert.deepEqual(receiptReads.slice(initialReads),[[run.runId,undefined],[run.runId,"x2"]]);
  await reference.fill("a".repeat(64));
  await expect(articles).toHaveCount(2);
  await expect(mark(articles.first())).toBeChecked();
  const packet=team.getByRole("region",{name:"选定上下文包",exact:true});
  await packet.getByRole("button",{name:"打开上下文选材",exact:true}).press("Enter");
  const rehearsalToggle=packet.getByRole("button",{name:"本机生成演练",exact:true});
  const rehearsal=packet.getByRole("region",{name:"本机生成演练",exact:true});
  const rehearsalRows=rehearsal.locator("li > span");
  const target=packet.getByRole("combobox",{name:"上下文目标成员",exact:true});
  const rehearsed=(current,stale,unavailable,total=1)=>[
   "文档版本 · 已选 0 · 当前 0 · 过期 0 · 不可用 0",
   "任务轮次 · 已选 0 · 当前 0 · 过期 0 · 不可用 0",
   `消息 · 已选 ${total} · 当前 ${current} · 过期 ${stale} · 不可用 ${unavailable}`,
   "产物版本引用 · 已选 0 · 当前 0 · 过期 0 · 不可用 0",
   `合计 · 已选 ${total} · 当前 ${current} · 过期 ${stale} · 不可用 ${unavailable}`,
  ];
  await expect(rehearsal).toHaveCount(0);
  await expect(target).toHaveValue("");
  await rehearsalToggle.press("Enter");
  await expect(rehearsalRows).toHaveText(rehearsed(0,0,0,0));
  await expect(rehearsal.getByText("尚未明确选择目标成员。",{exact:true})).toBeVisible();
  await rehearsalToggle.press("Enter");
  await packet.getByText("消息（已选 0/8）",{exact:true}).press("Enter");
  const selectedMessage=packet.getByRole("checkbox",{name:"选择消息：序号 1",exact:true});
  await selectedMessage.check();
  const review=packet.getByRole("region",{name:"当前选材核对",exact:true});
  const totals=review.locator(":scope > ul").getByRole("listitem");
  const details=review.getByRole("region",{name:"交接前核对详情",exact:true});
  const reasons=details.getByRole("listitem");
  await target.selectOption(member.agentId);
  const expected=(current,ambiguous,missing)=>[
   "文档版本 · 精确匹配 0 / 0 · 歧义 0 · 未匹配 0",
   "任务轮次 · 精确匹配 0 / 0 · 歧义 0 · 未匹配 0",
   `消息 · 精确匹配 ${current} / 1 · 歧义 ${ambiguous} · 未匹配 ${missing}`,
   "产物版本引用 · 精确匹配 0 / 0 · 歧义 0 · 未匹配 0",
  ];
  await expect(totals).toHaveText(expected(1,0,0));
  await expect(details).toHaveCount(0);
  assert.equal(receiptReads.length,initialReads+2);
  await mode.selectOption("acknowledged");
  appendResponse="duplicate";
  await retry.press("Enter");
  await expect(panel.getByText("传递审计响应包含重复传递。",{exact:true})).toBeVisible();
  await expect(filtered).toContainText("显示 1 / 2 条已核对记录");
  await expect(mark(articles.first())).toBeChecked();
  await expect(progress(1,2)).toBeVisible();
  await expect(retry).toBeFocused();
  assert.deepEqual(receiptReads.slice(initialReads+2),[[run.runId,"x2"]]);

  appendResponse="mixed";
  const removed=filtered.getByRole("checkbox",{name:"仅看记录中已无访问权的传递",exact:true});
  await kind.selectOption("transferId");
  await reference.fill("x2");
  await mode.selectOption("pending_receipt");
  await removed.check();
  await articles.getByText("原传递引用",{exact:true}).press("Enter");
  const openTrace=articles.getByRole("button",{name:"追踪原包接收方",exact:true});
  const trace=panel.getByRole("region",{name:"原包接收方追踪",exact:true});
  const traceReceivers=trace.locator(":scope > ul > li");
  await openTrace.press("Enter");
  await expect(trace.getByRole("heading")).toBeFocused();
  await expect(filtered).toHaveCount(0);
  await expect(trace.getByText("a".repeat(64),{exact:true})).toBeVisible();
  await expect(traceReceivers.locator(":scope > strong")).toHaveText(["同名成员（同名项 1）","同名成员（同名项 2）"]);
  await expect(traceReceivers.nth(0).getByRole("listitem")).toHaveText(["x1 · 已接收确认"]);
  await expect(traceReceivers.nth(1).getByRole("listitem")).toHaveText(["x2 · 待接收确认 · 授权已移除"]);
  await expect(trace.getByText("此次读取未完成，以下仅为先前保留的记录。",{exact:true})).toBeVisible();
  assert.equal(receiptReads.length,initialReads+3);
  appendGate=new Promise(resolve=>{releaseAppend=resolve;});
  await retry.focus();
  await retry.evaluate(button=>{button.click();button.click();});
  await expect(retry).toHaveAttribute("aria-disabled","true");
  await expect(retry).toBeFocused();
  await expect(trace.getByText("x3",{exact:true})).toHaveCount(0);
  await expect.poll(()=>receiptReads.slice(initialReads+3)).toEqual([[run.runId,"x2"]]);
  releaseAppend();
  appendGate=undefined;
  await expect(trace.getByText("已核对至列表末页。",{exact:true})).toBeVisible();
  await expect(trace.getByRole("heading")).toBeFocused();
  await expect(retry).toHaveCount(0);
  await expect(traceReceivers).toHaveCount(2);
  await expect(traceReceivers.nth(0).getByRole("listitem")).toHaveText(["x1 · 已接收确认","x3 · 已接收确认"]);
  await expect(trace.getByText("x4",{exact:true})).toHaveCount(0);
  const back=trace.getByRole("button",{name:"返回传递明细",exact:true});
  const traced=name=>trace.getByRole("listitem",{name,exact:true});
  const first=traced("同名成员（同名项 1），第 1 条，共 2 条，已接收确认");
  const last=traced("同名成员（同名项 1），第 2 条，共 2 条，已接收确认");
  const peer=traced("同名成员（同名项 2），第 1 条，共 1 条，待接收确认 · 授权已移除");
  for(const [key,destination] of [
   ["Tab",back],["Tab",first],["ArrowUp",first],["ArrowDown",last],
   ["ArrowDown",last],["Shift+ArrowUp",last],["Home",first],["End",last],
   ["Tab",peer],["ArrowUp",peer],["Shift+Tab",last],["ArrowUp",first],
   ["Tab",peer],["Shift+Tab",first],["Shift+Tab",back],
  ]){
   await page.keyboard.press(key);
   await expect(destination).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(trace).toHaveCount(0);
  await expect(openTrace).toBeFocused();
  await expect(filtered).toContainText("显示 1 / 4 条已核对记录");
  await expect(progress(1,4,false)).toBeVisible();
  await expect(kind).toHaveValue("transferId");
  await expect(reference).toHaveValue("x2");
  await expect(mode).toHaveValue("pending_receipt");
  await expect(removed).toBeChecked();
  assert.equal(receiptReads.length,initialReads+4);
  await removed.uncheck();
  await kind.selectOption("packetId");
  await reference.fill("a".repeat(64));
  await mode.selectOption("acknowledged");
  await expect(mark(articles.first())).toBeChecked();
  await expect(mark(articles.last())).not.toBeChecked();
  await expect(selectedMessage).toBeChecked();
  await expect(target).toHaveValue(member.agentId);
  await expect(totals).toHaveText(expected(1,0,0));

  await rehearsalToggle.press("Enter");
  await expect(rehearsalRows).toHaveText(rehearsed(1,0,0));
  await expect(rehearsal.getByText("目标就绪 · 模拟成员",{exact:true})).toBeVisible();
  const jump=rehearsal.getByRole("button",{name:"返回消息选择",exact:true});
  await rehearsalToggle.press("Enter");
  messages=[message,{...message,content:"同一选择的另一条记录"}];
  await expect(totals).toHaveText(expected(0,1,0),{timeout:10000});
  await expect(details.getByRole("heading")).toHaveText("交接前核对 · 模拟成员");
  await expect(reasons).toHaveText(["消息 · coverage-message · 序号 1 · 当前有 2 条精确匹配，无法唯一确定。"]);
  await rehearsalToggle.press("Enter");
  await expect(rehearsalRows).toHaveText(rehearsed(0,0,1));
  await expect(jump).toHaveCount(0);
  await rehearsalToggle.press("Enter");
  messages=[{...message,seq:2}];
  await expect(totals).toHaveText(expected(0,0,1),{timeout:10000});
  await expect(reasons).toHaveText(["消息 · coverage-message · 序号 1 · 未找到所选项。同一标识当前只找到序号 2。"]);
  const messageSummary=packet.getByText("消息（已选 1/8）",{exact:true});
  await messageSummary.press("Enter");
  await rehearsalToggle.press("Enter");
  await expect(rehearsalRows).toHaveText(rehearsed(0,1,0));
  await expect(packet.getByRole("checkbox",{name:"选择消息：序号 2",exact:true})).not.toBeVisible();
  await jump.press("Enter");
  await expect(messageSummary).toBeFocused();
  await expect(packet.getByRole("checkbox",{name:"选择消息：序号 2",exact:true})).toBeChecked();
  await expect(target).toHaveValue(member.agentId);
  await expect(rehearsalRows).toHaveText(rehearsed(0,1,0));
  messages=[];
  await expect(reasons).toHaveText(["消息 · coverage-message · 序号 1 · 当前核对范围内没有同一标识的记录。"],{timeout:10000});
  await expect(rehearsalRows).toHaveText(rehearsed(0,0,1));
  await expect(jump).toHaveCount(0);
  const retainedMessage={...message,messageId:"coverage-retained",seq:3};
  const uncertainMessage={...message,messageId:"coverage-ambiguous",seq:4};
  const expiredMessage={...message,messageId:"coverage-expired",seq:5};
  const checkbox=seq=>packet.getByRole("checkbox",{name:`选择消息：序号 ${seq}`,exact:true});
  const prune=rehearsal.getByRole("button",{name:"移除已确认不可用的选材",exact:true});
  const candidates=rehearsal.getByRole("list",{name:"可移除的选材",exact:true});
  messages=[message,retainedMessage,uncertainMessage,expiredMessage];
  for(const seq of [3,4,5])await checkbox(seq).press("Space");
  await expect(rehearsalRows).toHaveText(rehearsed(4,0,0,4));
  await page.evaluate(()=>{
   window.coverageClipboardWrites=0;
   Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async()=>{window.coverageClipboardWrites++;}}});
  });
  hasOlderMessages=true;
  messages=[retainedMessage,uncertainMessage,{...uncertainMessage,content:"另一条匹配记录"},{...expiredMessage,seq:6}];
  await expect(rehearsalRows).toHaveText(rehearsed(1,1,2,4),{timeout:10000});
  await expect(prune).toBeDisabled();
  await expect(candidates).toHaveCount(0);
  await prune.press("Enter");
  await expect(rehearsalRows).toHaveText(rehearsed(1,1,2,4));
  hasOlderMessages=false;
  await expect(prune).toBeEnabled({timeout:10000});
  await expect(candidates.getByRole("listitem")).toHaveText([
   "消息 · coverage-message · 序号 1 · 当前核对范围内没有同一标识的记录。",
   "消息 · coverage-expired · 序号 5 · 未找到所选项。同一标识当前只找到序号 6。",
  ]);
  await prune.press("Enter");
  await expect(prune).toBeFocused();
  await expect(prune).toBeDisabled();
  await expect(rehearsal.getByRole("status")).toHaveText("可移除 0 项选材。");
  await expect(rehearsalRows).toHaveText(rehearsed(1,0,1,2));
  await expect(checkbox(3)).toBeChecked();
  await expect(checkbox(4)).toBeChecked();
  await expect(checkbox(6)).not.toBeChecked();
  await expect(target).toHaveValue(member.agentId);
  assert.equal(await page.evaluate(()=>window.coverageClipboardWrites),0);
  await rehearsalToggle.press("Enter");

  appendResponse="wrong-run";
  await panel.getByRole("button",{name:"刷新传递审计",exact:true}).press("Enter");
  await expect(remaining).toBeVisible();
  await mark(articles.first()).press("Space");
  await expect(progress(1,2)).toBeVisible();
  await pending.press("Space");
  await articles.getByText("原传递引用",{exact:true}).press("Enter");
  await openTrace.press("Enter");
  await expect(trace.getByText("还有后续传递记录未核对。",{exact:true})).toBeVisible();
  await loadMore.press("Enter");
  await expect(retry).toBeVisible();
  await expect(panel.getByText("传递审计响应无法匹配原工作与收据，未显示未核对内容。",{exact:true})).toBeVisible();
  await expect(trace.getByText("此次读取未完成，以下仅为先前保留的记录。",{exact:true})).toBeVisible();
  await expect(trace.getByText("x3",{exact:true})).toHaveCount(0);
  appendResponse="valid";
  appendGate=new Promise(resolve=>{releaseAppend=resolve;});
  await retry.press("Enter");
  await expect(retry).toHaveAttribute("aria-disabled","true");
  await expect.poll(()=>receiptReads.length).toBe(initialReads+7);
  await selected.selectOption(other.runId);
  await expect(review).toHaveCount(0);
  await expect(grouped).toHaveCount(0);
  await expect(trace).toHaveCount(0);
  await expect(reference).toHaveCount(0);
  allAcknowledged=true;
  await selected.selectOption(run.runId);
  await expect(packet.getByRole("button",{name:"打开上下文选材",exact:true})).toBeVisible();
  await panel.locator("summary").first().press("Enter");
  await panel.getByRole("button",{name:"读取传递审计",exact:true}).press("Enter");
  await expect(remaining).toBeVisible();
  await expect(trace).toHaveCount(0);
  await articles.first().getByText("原传递引用",{exact:true}).press("Enter");
  await articles.first().getByRole("button",{name:"追踪原包接收方",exact:true}).press("Enter");
  const lateAppend=page.waitForResponse(response=>{
   const request=response.request();
   if(new URL(request.url()).pathname!=="/rpc")return false;
   const {method,params}=request.postDataJSON();
   return method==="team.contextTransfers"&&params.runId===run.runId&&params.after==="x2";
  });
  releaseAppend();
  appendGate=undefined;
  await (await lateAppend).finished();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await expect(trace.getByText("还有后续传递记录未核对。",{exact:true})).toBeVisible();
  await expect(traceReceivers.nth(0).getByRole("listitem")).toHaveText(["x1 · 已接收确认"]);
  await expect(traceReceivers.nth(1).getByRole("listitem")).toHaveText(["x2 · 已接收确认 · 授权已移除"]);
  await expect(trace.getByText("x3",{exact:true})).toHaveCount(0);
  await trace.getByRole("button",{name:"返回传递明细",exact:true}).press("Enter");
  await expect(filtered).toContainText("显示 2 / 2 条已核对记录");
  await expect(blockerQueue.getByRole("listitem")).toHaveCount(0);
  await expect(progress(0,2)).toBeVisible();
  await expect(mark(articles.first())).not.toBeChecked();
  await expect(retry).toHaveCount(0);
  await expect(reference).toHaveValue("");
  await expect(kind).toHaveValue("transferId");
  await expect(pending).not.toBeChecked();
  await pending.press("Space");
  await expect(grouped.getByRole("listitem")).toHaveCount(0);
  await expect(grouped.getByText("已核对的记录中没有待接收确认的传递。",{exact:true})).toBeVisible();
  await expect(remaining).toBeVisible();
  assert.deepEqual(receiptReads,[
   [run.runId,undefined],[run.runId,"x2"],
   [run.runId,undefined],[run.runId,"x2"],[run.runId,"x2"],[run.runId,"x2"],
   [run.runId,undefined],[run.runId,"x2"],[run.runId,"x2"],
   [run.runId,undefined],
  ]);

  reviewGapFixture=true;
  const gapReadStart=receiptReads.length;
  const refresh=panel.getByRole("button",{name:"刷新传递审计",exact:true});
  await refresh.press("Enter");
  await expect(progress(0,5)).toBeVisible();
  const reviewedPending=filtered.getByRole("checkbox",{name:"仅看已复核但待接收确认的传递",exact:true});
  const transfer=id=>filtered.getByRole("article",{name:`传递 ${id}`,exact:true});
  const [t1,t2,t3,t4,t5]=["t1","t2","t3","t4","t5"].map(transfer);
  const gapLabel="本次已复核 · 尚无接收确认收据";
  const localState=()=>page.evaluate(()=>({
   local:{...localStorage},session:{...sessionStorage},clipboardWrites:window.coverageClipboardWrites,
  }));
  const before=await localState();
  for(const article of [t1,t2,t5])await mark(article).press("Space");
  await priority(t1).selectOption("blocked");
  await priority(t2).selectOption("blocked");
  await priority(t5).selectOption("informational");
  await unreviewed.press("Space");
  await reviewedPending.press("Space");
  await expect(unreviewed).not.toBeChecked();
  await expect(articles).toHaveCount(2);
  for(const article of [t1,t5])await expect(article.getByText(gapLabel,{exact:true})).toBeVisible();
  await expect(filtered.getByText("显示 2 / 5 条已核对记录。",{exact:true})).toBeVisible();
  await expect(remaining).toBeVisible();
  await expect(progress(3,5)).toBeVisible();
  await unreviewed.press("Space");
  await expect(reviewedPending).not.toBeChecked();
  await expect(articles).toHaveCount(2);
  for(const article of [t3,t4])await expect(article).toBeVisible();
  await reviewedPending.press("Space");
  await removed.check();
  await expect(articles).toHaveCount(1);
  await expect(t5).toBeVisible();

  await mode.selectOption("pending_receipt");
  await kind.selectOption("packetId");
  await reference.fill("a".repeat(64));
  await priority(t5).selectOption("blocked");
  const locate=id=>blockerQueue.getByRole("button",{name:`定位原记录 ${id}`,exact:true});
  await locate("t5").press("Enter");
  await expect(t5).toBeFocused();
  await expect(removed).toBeChecked();
  await expect(reviewedPending).toBeChecked();
  await expect(mode).toHaveValue("pending_receipt");
  await expect(t2).toHaveCount(0);
  await locate("t2").press("Enter");
  await expect(t2).toBeFocused();
  await expect(t2.getByText(gapLabel,{exact:true})).toHaveCount(0);
  await expect(removed).not.toBeChecked();
  await expect(reviewedPending).not.toBeChecked();
  await expect(mode).toHaveValue("all");
  await expect(kind).toHaveValue("packetId");
  await expect(reference).toHaveValue("a".repeat(64));
  await expect(pending).toBeChecked();
  await priority(t1).selectOption("informational");
  await reviewedPending.press("Space");
  await expect(articles).toHaveCount(2);
  assert.deepEqual(await localState(),before);
  assert.deepEqual(receiptReads.slice(gapReadStart),[[run.runId,undefined]]);

  await loadMore.press("Enter");
  await expect(progress(3,6,false)).toBeVisible();
  await expect(articles).toHaveCount(2);
  await expect(mark(t1)).toBeChecked();
  await expect(mark(t5)).toBeChecked();
  await reviewedPending.press("Space");
  const longTransfer=transfer(longTransferId);
  await longTransfer.getByText("原传递引用",{exact:true}).press("Enter");
  await expect(longTransfer.getByText(longTransferId,{exact:true})).toBeVisible();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  await reviewedPending.press("Space");
  await mark(t1).press("Space");
  await expect(t1).toHaveCount(0);
  await expect(mark(t5)).toBeFocused();
  await mark(t5).press("Space");
  await expect(articles).toHaveCount(0);
  await expect(reviewedPending).toBeFocused();
  await expect(progress(1,6,false)).toBeVisible();
  assert.deepEqual(await localState(),before);
  assert.deepEqual(receiptReads.slice(gapReadStart),[[run.runId,undefined],[run.runId,"t5"]]);

  await refresh.press("Enter");
  await expect(progress(0,5)).toBeVisible();
  await expect(reviewedPending).toBeChecked();
  await expect(articles).toHaveCount(0);
  await reviewedPending.press("Space");
  await mark(t1).press("Space");
  await reviewedPending.press("Space");
  await expect(t1).toBeVisible();
  await selected.selectOption(other.runId);
  await expect(reviewedPending).toHaveCount(0);
  await selected.selectOption(run.runId);
  await panel.locator("summary").first().press("Enter");
  await panel.getByRole("button",{name:"读取传递审计",exact:true}).press("Enter");
  await expect(progress(0,5)).toBeVisible();
  await expect(reviewedPending).not.toBeChecked();
  await expect(mark(t1)).not.toBeChecked();
  assert.deepEqual(receiptReads.slice(gapReadStart),[
   [run.runId,undefined],[run.runId,"t5"],[run.runId,undefined],[run.runId,undefined],
  ]);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{releaseAppend?.();await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkTeamContextCoverage};
