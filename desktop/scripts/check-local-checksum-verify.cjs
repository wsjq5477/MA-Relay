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
   const digest=crypto.subtle.digest.bind(crypto.subtle);
   window.testDigestHold=false;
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
  await expect(verify).toBeDisabled();
  await file.setInputFiles(f(truth));
  await digest.fill("   ");
  await expect(digest).not.toHaveAttribute("aria-invalid","true");
  await expect(region.getByRole("button",{name:"计算 SHA-256",exact:true})).toBeEnabled();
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
  await digest.fill("0".repeat(64));
  await page.evaluate(()=>{window.testDigestHold=false;window.releaseTestDigest();});
  await expect(region.getByRole("status")).not.toContainText("校验值一致");
  await verify.press("Enter");
  await expect(region.getByRole("status")).toContainText("校验值不一致");
  assert.ok(await region.evaluate(x=>x.scrollWidth<=x.clientWidth+1));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkLocalChecksumVerify};
