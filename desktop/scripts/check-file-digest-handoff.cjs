const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {expect}=require("../node_modules/@playwright/test");
async function checkFileDigestHandoff(browser,url) {
 const page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"});
 const origin=new URL(url).origin, unexpected=[], errors=[];
 let rpcCalls=0;
 const d="E:\\Synthetic-Binary-Verify",member={agentId:"checksum-member",entryKey:"checksum-fixture",name:"模拟成员",kind:"mcp",role:"leader",purpose:"核对",inputs:"",outputs:"",limitations:"",revision:1,disabled:false};
 const run={runId:"checksum-run",teamId:"checksum-team",name:"本机校验",goal:"合成目标",acceptance:"条件",charter:"",leaderId:member.agentId,memberIds:[member.agentId],state:"active",paused:false,revision:1};
 const truth=Buffer.from([0,255,34,3,27]),hash=createHash("sha256").update(truth).digest("hex");
 const mismatchHash=hash.slice(0,7)+(hash[7]==="0"?"1":"0")+hash.slice(8);
 const malformed="invalid-sha256-fixture";
 const otherName="unselected-fixture.bin",otherBytes=Buffer.from([0,1,2]);
 const otherHash=createHash("sha256").update(otherBytes).digest("hex");
 const localValues=[hash,mismatchHash,malformed,"synthetic.bin",otherName,otherHash,truth.toString("base64").replace(/=+$/,"")].map(value=>value.toLowerCase());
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
   if(u.pathname!=="/rpc")return route.continue();
   const {method,params={}}=req.postDataJSON();
   // Ignore only exact existing read-only background polling; retain all payload and mutation guards.
   const keys=Object.keys(params);
   const idle=keys.length===0&&["snapshot","graphPending","team.snapshot"].includes(method)
    ||method==="team.refresh"&&keys.length===1&&params.runId===run.runId;
   if(!idle)rpcCalls++;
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
   const digest=crypto.subtle.digest.bind(crypto.subtle);
   const arrayBuffer=File.prototype.arrayBuffer;
   window.digestFileReads=0;
   File.prototype.arrayBuffer=function(){
    window.digestFileReads++;
    return arrayBuffer.call(this);
   };
   window.testDigestHold=false;window.digestClipboard=[];window.digestClipboardFail=false;
   Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{if(window.digestClipboardFail)throw Error("fixture");window.digestClipboard.push(text);}}});
   Object.defineProperty(crypto.subtle,"digest",{configurable:true,value:async (...args)=>{
    if(window.testDigestHold){await new Promise(resolve=>{window.releaseTestDigest=resolve;});}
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
   [`${selectedEntry}\n${otherHash}  nested/${otherName}`,invalid],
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

  const rpcBeforeBatch=rpcCalls;
  const readsBeforeBatch=await page.evaluate(()=>window.digestFileReads);
  const batchFile=region.getByLabel("选择一批本机文件",{exact:true});
  const batchVerify=region.getByRole("button",{name:"核对所选文件",exact:true});
  const coverage=region.getByRole("group",{name:"清单核对覆盖",exact:true});
  await expect(batchFile).toHaveCount(0);
  await region.getByRole("checkbox",{name:"批量核对所选文件",exact:true}).check();
  await coverage.getByRole("checkbox",{name:"记录各文件名的核对结果",exact:true}).check();
  const otherFile={...f(otherBytes),name:otherName};
  for (const [files,hint] of [
   [[f(truth),f(otherBytes)],"未核对：批量选择包含重复的文件名。"],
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
  assert.equal(rpcCalls,rpcBeforeBatch);
  assert.ok(await region.evaluate(x=>x.scrollWidth<=x.clientWidth+1));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkFileDigestHandoff};
