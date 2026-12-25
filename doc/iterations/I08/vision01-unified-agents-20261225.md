# 愿景01｜统一 Agents 发现与接入（2026-12-25）

## 用户确认

参照 Magpie 官方 [Agents](https://usemagpie.ai/img/agents-light.png) 与 [Providers](https://usemagpie.ai/img/providers-light.png) 实图，借鉴简洁列表而不复制模型供应商配置。第一项只解决发现、本地与远端接入、连接状态和生命周期。V1 真实端到端只要求 DSH/OpenDesk 主 Agent、Codex/OpenCode 执行 Agent；现有其他适配保留。用户尚未确认六种底层接入方式的新选择，本候选不改底层适配、协议、配置或权限。

冻结 340243f 的原始逐入口、双向能力及版本证据见 [接入矩阵](../../agent-integration-matrix.md)、[接入指南](../../agent-integration-guide.md)、[六种方式](../../user/integration-methods.md)。原表状态不改。受控发现版本是测试数据，不等同用户实际安装版本或真实模型验收。

## 交互与边界

- 原 Agent 网络和接入配置合并为一个 Agents 页面（原 machines page ID）。工作台的网络/接入按钮进入同一页，初次无 SSH 无 WSL 也可独立本机使用。首次成功 snapshot 后原协调器自动执行既有 discover，不增加循环探测。
- 每台机器一组，一行一个原节点；显示实际名称、版本、连接状态、登记接入开关。开关显示登记状态，不凭打开推断原生模型可用。原节点 attach 与 disconnect 门禁和收据复用；关闭必须显式确认，未知、忙碌、离线、版本/状态不明确和歧义仍受保护；不绕开原管理台账。
- 本机添加为主要动作，远端添加次要；分组可扫描、添加和重连，原配置、移除、Linux后台维护/SSH诊断保留。离线标记与旧在线阶段冲突时显示连接待核对，不说在线。
- 手动类型目录不是新驱动，未发现不制造可执行节点；兼容 Hermes/Pi/ACP v1 stdio 仍走原自定义运行时与探测；其余已支持的类型可安装、登录、重扫，原配置不迁移。高级筛选、收藏、别名、能力对照及原安装位置仍可访问。
- 原授权、独立主身份、首次委派指引和预检进入关系与授权页。按 Agent 的执行筛选移入执行审计页；任务、关系、审计、设置、小队和原任务详情、确认/取消行为不删除。下一阶段协作关系、路由动画单独设计，不在 Agents 页面呈现。

## 实现与验证

源码：[清单](../../../desktop/src/MachineInventory.tsx)、[样式](../../../desktop/src/unified-agents.css)、[路由和手动添加](../../../desktop/src/NetworkApp.tsx)、[导航](../../../desktop/src/AppShell.tsx)、[工作台入口](../../../desktop/src/TaskWorkbench.tsx)。受控测试：[Agents](../../../desktop/tests/vision01-unified-agents-ui.cjs)、[工作台原回归](../../../desktop/tests/task-first-workbench-edge.cjs)、[真实协调器fixture](../../../desktop/tests/i06b-ui-fixture.cjs)。

实际执行：
- 云端 desktop TypeScript 通过、Vite 8.3.4 1856 模块生产构建通过（主 JS 795.74kB、gzip 245.46kB），未引入运行时依赖。
- 既有工作台接入、AgentNetwork、连接能力、自定义运行时测试共 117：116通过、1环境条件跳过、0失败。文档检查与 340243f 的既有历史证据缺失完全一致（3038条，新增0）。
- DESKTOP 实际 Edge headless、生产 renderer、精确基线原 CoordinatorService 与 AgentNetwork、受控原生 worker：一台 Windows、无 SSH/WSL 自动发现 Codex/OpenCode/DSH/OpenDesk 四类（合成版本），OpenCode 未核对API明确标注，原版本准确，键盘开启和原控制面确认登记；关闭弹原确认，返回未改变状态，确认后真实断开登记；重新扫描原调用；不存在 Pi 时手动类型不生成任务；自定义显示原协议；远端表单不自动连接。另一个真实协调器受控场景展示 Windows/WSL/SSH 三组，SSH 断线标记与旧阶段冲突显示连接待核对、禁用开关、保留重连。1440×1000/800×760实拍，无横向溢出。未调用真实模型或真实 SSH。
- 在同一生产候选重新执行任务优先工作台整套实际 Edge 受控用例：原标题/结果/等待摘要、筛选、键盘、原详情/完整委派与取消确认、旧关系/独立授权、执行/会话审计、小队/设置、断线等全部通过，3 原任务与授权不变、0 写。
- 实拍归档 `AgentBridge-vision01-ui-evidence.zip` SHA256 `e7b98cfb210ca732554343b46f93e22a659fb0c55c34da3efeee5b2ee959acce`，含7张Agents流程图、工作台回归图和报告。渲染器与测试转移包 `AgentBridge-vision01-ui-preview2.zip` SHA256 `d0b6441223a76ab0db86d1ec3523e76a78bbb0bb48617e04ef3005f35d542fa3`。后续将测试定位选择器修正为相对页面 locator（产物渲染器未变），Windows 同步复测通过；Git 记录修正后的测试源。

复算：在实际已安装 Edge/Chromium 和 Playwright core 或 @playwright/test 环境下，构建 desktop 后运行：
```
node desktop/tests/vision01-unified-agents-ui.cjs desktop/dist <独立证据目录>
node desktop/tests/task-first-workbench-ui.cjs desktop/dist <独立证据目录>
node --test desktop/tests/workbench-access.test.cjs desktop/tests/agent-network.test.cjs desktop/tests/connection-capabilities.test.cjs desktop/tests/custom-runtime.test.cjs
```

## 仍未验收

没有替换已安装候选，没有真实 DSH/OpenDesk→Codex/OpenCode 模型调用及跨机执行；实际四类 Agent 在目标 Windows/Linux 各版本的可用性须后续验收。自定义协议、接入和 SSH 原门禁未变，不承诺可控制任意命令。历史 Windows UI 脚本并未全部重跑。未发布 GitHub。
