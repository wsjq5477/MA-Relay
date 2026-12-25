# M06 原生 Agent 适配器测试报告

2026-12-25：RC5 Windows 原包自动发现、真实 CLI 版本与实际 ACP stdio initialize 通过；相关受控串行42/42。未发送真实模型 prompt、未发布。[证据](../../iterations/I08/dsh-rc5-discovery-20261225.md)。

Windows DSH NEXT 2.0.24-next 原生模型通过 ACP 产生真实 PowerShell 权限询问。针对原工具上报的通用类型，worker 定向测试 11/11，覆盖完整命令和缺命令时只能拒绝。[本轮开发与验收](../../iterations/I08/windows-dsh-first-use-acceptance.md)

2026-11-23，受控 ACP 选项、异会话、取消和断线用例通过。Windows DSH NEXT 2.0.24-next 已派发的实际请求保持 unknown，尚未观测真实权限弹窗。 [ACP 原操作与验收](../../iterations/I08/acp-permission-reply.md)

2026-11-24，Windows Hermes ACP 0.22.5 在实际 Gateway 和授权 MCP 上通过原请求失败、首轮模型任务、原 Session 续聊和取消验证。ACP worker 定向 12/12，合并自定义运行时及路由检查 22/22。[实机验收](../../iterations/I08/windows-second-acp-acceptance.md)

2026-11-23 通用 ACP。Windows ACP worker、注册、Windows npm 启动和 DSH 受控用例按本轮证据记录。OpenCode 2.3.0 原生握手、新建与原 ID 恢复通过。Hermes 0.22.5 完成 ACP v1 握手，隔离原生 Gateway 配置完成后新建会话及跨进程恢复通过。模型 0。 [本轮记录](../../iterations/I08/acp-stdio-runtimes.md)

2026-11-23，Windows DSH NEXT 2.0.24-next，ACP v1 真实两轮流式结果、跨进程原 Session 续聊与取消确认通过。额外的受控 ACP 回归 4/4。[原始证据](../../iterations/I08/dsh-acp.md)

