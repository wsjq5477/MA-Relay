# OpenDesk 0.3.9 原版普通会话 MCP 工具链（2026-12-25）
## 范围和真实入口
从官方 npm registry 重新下载固定 @bitclub.ai/opendesk-cli 0.3.9，tarball SHA256 a84f73ac8793a8dc05beb7121c4fd08825850cf90865b1878c30ad837693e19a，与此前原版验收一致；仅隔离安装依赖（禁安装脚本）。官方原版 --help 证明支持 --headless -c（普通会话）、--export-json、--workspace、--config-directory，以及 OPENDESK_MODEL_NAME、OPENDESK_MODEL_CONTEXT_LENGTH、OPENDESK_PROVIDER_BASE_URL、OPENDESK_PROVIDER_TYPE=openai、OPENDESK_PROVIDER_API_KEY。官方 serve --help 证明支持 OpenCode 兼容模式、回环绑定、随机端口、HTTP Basic Auth、--use-config-permissions。原包的 /mcp 就绪及 /session/:id/message 是该正式兼容 API，现有 opendesk-worker 亦使用同样的 native session 路径。
测试仅使用明确安装的未修改宿主，新的 HOME/CWD/config/XDG，空内置插件目录及原 Bridge 导出的 native MCP setting.json。官方 telemetry 的 OTLP/Langfuse endpoints=[]、account nologin、关闭自动重试/自动命名；不继承任何用户账号、私有密钥或业务目录。不使用 --allow-everything 或 unlimited。模型为 localhost 动态端口合成 OpenAI-compatible Chat Completions，worker 为合成 fixture；真实 AgentDirectory/CallerService/CollaborationBroker/原 MCP stdio/原任务账本。合成服务只选择已广告的精确原工具名，不使用宿主内置同名或其他工具。
## 实际受控结果（通过）
官方 OpenDesk 0.3.9 serve 原版普通 Session API 1/1 PASS（10.623s）。匿名原 Session 请求 401；原 /mcp 明确 AgentBridge connected 后，仅一次 POST 原 Session message；原生响应及重新读取原 Session 历史验证一条用户输入、原生 assistant 角色、同 sessionID、parentID、completed 及无 info.error，真实原结果可见。服务正常 SIGTERM 退出0。
- 原生 MCP 工具：mcpmgr-AgentBridge__list_agents → mcpmgr-AgentBridge__delegate → mcpmgr-AgentBridge__task_result
- native Session ID: ses_my1whc8x_p0mx；原 taskId: local-6f4ac065-6387-479e-ac63-ed9bfe5b1762::task-0；delegationId: 5e204d95-08ff-4c6c-afe2-177c10e5b50c
- 原 task status=succeeded / event cursor=3 / executions=1 / foreign context denied / 原关系图不变
- 4个确定性主轮次，另1次确定为同原会话的收尾请求，仅返回原已确认结果文本，不调用工具、不再次委派
- 原生 Session 输出包含 OPENDESK_NATIVE_TEST_COMPLETE、原 task ID、OPENDESK_ORDINARY_SYNTHETIC_EVENT、OPENDESK_ORDINARY_SYNTHETIC_RESULT；本地拒绝代理记录 blockedExternal=[]（此次未观察到外部代理尝试，代理从不转发流量）。
- 本次证据日志 .workbench-test/opendesk-ordinary-conversation-serve-v1.log；不提交临时私有 descriptor、生成的隔离配置或凭据。
## 原 headless CLI 对照与已知限制
原版 CLI --headless -c 可在普通模型请求中实际广告全部13个原 MCP工具。严格匹配实际工具名后曾完整进入 list_agents → 一次 delegate → task_result 三工具，真实工具消息包含原 ID、succeeded、原事件 cursor3 和原结果；原生 headless 退出0并生成包含同原 ID/event/result 的 --export-json。早期 provider 测试匹配器与模型 metadata GET 不兼容的失败均不代表原生MCP不支持。
但原版 headless 启动存在 native MCP 异步初始化竞态：部分初始普通模型请求尚未广告 AgentBridge 工具。测试立即 fail closed、0派发，不假造工具、不自动提交第二次。正式可重复验收选择原官方 serve readiness 后提交一次原会话，不声称修复 CLI 宿主竞态。
此外原版 headless 启动无条件启动官方 heartbeat reporter。实际隔离拒绝代理观察一次 CONNECT 公共 hostname opendesk.matrix.openharmony.cn，被本地403拒绝（从不转发）；依据已核对原包 reporter 源码，属于官方启动心跳，隔离设备标识而非模型请求，未读取或保存请求体、全URL、query 或 header。官方明确 telemetry endpoints=[] 和 nologin 仍不能禁止该独立启动心跳；未找到公开禁用开关，不改宿主。可选 headless 测试只允许识别到的同一官方 hostname 的一次本地拒绝，需核对宿主 reporter 失败日志；其他外部代理尝试失败。官方 serve 本次通过回合未观察到外部代理尝试。
## 复现
文件：plugins/opendesk-agentbridge-workbench/test/native-ordinary-conversation.test.mjs
设 OPENDESK_TEST_ENTRY=/absolute/installed/@bitclub.ai/opendesk-cli/opendesk 和 NODE_PATH=<existing desktop dependencies>，运行 node --test plugins/opendesk-agentbridge-workbench/test/native-ordinary-conversation.test.mjs。未设置显式 entry 时跳过，不算实际宿主通过。默认使用官方 serve + 原 MCP readiness；可选择 OPENDESK_TEST_HEADLESS=1 复验原 CLI 启动诊断，若首轮未出现原 MCP 工具即失败而不是派发或重试。
此次证明原版 OpenDesk 0.3.9 普通会话可使用原 AgentBridge 权限链；不证明真实模型自行选择工具、用户 Windows GUI/实际生产配置或真实 Codex 成功执行。真实云端 Codex 原只读环境失败任务未重复派发。0.4.3 的原插件 read/call/run 另有实测，本次普通会话链不宣称已经验收其版本。
