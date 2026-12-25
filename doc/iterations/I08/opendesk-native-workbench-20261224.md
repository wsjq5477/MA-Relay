# OpenDesk 原生只读工作台候选（2026-12-24/25）

## 官方契约与边界

核对真实未修改 npm tarball，分别来自 [0.3.9](https://registry.npmjs.org/@bitclub.ai/opendesk-cli/-/opendesk-cli-0.3.9.tgz)、[0.4.3](https://registry.npmjs.org/@bitclub.ai/opendesk-cli/-/opendesk-cli-0.4.3.tgz)，内置 `dist/node_modules/@bitclub.ai/opendesk-plugin-sdk` 与 CLI 同版本。两版 SDK 的 `PluginContext.tools.register`、`commands.register`、`ToolDefinition.render.gui/cli` 均存在，GUI renderer 支持 text/code/keyValue。外观、features 可以改变原有外观和应用入口，但这不是可安装自定义 GUI 页面/侧栏的契约，未找到任意 GUI 面板注册入口。因此此候选是官方原生工具卡片 + 用户命令，不冒充独立 GUI Panel、不修改 host。

0.4.3 真实 CLI `plugins --help` 提供 install/list/enable/disable/status/reload/commands/run/tools/call/config/permissions/grant/revoke/verify/doctor。用户当前 Desktop 0.3.9 的 SDK 契约相同，但实际 Windows GUI 及 Desktop 侧卡片展示未实测。

## 候选实现

路径：[plugins/opendesk-agentbridge-workbench](../../../plugins/opendesk-agentbridge-workbench/README.md)。manifest API v1，minOpenDeskVersion 0.3.9，能力仅 tool、command。不增加 AgentBridge 新权限或服务。工具 `agentbridge_workbench`（当前授权 Agent/原委派台账，核对实时状态）；`agentbridge_task_detail`（原 delegationId、原事件游标、结果）。命令 `bridge-workbench` / `bridge-task`。配置只保存由 owner 显式选定的原 MCP 私有 descriptor 路径，不复制 token，不接管新身份。

读取既有 CollaborationBroker 的同一 Bearer 与原 scope，限制 loopback 127.0.0.1、已有 /tools endpoint，只允许 list_agents/list_delegations/task_result；拒绝 team descriptor、远端地址、重定向、非只读操作。不会自动授权/写入/提交/批准/取消。拒绝未知台账回执冒充实时结果，分页限制、事件 cursor/gap/结果限制可查。调用关系通过原 Bridge 后端判断而非插件自建授权。无独立后台网页或伪造 GUI。

## 证据

- 官方 0.3.9 与 0.4.3 SDK 的原版 `opendesk-plugin-sdk validate` 都成功验证 manifest。
- Node 24.24.0 云端隔离：候选 fixture 4/4 通过，含 native SDK 契约形状的 tools/commands/GUI keyValue / CLI render，URL 拒绝、无配置拒绝以及真实原 AgentBridge CollaborationBroker 同一 scope/错误 token 拒绝。该测试中的任务结果为合成，不是实际模型执行。
- 原版 0.4.3 CLI 安装 115 个依赖后，在独立 HOME、OPENDESK_CONFIG_DIRECTORY、OPENDESK_PLUGINS_DIRECTORY 下，原生 `plugins install` 返回成功，registry 启用；`plugins grant agentbridge-workbench tool command` 和 `plugins config ...` 原生命令均返回成功。没有登录、模型调用或修改真实用户配置。
- Native tools/call/run 的最终实测证据见下段；实际 Windows 0.3.9 Desktop GUI 安装、显示及真实用户调用身份尚未验收。未发布。

实际原版 native `plugins tools`、`plugins commands` 均成功，host 自动命名空间：`agentbridge-workbench-agentbridge_workbench`、`agentbridge-workbench-agentbridge_task_detail`；命令 `agentbridge-workbench.bridge-workbench`、`agentbridge-workbench.bridge-task`。使用无 namespace 名会由原 host 拒绝。初次真实 call 经原 host 进入候选 execute 后报告 BRIDGE_UNAVAILABLE；独立 shell 检测 localhost mock endpoint ECONNREFUSED，故不是实际 task-read 成功，正改用同一 execution 启动受控 broker 和 CLI 复核。当前 repo runtime 源与 native 安装 entry/transport/projection/manifest 字节一致。

最终同一执行启动合成 loopback broker（HTTP 200 预检）与未修改 OpenDesk 0.4.3 CLI：`plugins call agentbridge-workbench-agentbridge_workbench '{}'` 退出 0，原 host 真实输出 Codex/fixturePC 授权节点、原委派 d / t、ledgerState=running 与 live status=succeeded 明确分离，businessAcceptance=not-evaluated；`plugins run agentbridge-workbench.bridge-task d 0` 退出 0，输出原 t、event seq1 `fixture event`、cursor=1、无缺口、resultMessage=`fixture result`。CLI 安装、授予、配置、加载 tool/command、实际读取均确认；所读任务为受控合成证据，真实原 Bridge broker scope/错误 bearer 由另项 4/4 fixture 验证。本轮未执行模型，未测试 Windows Desktop GUI 展示。CLI 在连接不可达时以错误退出（不伪造为空列表）。

包 SHA256：0.4.3 `d26ca1dccbd5f9b6540105871d9c86d7060ef24fef7c733af7205b4505e4095d`；0.3.9 `a84f73ac8793a8dc05beb7121c4fd08825850cf90865b1878c30ad837693e19a`。

## 追加统一真实 Bridge 权限链验收（纯云，无模型）

新增 `plugins/opendesk-agentbridge-workbench/test/native-caller-integration.test.mjs`：使用现有 `desktop/tests/interconnect-fixture.cjs` 的受控 native worker；真实 AgentDirectory、AgentNetwork、CallerService、CollaborationBroker、原 `mcp-client.cjs` stdio、真实 caller descriptor，不替代授权层。原 MCP 委派一次，受控 worker 写入原状态及 seq1–3 事件，原 MCP task_result 核对 succeeded/cursor=3。插件读取同一原任务与完整事件、结果；同 principal 另一 context 台账为空，猜测原 taskId/detail 拒绝；closeContext 撤权后原 MCP 和插件读取均拒绝；executions=1，既有任务无额外执行/取消。测试 1/1 通过。此处真实的是 Bridge 权限链、原账本、MCP transport；native worker/result 为 fixture，未调用模型或 Windows。`NODE_PATH` 指向隔离 ws 依赖目录。

可选 `OPENDESK_TEST_ENTRY` 指定已安装的原版 CLI 入口，并显式提供 `/tmp/` 下的独立 `OPENDESK_CONFIG_DIRECTORY`（先正常安装、授权插件）。同一测试进程启动真实 CallerService broker，让原版 CLI 配置原 descriptor，执行实际 native call/run，验证 exact taskId / original event / result，接着撤权。真实 native host 追加结果见下一条。

最终追加实测通过：同一 Node 测试进程保持真实 CallerService + CollaborationBroker 在线，原始 `mcp-client.cjs` stdio 完成一次原委派；未修改的 OpenDesk 0.4.3 native `plugins config` 使用由真实 CallerService 生成的 descriptor，native `plugins call agentbridge-workbench-agentbridge_workbench '{}'` 原样返回 exact taskId/succeeded/not-evaluated，native `plugins run agentbridge-workbench.bridge-task ORIGINAL_DELEGATION_ID 0` 返回 `Original synthetic event` 与 `Actual controlled result`。原台账/原事件与真实 host 输出均核对通过；同 principal 另一 context 和撤权后原凭据被拒绝，executions=1。最终 native 端到端测试 1/1，耗时约45秒。原 CLI 未修改，原生产授权未绕过，模型调用0，native worker 与其 event/result 明确为受控 fixture。测试进程退出后临时 broker/原测试 profile 文件清理；实际 GUI 卡片仍需 Windows/Desktop 环境实测。

## 实际云端 Codex 非 fixture 尝试与只读失败恢复（2026-12-24/25）

新增 `plugins/opendesk-agentbridge-workbench/test/live-codex-smoke.mjs`。生产 AgentNetwork、MachineHost、CodexHost、CallerService、CollaborationBroker、原 MCP stdio 链，发现限定唯一实际 `/opt/codex/bin/codex`（0.172.0-alpha.2），原 Caller 仅获 delegate/result 与一个 Codex target。全新隔离 `.workbench-test/live-codex-example`，由真实 MachineHost 分配该目录内 native/sessions 下 workspace；无用户业务数据、无配置写入、无 Windows。唯一 requestId `cloud-codex-smoke-once`，原 taskId `local-9fd520ec-7b8a-4b76-be02-2216c05319d0::codex-task-847860d8-aa4f-4cb6-bab0-5950cecd6a29`，conversationId `local-9fd520ec-7b8a-4b76-be02-2216c05319d0::codex-conversation-2592cf10-226f-4333-af60-435e1c50b3e8`，delegationId `2c97e9c3-ac6b-404d-a891-62939d6e44ed`。实际 native CLI 启动 accepted/running 后终态 failed、CODEX_FAILED，原 native stderr: `Error: failed to initialize in-process app-server client: Read-only file system (os error 30)`；原生 session 绑定未产生、hello.txt 不存在、无模型成功结果。没有复制凭据、读取被禁止的原 `.codex/sessions`、更改权限、换目录/账号或重派。唯一提交、原委派总数1，保留原任务及证据 `.workbench-test/live-codex-example/evidence.json`（不提交私有 profile/descriptor/token）。

使用 `--observe ABSOLUTE_ORIGINAL_SMOKE_DIR` 只恢复同 CallerService/broker 原凭据和 taskId，原 MCP `task_result` 核对 terminal=true failed、cursor=3；OpenDesk workbench 读取同原 taskId/status=failed。原版 OpenDesk 0.4.3 / preview.1 的 native CLI `plugins config/call/run` 通过恢复后真实 descriptor 显示原 failed，不能把登录状态或 fixture 成功冒充真实 native 任务完成。文件未产生、session 未绑定、dispatchCount=1、totalDelegations=1。观察模式绝不提交新任务。后续真实模型成功仍阻塞于云执行权限，需在用户正常授权的原生环境验收，不尝试绕过。

严格只读复核完成：原事件序列 seq1 accepted、seq2 started、seq3 failed（CODEX_FAILED），OpenDesk 原版 host 的 native call/run 亦包含原 taskId、failed、CODEX_FAILED、原 failed event；最终 evidence `openDesk.nativeHost=true, originalTaskStatus=failed, errorCode=CODEX_FAILED, originalFailedEvent=true, readOnly=true`。`workbench.sameTask=true`、cursor=3、fileMatches=false、resultMatches=false、terminal=true，原 nativeSessionId 缺失，dispatchCount=1 / totalDelegations=1。观察脚本退出2表明真实执行失败而不是测试伪造成功，所有失败读取断言均通过。未再派发任务。

## 00:39 零 npm 安装包、连接导出路径及双版本验收

preview.2/3 同步 DSH 的只读投影并新增状态、等待摘要、原错误码/阶段及原任务 ID 卡片。preview.3 使用明确选中的 AgentBridge 导出 `agentbridge.opendesk.json`（使用真实 `nativeEntry` 生成），仅解析唯一已启用 AgentBridge stdio 的原 descriptor 路径，不执行命令、不复制 token、不扫设置，支持原 descriptor 高级选择但二者互斥。6 项回归通过（含两插件投影一致性、重复/禁用导出拒绝、现有 Broker）。

`scripts/package-native-workbenches.py` 以确定性 ZIP 打包 DSH preview.4 和 OpenDesk preview.3，后者内置固定 zod 4.2.1 与其 MIT LICENSE，无需用户 npm。原版 OpenDesk 0.3.9 与 0.4.3 CLI 均原生 install/grant/tools/commands 成功；preview.3 从实际 Bridge 导出路径配置并读取真实 CallerService 原受控任务，分别1/1通过（22s、28s），原任务/result/事件匹配，另一 Context 和撤权拒绝、执行一次。真实 Desktop 卡片尚待。

DSH preview.4 与 OpenDesk preview.2 同一个实际 Broker/原 MCP stdio/原任务，两个未修改官方宿主的统一测试 1/1（41.5s）。真实云端 Codex 失败记录进一步由 DSH RC5 官方 host RPC 只读复核，原 taskId、CODEX_FAILED、seq3 failed 一致；唯一派发与原失败保留，既无模型 Session 又无 hello.txt，绝不重派或绕过文件权限。

## 01:06 中文原生拒绝状态与错误线索

preview.4 默认导出配置路径在原版 0.3.9、0.4.3 CLI 原生安装、真实 CallerService 原受控任务读取及授权撤销后明确中文拒绝诊断均通过（1/1，分别141.3秒、91.3秒）；7项单测。preview.5 与 DSH 同一投影，增加固定原错误线索文字，不返回任意原错误日志；真实失败只读复验通过：preview.5 从离线包安装真实 OpenDesk 原版0.3.9 CLI，配合 DSH RC5 官方宿主，两个均读取实际唯一 Codex 原失败 taskId、CODEX_FAILED、seq3及固定中文错误线索，未再派发。退出2表示原任务实际失败；不把失败展示当成功模型开发。0.4.3 preview.4 已真实读及撤权验收，preview.5 0.4.3 仍未单独复验。