T-M06-321 / M06-F01：2026-11-22，Windows 本机 DSH NEXT 2.0.23-next 实际建立原生 Session，沿原 MCP 请求找回缺少模型 Key 的失败。新版诊断单列为 `DSH_MODEL_AUTH_REQUIRED`。共用 NativeCliHost 与 Hermes 分离套件 35/35。安装版更新到 `2.0.24-next` 后，复核包内 headless 认证配置并修正诊断指引，DSH 受控复验 5/5，含环境指引和原失败保留。使用获准原生账号实机发出两条新请求，首次读取固定目录文件后成功，第二次沿原 Session 成功续聊。实机在途关闭/重开观察器后仍能按原 ID 读取，并由原 Task 事件确认取消。独立本机 DSH Web 完成原生 Session API 认证及获准交接，Windows 定向回归 13/13，包含 ACL 写入门禁和固定服务连接。[本机验收](../../iterations/I08/current-scope-audit.md#本机-dsh-next-实测)

2026-11-16：DSH NEXT 的本机 GUI 接入、真实 Claude 委派及面板刷新见 [DSH NEXT 交付](../../iterations/I08/alpha76-dsh-release.md)。候选与冻结发布包的证据分别记录。

2026-11-07，alpha.74已公开。冻结源、独立Ubuntu CI、实际EXE载荷/包内7项、普通portable及匿名下载分层结果见[本次交付](../../iterations/I08/alpha74-release.md)；Windows首轮45通过/1失败/19跳过，定向复验不改写原失败，真实模型/生产SSH/完整矩阵仍待。

2026-11-07，未发布源码新增 Pi 自定义运行时。构建通过，配置/路由23/23，受控 Hermes/Pi 原生委派2/2，浏览器六组通过；Pi 原 Session 续聊单列，不代表真实 Linux/SSH/模型/EXE 验收。[本轮证据和初次失败](../../iterations/I08/custom-runtime-pi.md)

T-M06-320 / M06-F01：2026-11-07，alpha.73 源码基线 e9557b7，Windows 11 10.0.26220 / Node 24.12.0。共享 runtime、Codex、Claude、NativeCliHost 与核对回归 86/86；原请求恢复、MachineHost 路由与适配契约另组 21/21；MCP 协议另测 2/2。真实 Electron 44.7.0/ICU 隔离发布、复用、损坏副本修复三组通过，模型 0。两次锁后发布、5 秒耗尽保留首错、清理不遮蔽主错、非空目录保留和原请求不重发均覆盖。上述是本次工程共享结果，不按模块重复累加；CodeAgent 外部分支、公开 EXE 与真实模型未测。[实现、原始证据和限制](../../iterations/I08/codex-runtime-publish-recovery.md)

2026-11-04，未发布源码。Windows 受控 Hermes 兼容 CLI 通过真实 stdio MCP 和生产宿主执行，验证固定参数顺序、配置冲突和原任务去重。[自定义运行时记录](../../iterations/I08/custom-runtime-design.md)

T-M06-CX-317：2026-11-03，Windows Codex主对话经真实stdio MCP调用WSL Codex0.166.0，继承用户明确选择的原生默认gpt-6.1-sol；原主CallerContext/Conversation/Native Session保持。真实正文、无工具回忆续聊及执行中观察器关闭/重开后的原结果均通过，另验原取消unknown→原操作confirmed→Task实际cancelled。独立上下文执行中撤销后读权立即拒绝，管理员观察原生任务仍成功完成。这是同一组真实验收、不能按模块重复累加；本轮主会话成功正文3、撤权上下文原生成功1。原三Task、旧CLI模型拒绝和网络失败保留，管理员观察与已撤权调用方读权分开；委派缓存running不能代表原Task仍运行。下文旧轮次保留当时状态。完整已有服务登记/升级链、真实丢提交回应、原生权限/问题转交、产物实体交付、完整适配器/跨机/性能、生产SSH与EXE仍未准出；公开alpha.71保持。[本轮真实证据与限制](../../iterations/I08/interconnect-development.md#17-原生登录恢复后的真实调用与模型退役门禁)。

2026-11-03本轮生命周期条款按实际关闭入口完成静态核对；互联76文件及运行时12份源码/测试、6份编译物与最近证据无漂移。既有原三Task只读verify复核保持累计18项、业务请求0，不新增需求、测试编号或模型通过数。资源归属表不替代真实在途/升级/已有服务完整链验收。[当前源码及完整决策审计](../../iterations/I08/interconnect-development.md#16-当前源码与完整决策的完成审计)。

当前T-M06-OC-316的Linux七文件初轮24通过/1 ACK夹具环境失败；修正相对源码/编译子入口后，Windows/Linux该项补验各1/1，未声称单次Linux全绿。原取消/回复/恢复和3.x清理均已通过；完整原件及范围以[本轮记录](../../iterations/I08/interconnect-development.md#15-原任务协议与健康检查并发停止后的资源释放)为准，后续的T-M06-OC-315保留上一轮原失败。

T-M06-OC-316：2026-11-03，未发布源码。真实HTTP契约夹具暂停健康元数据时复现V1取消误访问V2；修复后在途健康检查、发现失败后的原绑定控制与跨代绑定拒绝通过。Windows七文件25项23通过/0失败/2平台跳过，包含原取消/回复/恢复、只读检查与ACK重连；Linux对应范围见[完整实测](../../iterations/I08/interconnect-development.md#15-原任务协议与健康检查并发停止后的资源释放)。构建/类型/受影响TS lint通过，模型0；与T-M07-316/T-M09-316共享，不叠加计数或替代原生模型/SSH/EXE。

T-M06-OC-315：2026-11-03，未发布源码。共享Controller新增四回归在Windows/Linux均通过；Windows六文件19通过/1既有清理失败/2平台跳过，Linux同范围21通过/1取消收据unknown失败/0跳过。实际WSL OpenCode1.2.10低层Controller/Client已有服务元数据及关闭/重开9项通过、模型0，不含AgentDirectory/MachineHost。构建/类型与相关lint通过；完整分平台结果及首次失败原件以[本轮记录](../../iterations/I08/interconnect-development.md#14-已有opencode服务的协议检查与观察器归属)为准，不扩大公开版本和未准出范围。

T-M06-314：2026-11-03，Windows原认证Coordinator/真实stdio MCP，读取已有三条WSL Codex真实原生Task（cancelled/failed/failed）。实际原上下文凭据轮换、旧Bearer拒绝、观察器关闭/重开、跨上下文拒读、delegate/result/目标授权撤销及恢复累计18项核对通过，原Task/原生Session与请求计数3→3保持。本轮新需求0，原操作权限和目标已恢复；18项为共用累计检查，不与各阶段或104项相加。没有成功模型正文、在途属主上下文关闭或真正丢提交回应，已有服务/SSH/EXE与原矩阵仍未准出。新增验收脚本lint通过；首次脚本把Task.error误判为查询失败，产品行为未改。[源码、原始失败与分阶段实测](../../iterations/I08/interconnect-development.md#13-基于三条真实原生task的读控恢复验收)。

T-M06-313：2026-11-03，当前Windows Codex桌面对话经真实MCP委派WSL Codex0.101.0；同一原CallerContext/子会话中三条Task明确cancelled/failed/failed，无成功正文。原取消收据confirmed与实际cancelled分别核对；观察器重开后原归属保持。Windows网络TLS成功、WSL直连超时，本次临时回环CONNECT通道已恢复TLS；两次原生刷新均401 invalid_refresh_token，同账号较新缓存试验失败并回滚，原生网页登录等待。profile/attempt保护受控10/10；网络四项拒绝门禁与一项原绑定保护、相关lint通过，均不等于模型闭环。成功续聊/轮换、真实profile/SSH/EXE仍未准出，公开alpha.71不变。[原始证据及登录恢复](../../iterations/I08/interconnect-windows-wsl.md)。

T-M06-312：2026-11-03，未发布源码。新增task_result(delegationId)只读查询原请求，回应丢失后可补原Task关联；目标/委派授权撤销后原属主仍按result权限查询，读取中撤权/跨上下文/异源收据拒绝，not_found不释放占用，确定准备拒绝不伪造Task终态。Windows Node24.12.0与WSL Node24.13.0同范围11文件各104/104、0跳过；Hermes/Pi/DSH生产宿主+真实受控CLI恢复3/3，模型0。相关CJS lint通过，冻结源码逐字节一致；非EXE、非真实父模型/已有服务/SSH准出。[源码、原始证据及未测项](../../iterations/I08/interconnect-development.md#7-无taskid时查询原委派)。

T-M06-311：2026-11-03，未发布互联核心源码、Windows Node24.12.0、全部配置/数据/缓存/日志在D盘。共享定向回归99/99，真实SQLite/认证IPC/stdio，原生执行为受控宿主；Hermes/Pi/DSH生产宿主与真实受控CLI事件/恢复3/3，模型0；源码管理CLI认证IPC15/15与99项重叠，不累计。Core构建/类型与相关CJS/CLI lint通过。后续Linux对应9文件79/79、Windows进度诊断正文省略反例及调用方/事件22/22通过；各集重叠，不相加。新增调用方/上下文/凭据、轮换/恢复、原Task事件分页及关闭竞态覆盖；原daemon、SSH、真实父模型、已有服务、EXE与完整矩阵不能用这些通过数关闭。失败及单独复核均保留于[当前开发与证据](../../iterations/I08/interconnect-development.md)，完整字段见[调用方契约](../../iterations/I08/interconnect-caller-contract.md)。

## 登记身份沿原生执行链（源码第一片）

T-M06-310 / M06-F01/F02：2026-11-03，Windows Node24.12.0；经典十工具agentId可选schema、真实MCP stdio在旧peer缺命名/续聊能力时零派发，原适配执行与Session由受控宿主验证，跨模块回归74/74、0跳过。无新原生协议或真实父模型/已有服务/EXE证据，不增加各厂商原生通过数。[首次失败、完整证据与限制](../../iterations/I08/interconnect-development.md)。

2026-11-03：配置弹窗消费边界共享验证，Windows Node24.12.0/Chrome140.0.7339.128。前端120/120及隔离MCP/UI10组通过，Bridge端目录不推定原生工具成功，配置、授权、加载、握手、工具及原生归属仍分别核对；M06后台/探测接口与存储字段未改。四态、WSL/SSH界面及正常态为受控事实，真实原生矩阵/模型/账号/生产SSH/EXE未刷新；与M01共享证据不跨模块累加。[原始结果和限制](../../iterations/I08/mcp-configuration-ui.md)。

## 原生执行权责确认（仅文档）

2026-11-03：确认适配层保留原生接口调用/控制能力，Runtime 拥有 Agent Loop、工具和执行权限；接入生命周期契约待实现。没有适配器、worker、Session、MCP 或取消行为变更，未运行原生 Agent、模型或 EXE 验收；现有证据按原版本/日期保留，不增加通过数。文档检查与未测项见[本轮证据](../../iterations/I08/interconnect-boundary.md)。

T-M06-233：2026-10-31，Windows/Node24.12.0/Chromium148；真实ChatGPT经原MCP/Registry/Router同会话四轮通过，流式8次更新/2295字符；父模型受控、测试host权限预授予。DOM39/39、原生IndexedDB69/69、Host/构建器63/63；通道/网络/daemon/MCP回归45项44通过/1平台跳过。各层不累加，不作为本模块全部场景通过；原失败保留，恢复受控调用和新策略完整链区分，Linux/跨机/真实父模型未被本轮证明。Kimi不在验收范围。[原始证据与未测项](../../iterations/I08/web-agent-live-chatgpt.md)。

T-M06-232 / M06-F01/F05：2026-10-31，browser.1实际GUI缺ws启动失败，已补精确生产依赖与ASAR门禁，Windows/Linux各13/13。browser.2原包含ws17文件及3501实际载荷一致，原Electron Node包内68/68；普通启动/原管理/合成配对三组通过，包装器15秒退出预算失败保留，原profile后继重开/正常退出3组通过，包装器退出0。原生Provider/父模型与完整生命周期不由组件结果替代。[原失败与后继分层证据](../../iterations/I08/web-agent-packaging.md)。

同日原profile后继复核3组通过：原pending身份/端点/过期时间保持、仅queryOnly原操作；普通窗口关闭、认证后台停止、portable包装器退出0。与M10共享，不累计为额外全量；pending过期不因重开变成认证成功，真实网页/父模型仍未验。原15秒失败保持原记录。

T-M06-230 / M06-F01/F05：2026-10-31，Windows Node24.12.0开发ZIP构建器9/9、Python独立CRC/SHA18文件匹配；实际ZIP解压的Chromium148 MV3/WS/IndexedDB/原MCP受控21组通过，pageErrors0、上游转发0。包含原prepared取消/查询/健康/关闭恢复；与M10共享不相加。仅测试副本站点权限预授与setup页，真实网页/权限同意/父模型及EXE未在本条证明。[实际包与边界](../../iterations/I08/web-agent-packaging.md)。

T-M06-231 / M06-F01/F05：2026-10-31，本地开发EXE`0.6.0-alpha.71.browser.1`实际解出的Electron44.7.0/Node24.21.0及原Browser CJS/依赖/client运行68/68，含46Host与22通道，非额外累计。首轮夹具缺client的22失败保留，补原内置ZIP后通过；受控对端，未证明真实Provider/原生父模型或普通GUI。[实际包分层证据](../../iterations/I08/web-agent-packaging.md)。

T-M06-229 / M06-F01/F05：2026-10-31，原生IndexedDB先41通过/4失败复现无prepare行取消后health/close拒绝；修复并补边界后53/53，Host46/46。真实MV3 resume拒绝/继承prepared两变体各21组受控通过；取消/关闭各一命令、原查询各一，prepared的resume/prepare/send为0，不造请求。Windows153项152通过/1平台跳过、Linux Node133/133；真实Provider及完整矩阵仍待。[失败、复现与最终日志](../../iterations/I08/web-agent-development.md)。

T-M06-228 / M06-F01/F05：2026-10-31，实际Chromium DOM28/28及IndexedDB41/41，含同锚点编辑/重生成/还原、异步哈希/同步填入竞态、原证明/旧记录及容量界限。MV3正常原取消恢复19、编辑18、重生成18分层受控通过，不累计；Windows152项151通过/1平台跳过、Linux Node132/132。真实站点/父模型/账号/虚拟化/完整矩阵仍未准出。[首次失败与最终原证据](../../iterations/I08/web-agent-development.md)。

T-M06-227 / M06-F01/F05：2026-10-31，Windows定向149项148通过/1平台跳过、Linux Node129/129。MV3取消回应在Host回调边界受控丢弃后，由真实stdio queryOnly只读取得原封存证明；命令/原查询各1，人工草稿保持，新轮明确发送。Provider/父任务/host预授予受控，旧目标缺可核验取消种类不作证明。[原始结果与未测边界](../../iterations/I08/web-agent-development.md)。

T-M06-226 / M06-F01/F05：2026-10-31，Host42/42、实际Chromium IndexedDB38/38、DOM18/18；富文本MV3与textarea经真实stdio cancel_task各19组受控HTML通过，不累计。Windows定向134项133通过/1平台跳过、失败0。取消与授权事务竞争、旧缺标记/已授权拒绝、裸BR占位与空格/换行草稿分别验证；首次失败与未测项保留，真实Provider/Stop/Kimi/EXE仍待。[原日志与边界](../../iterations/I08/web-agent-development.md)。

T-M06-225 / M06-F01/F05：2026-10-31，未发布源码。Host新增健康与存储锁定反例包含在Windows共享327项；真实IndexedDB30/30（Chrome接口受控）及实际DOM15/15，另MV3健康/关闭19组与人工新轮18组为受控HTML/父任务。Windows最新共享327项307通过/20个平台跳过、失败0；专项/平台不累计。Provider账号、生产授权同意、完整人工/故障/负载、Kimi及EXE仍未准出。[原日志、失败和复现](../../iterations/I08/web-agent-development.md)。

T-M06-224 / M06-F01/F05：2026-10-31，Windows Node24.12.0/Chromium148。Host29/29、IndexedDB26/26、DOM10/10；MV3配对/导航各15组及关闭16组受控通过，Provider/父模型/站点权限确认/跨版本未验。最新共享319项300通过/19平台跳过、失败0，包含原pending恢复，不跨模块/专项累加。真实账号/完整控制/跨机/Kimi/EXE仍待。[原日志、失败与范围](../../iterations/I08/web-agent-development.md)。

T-M06-223 / M06-F01/F05：2026-10-30，Windows/Chromium148；实际DOM6/6含字面HTML/多行缩进、两种编辑器运行中可信人工输入、同步改写/换控件/已有草稿；chrome.runtime为受控组件。真实MV3的textarea与contenteditable各14组通过，均受控HTML/父任务、pageErrors0/上游转发0；两类结果不相加。原生IndexedDB22/22新增固定错误码/任意异常文本过滤；原夹具选择器失败与产品输入边界分开记录。真实站点/跨版本仍未准出。[原日志和失败说明](../../iterations/I08/web-agent-development.md)。

T-M06-222 / M06-F01/F05：2026-10-30，Windows/Node24.12.0/Chromium148；Host22/22、原生IndexedDB20/20，扩大共享292项273通过/19平台跳过、失败0。真实MV3受控HTML14组含原核对只补事件、ACK保持unknown及原终态同事务结算；首轮第三轮unknown不稳定原因未查明并保留，单独重跑通过不作为完整压力准出。网页Stop/真实Provider未验。[完整原证据](../../iterations/I08/web-agent-development.md)。

T-M06-221 / M06-F01/F05：2026-10-30，Windows Node24.12.0/Chromium148；生产桌面/扩展配置到原认证通道、原MCP/Registry/机器/节点执行13组受控HTML通过，pageErrors0、上游转发0。Browser UI专项4/4；共享286项267通过/19平台跳过。生产optional-host权限探测仍等待Chrome确认，不能称授权成功/拒绝；真实站点/父模型/Kimi/EXE未验。[证据和限制](../../iterations/I08/web-agent-development.md)。

T-M06-220 / M06-F01/F05：2026-10-30，Windows Node24.12.0/Chromium148；共享260项241通过/19平台跳过、失败0。真实stdio原认证Broker及正常机器宿主持久通道到MV3受控HTML十组通过，三轮同Session/逐轮Partial→Final及worker重开不重发；Node端端口占用/损坏不替换身份，独立MCP重开不误作托管scope。线上ChatGPT、原生父模型、权限UX/Kimi/EXE未验，不与M02/M03/M07/M08相加。[完整证据](../../iterations/I08/web-agent-development.md)。

T-M06-219 / M06-F01/F05：2026-10-30，Windows/Node24.12.0/Chromium148；源码静态注册及机器/节点接线后，共享187/187、真实MV3受控HTML九组通过，pageErrors0。没有假executable、MCP调用方能力或Kimi注册；中央启动/UI、真实站点/父模型未验。不与M03/M07相加。[完整证据](../../iterations/I08/web-agent-development.md)。

T-M06-218 / M06-F01/F05：2026-10-30，Windows/真实Chromium148；真实MV3/Origin认证/IndexedDB/content/DOM受控HTML八组通过，含三轮Partial→最终正文、恰好三次click、worker target强停后unknown不重发、原页晚到核对和人工草稿拒绝第五次click；pageErrors0。测试副本预授予ChatGPT host，网络guard无上游转发；非真实Provider/权限UX/父模型/EXE。Node相关67/67。[失败、复现与原始报告](../../iterations/I08/web-agent-development.md)。

T-M06-217 / M06-F01/F05：2026-10-30，Windows/HeadlessChrome140；扩展持久日志/执行器以真实IndexedDB、Web Crypto与受控页面接口18/18，失败0、console错误0。Node相关共享65/65重跑保持。不是MV3回收、DOM、真实网页或模型验收；不相加。[代码、复现与原始报告](../../iterations/I08/web-agent-development.md)。

T-M06-216 / M06-F01/F05：2026-10-30，6e7ec6f工作树/Windows Node24.12.0；Browser Host/认证通道/注册/原对象路由与连接能力/持久化共享65/65，失败/跳过0；认证通道专项16项包含在内。新增CJS/ES模块语法检查通过；真实loopback WS、实际Web Crypto客户端和受控页面事件，无真实MV3/网页/模型/EXE。[命令与原始证据](../../iterations/I08/web-agent-development.md)。

T-M06-215 / M06-F01：2026-10-29，未发布Core兼容入口版本检查；Windows CJS/MJS原安装受控回归前0/2、后2/2。准确参数、无shell、原API及删除后不换安装保持，模型0；本轮Core定向32通过/7平台跳过，最终跨平台结果和首次失败统一见[专项](../../iterations/I08/core-windows-installation-checks.md)。不刷新真实原生或EXE准出。

T-M06-214 / M06-F02/F05：2026-10-29，10fdbb3派生未发布源码，Windows Node24.12.0。十种MCP布局添加/移除的并发修改与原子替换失败40项，修复前0/40、修复后40/40；补充原生目录切换与清理拒绝后专项44/44，相关集合118项117通过/1个原Linux平台跳过。Electron44.7.0/Node24.21.0旧实现同40项通过，修复版44/44，因此不推定公开EXE复现同缺陷。均为隔离配置/受控文件系统失败，模型0；Linux与最终工程结果见[专项记录](../../iterations/I08/mcp-config-temporary-cleanup.md)，不与上轮全量相加。

T-M06-212 / M06-F01/F02：2026-10-29，master10fdbb3及未发布工作树，Windows Node24.12.0。受控脚本/原生列表/MCP集成38/38；中间35/38的EFTYPE/EINVAL保留。验证三个经典入口原参数/环境、无shell回退、启动失败不保留旧加载/连接证明、工具与授权独立。最终Windows完整976通过/失败0/41平台跳过，WSL隔离151/151且逐项覆盖新增40个平台跳过，Electron新组件7/7；共享子集不相加，模型0、非真实已安装Agent/EXE验收。[完整证据](../../iterations/I08/windows-regression-and-native-probes.md)。

T-M06-211 / M06-F01/F04：2026-10-29，master10fdbb3及未发布工作树、Windows Node24.12.0。Pi/宿主/原核对/Hermes分离60/60；Pi1.4.0未修改原包SessionManager四组通过，实际header别名与受控终态分开标明。Claude入口/完整三条普通委派5/5，失败反例及中间WindowsEFTYPE保留，模型0。不是新EXE、真实模型、Linux或独立SSH验收；历史全量与完整矩阵不变。[源码、日志与完整边界](../../iterations/I08/pi-workspace-events-and-windows-validation.md)。


2026-10-28 / c40f45e派生未发布源码 / Windows Node24.12.0：最新启动边界/宿主/核对/分离共享集64/64；启动专项8项含三个入口真实OS spawn错误、同步启动器拒绝、原收据nativeExited=false、原ID重开及启动后丢结果/历史unknown保持，模型0。[原失败、工程与完整证据](../../iterations/I08/native-start-boundary.md)。Pi原包SessionManager三组与Hermes原生组件/独立发现MCP60项保留原验证范围，见[Pi](../../iterations/I08/pi-session-workspace.md)、[Hermes](../../iterations/I08/hermes-detached-input.md)，不跨集合相加或宣称完整Windows/真实模型生命周期通过。

2026-10-27 / alpha.67公开：Windows受控22/22、独立Ubuntu适配109/109/Core71/71及正式Hermes0.22.5原生MCP五组通过。Windows→WSL Node24.13.0→Hermes两轮、原ID去重、通道重开/同Session续聊与配置字节保持通过；两原传输退出0。原生持久会话只读核对两用户/两助手消息、API2/工具0；临时网络通道已停止，WSL直连未修复。实际EXE七组模型0、212输入/58后台/84Core/1723Linux及载荷一致。首轮Core70/71、旧就绪失败及临时验收目录后续缺失如实保留，完整矩阵未准出。[全部分层证据与边界](../../iterations/I08/alpha67-hermes-linux-live.md)。

2026-10-27 / alpha.66公开：Windows Node24.12.0受控定向39/39；独立Ubuntu Node24.12.0适配100/100、Core71/71；本机Ubuntu22.04/WSL使用包内Node22.23.1及冻结后台，对正式Hermes0.22.5完成发现和原生MCP五组/十工具，独立Ubuntu原生组件亦通过。普通EXE七组通过，均模型0。WSL直连TLS仍有问题，临时安装通道已停止；普通doctor90秒未完成，pm doctor退出0且所有已安装运行组件通过。真实Linux模型、SSH、冷启动与完整矩阵未准出。[本轮环境、原始失败与证据](../../iterations/I08/alpha66-hermes-linux.md)。

2026-10-27 / alpha.65 / Windows Node24.12.0：共享Hermes定向31/31，扩展73项72通过/1个Pi原基线失败，不能跨模块相加。已安装Hermes0.22.5、冻结Windows后台原生MCP五组通过（模型0）；真实执行/续聊两轮通过，但首轮参数拒绝、早期心跳EPERM及验收器原生配置字节比较失败均保留。普通EXE/发布状态按[专项](../../iterations/I08/alpha65-hermes-windows.md)逐项登记，不把源码结果当作EXE/父模型准出。

## alpha.64发布复验（2026-10-27）

本轮沿用已合并#25产品代码，版本/原daemon兼容pin与验收器另冻结；源码定向155/155、包内撤权14/14、关系37/37、传递14/14、收据4/4与兼容29/29，实际ASAR图12组/控制台6组通过。普通EXE前五组及同一原profile重启/退出补验两组通过，模型0；首次120秒未就绪、第三轮验收器先于后台就绪的ENOENT及同profile接续证据分别保留。EXE/附件与匿名完整下载匹配，未签名/未切换日常后台/部署SSH；本轮未测原生模型与WSL，未改写旧全量准出。[完整发布、原始证据与限制](../../iterations/I08/alpha64-release.md)。

## issue #25 关系撤权与目标作用域（2026-10-27）

M06-F02/F05；基于公开alpha.63/8833d01的未发布源码，Windows Node24.12.0、Edge157.0.4341.16。新增成员需execution/delegation，新主需execution/MCP调用；撤权不重检旧角色。保留失效成员时新增或换主不反向阻断，新增目标失效仍拒绝。没有真实原生配置、模型或适配器执行变更。

共享定向 **155/155**、生产前端与生产Coordinator受控 **12组通过**（pageErrors=0，模型0），不跨模块相加。原基线同一新增回归出现撤权失败。桌面构建、根构建/类型/lint通过；Windows全量959项872通过/86失败/1跳过，未修复基线也存在同型失败；根全量71项53通过/18失败。WSL启动因HCS服务不可用未执行，不能复用历史全量通过数。

证据、全部失败/基线、复现命令与源码见[专项记录](../../iterations/I08/relation-revocation-scope.md)，[定向原始日志](../../../artifacts/issue25/2026-10-27/targeted-delivery.tap)、[Windows页面报告](../../../artifacts/issue25/2026-10-27/ui-delivery/report.json)。未构建新EXE、未接真实原生Agent/模型/独立SSH、未改真实用户profile或日常未知；完整图/WSL/父模型与I06C/I07C/MCP02准出保持。

## alpha.63实际WSL持续连接（2026-10-25）

原生产Windows→WSL HostConnection、实际Ubuntu/原生Codex0.162.1列表与Linux通用stdio客户端：15分钟180/180原宿主/驱动/connectionId保持，原生配置摘要不变，任务/委派/模型0；删除/宿主重开不补装、撤权、轮换、移除共六组通过。原Windows启动进程退出、两客户端停止和Linux残留0已确认；这是MCP组件，不是原生父模型，未停止/冷启动发行版或部署SSH。历史入口前失败和完整稳定性仍未准出，原有全量不相加。[实际样本、首次测试路径失败、清理及边界](../../iterations/I08/native-mcp-lifecycle.md)。

## alpha.63普通窗口关闭后的原生MCP（2026-10-25）

普通无调试EXE + 系统Node24.18.0 + 原版Pi1.4.0 MCP组件七组通过；三次原窗/包装进程均退出0且解包文件删除，原生客户端仍可读取原工作/原包/完整接收收据。原生重开、三个不同解包路径和完整Coordinator重启后原端点身份/配置字节不变；最终所有原进程确认退出，模型0。仅原工作MCP22工具组件，非经典独立连接/托管任务/真实父模型，其他入口/SSH/跨版本仍待；共享组不相加。[最终证据与验收器收尾修复](../../iterations/I08/native-mcp-lifecycle.md)。

## CT-05原包传递与接收声明（2026-10-25）

WSL Node22.23.1隔离受控后端13项、生产Coordinator→真实stdio双客户端1项、审计校验/React渲染2项定向通过，模型0；原ID重启去重、准确旧版、撤权/终态、容量/磁盘回滚、无调度和损坏拒绝已覆盖。后续冻结alpha.63 Windows传递14/14、原收据4/4、关系37/37、兼容26/26、新审计页面5组/控制台6组和普通EXE6组通过；原生Pi→固定源码Hermes客户端7组通过，模型0。源码全量944/944、Core71/71；各模块共享结果不相加，真实父模型/独立SSH未验。[契约、原始证据与未测项](../../iterations/I07/context-delivery.md)。

2026-10-25后续：alpha.62普通EXE五组与真实驱动码0已通过，原主窗口三次正常关闭、重开和完整后台重启均保持原SQLite/收据。旧失败来自脚本重新枚举到无标题辅助窗，原报告保留；产品未改，模型0。[原窗口绑定、负向保护及分层证据](../../iterations/I08/window-lifecycle-verifier.md)。

2026-10-25本地alpha.62：Core71/71及桌面928/928受控回归通过，生产页面6组仅验证配置/审计与原执行恢复，不构成真实原生模型验收；适配器实现未改，模型0。[本片证据与交付](../../iterations/I07/configuration-console.md)。

## WSL当前启动与入口定位

2026-10-25，公开alpha.60冻结资源真实Windows→WSL独立启动20/20；60条environment/snapshot均在原握手后发送，无重放，20个Windows启动进程退出0，事后Linux匹配宿主残留0，模型0。原8项就绪/关闭代次边界8/8；原始WSL四条件80条中1条在首写入口标记前失败，Windows/Linux直接观察80/80一致，未把该失败或历史9/20改成通过。未测试冷启动、持续原生连接、独立SSH或普通窗口图反馈；computer-use初始化仍被WSL路径元数据拒绝，窗口输入0。产品/包无改动，[全部证据、驱动首次失败与未准出](../../iterations/I08/wsl-launch-origin.md)。共享计数不累加。

## alpha.60原生客户端连接策略复验

2026-10-25，公开alpha.60冻结后台56份原摘要逐项一致：真实原生Pi1.4.0在Linux/Windows、固定源码Hermes在Linux各7组通过，含十工具schema、连接/断开、范围外明确允许/拒绝、原ID/历史确认与缓存撤权；临时Home与受控发现/宿主/用户RPC，模型/原生任务/委派0。原Task/Session生命周期、真实父模型和独立SSH未补验；Hermes不是正式安装版/Windows原生。本轮仅验收/夹具和文档，无产品或新包，37/37是共享夹具相关回归，不覆盖当前alpha.61全量。[完整证据、失败与边界](../../iterations/I08/native-policy-components.md)。

## 失败操作清理

T-M06-CLEANUP / M06-F01：2026-10-24 / alpha.61本地候选，WSL Node22.23.1。最终桌面921/921、核心71/71通过；清理新专项19项及生产中央专项为共享子集。Windows Node24.18.0 / Edge155.0.4283.62生产页面加实际GraphOperationJournal、隔离profile4组通过，pageErrors=0，模型0。覆盖原启动拒绝恢复/再次显式接入、普通丢回应和错来源/指纹仍unknown、真实收据优先、失败历史与原Task/Session保持、清理统计与重开。用户真实profile/WindowsApps1.2.22/真实模型/独立SSH未测；普通EXE及包证据见[当次完整记录](../../iterations/I08/failed-operation-cleanup.md)，不跨模块累加。

2026-10-24，CT-08-A3/alpha.60：Agent连接3工具、v3预授权/用户明确确认及策略审计/原意图恢复页面已实现。源码900/900，最终相关25/25；Windows冻结包37/37与实际中央管道/重启、兼容26/26、生产页面4组、普通EXE4组与Downloads SHA均通过，真实模型0。交付结果及原始失败见[完整分层记录](../../iterations/I07/connection-policy.md)。真实原生消费/日常多主、图100ms/WSL及完整SSH仍未准出，原任务/unknown不重建。共享计数不累加。

## issue #21 有界协议协商验证

2026-10-23，alpha.53 已公开；M06-F01。共享桌面844/844、核心71/71通过；最终启动专项9/9、Windows生产前端2组与普通无调试EXE6组通过；包54后台/84Core/1702Linux及各类源码一致性通过，模型0。修复前挂起/启动失败对照、最终启动专项、包与普通EXE结果分层登记，不以合成1.2.22替代现场原生。[完整证据、命令、首次失败与未测边界](../../iterations/I08/opencode-bounded-probe.md)。 已公开EXE与SHA256SUMS，全部字节匿名下载核验一致；[发布证据](../../iterations/I08/alpha53-release.md)。

## #19/#20 修复验证

EXE与校验文件已公开，匿名完整下载HTTP200、130190265字节及SHA-256一致；[发布核验](../../iterations/I08/alpha52-release.md)。

2026-10-23，alpha.52公开版；M06-F05。定向生命周期、中央资源与原请求回归131/131，远端/断开身份契约9/9，Windows生产前端12组通过、pageErrors=0；实际Windows进程检测识别日常OpenDesk运行并在隔离文件拒写，模型0。共享计数不跨模块累加；桌面共享全量841/841、核心68/68，类型/lint通过；普通无调试Windows EXE8组通过；包54后台/84Core/1702Linux与冻结源码一致，模型0。原失败、命令、原始证据及未测项见[本轮记录](../../iterations/I08/opendesk-lifecycle-relation-scope.md)。

## 连接身份与节点管理验证

| 场景 ID | 场景与实际结果 |
| --- | --- |
| T-M06-200 | DSH真实文件模块与生产中央在隔离临时HOME下验证稳定连接ID和旧文件保留；无真实DSH认证、OpenDesk网关、模型或用户profile写入。 通过；2026-10-23，WSL Node22.23.1/Windows Node+Edge，模型0。 |

隔离修复基线桌面777/777，Windows生产前端受控10组通过；当前集成及普通EXE已随0.6.0-alpha.51.recovery.2公开，分层证据见发布记录。[原始证据、环境与未测项](../../iterations/I08/connection-identity-node-scope.md)。

2026-10-23 / alpha.50本地候选：共享桌面794/794、核心68/68，工程与最终包核验通过；Pi原生Linux/Windows各5组、Hermes固定官方源码原生组件5组、Windows生产前端5组/普通EXE4组通过，模型0。原生阶段/受控发现、首次YAML与验收脚本/受限socket失败分别保留；真实自主父模型、Hermes正式安装版/Windows原生、独立SSH及完整矩阵未准出。共享计数不相加。 [最终实现、原始证据与范围](../../iterations/I08/hermes-mcp-config.md)。

2026-10-23 / alpha.49，WSL Node22.23.1：共享桌面770/770、核心68/68、类型/lint/生产构建和最终包/bootstrap一致性通过；普通Windows EXE4组通过，模型0。新启动受控契约4项在全量内，真实生产WSL只读三次中2次通过/1次就绪前退出；最终包真实Windows→WSL MCP组件5组通过，包含原生Codex0.162.1及Linux stdio调用/重开/撤权/轮换/清理；稳定性、原生父模型与独立SSH尚未准出，失败不抹除。共享计数不跨模块累加。 [完整需求、实现、原始证据与限制](../../iterations/I08/wsl-host-readiness.md)。

## DSH Desktop原生MCP（2026-10-22）

T-M06-MCP02DSH / M06-F02；2026-10-22，alpha.48候选。已安装未修改Desktop2.0.18的prepareDesktopProfile/composeEntries实际读取Bridge条目，原生MCP客户端发现7工具、正式授权只读调用、伪造参数拒绝、外部删除/重启不补装、撤权/身份轮换/原生组合移除，共5组通过，模型0。受控父进程，不是日常UI或原生父模型。桌面766/766、核心68/68；最终目标/链接保护及界面已覆盖。 [开发、原始失败与分层验收](../../iterations/I08/dsh-desktop-mcp.md)。

## OpenDesk MCP 默认字段兼容（2026-10-22，alpha.47本地候选）

T-M06-MCP02DEFAULT / M06-F02：WSL Node22.23.1，MCP定向44/44、桌面全量760/760、核心68/68、类型/lint/构建通过。空 `headers` 与缺省双向兼容、后台重启/同身份重复添加/撤权清理、12类外部修改保留及探测失效均覆盖；其他适配器保持严格比较。Windows已安装未修改OpenDesk0.3.9 schema/worker组件7组通过，模型0：原生补默认值后归属正确、7工具及正式只读调用、恢复不补装、撤权和清理。组件由受控父进程加载，不代表原生UI或父模型自主委派。[反例、脚本、最终包与证据](../../iterations/I08/opendesk-mcp-defaults.md)。

2026-10-22 日常 OpenDesk 原生父模型只读发现已补验：离线修复诊断条目后，真实父模型调用 list_agents 1 次成功，返回 7 个获准节点；Prompt 1、子任务 0。自主委派与日常原生页面仍未验，不并入历史回归计数。[现场证据](../../iterations/I08/opendesk-mcp-diagnostic-repair.md)。

## 后续原生组件验收（2026-10-22，alpha.46）

已安装OpenDesk/DSH原生MCP组件协议分别5组/6组通过；两条生产协作链各完成1个真实Claude子任务，并分别只读重开原任务/Session/结果，无重放。原生父模型自主决策与日常原生页面未验；产品运行代码与EXE未变，不把新增验收与原全量计数叠加。[脚本、初次失败、准确层级和未测项](../../iterations/I08/mcp-native-acceptance.md)。

## MCP02恢复与观测（2026-10-22）

OpenDesk选择Node后再渲染所有导出格式，恢复保存的launcherPath；OpenCode数组command正确拆成程序/参数。配置绑定和60秒有效期限制观测复用。 WSL Node22.23.1共享桌面758/758、根68/68通过，最终JSON修复后CLI11/11及类型/lint/核心构建通过；模型0，真实原生模型委派未测，Windows结果按专项登记。 [实现、原始证据与未测项](../../iterations/I08/mcp-open-recovery.md)。

2026-10-22 / OpenDesk Desktop 0.3.9：已安装原网关的真实执行、续聊与普通EXE窗口重开通过；无运行代码变更，不将历史自动测试计为今日重跑。分层计数与未测项见[现场专项](../../iterations/I08/opendesk-desktop-live.md)。
OpenDesk相关验证统一见[专项报告](../../iterations/I08/opendesk-existing-interfaces.md)，明确受控协议、真实原生启动、模型和Windows包的独立范围；共享计数不跨模块累加，未执行项保持未测。

## OpenDesk 原生可见性修复（2026-10-22，alpha.45）

T-M06-MCP02OD / M06-F02：在**用户真实 OpenDesk Desktop 0.3.9** 上定位并修复“原生 MCP 列表看不到 AgentBridge”。两个根因：

1. **stdio 服务未响应 `server/discover`**（Bridge 侧真 bug）：OpenDesk 使用 2026-07-28 协议修订，会在 `initialize` 前探测 `server/discover`；Bridge 原先返回 JSON-RPC 错误，严格客户端因此判定连接失败。修复为返回 `supportedVersions`+`capabilities:{tools:{}}`（[mcp-client.cjs](../../../desktop/electron/mcp-client.cjs#L11)）；受控 `desktop/tests/mcp-client-protocol.test.cjs` **2 例**（discover 不回错误并声明版本、discover 之后 `initialize`/`tools/list` 仍可用）。
2. **OpenDesk 无法启动 Bridge 的 Electron 运行时**：`%APPDATA%\agentbridge-desktop\windows\runtime\electron-44.7.0-x64\AgentBridge.exe` → `命令未找到`；整目录复制到 D 盘 → `MCP error -32000: Connection closed`；系统 `node.exe` 启动同一 `mcp-client.cjs` → 正常。修复为 OpenDesk 两个入口**优先使用 PATH 中真实 Node 启动器**（`nodeLauncher()`），状态新增 `launcher:'node'|'electron'`，Electron 回退时界面提示先安装 Node；受控 `mcp-integration.test.cjs` 新增“OpenDesk native entries prefer a real Node launcher over the Electron runtime”。

真实原生结果（模型0，用户真实配置）：写入稳定条目并**完全重启 OpenDesk** 后，原生日志 `[mcpmgr] Initialized with 1 server configs` → `Connecting to "AgentBridge" (stdio)...` → `Connected to "AgentBridge", discovered 7 tools`；用户可在 OpenDesk “MCP 管理 → 已安装 MCP”看到 AgentBridge/STDIO/已连接/7 工具。对照实验（最小自写 MCP 服务）可连接并 `discovered 1 tools`，证明配置位置与格式正确。证据：`artifacts/mcp-open-integration/evidence/opendesk-native-mcp-verified.txt`（含失败与成功两阶段原始日志）。

**边界（不得写成调用已通过）**：该条目是用于原生可见性验证的**诊断条目**，descriptor token 不是真实授权，因此不能据此声称工具调用通过；真实授权需用 alpha.45 在 Bridge 对 OpenDesk Desktop 点“添加 Bridge MCP”（覆盖同一 `id=agentbridge`）后再重启验证调用；工具实际调用、授权与结果归属未验。回归：桌面 **753/753**（新增 3 例含本项 launcher 与 protocol 用例）；根测试直接运行 **66/66**（`npm test` 外壳曾超时，改直接运行并按此记录）；根 typecheck/eslint src/build 与桌面 tsc 通过。alpha.45 候选 EXE 130177443 字节、SHA-256 `35674f6c…`、`verify-package --portable` passed（digest `195081305a…`），未签名、未公开、未在真实 Windows 启动（T16 待执行）。[§14](../../iterations/I08/mcp-open-integration.md#14-opendesk-原生-mcp-可见性修复2026-10-22alpha45)

## DSH CLI 显式 profile 适配（2026-10-22 晚补）

同日补齐 DSH CLI 的原生配置管理：`mcp.status|export|install|remove|revoke|probe` 接受可选 `profile`（仅 `dsh`；DSH Web 固定 `web` 且不暴露该参数），原生目标为 `$DSH_HOME/profiles/<profile>/cordis.patch.yml`，写入仍是单一 `insert:` 行 + `@deepseek-ai/dsh-mcp-client`。名称按单段目录校验 `^[a-z0-9][a-z0-9-]{0,63}$`，`../escape`/`a/b`/空串/大写/前导 `-` 拒绝且不产生逃逸文件；未指定时 `mcp.status` 返回 `nativeSupport:false`+`MCP_DSH_PROFILE_REQUIRED`+`profile:null`，`mcp.install`/`mcp.remove` 同码拒绝，`mcp.export` 仍出片段；连接行落 `profile`，`status` 回显、省略参数用登记值，`mcp.remove` 只清理登记的那个 profile（其他 profile 逐字节不变）；安装后 `facts.nativeLoad:'reload_required'`，不宣布已连接。`dsh` 的 `nativeMcpConfig` 由 false 改为 **true**（产品级适配存在但需显式 profile），`dsh-desktop` 仍 false；桌面 `dsh` 行新增 profile 输入框，CLI 新增 `--profile NAME`（`MCP_DSH_PROFILE_REQUIRED` → 退出码2）。

测试（Lead 实跑，定稿全量基线）：桌面全量 **tests 750 / pass 750 / fail 0**；根 `npm test` **66/66**；`mcp-integration.test.cjs` **22/22**（新增五项 DSH profile 用例：无 profile 拒绝、写入仅落在指定 profile、`status` 回显登记 profile、`remove` 只清理该 profile、非法 profile 拒绝且不产生逃逸文件）；`connection-capabilities` 11/11、`mcp-local-machine` 2/2、界面组（connection-ui + mcp-status-facts-ui + agent-configuration-ui）**24/24**、`tests/mcp-cli.test.ts` 9/9；根 `typecheck`/`eslint`/`build` 与桌面 `tsc --noEmit` 通过。计数为全工程共享，不跨模块相加。

真实原生（模型0，受控 scratch `DSH_HOME`）：用产品代码 `localMcpHost().call('mcp.install',{adapter:'dsh',profile:'acp'})` 写入 `$DSH_HOME/profiles/acp/cordis.patch.yml` 后，真实 `dsh --profile acp` 启动中捕获到 `server/discover`→`-32603` 回退→`initialize`→`notifications/initialized`→`tools/list`→**7 个工具**，即显式 profile 下 CLI 家族确实加载该条目并完成握手（`dsh-acp-handshake.txt`；`dsh-acp-boot.txt` 为空输出）。限制：未观测 TUI 启动、用户自建 profile 与真实用户 profile；名称合法但写错 profile 仍会静默写入不被加载的目录；原生 UI 人工可见/删除/禁用/编辑待执行；无真实 ACP 客户端会话，只验证到协议握手与工具目录，不含模型委派；采集用的透传 wrapper 不是产品路径；安装后 Bridge 仍只报 `nativeLoad:'reload_required'`（不代用户宣称已连接）；原生 UI 人工可见/删除/禁用/编辑与真实用户 profile 未验；profile 名称由用户提供，Bridge 只能校验其为安全单段目录名，不能证明它就是当前启动所用的 profile（写错不会报错，只会写到不被加载的目录）。契约见[本轮§12.5](../../iterations/I08/mcp-open-integration.md#125-dsh-cli-显式-profile-原生配置2026-10-22-晚补)。

## 真实原生探测补充（2026-10-22 晚）

同日补充两组真实原生探测，模型0、隔离 profile、不改用户真实配置、输出脱敏；不改动上一节的计数。

- **DSH Web 真实握手通过（受控 profile）**：在 scratch `DSH_HOME`（`profiles/web` 复制自真实 profile，`node_modules` 软链真实 `~/.dsh/profiles/node_modules`）用产品代码 `localMcpHost().call('mcp.install')` 写入真实 `cordis.patch.yml`，再启动真实 `dsh --profile web --host 127.0.0.1 --port 0 --no-open`。记录的 JSON-RPC：原生先探 `server/discover`（服务返回`-32603`未知方法后回退）→ `initialize` → `notifications/initialized` → `tools/list`，Bridge 返回 **7 个工具**。由此 DSH Web 四项真实原生事实成立：配置存在、原生已加载、连接握手、工具目录可用（`ownership:bridge`、`authorization:valid` 由登记决定）。证据：`artifacts/mcp-open-integration/evidence/dsh-live-mcp-handshake.txt`、`dsh-live-boot.txt`。**未验证**：把 `command` 改成 `/nonexistent` 的对照在 launcher 输出里看不到错误（DSH 插件日志不进 stdout），所以“失败会显式暴露”不得写成已验证；原生 UI 人工可见/删除/禁用/编辑与真实用户 profile 未验。
- **OpenDesk CLI 0.3.8 负面证据（第一优先级缺口，结论已升级为“无 MCP 管理面”）**：`opendesk plugins list` 的 11 个 builtin 插件无 MCP 管理插件、`opendesk plugins tools` 无插件工具；`OPENDESK_CONFIG_DIRECTORY=<临时目录> opendesk tools list` 只有 `filemgr`/`search`/`terminal`/`todomgr`/`devicemgr`/`memory`/`planning`，**没有** `mcpmgr`/MCP 分区，也没有原生 MCP 列表命令；按 Bridge 当前写法写入 `applications.mcpmgr.servers` 后启动 OpenDesk，启动完成时 `applications` 被重写为 `{}`，连 `applications.devicemgr` 与未知 app 段一并丢弃；真实 `~/.opendesk` 没有 `setting.json`，只有 `~/.opendesk/apps/<app>/...`。结论：**OpenDesk CLI 0.3.8 不存在可供 Bridge 写入并被原生读取的 MCP 管理面**。代码已收敛：CLI `nativeMcpConfig=false`，`mcp.install` 以 `MCP_NATIVE_CONFIG_UNSUPPORTED` 拒绝、`mcp.export` 仍出片段；Desktop 的原生读取随后在 alpha.45 修复并验证（见上节）。受控 `mcp-integration` 现为 **22/22**（新增 CLI 不支持/导出可用与 Desktop 写入候选条目）；定稿全量桌面 **750/750**、根 `npm test` **66/66**，根 typecheck/eslint/build 与桌面 tsc 通过。本模块`T-M06-OD-03` 的 MCP 数组保留/冲突受控结论仅说明“Bridge 侧写入行为”，不代表原生读取。证据：`artifacts/mcp-open-integration/evidence/opendesk-tools-list.txt`。仍需在**安装 `mcpmgr` 的真实 profile**上复核；本轮未改代码，[静态注册表](../../../desktop/electron/builtin-adapters.cjs#L19) 仍声明 OpenDesk `mcpClient:true`，与上述未知状态的差异已登记在[本轮§12](../../iterations/I08/mcp-open-integration.md#12-真实原生探测补充2026-10-22-晚)。

## 开放MCP接入第一片（M06-F02/F04）

2026-10-22 / alpha.43派生工作源码 / WSL Node22.23.1：本轮同机定稿全量 `cd desktop && node --test tests/*.test.cjs` 为 tests **750** / pass **750** / fail 0（当日首轮 747/747（58.4s），加入 DSH profile 与 OpenDesk 用例后定稿 750/750，见下两节），根 `npm test` 66/66，根 `typecheck`/`lint`/`build` 与桌面 `tsc --noEmit` 通过；这些是全工程共享计数，不跨模块相加。MCP专项受控结果：`mcp-integration.test.cjs` 19/19（新增“宿主不传调用方候选时经发现/PATH解析原生可执行文件”的生产形状用例；含DSH Web单`insert:`行与注释保留、原生列表与Bridge stdio工具目录分列、撤权保留条目、外部删除后重启不补回、重装轮换身份）、`connection-capabilities.test.cjs` 11/11（十入口能力三维、独立调用方准入、托管scope单独拒绝）、`mcp-local-machine.test.cjs` 2/2（Linux本机仅路由`mcp.*`、重启不重写用户删除的条目）。

真实原生但受控profile、模型0：Claude `mcp.install`后`mcp.probe`六项事实全部已知，`claude mcp list` 报 `✔ Connected`，Bridge工具目录7项；Codex `codex mcp list` 列出 agentbridge（`Status enabled`），`connection`保持“未知”（codex list 不做健康检查）；DSH Web 写入后 `--profile web --dump-config` 组合输出含该行。原始文件见[本轮证据](../../iterations/I08/mcp-open-integration.md#115-证据位置)；这些是“写入→原生列表→工具目录”的证据，**不是**真实删除、真实禁用/编辑、获准只读调用或真实主调用链验收。

限制：未运行模型、未写用户真实原生配置；同日稍后已构建并核验本地候选 alpha.44（包一致性 passed），但**未在真实 Windows 启动该 EXE**；OpenDesk两个入口的原生MCP列表仍未核对到；Hermes/Pi的MCP客户端能力保持未确认；DSH Desktop无Bridge可管理的原生配置路径（DSH CLI 已补显式 profile，见下节）；WSL本机机器的`mcp.*`路由仍为缺口（Linux本机与Windows本机已实现）。逐入口完成度与MCP02-T01..T18状态见[本轮记录](../../iterations/I08/mcp-open-integration.md#114-逐入口完成度)。

2026-10-21 / M06-F01 / alpha.40 源码：WSL Node22.23.1 定向97/97、全桌面705/705，计数共享不相加。真实阿里云 alpha.37/OpenCode2.0.26 只读确认原进程 OOM；用户批准临时Swap后原服务健康、原Task/Conversation各1→1、设置与Agent归属保留，原接入拒绝收敛，随后一次管理核验confirmed，Prompt新增0。此次为带外恢复，非新EXE/GUI/模型推理验收。[原始证据、失败与限制](../../iterations/I08/opencode-oom-recovery.md)。

## alpha.36整合边界

2026-10-21 / WSL Node22.23.1：本轮全量核心57/57、桌面676/676，类型/lint/前端构建通过。各模块共享计数不相加；包核验、Windows契约144/144、界面26组与普通EXE7组通过，具体以专项为准，真实模型/用户profile/独立SSH未验。[完整交付](../../iterations/I07/alpha36-delivery.md)。

## 普通子任务最小上下文

T-M06-155 / M06-F01/F02：2026-10-21，alpha.34派生未发布源码。WSL Node22.23.1冻结桌面667/667零跳过/退出0，定向121/121含新18项为全量子集；Windows Node24.19.0同新上下文/原连接列表36/36，Core构建通过。八入口统一宿主受控验证；Hermes/Pi/DSH生产链与受控CLI子进程收到说明+原需求，原设置、去重/重开/取消保持；独立MCP真实stdio及撤权通过。旧委派原文、unknown原ID、v1摘要、超限/未知版本及严格原准备拒绝证明均覆盖。首次118/120因渲染输入指纹未同步的两项真实回归已修复，不放宽结算。共用计数不相加，模型0；不是上游原生产品/模型、新EXE或独立SSH验收。[契约、原始日志与限制](../../iterations/I07/delegation-context.md)。

## OpenCode 包内宿主复核

2026-10-21 / WSL Node22.23.1：现有本地alpha.35.config.2冻结包生产stdio/daemon入口2/2通过，完整EXE摘要及包一致性重核通过。公开alpha.35冻结b5de577仍为缺close旧工厂；本轮未重下公开EXE、重跑普通Windows EXE或验证用户profile/真实模型。[本轮证据与切换步骤](../../iterations/I07/opencode-host-lifecycle.md)。

## Agent 行配置入口验证

M06-F01/F02；2026-10-21，alpha.34派生工作源码。生产SSR82/82（含新增6项）及Windows Edge生产界面受控IPC8组通过；覆盖目标固定、迟到响应隔离、DSH精确安装/入口、secret清空、写入在途/离线限制和窄窗口。完整桌面649/649、核心57/57通过，生产MCP临时文件4组、既有DSH前端3组保持；普通EXE与候选证据统一见[专项](../../iterations/I07/agent-row-configuration.md)，共享计数不跨模块相加。未在用户profile修改原生配置、未调用真实模型或升级独立SSH。

## CT-07当前调用方连接视图

T-M06-154 / M06-F02：2026-10-21，alpha.34派生未发布源码；WSL Node22.23.1冻结桌面643/643零跳过/退出0，定向103/103为其子集，新增11项含原父查询/快照等待期间4个并发子场景；Windows Node24.19.0同视图与原列表18/18。覆盖角色/授权原因、空参数、来源机器/父终态/unknown、独立MCP身份/立即撤权、原请求身份与执行次数保留；Core构建通过。共用计数不相加，模型0；原生模型/新EXE/独立SSH未验，首次错误断言与真实snapshot观察写回分开保留。[完整契约、日志与范围](../../iterations/I07/agent-connections.md)。

## 扫描与原管理操作恢复专项

M06-F01/F02；2026-10-20，alpha.34派生工作源码。Windows Edge生产前端受控IPC6组通过、页面错误0、模型0；覆盖扫描/查看可用、执行仍受锁、原管理来源/错误/ID可见、查询失败保留及匹配原收据后解除。当前全工程、普通EXE与包验证结果统一见[完整规则与分层验证](../../iterations/I07/agent-management-recovery.md)，计数共享不跨模块相加。当前用户profile只读诊断不是升级实测；真实模型、原profile切换与独立SSH未验。

## CT-07只读委派列表（2026-10-20）

T-M06-153 / M06-F02：WSL Node22.23.1定向110/110（含新7项列表+1项Claude允许项）与最终冻结桌面615/615零跳过/退出0；Windows Node24.19.0列表/真实stdio及独立MCP8/8。覆盖父/连接隔离、空身份/游标、unknown/非实时、撤销关系保留原读、父终态/连接撤权拒绝、观察器重开不重派，Claude/Codex允许只读项但reply_task仍需原审批。共用计数不相加，模型0；Windows原生CLI/真实模型/新EXE/独立SSH未验，首次冻结缺C资源及初次TAP覆盖如实记录。[日志、脚本、版本与范围](../../iterations/I07/delegation-list.md)。

## OpenCode 宿主生命周期回归

M06-F01：2026-10-20 / alpha.34 后工作源码 / WSL Node22.23.1。两条生产入口旧工厂回放均失败，修复后桌面相关 28/28、核心会话 2/2 通过，含等待任务关闭门面后原 Task/Session 和 Prompt 计数保持。均为受控测试，共享计数不跨模块累加；未验证用户 profile、真实模型、Windows EXE 或独立 SSH。[原始日志、命令与限制](../../iterations/I07/opencode-host-lifecycle.md)。

## Agent 侧自主操作规划核对

M06-F01/F05：按用户目标规划CT-06通用MCP调用方、CT-07 Agent侧连接操作面与CT-08多主关系连接管理；MCP优先，插件仅作无原生MCP客户端时的薄传输缺口填补。本轮仅规划文档、文档检查与站点构建，没有运行模型、安装包装器或修改运行功能；命令和结果见[本轮记录](../../iterations/I07/agent-centric-operations.md)。

## 接入选型与快速指南核对

M06-F01/F05：对照静态注册表、Host/发现/协议实现、开发骨架及实际工程脚本完善[方式比较与推荐](../../agent-integration-guide.md)和[快速开发路径](../../custom-agent-development.md)。MCP/ACP协议事实只读核对官方固定版本/明确v1资料；没有运行模型、安装包装器或修改运行功能。本轮仅执行文档与diff检查，不将既有测试计数当作今天的新模型/EXE证据，具体命令和结果见[本轮记录](../../iterations/I07/agent-integration-guidance.md)。

## DSH Desktop / Web 专项

当前本地.dsh.3候选：核心56/56、完整桌面607/607、Windows DSH11/11、生产前端3组及普通EXE6组通过；真实Windows/WSL认证与接口通过，Desktop同Session两轮及去重已观察，但模型均RATE_LIMIT，WSL模型/独立SSH未测。[当前源码、包与分层证据](../../iterations/I07/dsh-exe-delivery.md)。以下保留各先前冻结范围。

M06-F01/F05：本轮WSL Node22.23.1发现/服务/能力34/34、全桌面606/606零跳过；同名Distributed Shell不再计DSH，真正CLI失败保留PATH选择，Windows安装和Linux Web profile/停用提示回归通过。Windows新补验未取得有效输出，不计通过；无原实例认证/模型/新EXE/独立SSH。[日期、原始日志与限制](../../iterations/I07/dsh-desktop-web.md#同名程序与服务发现修复)，下段为前片共享证据。

M06-F01/F05：本次WSL受控HTTP/独立worker与方向能力、Windows Node契约、Edge生产前端及失败记录统一见[本轮完整契约与证据](../../iterations/I07/dsh-desktop-web.md)，工程总数不跨模块相加。Windows当前安装2.0.18/认证屏障和WSL Web profile是环境核对；未在原实例调用模型，不作为真实原生、发布包或独立SSH验收。

## OpenCode 1.x / 2.x 兼容修复

M06-F01/F02/F04：OpenCode 新增独立 V1 原生生命周期和 MCP 配置，保留 V2；CLI 版本可识别与实际契约有效分别检查。不改变其他 Agent 的账号/模型、原生 Session 或台账归属。 本次共用专项的全套日志，不跨模块累加；受控测试、官方 CLI 加受控传输与未测 Windows/SSH/真实模型分列。 [需求、实现、验证与未测边界](../../iterations/I07/opencode-v1-compatibility.md)。

## CT-05明确选材只读包

T-M06-151 / M06-F02：WSL Node22.23.1定向14/14（新6项）包含在全桌面576/576，Windows Node24.19.0同14项/真实命名管道与stdioMCP通过，零跳过、受控模型0。覆盖精确版本、旧消息/历史产物、任务过期/越权/撤权/终态scope、格式和UTF-8容量、完整state/receipt不变。真实Claude2.1.303一个成功Task、3次MCP读取及完整重开/重复观察仍1Task；各模块共享计数不相加。新EXE、其他工具实际消费/独立SSH及界面选材未验，源码晚于integrated.3冻结。[日志、脚本、环境首次失败与发布边界](../../iterations/I07/context-packet.md)。

## 整合源码与本地候选

T-M06-149 / M06-F01/F02：核心51/51、桌面570/570零跳过（定向85/85及兼容15/15是相关子集），根类型/lint/构建与桌面构建通过。Windows前端26组/模型0，按历史/门禁/管理/材料/MCP分别记录；最终integrated.3普通Windows EXE五组通过：原历史/文档/MCP导出、窗口/后台重开、持久资源和原unknown保留，原生请求0；这是隔离合成profile，不是真实Agent模型或用户现场。包42 CJS/78核心/1446 Linux条目匹配，未部署用户SSH或跑真实模型。各模块共用计数不相加；首次夹具/原型失败与原历史证据保留。[版本、源码、所有原始结果和限制](../../iterations/I07/integrated-source.md)。

## issues #8/#9受控验证

M06-F01：核心51/51、桌面543/543（含版本/管理/原路由回归）、最后定向7/7及工程检查通过；Windows95项原路由/9项管理CJS、前端专项4组/既有10组及普通EXE5组通过；分发另按专项逐项记录。无真实模型/用户profile/独立服务器升级，不跨模块累加共享计数。 [需求、实现、验证与边界](../../iterations/I07/version-management-recovery.md)。

## issue #7 协作兼容修复

M06-F01：本轮仅受控HTTP/CLI、生产后台无推理、TCP SSH及Windows交付验收；用户现场/独立SSH/真实模型未测。实际执行结果、首次失败与最终工程/包证据统一引用专项，共享计数不跨模块叠加。 [完整需求、验证与交付](../../iterations/I07/collaboration-compatibility.md)。

## 历史详情路由与局部错误

T-M06-150 / M06-F01/F02：alpha.30隔离修复；合成路由6项、受控TCP SSH1项、Windows纯CJS91/91、Linux SSR63/63，新生产前端7组和既有10组通过，模型0。最终桌面529/529、核心45/45、lint/类型/构建通过；38 CJS/78 core/1401 Linux资源匹配145个冻结源文件。普通Windows无调试EXE合成原两轮/Session只读与关闭重开/后台重启4组通过。分发实际结果及首次失败统一见[当次专项](../../iterations/I07/history-detail-recovery.md)；共享计数不跨模块叠加，用户故障profile/独立服务器未复测。

## 独立 MCP 文件与配置增删

M06-F01/F04；日期2026-10-19，alpha.29后未发布工作区。WSL Node22.23.1受控全桌面537/537、核心45/45；真实原生列表三工具增删通过，Claude/OpenCode连接、Codex仅列表；Windows Edge155生产界面4组通过但机器/原生执行受控。计数为共享结果不跨模块相加，模型调用0。新EXE、真实Windows原生Agent、独立SSH与独立接入真实模型委派未测。源码/命令、首次失败、原始日志和逐层边界见[专项验收](../../iterations/I07/mcp-installation.md)。

## CT-04公共材料首片

T-M06-147 / M06-F02：2026-10-19，alpha.29之后未发布源码，WSL Node22.23.1。定向27/27（含新8项）和最终桌面525/525通过，零跳过，无模型；覆盖只读/精确旧版/分页、跨工作/撤权/原生终态scope拒绝、状态/报告白名单、Markdown和生产Coordinator→stdioMCP→broker路由。定向是全量子集，各模块共用计数不相加。另有真实Claude2.1.303一个成功Task、两次MCP读取、三组限定检查；索引文档当前2版时准确取得第1版，完整重开仍一个原Task。本片没有新EXE/其他工具/独立SSH或桌面导出验收。[原始日志、版本、复现及限制](../../iterations/I07/public-materials.md)。

## CT-02真实MCP六方向

T-M06-146 / M06-F01：WSL Node22.23.1，真实Claude2.1.302/Codex0.163.0-alpha.10.2/OpenCode2.0.24轮流作主并各委派给另两种工具；生产Coordinator/AgentNetwork/MachineHost/stdioMCP/broker/原生CLI或HTTP，非假dispatcher。共9个成功原生Task、6个委派方向、16次实际MCP调用；原父/目标/机器/派生ID/消息与真实结果核对，重开每链Task3→3/委派2。保护7/7计入全桌面517/517（模型0），不与真实或跨模块计数叠加。生产行为无变更；新三工具、新EXE、独立SSH、权限/表单及执行中断点未测。[完整脚本、逐次报告与边界](../../iterations/I07/connection-delegation.md)。

## CT-02首批真实直接生命周期

T-M06-145 / M06-F01：WSL Node22.23.1，真实Claude2.1.302、OpenCode2.0.24、Codex0.163.0-alpha.10.2沿生产Coordinator/AgentNetwork/MachineHost分别通过直接回答、原Session续聊、原任务取消及完整观察重开。共9个原任务，6成功回答/3取消；每工具观察任务3→3，无新增执行。恢复保护7/7和桌面510/510为受控共享计数，不与真实任务或跨模块相加；根45/45保留CT-01日期。本模块产品行为无变更，新三工具/真实委派方向/新EXE/独立SSH未验。[脚本、逐次原始报告、首次失败与完整限制](../../iterations/I07/connection-native.md)。

## CT-01连接能力与原拒绝恢复

T-M06-144 / M06-F01/F05：alpha.28后未发布工作区，WSL Node22.23.1 / Windows Edge155。Hermes/Pi/DSH分别经完整生产Coordinator/MCP/broker/MachineHost/NativeCliHost链执行受控协议子进程，普通委派、取消竞争与原请求重开不重放通过；不是已安装真实工具/账号模型证据。共享定向32/32（全桌面503/503子集）、核心45/45及工程检查通过，无跳过；跨模块不相加。首次夹具失败及修正保留，真实新三工具/当前EXE/独立SSH未验。本轮模型0，先前真实Claude结果不计本轮。[脚本、命令、失败与最终原始证据](../../iterations/I07/connection-capabilities.md)。

2026-10-18本轮[接入矩阵](../../agent-integration-matrix.md)与[ACP/通信研究](../../iterations/I07/connectivity-research.md)仅核对源码、既有证据和外部一手资料，没有新增原生/工程用例或EXE。CLI/SDK/ACP与MCP方向分别记录；新三种“普通被调用路径存在”是静态结论，不能算真实委派通过。下列原计数/版本保持，不累加文档检查。

## 真实原生执行成员公共文档链

T-M06-143 / M06-F04：同WSL三个独立Bridge宿主、真实Claude2.1.302，五组限定检查通过、五次自动原生回合；开发/复核各一轮、主协调沿原会话三轮。原生终态后验收及恢复不重放通过，原生权限回复/非Bridge工具/模型覆盖0。机器路由受控，非独立SSH、真实WindowsEXE或代码编译返修；共享真实计数不跨模块叠加。[脚本、原始日志与准确边界](../../iterations/I07/native-members.md)。

## 原生接入准入与核对收据

T-M06-142 / M06-F05：Hermes/Pi/DSH直接会话与小队边界分开；Codex/新宿主核对收据持久、原ID/类型/任务冲突及重启恢复，旧取消兼容。收据定向57/57，包含新契约23项，未知仍占用。 最终合并源码串行桌面474/474、核心45/45及工程检查通过；受控CLI/磁盘/浏览器，模型0，未升级用户后台或重建EXE，不替代真实原生或独立SSH。[需求、原始失败、最终日志与未测边界](../../iterations/I07/native-integration-guards.md)。

2026-10-18 / T-M06-141：桌面空闲修复源码，WSL Node22.23.1 / Windows Node24.19.0及Edge155。核心45/45、桌面424/424、定向20/20、Windows受控界面3组通过，模型0；属于共享工程计数，不跨模块相加。普通EXE与黑窗观察、冻结包、首次环境失败及用户现场未测边界按[本次完整报告](../../iterations/I07/desktop-polling.md)记录，历史包不冒充本次修复。

## 当前 Agent 版本与历史安装合流

T-M06-141 / M06-F01：alpha.28后未发布工作区、WSL Ubuntu/Node22.23.1。当前PATH安装为权威，新安装新上下文，旧会话/请求仍路由原后端；精确安装二次核验不替换原路径。 桌面424/424、核心45/45通过，计数为共享工程结果不跨模块相加；真实Claude版本2.1.302与受控历史节点合流明确分层。类型/lint/前端构建通过；当前EXE、用户运行中profile、真实模型和独立SSH未验证。[完整场景、原始日志与首次失败](../../iterations/I07/current-agent-discovery.md)。

## 三种原生适配与自定义接口

T-M06-140 / M06-F01/F05：alpha.28 后未发布源码，WSL Node22.23.1，官方协议形状的受控独立进程/真实磁盘，模型0。最终定向 **43/43** 通过，其中新宿主19项、注册契约5项、发现9项、既有Codex5项、MachineHost readiness1项/routing4项；此为共享总数，模块之间不重复相加。[TAP](../../../artifacts/native-agent-expansion/2026-10-18/native-targeted.tap)、[官方源码固定引用与协议](../../../artifacts/native-agent-expansion/2026-10-18/upstream-contracts.json)。

覆盖新会话/原 Session 续聊、只读原请求去重与冲突、失败帧不被成功覆盖、观察重开、unknown占位、Session变化禁续聊、Pi原文件缺失/重复禁续聊、在途旧会话禁用、取消原操作ID/自然成功竞争、忽略SIGTERM与超4MiB帧升级终止、未知adapter拒绝、原生配置覆盖与不支持的MCP拒绝。契约与[骨架检查](../../../examples/custom-agent/check.cjs)明确无真实执行。原生CLI本身未安装验收，三种真实模型、Windows EXE、独立SSH与新增三种MCP/许可/表单未验收。首次sandbox子进程I/O异常及Codex依赖缺失的失败与修正记录见[专项](../../iterations/I07/native-agent-expansion.md)。

## 当前工作区集成基线

T-M06-132：alpha.28加未发布UI/会话补丁，WSL Node22.23.1，受控进程/SQLite/SSH/HTTP/React SSR，模型0。核心45/45、串行全桌面375/375（含既有父/子测试）、lint/根类型/前端类型及构建通过，无测试跳过；保留既有chunk体积提示。共享计数不跨模块相加。[完整命令、原始日志和源码观察清单](../../iterations/I07/integration-baseline.md)。未验证新UI浏览器/Windows EXE、独立SSH或真实模型；模块行为无新改动，发布附件未更新。

## 空白原生Session绑定保护

T-M06-130：alpha.28之后的未发布源码增量，WSL Node22.23.1，受控原生execute/query与真实SQLite，模型0。首次纯空白值不绑定/不自动续接，后续空值不清除已有有效绑定；两个反例修复前失败，修复后相关51/51（含父/子测试）通过，真正Session变化仍受既有反例约束。[证据与复现](../../iterations/I07/blank-native-session.md)。未实测真实CLI返回空值、Windows或独立SSH，未重建EXE；共享计数不跨模块累加。

## Windows恢复专项

T-M06-128：2026-10-17 / WSL Node22.23.1与Windows Node24.19.0 / alpha.27已预发布，模型0。Codex恢复10/10、共享原子写入10/10、网络最终50/50、Windows契约86/86；全桌面最终运行288/288、核心45/45及工程检查通过；新增alpha.26兼容文件另验10/10。共享计数不跨模块累加，Windows为受控目录/执行器，不是用户故障或真实模型。首轮限制/维护ENOENT与未测范围保留；最终普通Windows EXE对合成记录恢复/重开/重启/冻结源码共5组通过，包内33 CJS/78 core/1393 Linux条目一致；发布结果以[当片报告](../../iterations/I06/windows-start-persistence.md)后续实际记录为准。
## Windows原请求上下文恢复

T-M06-126 / M06-F01：alpha.25本地候选，WSL Node22.23.1/Windows Node24.19.0，受控记录，模型0。4个反例修复前全部失败，修复后专项48/48、串行桌面243/243、Windows契约17/17通过，原回执可恢复且缺回执仍unknown。共享计数不跨模块累加，包内33 CJS/78 core/1390 Linux资源一致；alpha.24普通EXE对照3组、alpha.25候选4组通过，原记录均为合成。候选包/普通EXE与失败日志见[专项](../../iterations/I06/windows-context-recovery.md)。未实测用户另一台电脑或真实原生模型，不改变GitHub alpha.24已发布冻结包。

## 真实原会话续接后的权限

T-M06-124：alpha.24源码工作区，WSL Node22.23.1 / 真实Claude2.1.299。三项检查通过，共两次自动回合、手动启动0；阶段2的task/request不同但Conversation/实际原生Session相同，每轮真实权限等待/观察后台重启/精确Write允许后成功。累计attempt/used/Write/权限命令各2，持久事件仅user_start/attention且pending0；完成重查未重派。[证据及复现](../../iterations/I07/resume-native-permission.md)，共享计数不跨模块累加。未测后续轮拒绝、执行成员交接、Windows或独立SSH；未更新包或发布。

## 真实自动主角色首轮权限

T-M06-123：alpha.24源码工作区，WSL Node22.23.1 / 真实Claude2.1.299。两次事件自动原生回合、手动原生启动0，权限等待/观察后台重启、精确Write允许成功/拒绝failed三项检查通过；每项工作attempt/used各1、只有已消费user_start且pending0，原生Write和权限命令各合计2次。首次工具断言遗漏及修正后的只读恢复核对分别保留，[证据与复现](../../iterations/I07/auto-native-permission.md)。不是执行成员交接/原会话续接轮次、Windows或独立SSH，未更新EXE。共享真实证据不跨模块累计。

## 真实原生权限补验

T-M06-122：alpha.24源码工作区，WSL Node22.23.1 / 真实Claude2.1.299。两次手动小队原生调用，等待/观察后台重启、允许隔离Write并成功、拒绝后failed且文件不存在三项检查通过；完成后重复执行脚本只查原记录，每场景attempt1条、权限控制命令合计2次。真实原生证据共享引用，不跨模块重复计数。[报告、复现与限制](../../iterations/I07/native-permission.md)。未测自动权限链、Windows真实模型或独立SSH；未改产品源码/包，以下历史结果保持原日期。

## I07C首批实际验证

T-M06-110 / M06-F04：2026-10-16，WSL Node22.23.1、Windows Node24.18.0/Edge155。核心45/45、最终串行桌面222/222、Windows契约29/29；这些是全工程计数，跨模块不相加。Windows前端/真实Coordinator受控目录和成员10组，真实Claude2.1.299自动主角色3轮同Conversation/原Session、新scope、后台重启后实际X失败/Y通过及终态后总验收；执行成员为受控外部MCP、Node检查实际运行。最终包/普通EXE、首次连接恢复竞态和并行维护ENOENT分别保留证据，完整结果见[I07C首批报告](../../iterations/I07/automation.md)。未证明真实多原生角色、其他接入自动续接、用户自研/独立SSH或完整停止。

## I07B 实际验证

T-M06-101 / M06-F02/M06-F03：2026-10-16，WSL Node22.23.1、Windows Node24.18.0及Edge155。核心45/45、最终桌面208/208、Windows契约18/18；这是全工程计数，不跨模块重复相加。真实Claude两轮手动开发、独立MCP编译连接器实际Node检查X失败/Y通过、MCP协调员验收；Windows生产前端/Coordinator受控目录7组通过、模型0。首次原有daemon启动失败、重查及最终包/普通EXE的实际结果均见[I07B报告](../../iterations/I07/task-handoff.md)。未验证用户自研产品、独立SSH小队链、OpenCode/Codex任务闭环或I07C自动激活。

## I07A 实际验证

2026-10-15 / WSL Node22.23.1、Windows Node24.18.0 / 源码alpha.21，GitHub预发布alpha.20。

| 用例 | 功能 | 结果与证据边界 |
| --- | --- | --- |
| T-M06-100 | M06-F02 | 真实Linux Claude读上下文/发群消息/写文档4项通过；Windows stdio契约7/7通过。其他原生工具仅受影响回归，不升级为真实小队推理验收。 |

原始证据、工程总数及真实工具/界面/普通EXE分别见[I07A交付](../../iterations/I07/delivery.md)。[核心45/45](../../../artifacts/I07A/2026-10-15/root-tests.tap)、[桌面197/197](../../../artifacts/I07A/2026-10-15/desktop-tests.tap)为全工程计数，不在本模块重复相加；I07B/C能力不计为已通过。

## OpenCode 二次发现与 Windows 配置专项

WSL Ubuntu / Node 22.23.1：discovery 3/3（含于核心 45/45），桌面 181/181；受控回归、模型 0。[核心 TAP](../../../artifacts/opencode-discovery/2026-10-14/root-tests.tap)、[桌面 TAP](../../../artifacts/opencode-discovery/2026-10-14/desktop-tests.tap)。Windows 原始报告 UTC 2026-10-14T17:35:28.789Z / Electron Node 24.21.0：真实 PE 版本/解析、旧二次发现失败、修复后原路径核验、配置完整写入与旧revision拒绝、serve受控退出保留NATIVE_EXITED、删除原安装，共6组通过，[实际报告](../../../artifacts/opencode-discovery/2026-10-14/windows.json)。这是隔离PE/进程夹具，无真实OpenCode模型或用户另一台电脑验收。原生Windows完整生命周期和断电持久性未验证。根因、失败原证据、最终包与边界见 [专项](../../iterations/I06/opencode-discovery.md)。

## Linux CLI 发现专项

2026-10-14 / WSL Ubuntu / Node 22.23.1：发现回归 6/6；精简 PATH 下真实 Codex CLI 0.162.1 经生产 daemon/relay、本机隔离 TCP SSH 发现通过，重复规范路径不变，模型 0。受控 SSH 端点与真实 CLI 版本探测分别标明，不计作用户独立服务器升级验收。[发现 TAP](../../../artifacts/linux-cli-discovery/2026-10-14/discovery.tap)、[实际 CLI/SSH 报告](../../../artifacts/linux-cli-discovery/2026-10-14/real-cli-ssh.json)。全工程/包/Windows 实际结果与未测范围见 [专项](../../iterations/I06/linux-cli-discovery.md)，原模型/权限/续聊限制保留。

## 历史专项

2026-10-14 / WSL Ubuntu / Node 22.23.1 / 源码 0.6.0-alpha.18：共享缓存自引用/旧清单/损坏旁路重建、Windows OpenCode 原意图恢复与并发保护、查询结果和脱敏原因；定向 55/55（计入桌面全量 176/176），根 43/43，lint/类型/构建通过。受控文件/宿主测试，无模型调用。原始证据：[定向](../../../artifacts/runtime-recovery/2026-10-14/targeted.tap)、[全桌面](../../../artifacts/runtime-recovery/2026-10-14/desktop-tests.tap)。Windows 真实 Electron 资源 4 组、Edge 受控 UI 3 组、普通无调试 EXE/合成原意图与关闭重开 4 组均通过；包校验 28 CJS / 1383 Linux 文件与当前源码匹配。详细过程及边界按 [完整专项](../../iterations/I06/runtime-recovery.md) 的实际结果判定，不将历史原生证据提升为本次重测。

更新日期：2026-10-12。对应[模块设计](design.md)。本报告区分当前源码的受控回归、历史真实工具实验和未完成的产品发布验证。

## 1. 基线与结论

当前源码版本 `0.6.0-alpha.4`；稳定历史 EXE `0.5.0`、先前候选 `0.6.0-alpha.2`。2026-10-12 发现修复的桌面回归 **89/89**，失败和跳过均为 0；核心 **43/43**为先前未改动部分基线，未在本次重跑。本次实际调用原生 Codex/Claude 验证自然语言发现，详见子报告。全部工程测试通过不能证明每个原生版本、账号或 Windows 新发布包可用。

- [核心 TAP](../../../artifacts/docs-baseline/2026-10-12/root-tests.tap)
- [桌面 TAP](../../../artifacts/codex-discovery/2026-10-12/desktop-tests.tap)

## 2. 分模块结果

| 测试 ID | 对应功能 | 验证与证据级别 | 结果 | 限制 |
| --- | --- | --- | --- | --- |
| T-M06-01 | M06-F01 原生配置继承 | `tests/native-cli-default.test.ts` 受控原生 HTTP；Claude/Codex 专用测试检查启动参数；MachineHost 拒绝覆盖实现审查 | 当前回归通过 | 旧实例 API 保留兼容覆盖，不能按该路径推断当前节点行为 |
| T-M06-OC-01–08 | M06-OC-F01 | [OpenCode 报告](opencode/test-report.md)：HTTP 契约、原生/OS 故障、历史真实 OpenCode | 受控回归通过；已有真实回复、续聊、权限/取消证据 | 远端 2.0.26 两轮未保存 native Session ID 比较；限工具验证仅允许 2.0.24 |
| T-M06-CC-01–08 | M06-CC-F01 | [Claude 报告](claude/test-report.md)：原生 JSONL 夹具 + 真实 Windows CLI | 16 项宿主回归通过；历史真实回复/权限/取消通过 | 表单不支持；当前源码和新 Windows 包尚未做全量真实复验 |
| T-M06-CX-01–07 | M06-CX-F01 | [Codex 报告](codex/test-report.md)：原生 JSONL 夹具 + 真实 Windows/WSL CLI | 4 项宿主回归通过；WSL 自然语言发现、真实委派和连接图通过 | WSL 原生续聊失败；Windows 原配置模型被账号拒绝 |
| T-M06-02 | M06-F01 原始事件与可读输出 | [I04F streaming UI](../../../artifacts/I04F-streaming-ui.json) 与 [conversation UI](../../../artifacts/I04F-conversation-ui.json)，隔离前端 Mock | 历史 UI 检查通过；当前聚合实现存在 | Mock 不证明真实模型产出和刷新延迟；当前基线不重跑该 UI 脚本 |
| T-M06-03 | M06-F01 主 Agent 真实工具调用 | [I05-real.json](../../../artifacts/I05-real.json)、[I05-codex-main.json](../../../artifacts/I05-codex-main.json)，真实 CLI/MCP | 4 条核心双向链通过 | I05 总报告保留 partial；不是当前跨物理机器双向协作验收 |

功能 ID 是稳定追踪入口，表内范围不是一次测试执行的计数。核心 43 与桌面 89 是整个工程数字，不能相加后称为本模块专用测试数。

## 3. 真实证据的适用范围

| 证据日期 | 环境 | 实际已验证 | 应保留的边界 |
| --- | --- | --- | --- |
| 2026-10-08 | Linux/WSL OpenCode 2.0.24 | 三轮同 Session、取消、原生服务重用、只读恢复、CLI 权限与文本表单链路 | 模型自主生成表单未核验；是该日期的真实结果 |
| 2026-10-09 | Windows Claude + 同宿主 WSL OpenCode | 双工具两轮、原 Session、Claude Write 审批和取消 | 测试隔离实例曾覆盖模型；不是当前所有继承行为的证据 |
| 2026-10-10 | Windows Claude 2.1.296、WSL OpenCode 2.0.24/Codex 0.161.0 | 原生默认回复、Claude/OpenCode 续聊、4 条主子协作链 | Windows Codex 原模型被拒绝；WSL Codex `list_turns` 续聊未通过 |
| 2026-10-10 | 开发机连接独立 Linux OpenCode 2.0.26 | 远端发现、新会话、按原 conversationId 续聊、断线期间完成和重连读取 | 未记录两轮 native Session ID 比较；未完成新 Windows 发布包验证 |

详细历史范围见 [I03B 验收](../../iterations/I03B/report.md)、[I04B 验收](../../iterations/I04B/report.md)、[I05 验收](../../iterations/I05/acceptance.md)和 [I06 当前核对](../../iterations/I06/progress.md)。它们解释变更过程，本报告负责给出模块当前可依赖的事实。

## 4. 待补验收与完成标准

| 项目 | 当前状态 | 完成标准 |
| --- | --- | --- |
| alpha.3 Windows 修复包 | 资源比对、普通启动/关闭/重开通过 | [普通 EXE](../../../artifacts/codex-discovery/2026-10-12/portable.json)未提交模型需求；alpha.2 的 SSH 历史适用范围保留，未重跑完整原生专项 |
| 远端原生续聊身份 | 缺直接比较证据 | 两轮分别保存 native Session ID，断言相等，并证明第二轮使用第一轮上下文 |
| Codex 原生续聊 | WSL 已知失败 | 合适原生版本真实 `exec resume` 成功且 thread ID 不变；失败仍原样显示 |
| Codex 许可/表单 | 未适配 | 单独设计协议、审批策略和失败边界；不得用自动批准替代 |
| Claude 结构化问题 | 未适配 | 独立实现 AskUserQuestion 回应和收据测试；之前保持明确拒绝 |
| 升级原生版本 | 按具体版本补核验 | 至少真实新会话、同会话、取消/等待、配置继承和异常恢复；版本更高不自动等于兼容 |

## 5. 复现与维护

工程回归使用 `npm test`、`npm test --prefix desktop`。专用测试可按子模块报告运行。真实脚本会调用用户已有的模型并可能执行受控文件操作，必须在隔离目录下按相应验收场景运行；不能把 fixture 回复登记为真实工具验收。

修改代码时同时更新设计中的能力边界和本报告：写明测试命令、日期、原生版本、证据类型、通过/失败/未测、产物链接以及剩余问题；对应迭代也保存需求和交付状态。

I06B alpha.6：共享 MachineHost 的原生就绪等待受控通过，connect/两次 snapshot、Prompt=0；案例共享 T-M03-16，不新增 Driver 真模型通过声明。[测试](../../../desktop/tests/machine-host-readiness.test.cjs)、[本次全桌面 110/110](../../../artifacts/I06B/2026-10-12/desktop-tests.tap)。

## 当前验证

T-M06-13 / M06-F01：2026-10-14，WSL Ubuntu / Node 22.23.1，桌面受控回归 **150/150** 通过（全工程总数，模块之间不重复相加）。场景：原生 Driver 与账号/模型继承方式不变。daemon/Coordinator 只接受原控制操作和原 execution/task 的可核对收据；原生 unknown、外来 operationId、缺收据不会变成成功。表单秘密答案在 UI 遮罩、中央台账脱敏；适配器自身原生能力仍以各子模块报告为准，未支持交互不假成功。

证据：[完整桌面 TAP](../../../artifacts/I06C-final/2026-10-14/desktop-alpha13.tap)、[维护实际 daemon/process 7 项](../../../artifacts/I06C-final/2026-10-13/maintenance-tests.tap)、[包内容核验](../../../artifacts/I06C-final/2026-10-14/package-alpha13.json)。维护测试使用真实生产 daemon、Unix socket、独立进程和磁盘，原生 host 受控、无模型调用；不能替代独立服务器或真实原生控制。Windows 窗口、原生 Session 与双向链、使用/卸载、命令和限制统一见 [逐项验收](../../iterations/I06/final-delivery.md)，未实际执行项不得计为通过。

## 本次独立实机补充

2026-10-14：冻结 alpha.13 Windows 包与独立 Linux，真实升级、同原生 Session 两轮及两方向协作通过；真实 Windows 取消和普通无调试窗口原生标记分别通过。独立 SSH/生产 daemon 的精确响应丢失、10 同 ID 与重启为受控执行器证据，不充当真实模型。Linux 文件任务受原生 OOM 退出影响，原 ID/Session 与 unknown 占位保留，未准出、未重发；后续 alpha.14 上传专项不冒充此模型矩阵复测。逐场景原始证据、版本、实际失败、临时自有资源调度及剩余项见 [I06C 当前实机记录](../../iterations/I06/final-delivery.md)。

本专项工程补验：桌面 181/181、核心基线 43/43、lint/类型/构建通过；包内私有 Linux Node 的真实 CLI 版本探测复验通过，Windows EXE 已构建并核对资源，详见上述专项“实际验证”。不计为用户服务器升级或模型任务验收。

2026-10-15 alpha.19 合并包复验：核心45/45、桌面181/181、lint/类型/构建通过；发布资源真实 Linux Codex0.162.1发现、Windows受控扫描/配置6组、普通EXE4组通过。最终包摘要和未测边界统一见 [Linux/合并包专项](../../iterations/I06/linux-cli-discovery.md)；未实测用户服务器或真实模型任务。

## Codex明确错误终态

T-M06-CX-08 / M06-CX-F01：alpha.22源码工作区，WSL Linux / Node22.23.1，受控CLI/worker及磁盘、模型0。错误前后混合完成事件且退出0均保持failed；重开原请求仍失败，同ID不重复调用。修复前失败证据、修复后Codex/小队专项23/23（工程共享总数）和未测边界见[专项](../../iterations/I07/codex-terminal.md)。未重建EXE、未验证真实原生续接或I07C激活。
