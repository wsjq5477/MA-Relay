const assert=require("node:assert/strict");
const {expect}=require("../node_modules/@playwright/test");
async function checkAuditTimeRange(browser,url){
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block"}),errors=[],unexpected=[];
 const now=Date.parse("2032-01-15T12:00:00.000Z");
 const machine={machineId:"audit-time-source",name:"合成机器",kind:"windows",platform:"win32",online:true};
 const task=(id,text,updatedAt,createdAt=updatedAt)=>({taskId:id,requestId:"req-"+id,machineId:machine.machineId,message:text,status:"succeeded",updatedAt,createdAt});
 const tasks=[
   task("900","边界内已完成","2032-01-15T08:00:00.000Z"),
   task("901","恰七天前已完成","2032-01-08T12:00:00.000Z"),
   task("902","七天外旧任务","2032-01-08T11:59:59.999Z"),
   task("903","时间缺失的原任务","invalid-time","invalid-time"),
   task("904","未来时间原任务","2032-01-15T12:00:00.001Z"),
 ];
 try{
  await page.addInitScript(t=>{Date.now=()=>t},now);
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method}=req.postDataJSON();let result;
   if(method==="preview.preferences")result={directory:"",platform:"win32",theme:"dark",distribution:""};
   if(method==="snapshot")result={directory:"",configured:true,machines:[machine],nodes:[],agents:{revision:1,connected:true,items:[]},tasks,conversations:[]};
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true}).press("Enter");
  const audit=page.locator(".execution-audit"),rows=audit.getByRole("list",{name:"原任务列表"}).getByRole("button");
  const range=audit.getByRole("combobox",{name:"时间范围",exact:true});
  const search=audit.getByRole("searchbox",{name:"搜索任务"});
  await expect(rows).toHaveCount(5);
  await range.selectOption("7d");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({hasText:"恰七天前已完成"})).toBeVisible();
  await search.fill("req-902");
  await expect(rows).toHaveCount(0);
  await expect(audit.getByText(/时间范围.*隐藏|超出.*时间范围/).first()).toBeVisible();
  await range.selectOption("all");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("七天外旧任务");
  await search.press("Escape");
  await expect(rows).toHaveCount(5);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkAuditTimeRange};
