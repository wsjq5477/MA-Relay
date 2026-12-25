# 迭代路线与当前交付

DSH preview.3 已完成 Windows 官方 RC5 Web profile 安装、受控多任务 UI 实机验证，preview.4 修复发现的问题。OpenDesk 0.4.3 官方 CLI 已实装原生工具卡片候选（0.3.9 SDK 兼容），独立侧栏 API 未开放；真实任务和 Desktop 仍未准出。[DSH](iterations/I08/dsh-native-workbench-20261224.md) · [OpenDesk](iterations/I08/opendesk-native-workbench-20261224.md)。

2026-12-24 新增 DSH 原生协作工作台云端候选（基线 alpha.77）：9 项单测及官方 RC5 受控宿主 RPC 通过；先完成 DSH/OpenDesk 真实委派回传及实机界面，后做增强 SuperAgent。[验收状态](iterations/I08/dsh-native-workbench-20261224.md)。

当前发展顺序遵循[产品约束](product-constraints.md)：先完成原生入口中的新建/原绑定续聊与可靠恢复，再按需增加上下文交接、工作区及记忆扩展。范围确认、源码实现、真实验收与发布各自记录。

## 1. 当前基线

| 范围 | 当前事实与核对入口 |
| --- | --- |
| 产品定位 | 互联核心与可选扩展分层；首阶段新建/原绑定恢复会话，[产品约束](product-constraints.md) |
| 源码基础 | Agent 登记/固定端点、调用方/上下文/凭据、原事件和原请求恢复已有实现；[开发台账](iterations/I08/interconnect-development.md) |
| 原生证据 | Windows→WSL Codex 正文、续聊和恢复见历史证据。当前首阶段以 Windows 本机 DSH NEXT 为实机验收入口，[当前范围核对](iterations/I08/current-scope-audit.md) |
| 发布与本地候选 | 版本/标签/EXE/SHA/下载和本地候选分别见[发布登记](iterations/release-ledger.md)、[迭代记录](iterations/README.md)。当前公开预发布为 0.6.0-alpha.76.local.20261123.acp，冻结源码 8b69f71 |
| 历史范围 | I06C 完整故障/平台矩阵与原 I07C 未准出项保留；可选小队的完整度不作为核心调用的前置条件 |

## 2. 迭代和长期模块的关系

| 阶段 | 交付目标 | 当前状态 | 主要模块 |
| --- | --- | --- | --- |
| I01 | CLI + Mock 的任务路由、认证、存储与故障基本合约 | 历史验收已记录 | M07、M09 |
| I02 | 真实 OpenCode 接入与原生事实 | 历史验收已记录 | M06、M07、M09 |
| I03A | 一个终端的自动发现、向导与后台使用 | 已实现并有真实/TTY 证据 | M03、M06、M09 |
| I03B | 原会话续聊、控制、恢复与补传 | 已实现；原生限制单列 | M06、M07、M09 |
| I04 / I04B–G | Windows 看板、双环境、原生控制与稳定性修复 | 历史发布与限制见迭代报告 | M01、M03、M06、M07、M10 |
| I05 | 工具节点与受限主从协作 | 0.5.0 已发布，四条 Windows/WSL 真实协作链 | M03、M06、M08 |
| I06A | 独立 Coordinator、SSH、Linux daemon、直接会话 | 候选已交付，Windows/SSH 主要流程通过 | M01–M07、M10 |
| I06B | 节点图、真实授权连线、跨物理设备双向协作与旧父权限修复 | 主要范围已验收 | M01、M03、M08 |
| I06C | 完整故障与指标、版本切换/回滚、最终候选包与准出 | 首批与维护收尾已交付，完整范围未准出 | M01–M05、M07、M08、M10 |
| I07 | 外部智能体登记、小队公共空间、授权交接与持续协调 | I07A/B 与 I07C 首批已实现；完整接入/故障/停止范围未准出，不替代 I06C 准出 | M01、M02、M03、M06、M07、M08 |

## 3. 后续目标与顺序

桌面开发版已更新接入配置和执行审计，可按机器、状态和原请求 ID 找回原任务。[截图与交互验收](iterations/I08/desktop-workbench-20261124.md)

Windows Hermes ACP 0.22.5 已完成真实任务、原 Session 续聊、重开查询和取消。下一阶段的 WSL 与真实 SSH 验收按计划记录完整跨机证据。[第二个 Windows ACP 目标](iterations/I08/windows-second-acp-acceptance.md)

Windows 本机 DSH 候选推进首次委派、同会话续聊、重开恢复及命令审批。当前候选证据见[开发与验收](iterations/I08/windows-dsh-first-use-acceptance.md)，执行顺序与后续功能见[工作计划](iterations/I08/windows-dsh-next-steps.md)。

| 顺序 | 目标与范围 | 完成条件 |
| --- | --- | --- |
| P0 | 复用现有核心，完善原生入口的新建、同会话续聊、交互与恢复。实机采用 Windows 本机 DSH NEXT | 生产 MCP 工具、固定提交和目录、两轮同 Session、原 ID 和游标、在途重开及原任务取消已实机通过。账号与授权隔离按本机/受控证据记录，权限等待按适配能力另验 |
| P1 | 最小上下文交接与可选 Markdown 集成 | 结果笔记首次写入、冲突保护及明示第二目标交接已有源码和受控验收。原 DSH 失败和成功结果均已实机落盘。本机独立 DSH Web 已消费显式交接的正文及原事件摘要。[用法与验收](iterations/I08/current-scope-audit.md#可选-markdown-结果笔记) |
| P2 | 稳定最小扩展契约，评估 Memory、Profiles 和不同协作模式 | 原生适配与另一类扩展验证接口；权限、事件、生命周期和故障隔离可核对；具体后端/格式另行确定，不先做插件市场 |
| 按需 | 更多协议、活动 Session 接管、进一步跨平台覆盖 | 由具体使用需求与原生能力验证决定；不阻塞 P0，不声称全部原生会话等价 |

P0 是当前交付重点。原生配置、账号和模型由本机 DSH NEXT 管理，验收沿原会话和请求记录进行。[当前范围核对](iterations/I08/current-scope-audit.md)

CT-01/02 的能力与原生可靠性、CT-06/07/08 的调用方/连接操作继续服务 P0；已有源码无需重建，也无需等待全部工具或小队矩阵完成才验证一个真实调用方。CT-04/05 公共材料保留为可选能力，CT-03 已实现 Windows DSH NEXT 的 DSH ACP 和自定义 ACP v1 stdio，并在当前源码接入原任务的工具权限回复。具体 Agent 的实机范围见[接入记录](iterations/I08/acp-stdio-runtimes.md)，权限和继续核对项见[ACP 工具权限](iterations/I08/acp-permission-reply.md)。现有 TeamSpace/TeamAutomation、Browser、维护修复与历史失败/跳过保留原状态；不将这些未完成项改记通过。

## 4. 阅读与变更入口

- [迭代目录与报告](iterations/README.md)：历次约定与证据的唯一索引。
- [模块目录](module-plan.md)：长期职责与联动范围。
- [整体测试报告](testing.md)：当前验收基线。
- [同步维护规则](development-guide.md)：修改模块时同时更新当前设计与迭代。
