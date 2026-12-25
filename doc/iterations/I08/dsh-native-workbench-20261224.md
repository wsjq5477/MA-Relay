# DSH 原生协作工作台第一片（2026-12-24）

基线：公开 tag `v0.6.0-alpha.77` (`b06b0e951f3cdcfd495958a50be96e22346d0b0b`)；云端候选分支 `feature/vision-native-workbench-20261224`。不推远端、不替换旧连接插件。

## 目标与边界

第一阶段以 DSH/OpenDesk 原生主 Agent 为指挥入口；AgentBridge 提供跨机调用和原任务证据；工作台让用户知道哪些 Agent、在哪个机器、执行哪项任务、等待什么及结果。主 Agent、远端 Agent 和记忆实现均可替换，不先开发新的通用 SuperAgent 运行时。

新包 `plugins/dsh-agentbridge-workbench` 在 DSH RC5 使用原生 client side slots 注册入口和主面板、原生 owner RPC 读取固定三个 Bridge MCP 工具。原生工具链保留已有独立调用方权限。原委派 ID 绑定，详情游标和分页有界；实时状态和台账不混淆，失败/未知/游标缺口显式展示；敏感配置/命令细节不投影到 UI。只读、前台轮询，不自动派发或更改权限。任务完成与业务验收分开。

## 证据与待办

| 核对 | 结果 |
| --- | --- |
| Node 语法检查 | index、client、lib 通过 |
| 9 项 node:test | 通过，含现有 Bridge 台账/事件纯模块的受控输入 |
| 官方原生 RC5 host | 在隔离云端 Web profile 使用原生 plugin add 离线安装并启动 |
| 真实 host RPC + 受控 MCP | 匿名拒绝、owner 快照、原事件、非本人委派拒绝 4 项通过 |
| Windows Desktop 实际显示 | 待实机验证，需 DESKTOP 测试机，非 Windows test machine |
| 真 DSH 模型委派本地/跨机 Codex，并回传结果 | 待验，不等同 fixture 成功 |
| OpenDesk 原生插件 | 待实现，先核对其 GUI 扩展契约，不把外部网页当内嵌界面 |

复验：`node --test plugins/dsh-agentbridge-workbench/test/*.test.mjs`。`test/host-smoke.py` 使用隔离 host 日志定位认证入口，与受控 `test/mcp-fixture.cjs` 联合进行 HTTP 检查。绝不使用生产凭据。真实端到端准出须包括安装入口、授权、真实 Codex 执行、同一原 task 的状态流与结果、错误/断线、真实 Windows 操作与截图。

## 23:43 Windows 实机与下一版

isolated Windows test machine 官方 Windows DSH 0.3.0-rc.5 安装、`plugin list` 确认 preview.1；隔离 Web profile 在 Edge 实测左侧 AgentBridge 工作台正常打开、未配置 MCP 时明确标记不可读，暗色主题和暂停刷新按钮正常；生产配置与其他机器保持。观察到宽屏过度铺满、错误提示对比偏弱，接入路径不够明显。preview.2 增加宽度约束、独立连接引导、打开官方插件管理、任务搜索与状态筛选，Node 9 项回归通过；尚待新界面截图复验。

## 23:55 第二轮受控验收

云端新版本 preview.3 增补原始等待摘要、错误码/阶段、已提交多久（以原台账时间与快照时间计算，不冒充执行耗时），10项单测通过。实际 RC5 Web host 通过四项认证/只读 RPC 复验（多目标 fixture，真实 Bridge 纯投影模块）。云端 headless 浏览器缺少 `/usr/lib/chromium/chromium`，UI 自动化未跑通；不得把测试脚本存在视为 UI 验收。下一步在 Windows 隔离测试 profile 复验正常数据、任务筛选和详情。

## 23:57 DESKTOP 实机复验与后续

preview.3 原版 Windows RC5 CLI 原生隔离安装成功。Edge 用户界面实见3个受控 Agent、运行/等待/完成任务，状态筛选及按机器搜索，任务原事件与结果，暂停及关闭详情均通过。截图证明布局收敛；发现筛选后仍显示全部列表数量、元信息间距失真。preview.4 修复筛选/已读/台账三种计数、可读元信息、返回原对话入口；真实模型和跨机仍未验。原有 Desktop/Web profile 未配置 Bridge MCP；实际 Bridge 应用的界面操作批准超时，未扩大权限或修改生产配置。

## 00:20–00:39 原授权链与真实失败展示

preview.4 原生离线包安装成功，实际 DSH RC5 owner RPC → 原 MCP stdio → 真实 CallerService/CollaborationBroker → 原受控委派与事件1/1，匿名及真实撤权拒绝，无额外派发；再与官方 OpenDesk 0.4.3 宿主统一在同一真实授权链读取一个原任务1/1（41.5s）。原受控 native worker 只是 fixture。真实云端 Codex 唯一验收请求在生产链已派发，原生 CLI 因只读环境失败（CODEX_FAILED），未产出文件/Session；原失败进一步经实际 DSH/OpenDesk 宿主读取验证，无重复提交，非真实成功开发。详见[OpenDesk/Codex整链记录](opendesk-native-workbench-20261224.md)。

## 01:06 原配置默认模式与新版诊断

实际 DSH RC5 受控宿主新增直接使用 AgentBridge 原 `nativeEntry` 生成的默认 MCP 配置，不再强制显式 eager；官方默认 eager 生效，同一真实 CallerService 原任务及撤权/匿名拒绝通过1/1（85.6秒）。用户自己选择 on-demand 的 Agent 局部加载不自动接管。preview.5 在原错误码基础上增加确定性固定错误线索（只读文件系统/权限/认证/限额/网络/超时），仅原任务证据，不暴露原 stderr、路径及 token。11项单测通过。preview.5 从离线包实际安装至隔离官方 RC5 Web host，再以 --observe 原真实云端Codex失败任务，成功读出原 taskId / CODEX_FAILED / seq3 failed 与固定错误线索“原生执行环境报告文件系统只读。”；无需重发，唯一 dispatchCount=1。测试程序退出2故意反映原执行失败，读取验收通过。
