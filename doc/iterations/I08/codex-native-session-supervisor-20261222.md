# 2026-12-22 Codex 原生会话管理候选（未发布）

复用已有 Codex 节点和固定 Agent 工作区。原 exec/resume JSON 委派、Task ledger、取消和重试语义不变。

## 已实现
- 独立 App Server RPC 通过 codex app-server proxy 连接已有本机 daemon，不启动第二个真实 profile、不启公网服务。
- CodexHost 内部 nativeSession.list/read/goal 必须使用 enabled agentId，workspace 从原节点取得，不允许调用参数覆盖。准确目录、当前账号、仅索引元数据、二次 native thread ID/目录验证。没有注册 MCP 外部工具。
- owner CLI：node desktop/scripts/codex-native-sessions.cjs list ABSOLUTE_WORKSPACE；read/goal ABSOLUTE_WORKSPACE THREAD_UUID。只读，不发送模型消息。现有生产入口没有写权限。
- 暂停目标写入仅由测试注入明确 thread UUID 的策略；拒绝已有 goal 被替换，未知回执不重发。

## 97-PC 真实证据：Windows Codex CLI 0.172.0
- 生成已安装版本 schema，确认 currentAccountOnly、useStateDbOnly、includedThreadIds 及 goal API。
- node --test desktop/tests/codex-app-server-host.test.cjs：4/4，目录隔离、scope 二次确认、默认禁写、原 CodexHost 路由。
- node --test desktop/tests/codex-host.test.cjs：6/6，既有 exec/resume、取消、错误语义。
- node desktop/tests/codex-app-server-isolated-live.cjs：真实隔离 App Server stdio、D 盘临时 CODEX_HOME，两个测试线程 list/read；A 新 paused goal 被确认，B 保持 null；A tokensUsed=0，全程未发送 turn/start。0.172.0 空白 thread/start 不入索引；以测试 paused goal set/clear 持久化。
- 实际桌面 daemon 的 version 请求遇 Windows socket 10013；owner CLI 返回 NATIVE_UNKNOWN。不能宣称同 daemon 活跃会话已接管。没有改实际服务/配置、升级、换真实 home 或给真实线程发消息。

下一步：确认共享 daemon、真实桌面 UI 同一原生 thread ID、细粒度权限后，才考虑 MCP 外部接入、active goal、steer/interrupt/resume；需复用现有 requestId/operationId、租约和 unknown。未验收打包 EXE、MCP、实际活跃控制；未发布。

## 第二阶段：独立 MCP Manager（2026-12-22）

新增独立 caller mode 的三个只读 MCP tool：native_session_list（limit/after）、native_session_read（taskId）、native_session_goal_get（taskId）。MCP 客户端先用 list_agents 验证 native.session-read-v1 协议能力；普通 node/team caller 不显示工具。caller-service 的 result 权限、delegate 权限、固定 endpoint/node/machine 当前授权全部生效；只允许 owner 原 delegation ledger 持有的 taskId，通过原 task.native.sessionId 得到 UUID，禁止传入原生 ID、目录、模型替换。对原任务、conversation、实例、native 返回身份再校验，撤权后的结果不返回。list 是已拥有的委派候选页，非全局桌面 session 清单；下一步 read 验证实际 native binding。尚未提供对用户已有、未委派 Session 的认领 UI/显式授权记录，不能宣称已支持。既有 list_delegations/task_result 保持原行为。

写入仅 test-only harness：明确 owner policy 和测试 thread UUID 才允许 paused goal、steer/interrupt；控制前检验 expectedTurnId 和原生 inProgress，写前持久化 unknown 回执；重复同 ID 返回原回执，冲突拒绝，新 ID 不能逃逸 unknown/attempted。steer 确认只表示原生接受指定 turn 的消息，interrupt ack 仅 attempted，不表示原生退出。没有任何生产 MCP/IPC 写入口。

