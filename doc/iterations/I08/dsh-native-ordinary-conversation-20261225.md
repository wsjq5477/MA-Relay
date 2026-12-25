# DSH RC5 原生普通会话工具链验收
- 官方发行版 CLI 的 headless profile 是一次性普通原生 Agent 会话（参考官方 apps/cli/reference/README.md 的 one-shot task 及 native tool execution），并非插件 workbench RPC。此测试刻意使用原版入口及 handler，不修改 DSH 逻辑。
- 测试：plugins/dsh-agentbridge-workbench/test/native-ordinary-conversation.test.mjs。明确的官方 DSH_TEST_ENTRY 实际安装入口；本机合成 OpenAI Chat Completions SSE provider（127.0.0.1，随机端口），隔离 HOME/DSH_HOME/XDG、只合成 key，不继承用户账号、私有密钥、代理、业务目录或任何实际模型。真实 AgentDirectory、CallerService、CollaborationBroker、原 MCP stdio、原任务账本；执行 worker 为合成 fixture。
- 仅依据 DSH 在普通会话里实际收到的 MCP 工具输出进行 list_agents → 唯一 delegate → task_result，检查原任务 ID、原事件 cursor、原结果和 succeeded。其他 context 应拒绝，图不变，原任务执行数应为 1；最终原生 headless 标记须包含实际任务 ID。只有完整断言通过才称普通工具链受控通过。
- 初次尝试云端环境断开，无法取得原进程收据；恢复后查询指定测试进程未运行。受控第二次启动成功进入普通模型工具列表，原生 DSH 实际广告工具包括 mcp__agentbridge__list_agents、mcp__agentbridge__delegate、mcp__agentbridge__task_result 等。同时存在 DSH 自有 list_agents；测试后缀匹配错误选择到两项，在第0轮失败，未发起委派。已改为严格匹配 mcp__agentbridge__ 前缀的原工具，完整链仍待验证。
- 原真实云端 Codex 任务仍是既有只读环境失败，本测试不重复派发、不更改其状态；合成模型与 worker 均不代表真实模型业务结果。

## 精确工具名修复后的原版执行证据（已通过）
隔离普通 headless 会话回归 1/1 PASS（17.05s），非 workbench RPC。
- 原生工具实际顺序：mcp__agentbridge__list_agents → mcp__agentbridge__delegate → mcp__agentbridge__task_result；未选择 DSH 内置同名 list_agents。
- 原 taskId: local-7dd2ac84-69e2-4b68-bdfd-7bf6a4baa320::task-0；delegationId: c2876bed-276e-40c4-bc2a-be7981f05386。
- 原 task_result: succeeded，原事件 cursor=3；真实原账本 executions=1、另一 context 拒绝、原关系图不变。
- localhost 确定性模型正好四个主轮次；只有先实际收到 list_agents 的固定目标 ID，才发 delegate；下一轮从真实 delegate 工具响应读取 taskId/delegationId，受控 worker 完成合成事件与结果后才查询；最后一轮验证原工具终态、事件及原任务 ID。
- 原生 CLI 输出：DSH_NATIVE_TEST_COMPLETE local-7dd2ac84-69e2-4b68-bdfd-7bf6a4baa320::task-0 DSH_ORDINARY_SYNTHETIC_EVENT DSH_ORDINARY_SYNTHETIC_RESULT。
- 日志：本次测试工作目录 .workbench-test/dsh-ordinary-conversation-v2.log（仅合成数据）。不将临时测试描述文件或 credential 提交到 Git。

复验方式：显式指向官方安装的 DSH CLI bin.js，执行 DSH_TEST_ENTRY=/absolute/installed/dsh/lib/bin.js NODE_PATH=<existing desktop dependencies> node --test plugins/dsh-agentbridge-workbench/test/native-ordinary-conversation.test.mjs。未设置 DSH_TEST_ENTRY 时跳过（不能算通过实际宿主）。云端第一次只读终止和工具名匹配器错误均非真实业务委派；修复后的本轮只有一次合成 worker 委派。这证明 DSH 原版普通会话确实可以使用 AgentBridge 原 MCP 权限链；尚不证明真实 DeepSeek 模型自行选工具或真实 Codex 执行成功，亦不证明用户生产 DSH 的当前配置已接入。
