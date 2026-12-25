import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
const allowed=new Set(['list_agents','list_delegations','task_result']);
const err=code=>Object.assign(Error(code),{code});
async function descriptorFrom(options){
 if(typeof options==='string'||options===undefined){if(typeof options!=='string'||!path.isAbsolute(options))throw err('BRIDGE_DESCRIPTOR_REQUIRED');return options;}
 const {descriptorPath,connectionFile}=options||{};
 if(descriptorPath&&connectionFile)throw err('BRIDGE_CONNECTION_AMBIGUOUS');
 if(descriptorPath){if(!path.isAbsolute(descriptorPath))throw err('BRIDGE_DESCRIPTOR_REQUIRED');return descriptorPath;}
 if(typeof connectionFile!=='string'||!path.isAbsolute(connectionFile)||path.basename(connectionFile)!=='agentbridge.opendesk.json')throw err('BRIDGE_CONNECTION_FILE_REQUIRED');
 // Use only the explicit exported config typed by the owner. Do not scan settings,
 // run its command, copy tokens or guess a native Agent/context from the machine.
 try{
  const stat=await fs.stat(connectionFile);if(!stat.isFile()||stat.size>16384)throw Error();
  const config=JSON.parse(await fs.readFile(connectionFile,'utf8'));
  const servers=config?.applications?.mcpmgr?.servers;
  if(!Array.isArray(servers))throw Error();
  const named=servers.filter(s=>s?.id==='agentbridge');if(named.length!==1)throw Error();
  const server=named[0],args=server.args;
  if(server.transport!=='stdio'||server.enabled!==true||!Array.isArray(args)||args.length!==2||!args.every(x=>typeof x==='string'&&path.isAbsolute(x))||path.basename(args[0])!=='mcp-client.cjs'||path.basename(args[1])!=='bridge-endpoint.json')throw Error();
  return args[1];
 }catch{throw err('BRIDGE_CONNECTION_FILE_INVALID');}
}
export function createCall(options,fetcher=fetch){
 return async(name,args={},signal)=>{
  if(!allowed.has(name))throw err('READ_ONLY');
  const descriptorPath=await descriptorFrom(options);
  let d;try{const stat=await fs.stat(descriptorPath);if(!stat.isFile()||stat.size>8192)throw Error();d=JSON.parse(await fs.readFile(descriptorPath,'utf8'));}catch{throw err('BRIDGE_DESCRIPTOR_INVALID');}
  let url;try{url=new URL(d.url);}catch{throw err('BRIDGE_DESCRIPTOR_INVALID');}
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.pathname!=='/tools'||url.search||url.hash||url.username||url.password||d.mode==='team'||typeof d.token!=='string'||!/^[-_A-Za-z0-9]{32,128}$/.test(d.token))throw err('BRIDGE_DESCRIPTOR_INVALID');
  const abort=signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000);
  let res;try{res=await fetcher(url,{method:'POST',redirect:'error',headers:{authorization:'Bearer '+d.token,'content-type':'application/json'},body:JSON.stringify({name,args,callId:randomUUID()}),signal:abort});}catch{throw err('BRIDGE_UNAVAILABLE');}
  if(!res.ok)throw err([401,403].includes(res.status)?'BRIDGE_NOT_AUTHORIZED':'BRIDGE_UNAVAILABLE');
  let parsed;try{const reader=res.body.getReader(),chunks=[];let length=0;while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>2*1024*1024){await reader.cancel();throw Error();}chunks.push(value);}parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw err('BRIDGE_RESPONSE_INVALID');}
  if(parsed?.error||!parsed?.result){const problem=err('BRIDGE_READ_REJECTED');const code=parsed?.error?.code;if(typeof code==='string'&&/^[A-Z][A-Z0-9_]{0,79}$/.test(code))problem.bridgeCode=code;throw problem;}
  // MCP envelope consumed by the same read projection as DSH.
  return {structuredContent:parsed.result};
 };
}
