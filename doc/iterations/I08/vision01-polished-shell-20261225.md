# 愿景01｜精致接入页与双主体导航（2026-12-25）

继 [统一 Agents 接入](vision01-unified-agents-20261225.md)（c81744e）之后，依据用户确认的 Magpie 官方实图 [Agents](https://usemagpie.ai/img/agents-light.png)、[Providers](https://usemagpie.ai/img/providers-light.png)、[Routing](https://usemagpie.ai/img/routing-light.png) 精细打磨原有页面，而非新增后台管理层或复制模型供应商。

## 实际设计

- 官方图约1000×604、居中的轻量顶栏分段导航、白底边框列表、细状态和单一开关。对应实现：顶栏只显示 Agents、协作，两者页面平级；设置与刷新图标靠右，系统窗口控件保留；取消常驻侧栏。设置内更多工具进入原任务工作台、执行/会话审计、小队设置，仍可直接从有关操作定位详情。不要将旧一级导航重复展示。
- 默认打开 Agents。自动发现本机无需配置，真实版本与登记状态清楚可辨。一行52px，实际图标、Agent 名字、状态/版本、一个登记开关及一个折叠上下文菜单；只有确需检验时出现检查入口。原确认断开、配置/别名/收藏/移除、远端 SSH/维护、能力比较均保留，移入关联操作或设置。机器分组是实际跨设备场景需要，不复制 Magpie 的模型供应商选择器或账号底栏。未发现类型不生成 Agent；当前仅支持既有自定义协议。
- 浅色中性、白色局部表面、细分隔、轻字体层次与单独风险状态；800px 窄窗完整内容宽度，不挤占为管理栏。未读/冲突/断线不是在线，原记录保留。只改 renderer，不改后端、连接、授权和任务语义。

## 受控验证

- 云端生产 TypeScript + Vite 8.3.4 1857模块通过；主 JS 793.37kB (gzip 244.99kB)，无新增依赖。
- 真实 DESKTOP Windows Edge headless 运行生产 renderer + 隔离原 CoordinatorService/AgentNetwork fixture（非真实模型/外部 SSH），1000×604 和800×760实拍并检查：无侧栏、2主导航、默认 Agents、窄窗可用内容宽度≥720px且无横溢。四本机类型自动发现；键盘 attach；显式 disconnect 确认及取消；重扫、手动类型/自定义、搜索过滤；远端表单不自动连接；实际 WSL/SSH 分组与离线冲突禁用。设置可达旧执行审计及能力比较。原任务工作台实际回归：原标题/等待脱敏/结果、原详情键盘、取消确认、授权、审计设置、小队、故障保留，3原任务及关系保持、0写。
- 相关既有单测共117：116通过/1环境条件跳过/0失败。此次未全跑历史 UI 脚本；windows-config-console-ui.cjs 仅按新导航更新，不计为已执行。
- 渲染和测试转移包 AgentBridge-vision01-polished-preview.zip SHA256 9685a1069125fd464fa674a95bd54c95631d308caeb685edb1c4b943c6db40a8；实拍见对应独立证据归档。实际新用户本机图、跨机分组、窄窗以及手动添加图均已人工检查。

复算：
```
node desktop/tests/vision01-unified-agents-ui.cjs desktop/dist <独立证据目录>
node desktop/tests/task-first-workbench-ui.cjs desktop/dist <独立证据目录>
node --test desktop/tests/workbench-access.test.cjs desktop/tests/agent-network.test.cjs desktop/tests/connection-capabilities.test.cjs desktop/tests/custom-runtime.test.cjs
```

源码：[应用壳](../../../desktop/src/AppShell.tsx)、[样式](../../../desktop/src/product-shell.css)、[Agents 清单](../../../desktop/src/MachineInventory.tsx)、[页面样式](../../../desktop/src/unified-agents.css)、[路由](../../../desktop/src/NetworkApp.tsx)。

尚未替换用户正式安装，未发布 GitHub；协作页由愿景02独立候选整合并重新做两页验收。真实 DSH/OpenDesk→Codex/OpenCode 模型、外部 SSH 仍未验证。
