# 原 MCP 配置主面板工作台接入指引（2026-12-25）

依据实际 isolated Windows test machine alpha.77 GUI 审阅：OpenDesk Desktop 原 MCP 已配置、授权有效，但用户要到「高级设置 → 原生配置 → 独立配置文件」定位生成路径；当前新 OpenDesk preview.3 支持直接使用该公开导出路径，无需找私有 descriptor。故主配置区直接提供明确的工作台接入卡片。

- 对实际当前 Agent、在线机器、有原配置、Bridge 管理且原授权有效时才给接入信息；冲突、禁用、撤权、目标选择变化、未知、外部占用或跨 Agent 状态不显示可复制项。
- OpenDesk 插件仅需复制现有 `agentbridge.opendesk.json` 的绝对路径至 connectionFile。不能复制私有 endpoint、token 或任意 JSON；不会生成权限或扫描其他配置。
- DSH 显示原 MCP 服务名 `agentbridge`，从 DSH 原生侧栏进入，不额外创建连接；不把配置有效误当原生加载或握手已验。
- 与现有 MCP 状态、更多操作及配置源保持一致，适配器功能/原会话/授权不变。插件仍标为候选，未发布，避免用户误以为公开版本已有。

## 验证

`node --test desktop/tests/workbench-access.test.cjs desktop/tests/mcp-connection-view.test.cjs desktop/tests/mcp-status-facts-ui.test.cjs`：25/25 （含 5 项新测试，覆盖来源身份、未核对/撤权/离线、路径约束、DSH 独立入口以及 SSR 卡片只显示授权导出路径）。测试使用临时 npm 依赖，不改正式依赖锁。实际 Windows UI 观察用于设计来源，新版 GUI 未完成 Windows 实装。
