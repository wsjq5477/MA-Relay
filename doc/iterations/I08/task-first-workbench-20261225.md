# 桌面任务优先工作台重构（2026-12-25）

## 用户目标与范围

用户要求把 AgentBridge 从机器/配置管理入口改为看得清全局工作的产品。当前 alpha.77 正式使用状态未改。本候选基于 `deb100d`，不重构控制面、授权协议、原生工具/模型配置或用户数据；工作台不是新聊天产品，也不代替主 Agent。

- 首次打开是工作台：真实原任务的进行中（queued/accepted/running）、待处理（waiting/unknown，以及不确定的历史非终态）、已结束（succeeded/failed/cancelled）互斥分类。导航数值是可唯一识别、非验证、未终态的任务量，不是进度百分比。
- 任务标识重复的记录不误合并或计入，原审计仍可定位。先对全快照检索唯一原任务的委派收据，再显示真正原需求，不用包装提示词充当标题。不存在唯一收据时保留原任务且明确来源未记录。独立主身份仅按原 principal 到现有 callers/agents 目录的唯一匹配读名；未核对不猜。详情保留完整原生委派内容和原请求 ID、原结果/事件/来源及历史。
- 等待原因仅用已有 permission/input/未知类型；不会在概要展示原工具参数、内部摘要或原错误正文。只展示控制面中该原任务的结果，不获得额外日志/文件访问或原生权限。已知起、止时间才展示记录跨度，活跃任务的历时仅在当前有效快照计至当前时刻；历史、未知或断线停止外推。
- Agent 网络按登记机器分组，紧凑显示节点身份、健康/能力、已核对原任务及所在机器。断线不把旧在线标记当作当前状态。用户可进入原配置管理或授权关系。
- 接入向导复用发现和接入、原授权、原生会话测试/原任务验证。原独立主身份按钮直达已有注册/MCP授权面板；不改变任何授权操作。全部接入、SSH/原生配置、关系图、执行审计、会话审计、设置、小队仍可访问。任务详情默认只读，明确进入原执行恢复才能回复或取消，取消继续保留确认。
- 1440 宽窗与 800 窄窗重新布局；默认窄窗口折叠侧栏，键盘可触达，主动选择优先于自动布局并持久化。深/浅主题复用原变量。无新运行时依赖。

## 实现位置

- [任务工作台与 Agent 网络](../../../desktop/src/TaskWorkbench.tsx)
- [工作台与网络样式](../../../desktop/src/task-workbench.css)
- [桌面路由及原任务行为](../../../desktop/src/NetworkApp.tsx)
- [导航与窄窗](../../../desktop/src/AppShell.tsx)
- [原任务详情](../../../desktop/src/App.tsx)
- [控制面 fixture 与 HTTP 测试入口](../../../desktop/tests/task-first-workbench-ui.cjs)，[实际 Edge/Chromium 测试](../../../desktop/tests/task-first-workbench-edge.cjs)

## 实际验证

| 环境与用例 | 结果 |
| --- | --- |
| Dot Cloud，TypeScript 无输出校验、Vite 8.3.4 生产构建 | 通过，1855模块；主 JS 794.54kB（gzip 245.04kB）；原构建已有大块提示，不将其称为性能改进 |
| DESKTOP Windows 实际 Edge headless，精确同一基线协调器生产模块 + 隔离真实 AgentNetwork/CoordinatorService，原生 worker 为受控 fixture，不访问账号 | 通过：真实主/子委派产生3条原任务：1进行中、1等待、1完成；显示原需求和原结果；搜索、状态筛选、原任务详情 Enter/Escape 焦点，完整原生委派内容可展开；取消前必须进入处理并显示确认，撤回后任务不变；机器网络显示同一当前任务，向导/独立身份/旧审计、小队/设置可进入 |
| 同环境 1440×1000、800×760、断线 | 通过：8张实际截图，含宽/窄工作台、网络、原任务详情、接入和独立身份入口、取消确认、断线；窄窗无横向滚动、键盘可折叠/展开；断线保留上次快照并标明状态未知，接入禁用；3任务不变、授权不变、0 控制面写操作、无页面错误 |
| 已有工作台接入、AgentNetwork、连接能力云端测试 | 111/111 |
| 已有 caller-service Windows 真实已构建 CLI 环境 | 28/28。早前云端首轮 3 项因未构建 CLI/Unix socket 路径太长失败，已在完整构建 Windows 环境重验，不作为产品失败或虚报通过 |
| 文档检查原始基线对照 | 全仓检查原始及当前均有 3038 条历史证据链接缺失（源码快照未携带历史产物）；错误集合完全一致，新增错误 0。本次文档与源码链接均有效 |

复算（需同一生产前端构建与旧协调器源、可用 Playwright core 或 @playwright/test、实际 Edge/Chromium）：

```
cd desktop
npm run typecheck
npm run build
cd ..
node desktop/tests/task-first-workbench-ui.cjs desktop/dist <独立证据目录>
node --test desktop/tests/workbench-access.test.cjs desktop/tests/agent-network.test.cjs desktop/tests/connection-capabilities.test.cjs
# 在已构建 root CLI 环境运行：
node --test desktop/tests/caller-service.test.cjs
```

测试 runner 以 `AGENTBRIDGE_PLAYWRIGHT_PACKAGE` 和 `AGENTBRIDGE_TEST_CHROMIUM` 选择已安装实现。实际源 fixture 无真实模型、网络账号、SSH 或私有生产资料。证据包 `AgentBridge-task-first-ui-validation3-evidence.zip`，SHA256 `e2688e60aeab4340bcef01ef1707d6a87429f26b855a02478dfdf295df4704f8`；已备份至用户 Library 并保留独立 Windows 验收目录。候选渲染产物与源增量 `AgentBridge-task-first-ui-preview3.zip` SHA256 `616cca16b3cc352e100b9b200cb8248305559414593814ca438b36469868834c`。

## 未验收

- 未安装或替换用户正在使用的 alpha.77；待从本提交构建独立 Windows 候选，核对打包内容和生产启动，再由用户真机验收。
- 真实 DSH/OpenDesk 模型/SSH 跨机执行和原生中断未在本片执行；受控 fixture 只验证控制面原记录、确认、只读 UI 和原权限门禁。原会话不在 fixture 快照中时明确不可核对；不能把查看会话入口等同于原生会话真实返回已验证。
- 现行配置控制台旧 UI 测试的打开页预期已改为新工作台后进入接入配置；未单独完整运行所有历史 Windows UI 脚本。
- 本片不是从零完全改写全部老设置和审计页面；其功能、许可和既有状态仍由原实现提供，后续可进一步简化连接配置及高级诊断。未发布 GitHub。
