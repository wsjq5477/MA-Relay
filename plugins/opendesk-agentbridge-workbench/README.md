# AgentBridge workbench for OpenDesk

OpenDesk 原生工具 + 原生命令候选（preview.5），使用官方 `@bitclub.ai/opendesk-plugin-sdk` API v1 的 tool/command 契约，兼容目标 0.3.9 / 0.4.3。**并非独立 GUI 页面或侧栏扩展**：SDK 原生 `render.gui` 支持 key/value、text、code 卡片，不提供任意面板插槽注册。

## 使用（测试 profile 先行）

1. 由用户通过 AgentBridge 正常创建并授权原 MCP connection；在 AgentBridge 的「配置 → 原生配置 → 独立配置文件」找到显示的 `agentbridge.opendesk.json` 路径（仅路径，不含 token）；或保留其私有 `bridge-endpoint.json`（高级选项）。**不要复制/公开 token**。插件不新建调用者、不授予权限、不索取模型密钥。须使用与原 OpenDesk 委派相同的已授权 descriptor，否则只能看到该独立调用方的台账。
2. 解压离线插件包（内置 zod 4.2.1 依赖及许可，若直接使用源码则先安装依赖）到独立测试目录。原生命令：`opendesk plugins install /absolute/path/to/opendesk-agentbridge-workbench`；查看 `opendesk plugins permissions agentbridge-workbench`，由用户按原生流程授予 `tool command`（`opendesk plugins grant agentbridge-workbench tool command`）。
3. `opendesk plugins config agentbridge-workbench '{"connectionFile":"/absolute/path/to/agentbridge.opendesk.json"}'`。此配置只保存原生导出文件路径，不保存 token；也可明确使用 `descriptorPath`（只能二选一）。路径由用户选定，不自动扫描个人配置。原生 CLI 可用 `opendesk plugins tools` 和 `opendesk plugins commands` 检查加载；`opendesk plugins call agentbridge-workbench-agentbridge_workbench '{}'` 或 `opendesk plugins run agentbridge-workbench.bridge-workbench` 读取快照；`opendesk plugins call agentbridge-workbench-agentbridge_task_detail '{"delegationId":"原委派ID","afterSeq":0}'` 或 `opendesk plugins run agentbridge-workbench.bridge-task 原委派ID 0` 查询原事件。
4. GUI 聊天中工具调用时由原生 renderer 显示卡片（Windows Desktop 尚需实机验证）。不声称有独立 GUI 菜单、实时后台轮询或自定义 HTML 面板。显示的成功仅是执行结果，不代表业务验收。可在原 OpenDesk 对话中直接询问“查看 AgentBridge 当前委派任务”，由主 Agent 调用已授权工具，不必记 CLI 名称。

## 安全和限制

- 仅使用原 descriptor 的 loopback broker、Bearer 授权，以及 `list_agents`、`list_delegations`、`task_result` 三个只读操作；禁止外部地址、重定向、team descriptor、任意工具调用及自动写入。
- 不接管/续写/取消、不批准权限、不重发未知请求。任务读失败保持待核对，不将历史台账状态冒充实时状态。详情原事件分页、缺口和游标可见，消息正文限制长度。
- 不直接使用用户现有 profile 进行测试；原 OpenDesk Desktop 的 GUI 安装、GPU/Windows 真实展示和真实用户 MCP 配置均未宣称验收。

preview.2 与 DSH 共享相同投影（含原等待摘要、错误码和阶段），工具卡片补充机器、摘要和原委派 ID；preview.2 已以独立离线包通过官方 0.4.3 CLI install/grant/tools/commands，并和 DSH RC5 使用同一实际 CallerService/Broker/原委派受控测试通过。preview.3 支持直接选中 Bridge 导出的 `agentbridge.opendesk.json`，不需要手工定位私有凭据文件；6 项回归通过；官方 0.3.9 和 0.4.3 原版 CLI 均实装离线包、从真实 Bridge 导出的 connectionFile 读取原委派/原事件/结果、跨上下文及撤权拒绝通过。真实云端 Codex 原任务因操作环境只读失败，两个宿主准确展示原错误，未获得成功开发文件。Windows Desktop 卡片与实成功模型委派仍待。

preview.4 增加中文接入/授权/不可达/原记录拒绝诊断，不展示私有路径、Token 或未过滤的下游错误内容。7 项单测；官方原版 0.3.9、0.4.3 CLI 实际安装及原授权撤销后的中文拒绝诊断均复验通过。

preview.5 与 DSH 同一投影，显示固定错误线索而非原始错误字段；不扩大可读范围。官方原版0.3.9实际对原真实失败任务只读取得错误线索，0.4.3此版未单独复验。
