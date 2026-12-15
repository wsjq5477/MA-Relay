const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const {expect}=require("../node_modules/@playwright/test");
async function checkAuditMetadataCsv(browser,url){
 const origin=new URL(url).origin,page=await browser.newPage({viewport:{width:390,height:850},serviceWorkers:"block",acceptDownloads:true}),errors=[],unexpected=[],downloads=[];
 const machine={machineId:"audit-csv-a",name:"敏感设备甲",kind:"windows",platform:"win32",online:true};
 const other={...machine,machineId:"audit-csv-b",name:"敏感设备乙"};
 const directory="E:\\Synthetic-CSV-fixture";
 const tasks=Array.from({length:55},(_,i)=>({taskId:"task-"+i,requestId:i===0?"=formula,quote\"text":"req-"+i,executionId:"exec-"+i,conversationId:"conv-"+i,machineId:machine.machineId,message:"发布批次 禁止导出私密内容",status:"succeeded",updatedAt:i===1?"invalid-time":i===2?"2032-01-15T09:00:00.000Z":"2032-01-15T08:00:00.000Z"}));
 const matchingTaskIds=tasks.map(task=>task.taskId).sort();
 tasks.push({...tasks[0],taskId:"not-in-machine-scope",machineId:other.machineId});
 tasks.push({...tasks[2],taskId:"wrong-status",status:"failed"});
 tasks.push({...tasks[2],taskId:"outside-search-filter",message:"未匹配的合成任务"});
 let outage=false;
 try{
  page.on("pageerror",e=>errors.push(e.message));page.on("download",d=>downloads.push(d.suggestedFilename()));
  await page.route("**/*",async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}
   if(u.pathname!=="/rpc")return route.continue();
   const {method}=req.postDataJSON();let result;
   if(method==="preview.preferences")result={directory,platform:"win32",theme:"dark",distribution:""};
   if(method==="graphPending")result=[];
   if(method==="graphLayout")result={version:1,layoutRevision:1,groups:{},nodes:{},viewport:{x:0,y:0,zoom:1}};
   if(method==="snapshot"){
      if(outage)return route.fulfill({json:{ok:false,error:{code:"BACKEND_UNAVAILABLE",message:"Synthetic coordinator unavailable"}}});
      result={directory,configured:true,machines:[machine,other],nodes:[],agents:{revision:1,connected:true,items:[]},tasks,conversations:[]};
   }
   if(result!==undefined)return route.fulfill({json:{ok:true,result}});
   unexpected.push(method);return route.abort();
  });
  await page.goto(url);
  await page.locator(".sidebar").getByRole("button",{name:"执行审计",exact:true}).press("Enter");
  const audit=page.locator(".execution-audit");
  const exportFormat=audit.getByRole("combobox",{name:"CSV 内容",exact:true});
  const exportButton=audit.getByRole("button",{name:"导出任务元数据 CSV",exact:true});
  await audit.locator(".machine-tabs").getByRole("button",{name:machine.name,exact:true}).click();
  await audit.getByRole("searchbox",{name:"搜索任务"}).fill("发布批次");
  await audit.getByRole("button",{name:/^已完成/}).click();
  await expect(audit.getByRole("list",{name:"原任务列表"}).getByRole("button")).toHaveCount(50);
  const disclosure=audit.locator(".audit-export > summary");
  await expect(exportFormat).toBeHidden();
  await expect(disclosure).toBeVisible();
  await disclosure.press("Enter");
  await expect(exportFormat).toBeVisible();
  await expect(exportFormat).toHaveValue("full");
  assert.deepEqual(downloads,[]);
  if(process.env.AGENTBRIDGE_AUDIT_CSV_PROOF){ for(const width of [390,1024]){await page.setViewportSize({width,height:850});await page.screenshot({path:process.env.AGENTBRIDGE_AUDIT_CSV_PROOF+"-"+width+".png"});}await page.setViewportSize({width:390,height:850}); }
  const [file]=await Promise.all([page.waitForEvent("download"),exportButton.press("Enter")]);
  assert.equal(file.suggestedFilename(),"ma-relay-execution-audit.csv");
  const csv=await fs.readFile(await file.path(),"utf8");
  const lines=csv.split("\r\n");
  assert.equal(lines[0],"task_id,request_id,execution_id,conversation_id,status,updated_at_utc");
  assert.equal(lines.at(-1),"");
  assert.match(lines[1],/^"task-2","req-2",/);
  assert.match(lines.at(-2),/^"task-1","req-1",/);
  const literalLine=lines.find(line=>line.startsWith('"task-0",'));
  const cells=Array.from(literalLine.matchAll(/"((?:""|[^"])*)"(?=,|$)/g),match=>match[1].replaceAll('""','"'));
  assert.equal(cells.length,6);
  assert.ok(cells[1].startsWith("id:"));
  assert.equal(JSON.parse(cells[1].slice(3)),tasks[0].requestId);
  const exportedTaskIds=lines.slice(1,-1).map(line=>/^"([^"]+)",/.exec(line)?.[1]);
  assert.deepEqual(exportedTaskIds.sort(),matchingTaskIds);
  assert.ok(lines.some(line=>line.startsWith('"task-1",')&&line.endsWith(',""')));
  for(const value of ["禁止导出私密内容","敏感设备","invalid-time","wrong-status","not-in-machine-scope",directory])assert.ok(!csv.includes(value),value);
  await exportFormat.press("End");
  await expect(exportFormat).toHaveValue("status-only");
  await expect(audit.getByText("已生成 55 条任务的 CSV。")).toHaveCount(0);
  await exportFormat.press("Home");
  await exportFormat.press("End");
  await page.keyboard.press("Tab");
  await expect(exportButton).toBeFocused();
  const [sharedFile]=await Promise.all([page.waitForEvent("download"),page.keyboard.press("Enter")]);
  assert.equal(sharedFile.suggestedFilename(),"ma-relay-execution-audit-status-only.csv");
  assert.equal(new URL(sharedFile.url()).protocol,"blob:");
  const sharedCsv=await fs.readFile(await sharedFile.path(),"utf8");
  const statusLines=lines.slice(1,-1).map(line=>line.match(/"succeeded","[^"]*"$/)[0]);
  assert.equal(sharedCsv,["status,updated_at_utc",...statusLines,""].join("\r\n"));
  outage=true;
  await expect(exportButton).toBeDisabled();
  await expect(audit.getByText("当前快照未验证，恢复连接后才能导出。")).toBeVisible();
  assert.equal(downloads.length,2);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
 }finally{await page.unrouteAll({behavior:"wait"});await page.close();}
}
module.exports={checkAuditMetadataCsv};