验证：
- 真正 MCP stdio 工具发现及 broker 认证经原 CallerService/AgentNetwork/MachineRouter fixture：原 task native 读取、另一 context 拒绝、伪造 UUID 参数拒绝、撤权拒绝、重复读取无新任务。
- 控制 fixture 4/4，模拟断线 unknown、原 ID 重读、禁止新 ID 重放、expectedTurnId、owner opt-in 及 interrupt attempted。
- 真实隔离 Codex 0.172.0：双线程，A paused goal 使用持久化隔离回执，重建 controller 读取原回执，B 未变；空闲线程 steer/interrupt 拒绝于前置检查。0 tokens，无 turn/start；没有验证真实运行中 turn 的 steer/interrupt。
- 真实桌面共享 daemon 依旧未验收（socket 权限10013）；没有绕过。下一步在 owner 本机真实环境验证现有桌面线程显式认领、同一 daemon 身份、active turn 的精确目标和取消终态事件，再决定生产写能力。


## 第三阶段：显式 owner 本机原生控制入口（候选）

新增 desktop/scripts/codex-native-owner.cjs。只对运行命令的本机 owner 开放；没有外部 MCP 自授权工具，没有启用默认控制或后台运行服务。采用显式私有 AgentBridge PROFILE 下的固定 native-session-owner-v1 目录；复用已有 private-directory ACL 及 atomicWrite 原子持久化，独占 owner.lock 防同 profile 多个写入口并发。不同 profile 不能视为同一锁，部署时必须选唯一的 AgentBridge profile；锁不约束 Codex Desktop 自己的写入。

命令格式（由 owner 本机执行；PROFILE、HOME、WORKSPACE 均为已存在绝对路径，THREAD 为原 UUID）：

    node desktop/scripts/codex-native-owner.cjs claim PROFILE HOME WORKSPACE THREAD goal,steer,interrupt --owner-confirm
    node desktop/scripts/codex-native-owner.cjs goal PROFILE HOME WORKSPACE THREAD OPERATION_ID "Goal wording" --owner-confirm
    node desktop/scripts/codex-native-owner.cjs steer PROFILE HOME WORKSPACE THREAD OPERATION_ID "Message" EXPECTED_TURN_UUID --owner-confirm
    node desktop/scripts/codex-native-owner.cjs interrupt PROFILE HOME WORKSPACE THREAD OPERATION_ID EXPECTED_TURN_UUID --owner-confirm
    node desktop/scripts/codex-native-owner.cjs receipt PROFILE HOME WORKSPACE THREAD OPERATION_ID
    node desktop/scripts/codex-native-owner.cjs revoke PROFILE HOME WORKSPACE THREAD --owner-confirm

默认禁用；claim 仅允许明确列出的操作，不自动扩大 grant；每次控制再次要求 --owner-confirm。绑定 initialize 返回的绝对 codexHome/平台、account/read(refreshToken:false) 的稳定 ChatGPT userId 与 workspace 标识哈希、原 native thread UUID/sessionId/provider/规范化工作区，并验证当前 daemon 已加载此 thread。无确定账户 ID（API key/未知账号/未登录）或无法确认 loaded thread 则拒绝。账户标识不以明文写台账。仅使用现有 daemon proxy，不启动第二个服务，不修改 Codex 配置，不自动恢复旧会话。

写前持久化 unknown 原 operationId 及 payload 指纹（不记录明文 prompt）；重复 ID 不重发，冲突拒绝，新的 ID 不释放 unknown/attempted。撤权保留回执。进程崩溃留下锁时停止控制，需人工核查原记录后再处理，绝不按 TTL 盲目解锁。interrupt ACK 仅 attempted，尚无终态事件核对入口，保持冻结而不是宣称已停止。goal 仅允许空闲已加载线程新建 paused goal，不覆盖现有目标；服务端无 compare-and-set，要求 owner 不与原 UI 并行编辑目标。steer/interrupt 必须原 expectedTurnId 与 inProgress，原生参数精确指定该 turn，不提交 turn/start。尚未提供自动任务完成管理、自主模型调用、Manager 对 owner 认领 session 的授权桥接。

实测：Windows owner store/ACL fixture 3/3，默认拒绝、操作白名单、错误 home、账号变化、未加载、跨 thread、撤权、持久回执重复读取及独占锁/unknown。既有控制协议测试 4/4，真实隔离 App Server 测试通过（双线程暂停目标，0 token，无 turn/start），真实无账号时 owner claim 明确拒绝。真实签入账号及共享桌面连接仍未验证，10013 未绕过。active turn 的真实 steer/interrupt 只有 fixture，不宣称生产验证。下一步需 owner 显式认领控制能力授权到特定 Manager caller，并复用现有 credential/endpoint 授权及终态事件控制回执；不能把本地 owner 命令直接作为无审核的 Manager tool。


