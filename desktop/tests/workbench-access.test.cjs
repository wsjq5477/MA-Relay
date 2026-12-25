const test=require('node:test'),assert=require('node:assert/strict');
const {workbenchAccess}=require('../src/workbench-access.ts');
const node={nodeId:'n',adapter:'opendesk-desktop',online:true};
const valid={nodeId:'n',adapter:'opendesk-desktop',enabled:true,conflict:false,facts:{config:'present',authorization:'valid',ownership:'bridge'},files:{opendesk:'C:\\Export\\agentbridge.opendesk.json',secret:'C:\\private\\bridge-endpoint.json'}};
test('current authorized OpenDesk exported config handoff only',()=>{const x=workbenchAccess(node,valid);assert.deepEqual(x,{kind:'opendesk',state:'ready',connectionFile:valid.files.opendesk});assert(!JSON.stringify(x).includes('bridge-endpoint'));});
test('reject mismatched/currently invalid authorization, disabled/config conflict and offline',()=>{for(const s of [null,{...valid,nodeId:'foreign'},{...valid,adapter:'opendesk'},{...valid,enabled:false},{...valid,conflict:true},{...valid,nativeTargetChanged:true},{...valid,facts:{...valid.facts,authorization:'revoked'}},{...valid,facts:{...valid.facts,ownership:'foreign'}},{...valid,facts:{...valid.facts,config:'unknown'}},{...valid,facts:{...valid.facts,config:'unsupported'}}])assert.equal(workbenchAccess(node,s).state,'unavailable');assert.equal(workbenchAccess({...node,online:false},valid).state,'unavailable');});
test('reject secret descriptor, relative paths, unexpected file or unsafe control characters',()=>{for(const opendesk of ['/x/bridge-endpoint.json','agentbridge.opendesk.json','/x/secret.json','C:\\x\\\nagentbridge.opendesk.json',''])assert.equal(workbenchAccess(node,{...valid,files:{opendesk}}).state,'unavailable');});
test('DSH workbench uses existing agentbridge service, unrelated adapters have no card',()=>{const n={...node,adapter:'dsh-next'};assert.deepEqual(workbenchAccess(n,{...valid,adapter:'dsh-next'}),{kind:'dsh',state:'ready',serverName:'agentbridge'});assert.equal(workbenchAccess({...node,adapter:'codex'},valid),null);});

test('handoff card renders only the specific exported config and clear status',()=>{
 const path=require('node:path');process.env.TSX_TSCONFIG_PATH=path.resolve(__dirname,'../tsconfig.json');
 const {require:tsx}=require('tsx/cjs/api');const React=require('react');const {renderToStaticMarkup}=require('react-dom/server');
 const {McpWorkbenchGuide}=tsx('../src/McpConnectionSettings.tsx',__filename);
 const render=access=>renderToStaticMarkup(React.createElement(McpWorkbenchGuide,{access,source:'current'}));
 const ready=render(workbenchAccess(node,valid));assert.match(ready,/复制接入路径/);assert.match(ready,/agentbridge\.opendesk\.json/);assert.match(ready,/不代表原生连接已验证/);assert.doesNotMatch(ready,/bridge-endpoint/);
 const denied=render(workbenchAccess(node,{...valid,enabled:false}));assert.match(denied,/配置未核对有效/);assert.doesNotMatch(denied,/复制接入路径|\.opendesk\.json/);
 const dsh=render(workbenchAccess({...node,adapter:'dsh-next'},{...valid,adapter:'dsh-next'}));assert.match(dsh,/无需再建立连接/);assert.doesNotMatch(dsh,/复制接入路径/);assert.equal(render(null),'');
});
