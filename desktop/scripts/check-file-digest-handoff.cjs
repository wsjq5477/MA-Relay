const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {expect}=require("../node_modules/@playwright/test");
async function checkFileDigestHandoff(browser,url) {
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const origin=new URL(url).origin, unexpected=[], errors=[];
 let requestCalls=0;
 const d="E:\\Synthetic-Binary-Verify",member={agentId:"checksum-member",entryKey:"checksum-fixture",name:"模拟成员",kind:"mcp",role:"leader",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false};
 const run={runId:"checksum-run",teamId:"checksum-team",name:"本机校验",goal:"合成目标",acceptance:"条件",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
 const truth=Buffer.from([0,255,34,3,27]),hash=createHash("sha256").update(truth).digest("hex");
 const mismatchHash=hash.slice(0,7)+(hash[7]==="0"?"1":"0")+hash.slice(8);
 const malformed="invalid-sha256-fixture";
 const otherName="unselected-fixture.bin",otherBytes=Buffer.from([0,1,2]);
 const otherHash=createHash("sha256").update(otherBytes).digest("hex");
 const middleName="middle-fixture.bin";
 const addedName="z-added-fixture.bin";
 const localValues=[hash,mismatchHash,malformed,"synthetic.bin",otherName,middleName,addedName,otherHash,truth.toString("base64").replace(/=+$/,"")].map(value=>value.toLowerCase());
 const f=(buffer)=>({name:"synthetic.bin",mimeType:"application/octet-stream",buffer});
 try{
  page.on("pageerror",err=>errors.push(err.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   const body=req.postDataBuffer();
   const requestText=`${req.url()}\n${body?.toString("utf8")??""}`.toLowerCase();
   if(body?.includes(truth)||localValues.some(value=>requestText.includes(value))){
    unexpected.push("checksum fixture data in request");return route.abort();
   }
   if(u.pathname!=="/rpc"){requestCalls++;return route.continue();}
   const {method,params={}}=req.postDataJSON();
   // Ignore only exact existing read-only background polling; retain all payload and mutation guards.
   const keys=Object.keys(params);
   const idle=keys.length===0&&["snapshot","graphPending","team.snapshot"].includes(method)
    ||method==="team.refresh"&&keys.length===1&&params.runId===run.runId;
   if(!idle)requestCalls++;
   let result;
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
   const subtle=crypto.subtle;
   const digest=subtle.digest.bind(subtle);
   Object.defineProperty(crypto,"subtle",{configurable:true,get:()=>window.testCryptoUnavailable?undefined:subtle});
   const arrayBuffer=File.prototype.arrayBuffer;
   window.digestFileReads=0;
   window.digestReadFiles=[];
   File.prototype.arrayBuffer=function(){
    window.digestFileReads++;
    window.digestReadFiles.push(this);
    if(this.name===window.holdFileRead){
     return new Promise((_,reject)=>{window.rejectTestFileRead=()=>reject(Error("fixture read failure"));});
    }
    if(this.name===window.failFileRead)return Promise.reject(Error("fixture read failure"));
    return arrayBuffer.call(this);
   };
   window.testDigestHold=false;window.digestClipboard=[];window.digestClipboardFail=false;
   window.digestClipboardAccesses=0;
   window.digestCalls=0;
   Object.defineProperty(navigator,"clipboard",{configurable:true,get:()=>{
    window.digestClipboardAccesses++;
    return {writeText:async text=>{
     window.digestClipboardAccesses++;
     if(window.digestClipboardFail)throw Error("fixture");
     window.digestClipboard.push(text);
    }};
   }});
   Object.defineProperty(subtle,"digest",{configurable:true,value:async (...args)=>{
    window.digestCalls++;
    if(window.testDigestHold){await new Promise(resolve=>{window.releaseTestDigest=resolve;});}
    if(window.failDigest)throw Error("fixture hash failure");
    return digest(...args);
   }});
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"小队设置",exact:true}).press("Enter");
  await page.getByRole("combobox",{name:"当前工作",exact:true}).selectOption(run.runId);
  await page.getByText("核对本机文件 SHA-256",{exact:true}).press("Enter");
  const region=page.getByRole("region",{name:"本机文件校验",exact:true});
  const digest=region.getByRole("textbox",{name:"预期 SHA-256",exact:true});
  const file=region.getByLabel("选择本机文件",{exact:true});
  const verify=region.getByRole("button",{name:"核对文件",exact:true});
  const compute=region.getByRole("button",{name:"计算 SHA-256",exact:true});
  const copy=region.getByRole("button",{name:"复制 SHA-256",exact:true});
  const output=region.getByRole("textbox",{name:"计算得到的 SHA-256",exact:true});
  const result=region.getByRole("status");
  await expect(compute).toBeDisabled();
  await file.setInputFiles(f(truth));
  await expect(verify).toBeDisabled();
  await digest.fill(malformed);
  await expect(digest).toHaveAttribute("aria-invalid","true");
  await expect(region.getByText("预期 SHA-256 只能包含数字 0–9 和字母 A–F（不区分大小写）。",{exact:true})).toBeVisible();
  await expect(verify).toBeDisabled();
  await region.locator("form").evaluate(form=>form.requestSubmit());
  assert.equal(await page.evaluate(()=>window.digestFileReads),0);
  await digest.fill(` ${hash.toUpperCase()} `);
  await verify.press("Enter");
  await expect(result).toHaveText("校验值一致：所选文件和你输入的 SHA-256 匹配。");
  await digest.fill(mismatchHash.toUpperCase());
  await expect(result).toBeEmpty();
  await verify.press("Enter");
  await expect(result).toHaveText("校验值不一致：请核对文件版本以及校验值来源。"
   + `首处差异在第 2 组（每组 4 位），预期 ${mismatchHash.slice(4,8)}，实际 ${hash.slice(4,8)}。`);
  await file.setInputFiles(f(Buffer.from([0,1,2])));
  await expect(result).toBeEmpty();
  await file.setInputFiles([]);
  await expect(result).toBeEmpty();
  await expect(verify).toBeDisabled();
  assert.equal(await page.evaluate(()=>window.digestFileReads),2);
  await digest.fill("");
  await file.setInputFiles(f(truth));
  await expect(output).toHaveCount(0);
  await compute.press("Enter");
  await expect(output).toHaveValue(hash);
  assert.deepEqual(await page.evaluate(()=>window.digestClipboard),[]);
  await copy.press("Enter");
  assert.deepEqual(await page.evaluate(()=>window.digestClipboard),[hash]);
  await page.evaluate(()=>{window.digestClipboardFail=true});
  await copy.press("Enter");
  await expect(output).toBeFocused();
  await expect(region).toContainText("可以手动复制校验值");
  await page.evaluate(()=>{window.testDigestHold=true;});
  await compute.press("Enter");
  await expect.poll(()=>page.evaluate(()=>!!window.releaseTestDigest)).toBe(true);
  await file.setInputFiles(f(Buffer.from([0,1,2])));
  await expect(output).toHaveCount(0);
  await expect(copy).toHaveCount(0);
  await page.evaluate(()=>{window.testDigestHold=false;window.releaseTestDigest();});
  await expect(compute).toBeEnabled();
  await compute.press("Enter");
  await expect(output).toHaveValue(createHash("sha256").update(Buffer.from([0,1,2])).digest("hex"));
  await page.getByText("核对本机文件 SHA-256",{exact:true}).press("Enter");
  await page.getByText("核对本机文件 SHA-256",{exact:true}).press("Enter");
  await expect(output).toHaveCount(0);
  await expect(copy).toHaveCount(0);
  const readsBeforeManifest=await page.evaluate(()=>window.digestFileReads);
  await file.setInputFiles(f(truth));
  const manifestMode=region.getByRole("button",{name:"使用多行 SHA256SUMS 清单",exact:true});
  await manifestMode.press("Enter");
  await expect(digest).toHaveCount(0);
  await expect(compute).toHaveCount(0);
  const manifest=region.getByRole("textbox",{name:"SHA256SUMS 清单",exact:true});
  const otherEntry=`${otherHash}  ${otherName}`;
  const selectedEntry=`${hash.toUpperCase()} *synthetic.bin`;
  await manifest.fill(`${otherEntry}\r\n${selectedEntry}\r\n`);
  await expect(verify).toBeEnabled();
  await expect(result).toBeEmpty();
  assert.equal(await page.evaluate(()=>window.digestFileReads),readsBeforeManifest);
  await verify.press("Enter");
  await expect(result).toHaveText("校验值一致：所选文件和你输入的 SHA-256 匹配。");

  const missing="未核对：清单中没有与所选文件名完全一致的条目。";
  const duplicate="未核对：清单包含重复的文件名。";
  const invalid="未核对：请使用 SHA256SUMS 格式，文件名须为不含路径的名称。";
  for (const [entry,hint] of [
   [otherEntry,missing],
   [`${otherEntry}\n${hash}  Synthetic.bin`,missing],
   [`${selectedEntry}\n${hash}  synthetic.bin`,duplicate],
   [`${selectedEntry}\n${mismatchHash}  synthetic.bin`,duplicate],
   [`${selectedEntry}\n${otherHash}  nested/${otherName}`,"未核对：第 2 行包含路径。请向发布方索取仅含文件名的 SHA256SUMS 清单。也可将原清单中已有的无路径条目原样复制到单独的清单中。"],
   [`${selectedEntry}\n${otherHash}  ${otherName}\u0085`,invalid],
   [`${selectedEntry}\n${malformed}  ${otherName}`,invalid],
   [Array.from({length:33},(_,index)=>`${hash}  fixture-${index}.bin`).join("\n"),"未核对：清单最多 32 条。"],
   [`${selectedEntry}\n${"x".repeat(8192)}`,"未核对：清单最多 8192 个字符。"],
  ]) {
   await manifest.fill(entry);
   await expect(region.getByText(hint,{exact:true})).toBeVisible();
   await expect(result).toBeEmpty();
   await expect(verify).toBeDisabled();
   await region.locator("form").evaluate(form=>form.requestSubmit());
  }
  assert.equal(await page.evaluate(()=>window.digestFileReads),readsBeforeManifest+1);

  await manifest.fill(`${selectedEntry}\n${otherEntry}`);
  await page.evaluate(()=>{window.releaseTestDigest=undefined;window.testDigestHold=true;});
  await verify.press("Enter");
  await expect.poll(()=>page.evaluate(()=>!!window.releaseTestDigest)).toBe(true);
  await file.setInputFiles({...f(otherBytes),name:otherName});
  await page.evaluate(()=>{window.testDigestHold=false;window.releaseTestDigest();});
  await expect(verify).toBeEnabled();
  await expect(result).toBeEmpty();
  await verify.press("Enter");
  await expect(result).toHaveText("校验值一致：所选文件和你输入的 SHA-256 匹配。");
  assert.equal(await page.evaluate(()=>window.digestFileReads),readsBeforeManifest+3);
  await expect(copy).toHaveCount(0);
  assert.deepEqual(await page.evaluate(()=>window.digestClipboard),[hash]);

  const requestsBeforeBatch=requestCalls;
  const readsBeforeBatch=await page.evaluate(()=>window.digestFileReads);
  const batchFile=region.getByLabel("选择一批本机文件",{exact:true});
  const batchVerify=region.getByRole("button",{name:"核对所选文件",exact:true});
  const coverage=region.getByRole("group",{name:"清单核对覆盖",exact:true});
  await expect(batchFile).toHaveCount(0);
  await region.getByRole("checkbox",{name:"批量核对所选文件",exact:true}).check();
  await coverage.getByRole("checkbox",{name:"记录各文件名的核对结果",exact:true}).check();
  const otherFile={...f(otherBytes),name:otherName};
  for (const [files,hint] of [
   [[f(truth),f(otherBytes)],"未核对：所选文件中有同名文件，仅凭文件名无法确定校验值对应哪个文件。请确认文件来源，每个文件名只选一个文件。"],
   [[otherFile,{...f(truth),name:"Synthetic.bin"}],"未核对：批量选择包含清单中没有的文件名。"],
  ]) {
   await batchFile.setInputFiles(files);
   await expect(region.getByText(hint,{exact:true})).toBeVisible();
   await expect(batchVerify).toBeDisabled();
   await expect(result).toBeEmpty();
  }
  await batchFile.setInputFiles([f(truth),otherFile]);
  await expect(batchVerify).toBeEnabled();
  await region.locator("form").evaluate(form=>form.requestSubmit());
  assert.equal(await page.evaluate(()=>window.digestFileReads),readsBeforeBatch);
  await page.evaluate(()=>{window.releaseTestDigest=undefined;window.testDigestHold=true;});
  await batchVerify.press("Enter");
  await expect.poll(()=>page.evaluate(()=>!!window.releaseTestDigest)).toBe(true);
  assert.equal(await page.evaluate(()=>window.digestFileReads),readsBeforeBatch+1);
  await batchFile.setInputFiles([]);
  await page.evaluate(()=>{window.testDigestHold=false;window.releaseTestDigest();});
  await batchFile.setInputFiles([f(truth),{...f(truth),name:otherName}]);
  await expect(batchVerify).toBeEnabled();
  await expect(result).toBeEmpty();
  await expect(coverage).toContainText("未核对 2 / 2");
  assert.equal(await page.evaluate(()=>window.digestFileReads),readsBeforeBatch+1);
  await batchVerify.press("Enter");
  await expect(result).toHaveText("所选文件核对完成：一致 1 个，不一致 1 个。");
  await expect(coverage.getByRole("listitem").filter({hasText:"synthetic.bin"})).toHaveText("synthetic.bin · 一致");
  await expect(coverage.getByRole("listitem").filter({hasText:otherName})).toHaveText(`${otherName} · 不一致`);
  assert.equal(await page.evaluate(()=>window.digestFileReads),readsBeforeBatch+3);
  await batchFile.setInputFiles([f(otherBytes),otherFile]);
  await expect(result).toBeEmpty();
  await expect(coverage).toContainText("未核对 2 / 2");
  assert.equal(await page.evaluate(()=>window.digestFileReads),readsBeforeBatch+3);
  const batch=region.getByRole("group",{name:"批量核对",exact:true});
  const batchRows=batch.getByRole("listitem");
  const retry=batch.getByRole("button",{name:"重试未能读取或计算的文件",exact:true});
  const names=["synthetic.bin",middleName,otherName];
  const readsBeforeTriage=await page.evaluate(()=>window.digestReadFiles.length);
  const recentReads=()=>page.evaluate(start=>window.digestReadFiles.slice(start).map(file=>file.name),readsBeforeTriage);
  const middleFile={...f(truth),name:middleName};
  const wrongLast={...f(truth),name:otherName};
  await manifest.fill(`${otherEntry}\n${selectedEntry}\n${hash}  ${middleName}`);
  await coverage.getByRole("checkbox",{name:"记录各文件名的核对结果",exact:true}).check();
  await batchFile.setInputFiles([f(truth),middleFile,wrongLast]);

  await page.evaluate(()=>{window.testCryptoUnavailable=true;});
  await batchVerify.press("Enter");
  await expect(result).toHaveText("当前环境不支持本机 SHA-256 计算。恢复支持后，请点击原按钮重试，无需重选文件。");
  await expect(batchRows).toHaveCount(0);
  assert.deepEqual(await recentReads(),[]);
  await page.evaluate(name=>{
   window.testCryptoUnavailable=false;
   window.failFileRead=name;
  },middleName);
  await batchVerify.press("Enter");
  const partial="所选文件核对未完成：一致 1 个，不一致 1 个，未能读取或计算 1 个。";
  await expect(result).toHaveText(partial);
  await expect(batchRows).toHaveText([`第 1 行 · ${otherName} · 不一致`,"第 2 行 · synthetic.bin · 一致",`第 3 行 · ${middleName} · 未能读取或计算`]);
  const middleCoverage=coverage.getByRole("listitem").filter({hasText:middleName});
  await expect(middleCoverage).toHaveText(`${middleName} · 未核对`);
  await expect(coverage).toContainText("未核对 1 / 3");
  assert.deepEqual(await recentReads(),names);

  await page.evaluate(()=>{
   window.failFileRead=undefined;
   window.failDigest=true;
  });
  await retry.press("Enter");
  await expect.poll(recentReads).toEqual([...names,middleName]);
  await expect(result).toHaveText(partial);
  await expect(retry).toBeEnabled();
  await expect(middleCoverage).toHaveText(`${middleName} · 未核对`);
  assert.ok(await page.evaluate(start=>window.digestReadFiles[start+3]===window.digestReadFiles[start+1],readsBeforeTriage));

  await page.evaluate(name=>{
   window.failDigest=false;
   window.holdFileRead=name;
  },middleName);
  await retry.evaluate(button=>{button.click();button.click();});
  await expect.poll(()=>page.evaluate(()=>!!window.rejectTestFileRead)).toBe(true);
  await batchFile.setInputFiles([f(otherBytes),middleFile,wrongLast]);
  await expect(batchRows).toHaveCount(0);
  await expect(retry).toHaveCount(0);
  await page.evaluate(name=>{
   window.holdFileRead=undefined;
   window.failFileRead=name;
   window.rejectTestFileRead();
  },middleName);
  await expect(batchVerify).toBeEnabled();
  await expect(result).toHaveText("已忽略上次核对结果。请点击“核对所选文件”重新核对。");
  await expect(coverage).toContainText("未核对 3 / 3");
  assert.deepEqual(await recentReads(),[...names,middleName,middleName]);

  await batchVerify.press("Enter");
  await expect(batchRows).toHaveText([`第 1 行 · ${otherName} · 不一致`,"第 2 行 · synthetic.bin · 不一致",`第 3 行 · ${middleName} · 未能读取或计算`]);
  await page.evaluate(()=>{window.failFileRead=undefined;});
  await retry.press("Enter");
  await expect(result).toHaveText("所选文件核对完成：一致 1 个，不一致 2 个。");
  await expect(batchRows).toHaveText([`第 1 行 · ${otherName} · 不一致`,"第 2 行 · synthetic.bin · 不一致",`第 3 行 · ${middleName} · 一致`]);
  await expect(coverage).toContainText("未核对 0 / 3");
  await expect(retry).toHaveCount(0);
  await expect(batchVerify).toBeDisabled();
  await region.locator("form").evaluate(form=>form.requestSubmit());
  assert.deepEqual(await recentReads(),[...names,middleName,middleName,...names,middleName]);
  assert.ok(await page.evaluate(start=>{
   const files=window.digestReadFiles.slice(start);
   return files[4]===files[1]&&files[8]===files[6]&&files[6]!==files[1];
  },readsBeforeTriage));

  const requestsBeforeCompare=requestCalls;
  const comparisonIO=()=>page.evaluate(()=>[window.digestFileReads,window.digestCalls,window.digestClipboardAccesses]);
  const beforeCompare=await comparisonIO();
  const compareToggle=region.getByText("比较 SHA256SUMS 清单",{exact:true});
  await compareToggle.press("Enter");
  const comparison=region.getByRole("group",{name:"清单声明比较",exact:true});
  const original=comparison.getByRole("textbox",{name:"原 SHA256SUMS 清单",exact:true});
  const updated=comparison.getByRole("textbox",{name:"新 SHA256SUMS 清单",exact:true});
  const comparisonResults=comparison.getByRole("group",{name:"清单声明比较结果",exact:true});
  const compareRows=comparisonResults.getByRole("listitem");
  const base=`${otherEntry}\r\n${selectedEntry}\r\n${hash}  ${middleName}\r\n`;
  const revised=`${hash}  ${addedName}\n${hash.toUpperCase()} *${middleName}\n${mismatchHash}  ${otherName}\n${hash}  Synthetic.bin`;
  const differences=[`${otherName} · 变更`,"synthetic.bin · 移除",`${addedName} · 新增`,"Synthetic.bin · 新增"];
  const allRows=[differences[0],differences[1],`${middleName} · 相同`,differences[2],differences[3]];
  const pasteOriginal=text=>original.evaluate((input,text)=>{
   const data=new DataTransfer();
   data.setData("text/plain",text);
   return input.dispatchEvent(new ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData:data}));
  },text);
  assert.equal(await pasteOriginal(base),true);
  await original.fill(base);
  await expect(comparisonResults).toHaveCount(0);
  await updated.fill(revised);
  await expect(compareRows).toHaveText(allRows);
  await expect(comparisonResults).not.toContainText(/[0-9a-f]{64}/i);
  const differenceFilter=comparisonResults.getByRole("checkbox",{name:"仅显示差异",exact:true});
  await differenceFilter.check();
  await expect(compareRows).toHaveText(differences);
  await updated.fill(base);
  await expect(compareRows).toHaveCount(0);
  await expect(comparisonResults).toContainText("没有声明差异。");
  await updated.fill(revised);
  await differenceFilter.uncheck();
  for (const [field,bad,restored,hint] of [
   [original,`${base}${hash}  synthetic.bin`,base,duplicate],
   [updated,`${revised}\n${mismatchHash}  Synthetic.bin`,revised,duplicate],
   [updated,`${revised}\n${malformed}  ${middleName}`,revised,invalid],
   [original,Array.from({length:33},(_,index)=>`${hash}  fixture-${index}.bin`).join("\n"),base,"未核对：清单最多 32 条。"],
   [updated,"x".repeat(8193),revised,"未核对：清单最多 8192 个字符。"],
  ]) {
   await field.fill(bad);
   await expect(field).toHaveAttribute("aria-invalid","true");
   await expect(comparison.getByText(hint,{exact:true})).toBeVisible();
   await expect(comparisonResults).toHaveCount(0);
   await field.fill("");
   await field.fill(restored);
   await expect(compareRows).toHaveText(allRows);
  }
  assert.equal(await pasteOriginal(`${selectedEntry}\r${otherEntry}`),false);
  await expect(original).toHaveAttribute("aria-invalid","true");
  await expect(comparison.getByText(invalid,{exact:true})).toBeVisible();
  await expect(comparisonResults).toHaveCount(0);
  await original.fill("");
  await original.fill(base);
  await expect(compareRows).toHaveText(allRows);
  await compareToggle.press("Enter");
  await expect(comparison).toBeHidden();
  await expect(manifest).toHaveValue(`${otherEntry}\n${selectedEntry}\n${hash}  ${middleName}`);
  const finalCoverage=[`${otherName} · 不一致`,"synthetic.bin · 不一致",`${middleName} · 一致`];
  await expect(coverage.getByRole("listitem")).toHaveText(finalCoverage);
  await expect(batchRows).toHaveText(finalCoverage.map((row,index)=>`第 ${index+1} 行 · ${row}`));
  await expect(batchVerify).toBeDisabled();
  assert.deepEqual(await batchFile.evaluate(input=>Array.from(input.files,file=>file.name)),names);
  assert.deepEqual(await comparisonIO(),beforeCompare);
  assert.equal(requestCalls,requestsBeforeCompare);

  const summary=page.getByText("核对本机文件 SHA-256",{exact:true});
  await summary.press("Enter");
  await expect(region).toBeHidden();
  await summary.press("Enter");
  await expect(batchRows).toHaveCount(0);
  await expect(result).toBeEmpty();
  assert.deepEqual(await page.evaluate(()=>window.digestClipboard),[hash]);
  assert.equal(requestCalls,requestsBeforeBatch);
  assert.ok(await region.evaluate(x=>x.scrollWidth<=x.clientWidth+1));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkFileDigestHandoff};