## 联调：DSH Manager / AgentBridge / Codex / pstack，2026-12-22

Isolated synthetic projects only; no real production sessions were controlled.
可复现测试入口（先准备只含合成项目的固定目录）：
- desktop/tests/dsh-manager-fixture-server.cjs：真实 MCP stdio/认证 broker 路径，显式合成 Codex 生命周期。普通请求产生 synthetic success，HOLD_FIXTURE 保持 running，可 cancel、原 receipt query；native goal 为模拟值。
- desktop/tests/dsh-native-codex-fixture-server.cjs：真实 AgentNetwork/CallerService/Native CodexHost，显式 manifest、合成 repo cwd、原生 CLI executable、A/B 标签；按一 broker 一目录部署。仅允许带 PSTACK_FIXTURE_A/B 标记的测试指令；不替代实际权限系统。
- desktop/tests/dsh-native-manager-driver.cjs：B 独立 MCP stdio driver，用固定请求 ID，read roster、delegate、task_result、original conversation continue、native read/goal read。不重复提交未知请求。停止 broker 只写它的 stopFile，在真实 fixture task 已全部终态后关闭。

B: isolated native Codex task and continuation succeeded with same native session ID; 11/11 verification checks passed.
真实 native_session_read/native_session_goal_get 均 NATIVE_UNKNOWN；现有共享 daemon 仍未可确认。未执行生产 goal mutation 或 active turn interrupt/steer，合成结果不得冒充真实桌面结果。Owner 可在本机自己的正常执行环境先运行 `codex app-server daemon version`，再运行 `node desktop/scripts/codex-native-sessions.cjs list ABSOLUTE_TEST_WORKSPACE` 做只读诊断；如权限 10013/unknown 保持禁用、不启动另一个用户 home 的 server。

A: isolated DSH Manager to AgentBridge MCP to native Codex completed, 7/7 checks passed; production native goal read remains unverified.

独立合成 MCP client 已完整实测 delegate/result/continue same UUID/goal get/hold cancel confirmed/queryOnly exact operationId/task_result cancelled terminal；零模型调用，另起独立 fixture 后正常停止。可复验 desktop/tests/dsh-manager-fixture-client.cjs，传入全新合成 manifest。B 原生 Task events seq7/8 实际读取 verify-notes/SKILL.md 与 verify.py，seq11/12 实际执行 python verify.py 并读取 passed/cleanup/checks；pstack 独立验收 B 11/11 与 supplemental 只读 4/4。


A: isolated DSH Manager to AgentBridge MCP to native Codex completed, 7/7 checks passed; production native goal read remains unverified.
独立 pstack 验收汇总：A 7/7、B 11/11、补充 Unicode 及数据库只读 6/6，共24/24；原 verifier/skills 文件哈希保持，只有各任务 app.py 改变，临时数据清理。两项真实 Native Task 均成功且专用 broker 已正常停止。联调 fixture 变更后关键 caller 归属隔离和 Manager metadata 回归 2/2 通过。

## 第四阶段：原生取消回执终态与 Manager 分页
Manager native_session_list 先按原 caller、当前目标登记授权以及 Codex 节点过滤，再分页；total/hasMore/next 只对应当前获准候选；游标被撤权后返回 INVALID_INPUT，重新读取首页。非实时状态、非全局原生发现，read/goal 原接口不变。
本机 owner 只读命令：`node desktop/scripts/codex-native-owner.cjs reconcile PROFILE HOME WORKSPACE THREAD OPERATION_ID`。对新 interrupt 回执持久化 expectedTurnId；核实原授权、账户/home/thread/session/provider/cwd，读取原生 turn 列表（不载入 items，最多10页，每页50），仅同一 turn 的 completed/failed/interrupted 终态允许标记 resolved。resolved 只表示原 turn 已终止，interruptCausality 始终 unproven，不声称取消是本次操作造成。未见原 turn、仍进行中、连接失败、旧回执无 expectedTurnId、撤权均保留原回执；不重发、不改现有线程、无新增远程写工具。状态 resolved 后才解除该回执造成的冻结。
