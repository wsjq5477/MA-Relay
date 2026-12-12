const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkMarkdownNotePreview(browser,url){
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const origin=new URL(url).origin,unexpected=[],errors=[];
 try{
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push("outside");return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   if(["snapshot","preview.preferences","graphPending","graphLayout","preview.settings","browser.status"].includes(req.postDataJSON().method))return route.continue();
   unexpected.push(req.postDataJSON().method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"设置",exact:true}).press("Enter");
  await page.getByText("检查本地记忆 Markdown",{exact:true}).press("Enter");
  const box=page.getByRole("region",{name:"记忆 Markdown 文件检查",exact:true});
  const picker=box.getByLabel("本地候选记忆 Markdown 文件",{exact:true});
  const status=box.locator(":scope > [role=status]");
  const comparison=box.getByRole("region",{name:"版本对比",exact:true});
  const candidate=comparison.getByLabel("本地对比记忆 Markdown 文件",{exact:true});
  const comparisonStatus=comparison.getByRole("status"),delta=comparison.locator("dl");
  const conclusion=comparison.locator("[aria-live=polite] > p").filter({hasText:/^(不可评估|审阅受阻|证据不足|需要复核|可继续审阅)：/});
  const load=(raw,input=picker)=>input.setInputFiles({name:"PRIVATE-FILENAME.md",mimeType:"text/markdown",buffer:Buffer.from(raw)});
  const value={id:"a".repeat(64),spaceId:"PRIVATE-SPACE",state:"published",author:"PRIVATE-AUTHOR"};
  const raw=JSON.stringify(value), doc=h=>"---\n"+h+"\n---\nPRIVATE-CONTENT 中🙂";
  await load(doc(raw));
  await expect(box.getByText("文件记录状态",{exact:true})).toBeVisible();
  await expect(box.getByText("已发布",{exact:true})).toBeVisible();
  await expect(box.getByText(String(Buffer.byteLength(doc(raw))),{exact:true})).toBeVisible();
  await expect(box.getByText("未声明",{exact:true})).toBeVisible();
  await load(doc(JSON.stringify({...value,sourceRef:"https://example.invalid/PRIVATE-SOURCE"})));
  await expect(box.getByText("已声明，未验证",{exact:true})).toBeVisible();
  await expect(box.getByText("未声明",{exact:true})).toHaveCount(0);
  await expect(box).not.toContainText(/PRIVATE-|中🙂/);
  await load(doc(raw.replace('"state"','"state":"published","\\u0073tate"')));
  await expect(status).toHaveText("无法预览此文件。");
  await expect(box.getByText("已发布",{exact:true})).toHaveCount(0);
  await expect(box.getByText("已声明，未验证",{exact:true})).toHaveCount(0);
  await load(doc(raw).padEnd(32769));await expect(status).toHaveText("文件超过 32 KiB。");
  await load(doc(JSON.stringify({...value,state:"pending"})));
  await expect(box.getByText("其他状态",{exact:true})).toBeVisible();
  await expect(box.getByText("未声明",{exact:true})).toBeVisible();

  const pending={...value,state:"pending",sourceRef:"https://example.invalid/PRIVATE-SOURCE"};
  const matching=doc(JSON.stringify(pending));
  const sameState=delta.getByText("声明状态相同",{exact:true});
  const mismatch=comparison.getByText("所选文件无法比较。",{exact:true});
  await load(matching);
  for(const patch of [{spaceId:"PRIVATE-OTHER-SPACE"},{id:"b".repeat(64)}]){
   await load(doc(JSON.stringify({...pending,...patch})),candidate);
   await expect(mismatch).toBeVisible();
   await expect(conclusion).toHaveText("不可评估：记录身份不一致");
   await expect(delta).toHaveCount(0);
  }
  await load(matching,candidate);
  await expect(sameState).toBeVisible();
  await expect(delta.getByText("来源声明相同",{exact:true})).toBeVisible();
  await expect(conclusion).toHaveText("可继续审阅：来源声明一致，真实性未验证");
  await load(doc(JSON.stringify({...pending,state:"deleted"})),candidate);
  await expect(delta.getByText("声明状态不同",{exact:true})).toBeVisible();
  await expect(delta.getByText("来源声明相同",{exact:true})).toBeVisible();
  await load(doc(JSON.stringify({...pending,sourceRef:pending.sourceRef+"/other"})),candidate);
  await expect(sameState).toBeVisible();
  await expect(delta.getByText("来源声明不同",{exact:true})).toBeVisible();
  await expect(conclusion).toHaveText("需要复核：来源声明冲突");
  await expect(box).not.toContainText(/PRIVATE-|[ab]{64}|中🙂/);
  await expect(box.locator("a,[href],[src],[download]")).toHaveCount(0);
  assert.ok(await comparison.evaluate(e=>e.scrollWidth<=e.clientWidth+1));

  for(const [sourceRef,label] of [[undefined,"未声明"],[null,"声明无效"],["","声明无效"],[" \t","声明无效"]]){
   await load(doc(JSON.stringify({...pending,sourceRef})),candidate);
   await expect(sameState).toBeVisible();
   await expect(delta.getByText(label,{exact:true})).toBeVisible();
   await expect(conclusion).toHaveText(sourceRef===undefined ? "证据不足：来源声明不完整" : "审阅受阻：来源声明无效");
   await expect(delta.getByText("已声明，未验证",{exact:true})).toBeVisible();
   await expect(delta.getByText(/^来源声明(相同|不同)$/)).toHaveCount(0);
  }

  const delayed=matching+"\nPRIVATE-DELAYED";
  await page.evaluate(size=>{
   const read=Blob.prototype.arrayBuffer;
   Blob.prototype.arrayBuffer=function(){
    if(this.size!==size)return read.call(this);
    return new Promise((resolve,reject)=>{
     window.finishNoteRead=()=>read.call(this).then(resolve,reject);
    });
   };
  },Buffer.byteLength(delayed));
  for(const [input,slotStatus] of [[picker,status],[candidate,comparisonStatus]]){
   await load(matching);
   await load(matching,candidate);
   await expect(sameState).toBeVisible();
   await load(delayed,input);
   await expect(slotStatus).toHaveText("正在读取本地文件。");
   await expect(conclusion).toHaveCount(0);
   await expect(delta).toHaveCount(0);
   await load("PRIVATE-INVALID-NOTE",input);
   await expect(slotStatus).toHaveText("无法预览此文件。");
   await page.evaluate(async()=>{
    const finish=window.finishNoteRead;
    delete window.finishNoteRead;
    await finish();
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   });
   await expect(slotStatus).toHaveText("无法预览此文件。");
   await expect(delta).toHaveCount(0);
  }

  await load(matching,candidate);
  await expect(sameState).toBeVisible();
  await box.getByRole("button",{name:"清除预览文件",exact:true}).click();
  await expect(delta).toHaveCount(0);
  await expect(box.getByText("文件记录状态",{exact:true})).toHaveCount(0);
  await load(matching);
  await expect(sameState).toBeVisible();
  await comparison.getByRole("button",{name:"清除对比文件",exact:true}).click();
  await expect(delta).toHaveCount(0);
  await expect(box.getByText("文件记录状态",{exact:true})).toBeVisible();
  assert.ok(await box.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkMarkdownNotePreview};
