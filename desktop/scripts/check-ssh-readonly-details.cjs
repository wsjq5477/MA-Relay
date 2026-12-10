const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkSshReadOnlyDetails(browser,url,{baseline=false}={}){
 const page=await browser.newPage({viewport:{width:390,height:820},serviceWorkers:"block"});
 const origin=new URL(url).origin,unexpected=[],errors=[];
 const machine={machineId:"ssh-inspect-original",connectionId:"fixture-connection-one",name:"合成 SSH 机器",kind:"ssh",platform:"linux",online:false,connectionState:"needs_credentials",
  host:"fixture-secret.invalid",keyPath:"C:/fixture-secret/private.pem",username:"fixture-secret-user",
  connectionError:{code:"SSH_AUTH_REQUIRED",message:"fixture-secret error"},daemonVersion:"0.6.0-alpha.76",revision:1};
 const peer={...machine,machineId:"ssh-inspect-peer",connectionId:"fixture-connection-two",connectionState:"awaiting_host_trust",
  daemonVersion:"0.6.2"};
 const agent={nodeId:"fixture-good-node",machineId:machine.machineId,name:"合成 Agent",adapter:"codex",online:true,connected:true,status:"connected",executionSupported:true};
 let phase="credentials", snaps=0;
 try{
  await page.addInitScript(()=>{
   window.fixtureSshCopies=[]; window.fixtureSshClipboardBlocked=false;
   Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{
    if(window.fixtureSshClipboardBlocked)throw Error("clipboard denied");
    window.fixtureSshCopies.push(text);
   }}});
  });
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method}=req.postDataJSON();let result;
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="snapshot"){
    snaps++;
    if(phase==="stale")return route.abort();
    const n=phase==="replaced"?{...machine,connectionId:"fixture-different",daemonVersion:"9.9.9"}:phase==="ready"?{...machine,online:true,connectionState:"online",daemonVersion:"0.6.1"}:phase==="handshaking"?{...machine,connectionState:"handshaking"}:phase==="trust"?{...machine,connectionState:"awaiting_host_trust"}:machine;
    const machines=[phase==="missing-stage"?{...n,online:true,connectionState:undefined,stage:undefined}:n];
    if(phase==="credentials-without-error")machines[0]={...n,connectionError:undefined,daemonVersion:"0.6.3"};
    if(phase==="same-name")machines.push(peer);
    result={directory:"",configured:true,machineManagement:true,machines,nodes:[agent],agents:{revision:1,connected:true,items:[]},tasks:[],conversations:[]};
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  const section=page.getByRole("region",{name:machine.name,exact:true});
  const summary=section.locator(".inventory-menu > summary").filter({has:page.locator("svg")}).and(section.locator('summary[aria-label="合成 SSH 机器 的更多操作"]'));
  await summary.press("Enter");
  const details=section.getByRole("button",{name:"连接详情",exact:true});
  await details.press("Enter");
  if(baseline){
   const dialog=page.getByRole("dialog",{name:"重新连接 Linux 机器",exact:true});
   await expect(dialog.getByRole("textbox",{name:"服务器地址",exact:true})).toHaveValue(machine.host);
   await expect(dialog.getByRole("button",{name:"测试连接",exact:true})).toBeVisible();
   await dialog.getByRole("button",{name:"关闭机器接入",exact:true}).click();
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log("baseline details opens reconnect form");
   return;
  }
  const dialog=page.getByRole("dialog",{name:"SSH 连接详情",exact:true});
  await expect(dialog).toBeVisible();
  const close=dialog.getByRole("button",{name:/关闭/}).first();
  await expect(close).toBeFocused();
  await expect(dialog.getByText("已在最新快照中匹配所选机器和连接。",{exact:true})).toBeVisible();
  await expect(dialog.getByText(/等待输入凭据/).first()).toBeVisible();
  const stageSummary=dialog.getByRole("region",{name:"端点阶段摘要",exact:true});
  const faultEvidence="仅凭阶段记录无法确认是否已报告故障。";
  await expect(stageSummary).toContainText("阶段来自最新读取的连接记录");
  const credentialSetting=stageSummary.getByText("建议核对本机为此连接选择的 SSH 凭据。",{exact:true});
  await expect(credentialSetting).toBeVisible();
  await expect(stageSummary.getByText(faultEvidence,{exact:true})).toBeVisible();
  await expect(dialog.getByText("最后记录阶段",{exact:true})).toBeVisible();
  await expect(stageSummary).toContainText("建议下一步核对：SSH 认证结果");
  await expect(dialog.getByText("0.6.0-alpha.76",{exact:true})).toBeVisible();
  await expect(dialog.locator("input,textarea:not([readonly])")).toHaveCount(0);
  assert.doesNotMatch(await dialog.innerText(),/fixture-secret|SSH_AUTH_REQUIRED/);
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  if(process.env.SSH_DETAIL_SCREENSHOT)await dialog.screenshot({path:process.env.SSH_DETAIL_SCREENSHOT});
  async function update(next){
   const before=snaps;phase=next;
   await page.getByRole("button",{name:"刷新数据",exact:true}).evaluate(el=>el.click());
   await expect.poll(()=>snaps).toBeGreaterThan(before);
  }
  await dialog.getByText("支持诊断摘要",{exact:true}).press("Enter");
  const field=dialog.getByRole("textbox",{name:"可复制的 SSH 诊断摘要",exact:true});
  const copy=dialog.getByRole("button",{name:"复制 SSH 诊断摘要",exact:true});
  const expected="SSH 连接诊断\n记录来源：最新读取的记录\n最后记录阶段：needs_credentials\n"+faultEvidence;
  await expect(field).toHaveValue(expected);
  await copy.press("Enter");
  await expect(dialog.getByText("已复制 SSH 诊断摘要。",{exact:true})).toBeVisible();
  assert.deepEqual(await page.evaluate(()=>window.fixtureSshCopies),[expected]);
  assert.doesNotMatch(expected,/fixture-secret|fixture-connection|0\.6\.0/);
  await page.evaluate(()=>{window.fixtureSshClipboardBlocked=true;});
  await copy.press("Enter");
  await expect(field).toBeFocused();
  assert.ok(await field.evaluate(el=>el.selectionStart===0&&el.selectionEnd===el.value.length));
  await update("credentials-without-error");
  await expect(dialog.getByText("0.6.3",{exact:true})).toBeVisible();
  await expect(field).toHaveValue(expected);
  await expect(credentialSetting).toBeVisible();
  await expect(stageSummary.getByText(faultEvidence,{exact:true})).toBeVisible();
  await update("stale");
  await expect(field).toHaveValue(/上次保留的记录/);
  await expect(dialog.getByText("快照已过期，显示所选连接的保留记录。",{exact:true})).toBeVisible();
  await expect(credentialSetting).toHaveCount(0);
  await expect(stageSummary).toContainText("建议下一步核对：原连接的最新阶段记录");
  await update("handshaking");
  await expect(stageSummary).toContainText("建议下一步核对：远端后台身份确认结果");
  await update("ready");
  await expect(stageSummary).toContainText("建议下一步核对：当前 Agent 身份与可用性记录");
  await expect(dialog.getByText("0.6.1",{exact:true})).toBeVisible();
  await update("replaced");
  await expect(dialog.getByText("当前快照无法确认所选连接身份。",{exact:true})).toBeVisible();
  await expect(dialog.getByText("9.9.9",{exact:true})).toHaveCount(0);
  await expect(field).toHaveValue(/连接身份无法确认；阶段来自保留记录/);
  await expect(field).toHaveValue(/最后记录阶段：online/);
  await expect(stageSummary).toContainText("阶段来自上次保留的连接记录");
  await expect(stageSummary).toContainText("后台连接状态");
  await update("missing-stage");
  await expect(stageSummary).toContainText("最新读取的连接记录没有可识别的阶段");
  await expect(stageSummary).not.toContainText("后台连接状态");
  await expect(stageSummary).toContainText("建议下一步核对：可定位接入进度的阶段记录");
  await update("trust");
  await expect(stageSummary).toContainText("建议下一步核对：主机身份与信任确认记录");
  await expect(stageSummary.getByText("建议核对本机对此连接的主机信任设置。",{exact:true})).toBeVisible();
  await page.keyboard.press("Escape");await expect(dialog).toHaveCount(0);
  await expect(summary).toBeFocused();
  await update("same-name");
  await expect(section).toHaveCount(2);
  const peerRow=section.nth(1);
  await peerRow.locator('summary[aria-label="合成 SSH 机器 的更多操作"]').press("Enter");
  await peerRow.getByRole("button",{name:"连接详情",exact:true}).press("Enter");
  await expect(dialog.getByText("已在最新快照中匹配所选机器和连接。",{exact:true})).toBeVisible();
  await expect(dialog.getByText("0.6.2",{exact:true})).toBeVisible();
  await expect(dialog.getByText("0.6.0-alpha.76",{exact:true})).toHaveCount(0);
  await dialog.getByText("支持诊断摘要",{exact:true}).press("Enter");
  await update("stale");
  await expect(dialog.getByText("快照已过期，显示所选连接的保留记录。",{exact:true})).toBeVisible();
  await expect(dialog.getByText("0.6.2",{exact:true})).toBeVisible();
  await expect(field).toHaveValue("SSH 连接诊断\n记录来源：上次保留的记录\n最后记录阶段：awaiting_host_trust\n"+faultEvidence);
  await update("credentials");
  await expect(dialog.getByText("当前快照无法确认所选连接身份。",{exact:true})).toBeVisible();
  await expect(dialog.getByText("0.6.2",{exact:true})).toBeVisible();
  await expect(field).toHaveValue("SSH 连接诊断\n记录来源：连接身份无法确认；阶段来自保留记录\n最后记录阶段：awaiting_host_trust\n"+faultEvidence);
  assert.doesNotMatch(await dialog.innerText(),/fixture-secret|ssh-inspect-(original|peer)|fixture-connection/);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkSshReadOnlyDetails};
