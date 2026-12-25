# AgentBridge 协作工作台（DSH）

DSH 0.3.0-rc.5 原生可选插件（候选 `0.1.0-preview.5`）。在 DSH 的侧栏直接进入协作工作台，不用输入斜杠命令，也不用独立网页服务。显示当前已授权 Agent、机器、原委派任务状态与事件、结果。仅显示当前 MCP 调用方有权读取的记录。

## 安装与使用

1. 在 DSH 中按既有接入方式配置名为 `agentbridge` 的 MCP 服务（独立调用方凭据，按需授权目标）。插件不会配置/索取凭据；如 MCP 服务使用其他名称，可通过插件 `serverName` 配置。官方 RC5 默认 `toolLoading: eager` 与 Bridge 默认导出已原生复验。若用户自行设为 `on-demand`，当前独立只读工作台不能读取仅某个 Agent 会话临时加载的工具，请用原官方配置核对，而非在插件内绕过会话权限。
2. 在 DSH 0.3.0-rc.5 的测试 Web profile 中，使用原生 CLI 安装本地包：`dsh plugin --profile web add link:/absolute/path/to/dsh-agentbridge-workbench`。实际 CLI 启动方式以安装包为准。重启该测试 profile；通过侧栏进入工作台。Windows Desktop 同一客户端载入路径仍需实机验证。
3. 在原 DSH 对话中发起已授权委派；打开工作台查看原记录。面板显示期间每五秒刷新，可手动暂停或刷新。列表里的台账不等同实时任务；旧服务或读取失败会明确显示不可核对。

工作台不会提交、取消、批准、自动重发、改变授权或覆盖 DSH 的模型配置。任务完成不代表业务验收。当前只支持已有 MCP 工具 `list_agents`、`list_delegations` 和 `task_result`；其他调用一概不通过本工作台。RPC 必须是原生认证 owner。页面不自动访问目标文件、日志凭据或命令行。支持按名字、机器、任务摘要和状态筛选；连接缺失时明确引导打开官方插件管理。

## 验证状态

- `node --test test/*.test.mjs`：10 项通过（含既有 Bridge 真实台账/事件投影模块的受控输入）。
- 官方 RC5 Web host 原生本地安装成功；实际认证 HTTP RPC → DSH MCP 工具流水线 → 受控 fixture：匿名访问拒绝、快照、原任务事件、其他委派拒绝均通过。
- preview.1 在 isolated Windows test machine 的官方 Windows RC5 CLI 隔离 Web profile 实装，Edge 实际验证侧栏、暗色工作台、无连接提示与暂停刷新；preview.2 根据截图优化信息密度和接入引导，新界面仍待复验。preview.3 增补原始等待摘要、错误码/阶段及提交时间显示，10 项单测通过，并在 Windows RC5 Web 实际检查 3 个受控 Agent 与任务状态、搜索/筛选、原事件与结果、暂停、关闭。preview.4 修复筛选计数与文字间距，增加返回原对话入口，待窗口复验。
- 未完成：真实 DSH 模型发起并跨机执行 Codex、Windows Electron Desktop 原生界面及用户操作验收、OpenDesk 插件。当前候选不视作发布或全链路准出。

preview.5 将原任务错误字段的确定性线索转换为固定文字（只读文件系统、权限、认证、限额、网络、超时）；始终保留原错误码，不展示原始 stderr、路径或 token，不把线索当根因。11 项单测通过；实际 RC5 对历史唯一真实失败任务只读核对错误线索通过，未再次派发。
