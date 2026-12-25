# I08 独立主 Agent 接入管理（2026-12-25）
## 范围
现有关系与授权页可维护原生关系，不等于独立调用方。此次独立入口不修改关系图，不建立 SuperAgent，也不建立新协议。入口独立身份可同时提供 DSH 与 OpenDesk 两个原生宿主的独立授权和任务所有权。AgentDirectory 中已有登记可以直接选择；并可显式登记新的仅 MCP 主身份。目标必须是已登记、已确认固定端点的原生 Agent。目标登记亦可在该面板，由用户明确选择已连接且声明委派能力的原生节点登记固定端点；旧未确认登记可通过原 agentId 与 revision 显式确认。独立身份或目标登记本身均不授予执行权限。

## 使用
1. 在关系与授权页独立「独立主 Agent 接入」入口打开组件（NetworkApp 集成处 import IndependentCallerPanel from './IndependentCallerPanel';，渲染 <IndependentCallerPanel directory={data.directory} online={...} nativeNodes={...} />，节点由现有前端连接能力投影（仅已连接、在线且支持普通委派的节点））。
2. 分别登记 DSH、OpenDesk 稳定身份，名称与标识由用户填写。逐个选择原主身份、具体固定目标及操作；五项权限默认均不选择。确认后保存，独立授权修订与图关系无关。不可自授、不可静默追加目标、不可用停用身份覆盖历史。
3. 每个已启用身份单独创建上下文。只导出后台原 CallerService 的 MCP stdio 启动信息：DSH 原生 patch（JSON 为 YAML 有效子集，保持与 mcp-config 的 nativeEntry 一致）、OpenDesk 原生 MCP JSON 片段、OpenDesk 工作台 descriptorPath。请在对应原生专用配置层添加条目，不覆盖其他同名配置，也不要把不同身份的路径互换。该入口仅同机使用；不会写 DSH/OpenDesk 配置、读取私有 descriptor 内容或显示 token。
4. 关闭单个上下文或撤销原身份均有独立确认；不会取消已运行原任务。轮换凭据由用户明确触发并重新导出；既有本机路径指向同一 context 的新凭据，原旧 token 已撤销，需注意不要将本机描述路径授给其他身份。该版不宣称跨机器文件安全隔离。
5. 变更前本地持久化原 operationId 与完整请求（无 token）；原记录按实际后台目录隔离，不自动迁移旧全局记录；离线禁止申请或查询原操作。丢失响应只允许按同 ID、同完整指纹查询原收据，未匹配收据保留原意图而非换 ID 重发。确定的前置校验拒绝才清除；授权更新和撤销传 expectedRevision。授权状态以后台原记录为准，配置准备不等于原生当前已加载或任务成功。
6. 对已启用原上下文，点击「查看原配置」可重新获取原 stdio/descriptor。后台独立调用方管理接口需原 principalId、contextId 和精确修订；与旧端点保持同一 credential，可能刷新本机私有 descriptor，不创建新身份、上下文、授权、任务或操作收据。身份/上下文撤权、绑定错误、旧修订、返回结果不匹配或后台不支持时拒绝显示，不自动创建或轮换。Agent 自身的 MCP 工具不能调用此管理接口。

## 证据
NODE_PATH=.workbench-test/deps/node_modules node --test desktop/tests/independent-caller-ui.test.cjs 7/7 通过（云端）。覆盖准确端点选择/默认零授权、原方法及完整指纹和 operationId、严格配置投影（不输出非预期 env 或参数）、未加载时 UI 禁止授权，目录切换不复用旧意图、离线操作禁用、明确原生端点登记与旧登记 receipt 路由，以及真实 AgentDirectory/CallerService/CollaborationBroker 受控双身份 fixture：两个不同真实 context/descriptorPath、DSH 与 OpenDesk 原生 snippet 与原 mcp-config.nativeEntry 完全一致、原关系未变化、零任务 dispatch。测试中的原生执行 worker 为 fixture，并且此测试不启动模型；此前真实 native host DSH/OpenDesk 的 MCP 对接验证在各插件证据中另列，不把 fixture 当用户生产配置成功。
Windows 真实 UI/两个宿主各自原生配置仍待在用户现有范围内验收。组件接受可选 request prop 供受控测试；生产默认使用 window.agentbridge 已有 API。

集成回归（同一云端工作树）：独立主 Agent 测试、调用方服务、关系多主和连接 UI 共 60 项，57 通过。3 项原有调用方服务测试未通过，两个依赖未生成的根 CLI dist/cli.js（未安装根构建依赖），一个需要当前沙箱拒绝的本地 IPC socket；此次未改后端，也未将这些视为通过。独立新增测试全部通过。

桌面全量 TypeScript 检查及 Vite 生产构建均通过（仅已有大包 chunk 告警）。

