const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {expect}=require("../node_modules/@playwright/test");
async function checkLocalChecksumVerify(browser,url) {
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const origin=new URL(url).origin, unexpected=[], errors=[];
 const d="E:\\Synthetic-Binary-Verify",member={agentId:"checksum-member",entryKey:"checksum-fixture",name:"模拟成员",kind:"mcp",role:"leader",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false};
 const run={runId:"checksum-run",teamId:"checksum-team",name:"本机校验",goal:"合成目标",acceptance:"条件",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
 const truth=Buffer.from([0,255,34,3,27]),hash=createHash("sha256").update(truth).digest("hex");
 const f=(buffer)=>({name:"synthetic.bin",mimeType:"application/octet-stream",buffer});
 try{
  page.on("pageerror",err=>errors.push(err.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();let result;
   if(method==="preview.preferences")result={directory:d,platform:"win32",theme:"dark",distribution:""};
   if(method==="snapshot")result={directory:d,configured:true,teamSpaceSupported:true,machines:[],nodes:[],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
   if(method==="team.snapshot")result={stage:"I07C1",automaticCoordination:false,agents:[member],teams:[],runs:[run]};
   if(method==="team.refresh"&&params.runId===run.runId)result={run,members:[member],documents:[],messages:[],hasOlderMessages:false,deliveries:[],attempts:[],workItems:[],handoffGrants:[],handoffs:[],acceptance:null};
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method+":"+params.op);return route.abort();
  });
  await page.addInitScript(()=>{
   const readFile=File.prototype.arrayBuffer;
   window.testFileReads=0;
   File.prototype.arrayBuffer=function(){
    window.testFileReads++;
    if(this.name===window.testUnreadableName)return Promise.reject(new Error("fixture read failure"));
    if(window.testHoldNextRead){
     window.testHoldNextRead=false;
     return readFile.call(this).then(bytes=>new Promise((resolve,reject)=>{
      window.finishTestRead=fail=>fail?reject(new Error("fixture read failure")):resolve(bytes);
     }));
    }
    return readFile.call(this);
   };
   const digest=crypto.subtle.digest.bind(crypto.subtle);
   window.testDigestHold=false;
   window.testDigestCalls=0;
   const testDigest=async (...args)=>{
    window.testDigestCalls++;
    if(window.testDigestMode==="unsupported")throw new DOMException("fixture private detail","NotSupportedError");
    if(window.testDigestHold){await new Promise(resolve=>{window.releaseTestDigest=resolve;});}
    return digest(...args);
   };
   Object.defineProperty(crypto.subtle,"digest",{configurable:true,get:()=>window.testDigestMode==="missing"?undefined:testDigest});
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  await page.getByRole("combobox",{name:"当前工作",exact:true}).selectOption(run.runId);
  await page.getByText("核对本机文件 SHA-256",{exact:true}).press("Enter");
  const region=page.getByRole("region",{name:"本机文件校验",exact:true});
  const digest=region.getByRole("textbox",{name:"预期 SHA-256",exact:true});
  const file=region.getByLabel("选择本机文件",{exact:true});
  const verify=region.getByRole("button",{name:"核对文件",exact:true});
  const status=region.getByRole("status");
  const counts=()=>page.evaluate(()=>[window.testFileReads,window.testDigestCalls]);
  async function expectUnavailable(button,mode){
   const [before,digests]=await counts(),attempts=mode==="missing"?0:1;
   await page.evaluate(mode=>{window.testDigestMode=mode;},mode);
   try{
    await button.press("Enter");
    await expect(status).toHaveText("当前环境不支持本机 SHA-256 计算。恢复支持后，请点击原按钮重试，无需重选文件。");
    await expect(button).toBeEnabled();
   }finally{await page.evaluate(()=>{delete window.testDigestMode;});}
   assert.deepEqual(await counts(),[before+attempts,digests+attempts]);
  }
  await expect(verify).toBeDisabled();
  await file.setInputFiles(f(truth));
  await digest.fill("   ");
  await expect(digest).not.toHaveAttribute("aria-invalid","true");
  const compute=region.getByRole("button",{name:"计算 SHA-256",exact:true});
  const computed=region.getByRole("textbox",{name:"计算得到的 SHA-256",exact:true});
  await expect(compute).toBeEnabled();
  await compute.press("Enter");
  await expect(computed).toHaveValue(hash);
  await expectUnavailable(compute,"missing");
  await expect(computed).toHaveCount(0);
  await expect(region.getByRole("button",{name:"复制 SHA-256",exact:true})).toHaveCount(0);
  await compute.press("Enter");
  await expect(computed).toHaveValue(hash);
  await digest.fill("a".repeat(63));
  await expect(digest).toHaveAttribute("aria-invalid","true");
  await expect(digest).toHaveAccessibleDescription("预期 SHA-256 需要 64 位，当前为 63 位。");
  await expect(verify).toBeDisabled();
  await digest.fill(`g${hash.slice(1)}`);
  await expect(digest).toHaveAccessibleDescription("预期 SHA-256 只能包含数字 0–9 和字母 A–F（不区分大小写）。");
  await expect(verify).toBeDisabled();
  await digest.fill(` ${hash.toUpperCase()} `);
  await expect(digest).not.toHaveAttribute("aria-invalid","true");
  await expect(digest).toHaveAccessibleDescription("");
  await expectUnavailable(verify,"unsupported");
  await expect(digest).toHaveValue(` ${hash.toUpperCase()} `);
  await verify.press("Enter");
  await expect(region.getByRole("status")).toContainText("校验值一致");
  await file.setInputFiles(f(Buffer.from([0,255,34,3,28])));
  await expect(region.getByRole("status")).not.toContainText("校验值一致");
  await verify.press("Enter");
  await expect(region.getByRole("status")).toContainText("校验值不一致");
  await file.setInputFiles(f(truth));
  await page.evaluate(()=>{window.testDigestHold=true;});
  await verify.press("Enter");
  await expect.poll(()=>page.evaluate(()=>!!window.releaseTestDigest)).toBe(true);
  await digest.fill(`${"0".repeat(64)} *synthetic.bin`);
  await page.evaluate(()=>{window.testDigestHold=false;window.releaseTestDigest();});
  await expect(verify).toBeEnabled();
  await expect(region.getByRole("status")).not.toContainText("校验值一致");
  await verify.press("Enter");
  await expect(region.getByRole("status")).toContainText("校验值不一致");
  const reads=await page.evaluate(()=>window.testFileReads);
  const manifest=`${hash}  synthetic.bin`;
  await digest.fill(manifest);
  await expect(verify).toBeEnabled();
  assert.equal(await page.evaluate(()=>window.testFileReads),reads);
  await verify.press("Enter");
  await expect(region.getByRole("status")).toContainText("校验值一致");
  await digest.fill(`${hash.toUpperCase()} *synthetic.bin`);
  await expect(region.getByRole("status")).toBeEmpty();
  await verify.press("Enter");
  await expect(region.getByRole("status")).toContainText("校验值一致");
  await digest.fill(`${hash}  Synthetic.bin`);
  await expect(region.getByRole("status")).toHaveText("清单中的文件名与所选文件不一致。");
  await expect(verify).toBeDisabled();
  await verify.evaluate(button=>button.form.requestSubmit());
  for(const invalid of [`${hash} synthetic.bin`,`${hash}   synthetic.bin`,`${hash}  dist/synthetic.bin`]){
   await digest.fill(invalid);
   await expect(digest).toHaveAttribute("aria-invalid","true");
   await expect(verify).toBeDisabled();
  }
  for(const rejected of [`${manifest}\n${manifest}`,`${manifest}\r\n`,`${hash}  ${"a".repeat(447)}`]){
   await digest.fill(manifest);
   await expect(verify).toBeEnabled();
   const canceled=await digest.evaluate((input,text)=>{
    input.select();
    const data=new DataTransfer();
    data.setData("text/plain",text);
    return !input.dispatchEvent(new ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData:data}));
   },rejected);
   assert.equal(canceled,true);
   await expect(digest).toHaveAttribute("aria-invalid","true");
   await expect(verify).toBeDisabled();
   await verify.evaluate(button=>button.form.requestSubmit());
   await digest.fill('');
   await expect(digest).not.toHaveAttribute("aria-invalid","true");
  }
  assert.equal(await page.evaluate(()=>window.testFileReads),reads+2);

  const summary=page.getByText("核对本机文件 SHA-256",{exact:true});
  await region.getByRole("button",{name:"使用多行 SHA256SUMS 清单",exact:true}).press("Enter");
  const manifestInput=region.getByRole("textbox",{name:"SHA256SUMS 清单",exact:true});
  const coverage=region.getByRole("group",{name:"清单核对覆盖",exact:true});
  const track=coverage.getByRole("checkbox",{name:"记录各文件名的核对结果",exact:true});
  const row=name=>coverage.getByRole("listitem").filter({has:page.getByText(name,{exact:true})});
  const other=name=>({...f(truth),name});
  const bad=Buffer.from([0,255,34,3,28]);
  const readsBeforePathManifest=await page.evaluate(()=>window.testFileReads);
  await manifestInput.fill(manifest+"\n"+hash+"  ./SECRET-PATH/other.bin");
  await expect(manifestInput).toHaveAttribute("aria-invalid","true");
  await expect(region.getByText(/^未核对：第 2 行包含路径。/)).toBeVisible();
  await expect(region.getByText(/^未核对：第 2 行包含路径。/)).not.toContainText("SECRET-PATH");
  await expect(verify).toBeDisabled();
  assert.equal(await page.evaluate(()=>window.testFileReads),readsBeforePathManifest);
  await manifestInput.fill(`${manifest}\n${hash}  second.bin\n${hash}  absent.bin`);
  await expect(track).not.toBeChecked();
  await expect(coverage.getByRole("listitem")).toHaveCount(0);
  await track.check();
  await expect(coverage).toContainText("未核对 3 / 3");
  await file.setInputFiles(f(bad));
  await verify.press("Enter");
  await expect(row("synthetic.bin")).toHaveText("synthetic.bin · 不一致");
  await file.setInputFiles(other("second.bin"));
  await expect(row("synthetic.bin")).toHaveText("synthetic.bin · 不一致");
  await expect(row("second.bin")).toHaveText("second.bin · 未核对");
  await verify.press("Enter");
  await expect(row("second.bin")).toHaveText("second.bin · 一致");
  await file.setInputFiles(f(truth));
  await expect(row("synthetic.bin")).toHaveText("synthetic.bin · 未核对");
  await verify.press("Enter");
  await expect(row("synthetic.bin")).toHaveText("synthetic.bin · 一致");
  await expect(row("absent.bin")).toHaveText("absent.bin · 未核对");
  await expect(coverage).toContainText("未核对 1 / 3");
  await file.setInputFiles(other("Synthetic.bin"));
  await expect(verify).toBeDisabled();
  await verify.evaluate(button=>button.form.requestSubmit());
  assert.equal(await page.evaluate(()=>window.testFileReads),reads+5);
  await expect(coverage).toContainText("未核对 1 / 3");
  await coverage.getByRole("button",{name:"清空核对记录",exact:true}).press("Enter");
  await expect(coverage).toContainText("未核对 3 / 3");
  await file.setInputFiles(f(truth));
  await verify.press("Enter");
  await expect(row("synthetic.bin")).toHaveText("synthetic.bin · 一致");
  await page.evaluate(()=>{window.testDigestHold=true;window.releaseTestDigest=undefined;});
  await verify.press("Enter");
  await expect.poll(()=>page.evaluate(()=>!!window.releaseTestDigest)).toBe(true);
  await manifestInput.fill(`${"0".repeat(64)}  synthetic.bin`);
  await expect(track).not.toBeChecked();
  await track.check();
  await page.evaluate(()=>{window.testDigestHold=false;window.releaseTestDigest();});
  await expect(verify).toBeEnabled();
  await expect(region.getByRole("status")).toBeEmpty();
  await expect(row("synthetic.bin")).toHaveText("synthetic.bin · 未核对");
  await expect(coverage.getByRole("listitem")).toHaveCount(1);
  await verify.press("Enter");
  await expect(row("synthetic.bin")).toHaveText("synthetic.bin · 不一致");
  await summary.press("Enter");
  await expect(region).toBeHidden();
  await summary.press("Enter");
  await expect(track).not.toBeChecked();
  await track.check();
  await expect(coverage).toContainText("未核对 1 / 1");
  assert.equal(await page.evaluate(()=>window.testFileReads),reads+8);

  const batch=region.getByRole("group",{name:"批量核对",exact:true});
  const batchInput=batch.getByLabel("选择一批本机文件",{exact:true});
  const checkBatch=batch.getByRole("button",{name:"核对所选文件",exact:true});
  const conflict=batch.getByText("未核对：所选文件中有同名文件，仅凭文件名无法确定校验值对应哪个文件。请确认文件来源，每个文件名只选一个文件。",{exact:true});
  await region.getByRole("checkbox",{name:"批量核对所选文件",exact:true}).check();
  await manifestInput.fill(`${manifest}\n${createHash("sha256").update(bad).digest("hex")} *synthetic.bin`);
  await batchInput.setInputFiles([f(truth),other("second.bin"),f(bad)]);
  await expect(manifestInput).toHaveAccessibleDescription("未核对：清单包含重复的文件名。");
  await expect(conflict).toBeVisible();
  await expect(checkBatch).toBeDisabled();

  await manifestInput.fill(`${manifest}\n${hash}  second.bin`);
  await track.check();
  await expect(conflict).toBeVisible();
  await expect(checkBatch).toBeDisabled();
  await checkBatch.evaluate(button=>button.form.requestSubmit());
  await expect(batch.getByRole("listitem")).toHaveCount(0);
  await expect(coverage).toContainText("未核对 2 / 2");
  await expect(region.getByRole("status")).toBeEmpty();
  assert.equal(await page.evaluate(()=>window.testFileReads),reads+8);

  await batchInput.setInputFiles([f(truth),other("second.bin")]);
  await expect(conflict).toHaveCount(0);
  await expect(checkBatch).toBeEnabled();
  assert.equal(await page.evaluate(()=>window.testFileReads),reads+8);
  await checkBatch.press("Enter");
  await expect(region.getByRole("status")).toHaveText("所选文件核对完成：一致 2 个，不一致 0 个。");
  assert.equal(await page.evaluate(()=>window.testFileReads),reads+10);

  const hideMatches=batch.getByRole("checkbox",{name:"隐藏一致项",exact:true});
  const items=batch.getByRole("listitem");
  await hideMatches.check();
  await expect(batch.getByText("所选文件均一致。",{exact:true})).toBeVisible();
  assert.equal(await page.evaluate(()=>window.testFileReads),reads+10);

  await manifestInput.fill(`${manifest}\n${hash}  absent.bin\n${hash}  second.bin\n${hash}  retry.bin`);
  await batchInput.setInputFiles([other("retry.bin"),{...f(bad),name:"second.bin"},f(truth)]);
  await expect(hideMatches).toHaveCount(0);
  await page.evaluate(()=>{window.testUnreadableName="retry.bin";});
  await checkBatch.press("Enter");
  const mixed="所选文件核对未完成：一致 1 个，不一致 1 个，未能读取或计算 1 个。";
  await expect(region.getByRole("status")).toHaveText(mixed);
  const matched="第 1 行 · synthetic.bin · 一致";
  const mismatched="第 3 行 · second.bin · 不一致";
  const unreadable="第 4 行 · retry.bin · 未能读取或计算";
  await expect(hideMatches).not.toBeChecked();
  await expect(items).toHaveText([matched,mismatched,unreadable]);
  await hideMatches.check();
  await expect(items).toHaveText([mismatched,unreadable]);
  await expect(region.getByRole("status")).toHaveText(mixed);
  assert.equal(await page.evaluate(()=>window.testFileReads),reads+13);
  await page.evaluate(()=>{delete window.testUnreadableName;});
  const retryBatch=batch.getByRole("button",{name:"重试未能读取或计算的文件",exact:true});
  await expectUnavailable(retryBatch,"missing");
  await expect(items).toHaveText([mismatched,unreadable]);
  await retryBatch.press("Enter");
  await expect(items).toHaveText([mismatched]);
  await expect(region.getByRole("status")).toHaveText("所选文件核对完成：一致 2 个，不一致 1 个。");
  assert.equal(await page.evaluate(()=>window.testFileReads),reads+14);
  await hideMatches.uncheck();
  await expect(items).toHaveText([matched,mismatched,"第 4 行 · retry.bin · 一致"]);
  assert.equal(await page.evaluate(()=>window.testFileReads),reads+14);

  async function replaceDuringRead(button,replace,fail){
   const [before,digests]=await counts();
   await page.evaluate(()=>{window.testHoldNextRead=true;delete window.finishTestRead;});
   await button.press("Enter");
   await expect.poll(()=>page.evaluate(()=>typeof window.finishTestRead)).toBe("function");
   await replace();
   await expect(status).toHaveText("所选文件或清单已更改。请等待上次核对结束，旧结果将被忽略。");
   await expect(checkBatch).toBeDisabled();
   await expect(retryBatch).toHaveCount(0);
   await expect(items).toHaveCount(0);
   await expect(hideMatches).toHaveCount(0);
   await page.evaluate(failed=>window.finishTestRead(failed),fail);
   await expect(checkBatch).toBeEnabled();
   await expect(status).toHaveText("已忽略上次核对结果。请点击“核对所选文件”重新核对。");
   await expect(items).toHaveCount(0);
   await expect(coverage).toContainText("未核对 2 / 2");
   assert.deepEqual(await counts(),[before+1,digests]);
  }

  await manifestInput.fill(`${manifest}\n${hash}  second.bin`);
  await batchInput.setInputFiles([f(bad),other("second.bin")]);
  await track.check();
  await replaceDuringRead(checkBatch,()=>batchInput.setInputFiles([f(truth),other("second.bin")]),false);

  await page.evaluate(()=>{window.testUnreadableName="second.bin";});
  await checkBatch.press("Enter");
  await expect(items).toHaveText([matched,"第 2 行 · second.bin · 未能读取或计算"]);
  await hideMatches.check();
  await page.evaluate(()=>{delete window.testUnreadableName;});
  await replaceDuringRead(retryBatch,async()=>{
   await manifestInput.fill(`${"0".repeat(64)}  second.bin\n${manifest}`);
   await expect(track).not.toBeChecked();
   await track.check();
  },true);

  await expectUnavailable(checkBatch,"unsupported");
  await expect(items).toHaveCount(0);
  await expect(coverage).toContainText("未核对 2 / 2");
  await checkBatch.press("Enter");
  await expect(items).toHaveText(["第 1 行 · second.bin · 不一致","第 2 行 · synthetic.bin · 一致"]);
  await expect(hideMatches).not.toBeChecked();
  await expect(status).toHaveText("所选文件核对完成：一致 1 个，不一致 1 个。");
  assert.equal(await page.evaluate(()=>window.testFileReads),reads+21);

  assert.ok(await region.evaluate(x=>x.scrollWidth<=x.clientWidth+1));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkLocalChecksumVerify};
