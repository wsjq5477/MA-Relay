const assert = require("node:assert/strict");
const {expect} = require("../node_modules/@playwright/test");

async function checkBrowserStatusRecovery(browser, url) {
  const origin = new URL(url).origin;
  assert.ok(["127.0.0.1","localhost","[::1]"].includes(new URL(url).hostname));
  const page = await browser.newPage({serviceWorkers:"block"});
  const statuses = [], unexpected = [], errors = [];
  const status = {ready:true, pairs:[{
    pairingId:"fixture-old-pair", browserInstanceId:"fixture-browser",
    origin:"chrome-extension://"+"a".repeat(32), state:"committed", online:true,
  },{
    pairingId:"fixture-revoked-pair", browserInstanceId:"fixture-revoked-browser",
    origin:"chrome-extension://"+"c".repeat(32), state:"revoked", online:false,
  }]};
  const failed = {status:503, json:{ok:false,error:{code:"FIXTURE_OUTAGE",message:"合成读取失败"}}};
  let release;
  const hold = new Promise(resolve=>{release=resolve;});
  page.on("pageerror", error=>errors.push(error.message));
  try {
    await page.route("**/*", async route=>{
      const q=route.request(), u=new URL(q.url());
      if(u.origin!==origin){unexpected.push(u.origin); return route.abort();}
      if(u.pathname!=="/rpc")return route.continue();
      const {method, params}=q.postDataJSON();
      if(["preview.preferences","graphPending","graphLayout","snapshot"].includes(method))return route.continue();
      if(method!=="browser.status"){unexpected.push(method); return route.abort();}
      statuses.push(params.machineId);
      if(statuses.length===1)return route.fulfill(failed);
      if(statuses.length===3){await hold;return route.fulfill(failed);}
      const result=statuses.length===4?{...status,pairs:status.pairs.map(p=>p.state==="committed"?{...p,online:false}:p)}:status;
      return route.fulfill({json:{ok:true,result}});
    });
    await page.goto(url);
    await page.locator(".sidebar").getByRole("button",{name:"设置",exact:true}).click();
    const region=page.getByRole("region",{name:"浏览器接入",exact:true});
    const ready=region.getByText("本机网页通道已就绪",{exact:true});
    const historical=region.getByText(/以下为上次成功读取的状态/);
    const retry=region.getByRole("button",{name:"重新检查",exact:true});
    const input=region.getByRole("textbox",{name:"浏览器扩展 ID",exact:true});
    const create=region.getByRole("button",{name:"生成配对包",exact:true});
    const revoke=region.getByRole("button",{name:"撤销配对",exact:true});
    const known=region.getByText("fixture-browser",{exact:true});
    const revoked=region.getByText("fixture-revoked-browser",{exact:true});
    const filter=region.getByRole("combobox",{name:"筛选配对记录",exact:true});
    const connected=region.getByText("已连接",{exact:true});
    const stale=region.getByText("连接状态未知，原配对保留",{exact:true});
    await expect(region.getByText("状态检查失败，请重新检查。",{exact:true})).toBeVisible();
    await expect(historical).toHaveCount(0);
    await expect(input).toBeDisabled();
    await expect(create).toBeDisabled();
    await retry.click();
    await expect(ready).toBeVisible();
    await expect(known).toBeVisible();
    await expect(connected).toBeVisible();
    await expect(revoked).toBeVisible();
    await filter.selectOption("revoked");
    await expect(known).toHaveCount(0);
    await expect(revoked).toBeVisible();
    await filter.selectOption("committed");
    await expect(known).toBeVisible();
    await expect(revoked).toHaveCount(0);
    assert.equal(statuses.length,2);
    await input.fill("b".repeat(32));
    await expect(create).toBeEnabled();
    await revoke.click();
    const confirm=region.getByRole("button",{name:/^确认撤销 /});
    await expect(confirm).toBeEnabled();
    await retry.click();
    await expect.poll(()=>statuses.length).toBe(3);
    await expect(historical).toBeVisible();
    await expect(connected).toHaveCount(0);
    await expect(stale).toBeVisible();
    await expect(confirm).toBeDisabled();
    release();
    await expect(region.getByRole("alert")).toBeVisible();
    await expect(retry).toBeEnabled();
    await expect(ready).toHaveCount(0);
    await expect(known).toBeVisible();
    await expect(connected).toHaveCount(0);
    await expect(stale).toBeVisible();
    await expect(create).toBeDisabled();
    await expect(confirm).toBeDisabled();
    await region.getByRole("button",{name:"返回",exact:true}).click();
    await expect(revoke).toBeDisabled();
    await retry.click();
    await expect(ready).toBeVisible();
    await expect(historical).toHaveCount(0);
    await expect(region.getByText("未连接，原配对保留",{exact:true})).toBeVisible();
    await expect(stale).toHaveCount(0);
    await expect(filter).toHaveValue("committed");
    await filter.selectOption("all");
    await expect(revoked).toBeVisible();
    await expect(input).toHaveValue("b".repeat(32));
    await expect(create).toBeEnabled();
    await expect(revoke).toBeEnabled();
    assert.equal(statuses.length,4);
    assert.ok(statuses.every(id=>id===statuses[0]));
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  } finally {
    release();
    await page.close();
  }
}
module.exports={checkBrowserStatusRecovery};