01:26 增强原配置重显：新增 4 项定向测试全部通过（原上下文及凭据保持、重启后复用、跨身份/旧修订/撤销拒绝、并发撤销期间不返回配置、调用方 MCP 不可调用管理方法、前端状态严格匹配和共享登记停用）。桌面全量 TypeScript 与 Vite 构建通过；caller-service 与独立 UI 联合回归 34/37，仍为此前 3 项环境阻塞（缺根 CLI 与沙箱拒绝 IPC），其余通过。旧身份已停用时拒绝导出或轮换但保留撤权/关闭清理入口。真实 RC5 DSH + OpenDesk 0.3.9 官方宿主使用原配置重显的受控回归已开始，等待结果；仍不代表真实原生模型任务成功。

01:50 双宿主原配置复验完成：官方 DSH RC5 Web 及 OpenDesk 0.3.9 原版 CLI 使用同一已存在 context 的重新导出原配置（原 MCP stdio），均读取同一原 taskId、事件、结果；另一 context 与匿名拒绝，原授权撤销后两边拒绝，实际受控任务仅一次。1/1 集成通过（337.7秒），底层 worker 是明确受控 fixture，非真实模型成功。

01:58 接入引导进一步简化：DSH/OpenDesk 预设仅填写身份、稳定标识与用途，用户确认登记后将准确的新身份选入授权表单但不选择任何权限或目标；原生目标用途默认填充，设备名称和原端点标识分层展示；已有原配置可以分别复制 DSH/OpenDesk 配置片段或仅 descriptor 路径（无 token）。独立前端/实际服务夹具测试 10/10 通过，桌面完整类型检查及 Vite 构建通过。新增 Windows Edge 生产渲染器 + 隔离真实 CoordinatorService 的两身份接入/原配置复显视觉测试脚本，已通过语法检查，实机运行待验。云端 Chromium 实际二进制不存在、云浏览器无法访问本机预览端口，不能代替 Windows 视觉测试。

02:05 实际 Windows 首屏的问题回云修订：双列响应式登记卡片、已登记待授权名单与已授权入口分开，授权表单置前、身份及目标 select 均有精确 aria-label，可访问性定位不依赖选项正文。云端真实隔离服务及前端回归11/11，tsc通过。Windows 验收脚本新增两卡并排、初始1440×1000视口同时可见两个选择框、待授权状态与真实原ID检查；未降低原授权及零派发断言，准备实机第二轮。

## Windows 实际视觉与授权回归（2026-12-25 02:05）
在 isolated Windows test machine 用户指定电脑上，仅隔离测试目录，实际 Node 24.18.0 和已安装 Edge headless、生产 Vite 前端及隔离真实 CoordinatorService/AgentDirectory/CallerService。第二轮候选 ac84711 完整通过：
- 1440×1000 首屏双列登记卡真正并排，原生节点及主身份选择框首屏可见；确认登记 DSH 后状态为已登记待授权。
- 独立 DSH / OpenDesk 预设仅填写；分别实际登记目标、明确选择独立授权，本机 Codex / 远端 OpenCode 为受控执行端，获得不同原上下文。
- 全页重载后原配置按 context 精确恢复，未新建上下文或轮换凭据，原关系图不变，原生任务数量0。1080×780 无横向溢出。
- 实机截图：首屏 [private fixture evidence retained outside public repo]；双主入口 [private fixture evidence retained outside public repo]；原配置恢复 [private fixture evidence retained outside public repo]；紧凑屏 [private fixture evidence retained outside public repo]；报告 [private fixture evidence retained outside public repo]。截图为测试身份、受控状态，不含真实账号或凭据。
- 仍可改善：显式查看原配置后直接定位输出面板，编辑授权直接定位表单。非真实模型任务成功，未操作生产应用、未发布或推送。

02:12 原配置与授权编辑的可见性改进：显式编辑授权、成功查看/创建/轮换原配置或手动查询原操作成功恢复配置后，焦点定位到对应已校验标题并滚动到可见区域。普通刷新、轮询、初始恢复、离线与登记身份不触发滚动，状态仍以原服务为准。云端回归11/11及全量 tsc通过；Windows Edge 脚本增加真实点击后的焦点、可视区域与选中原身份断言，保持前轮零派发及原上下文断言。

第三轮实际 Windows Edge 验收 af757d9 通过：真实点击编辑授权后原身份保持准确，授权标题实际可视获焦点；点击查看原配置后原配置标题实际可视获焦点，截图中原配置正文出现于视区。此前首屏双登记/两独立授权、重载复用原配置、图不变、原生零派发、窄屏无横向溢出全部仍通过。报告 [private fixture evidence retained outside public repo]，配置可视截图 [private fixture evidence retained outside public repo]（隔离测试临时路径，无 Token），窄屏 [private fixture evidence retained outside public repo]；未操作生产模型或发布。
