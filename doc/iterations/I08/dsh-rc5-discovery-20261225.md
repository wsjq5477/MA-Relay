# DSH 0.3.0-rc.5 官方 Desktop/CLI 发现修复（候选，2026-12-25）

## 现场与边界

用户报告 DESKTOP 上官方 DeepSeek Harness 0.3.0-rc.5 安装在自定义 D:\Tools\dsh，存在 `DeepSeek Harness.exe`、`resources/runtime/cli/bin/dsh.cmd`、runtime 版本文件。原 AgentBridge alpha.77 窗口的旧快照只显示 Claude/Codex/OpenDesk；旧快照未扫描，**不是已复现的实机 bug**。本轮只在云端核对与实现，未连接 Windows、未改正式 Bridge/DSH、没有读取账号/凭据。

原发现缺口：
1. `dsh-next-runtime.cjs` 只识别旧 `DSH NEXT.exe`、`dsh-desktop-next`、`*-next` 版本及 `app.asar/lib/desktop-cli.js`。
2. 普通 `command()` 对 Windows .cmd 只解析 npm shim 的 node_modules，官方 Desktop wrapper 的入口不在此布局；如果 PATH 包含官方 dsh.cmd，仍可能返回 TOOL_LAUNCHER。
3. 原 Desktop hint 只在 LOCALAPPDATA/Programs 查 `resources/app/package.json`，官方 RC5 asar、定制安装位置或 Bridge 启动时的旧 PATH 不能据此确认安装。

## 上游事实

核对本地未改的官方 0.3.0-rc.5 source（[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)）：
- `apps/desktop/package.json` ：`@deepseek-ai/dsh-desktop` 0.3.0-rc.5。
- `apps/desktop/cli/dsh.cmd`：设置 ELECTRON_RUN_AS_NODE=1，原样调用 `DeepSeek Harness.exe --expose-internals resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js %*`。
- `apps/desktop-host/src/cli.ts`：普通 CLI runCli（manageDesktopProfile），由官方 runtime 提供 package manager；不等同旧 DSH NEXT launcher。
- `apps/desktop-host/package.json`、`apps/cli/package.json` 同版本；CLI 依赖 `dsh-acp-app` 与 `dsh-acp`。
- `apps/desktop/tests/runtime-preparation.spec.ts`：Windows CLI 发布于 runtime/cli/bin/dsh.cmd，runtime/versions.json schemaVersion 1（node、pnpm）；版本元数据不等于原生安装身份。
- `apps/desktop/scripts/electron-builder-config.mjs`：productName=DeepSeek Harness，asar=true，runAsNode=true，NSIS perMachine=false、uninstallDisplayName=${productName}。
- `apps/desktop/README.zh.md` 明确安装登记标准 uninstall InstallLocation；`apps/desktop/installer/path.nsh` 从 HKCU InstallLocation 核对原安装。这里只读名称精确匹配的 HKCU uninstall inventory 作候选，不猜 GUID 或写注册表。

## 候选行为

- RC5 按真实产品身份注册普通 `dsh` CLI，而非混称旧 DSH NEXT（旧自动 MCP 安装使用 legacy next profile，会写错 RC5 数据层）。原普通 DSH 的 MCP 仍需指定原 profile；不新增授权。保留旧 NEXT/ACP 兼容。
- 以正规安装位置、PATH 的 bundled dsh.cmd、Start 菜单 DeepSeek Harness/DSH NEXT 快捷方式、精确 DisplayName 的 HKCU InstallLocation、显式候选目录发现。每个 exe 规范化后去重。registry/快捷方式/版本号单独不是身份凭证。
- 严格检查实际 exe、asar root 官方名和 RC5 版本、同版 Desktop Host/public CLI manifest、原 host CLI entry、local dsh.cmd、runtime/versions.json schema。无法验证不冒充安装。版本目前严格支持已核对的 RC5，后续正式版本需确认产物契约。
- 普通 CLI 复用官方 .cmd 等效的 exe/args，不 shell 拼接、不调用 GUI；同 PATH 发现与 RC5 验证登记去重。发现不是真实登录或模型执行证明。
- DSH ACP 独立核查官方包、入口；缺包时标记不可执行，不影响普通 DSH。沿用 RC5 标准 DSH_HOME 或 ~/.dsh，与 legacy NEXT home 隔离，拒绝不明确相对 home。
- Desktop Web API 独立显示已验证安装但明确 DSH_CONNECTION_REQUIRED，用户需显式原服务地址/token。没有读取、猜测或自动导入用户凭据；已有原连接仍优先。

## 只读 Windows 验证入口（独立 checkout）

无需 npm 包（Node 22+），不会启动 DSH、不会写配置：

```powershell
node -e "const r=require('./desktop/electron/dsh-next-runtime.cjs');r.discoverRc5({platform:'win32',candidates:{'dsh-rc5':['D:/Tools/dsh/DeepSeek Harness.exe']}}).then(rows=>console.log(JSON.stringify(rows.map(({edition,version,executable,command,entry,acpVerificationReason})=>({edition,version,executable,command,entry,acpVerificationReason:acpVerificationReason||null})),null,2)))"
```

应输出 RC5 版本/安装 exe、原 command/entry、ACP 独立验证结果。可再只读调用 `rc5Command(cmd,['--version'],{})`，检查 executable/args/installationExecutable，不执行返回的命令、不输出 env。真实 Windows registry 发现与普通 UI 扫描仍需用户环境验收。

## 云端验收

- 新 `desktop/tests/dsh-rc5-discovery.test.cjs` 4/4 通过：official asar/layout/custom path、精确版本、错误/缺失入口及 wrapper 不误识别、ACP 独立缺包禁用、PATH/别名去重；mock Windows path 与构造 archive，未启动任何模型/DSH。
- 既有 DSH connection、ACP worker、MCP Desktop 回归初次 36/37（一个旧 ACP permission 等待超时）；该失败项单独复测 1/1 通过。未宣称整体一次运行 37/37。
- 完整官方 Windows 安装包与实际 UI 渲染、Registry 查询结果、实际 CLI/ACP 任务执行尚未实测。未发布。

## 01:00 DESKTOP 实际原版安装验证（只读与握手）

冻结 runtime 源 SHA256 `2a0d52d9d831c402b37beb0e87f8b60ccd92835261f1e17cc897a60f1f1003b8`，在 isolated Windows test machine 原安装上运行隔离只读验证脚本。显式候选和无显式候选的自动发现分别都只返回唯一 D:\Tools\dsh、0.3.0-rc.5、官方 dsh.cmd / app.asar host CLI entry，ACP 组件验证无缺项。实际 `rc5Command --version` 退出0、版本0.3.0-rc.5，未输出环境凭据。使用独立 DSH_HOME 实际启动 ACP stdio 并完成 protocolVersion 1 initialize，agentInfo deepseek-harness-acp 0.0.1，MCP/prompt/session 能力键存在；未发送模型 prompt。没有修改真实安装、AgentBridge 配置、授权或实际 Profile。未运行公开 EXE 的新版扫描，不能把旧快照误称为重现。

补第5项 RC5 测试：若已知原 CLI 的版本探测失败，包元数据不会把它重新标为健康；ACP 独立不受影响。受控相关测试串行一次42/42（RC5、原 DSH connection、ACP worker、MCP Desktop）。新候选未发布。
