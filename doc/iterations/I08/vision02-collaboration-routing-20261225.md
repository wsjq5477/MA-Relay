# 愿景02｜协作与实时路由

## 范围

参考官方 Magpie Routing 截图：https://usemagpie.ai/img/routing-light.png。首版仅主从委派，默认支持 DSH/OpenDesk 主身份到 Codex/OpenCode 执行目标；保留原授权和任务数据，无新协议，无模型调用。统一为协作页：上三列路由（主入口 → AgentBridge → 每条真实原任务/会话）、下原委派列表；全部关系可看空闲和预授权未连接。原生独立主身份及高级原图、审计仍能打开。新身份推荐已核对目标，须用户明确确认才提交预授权，不改变既有关系。独立身份的实际权限依原 caller/context/grant，不能用名称猜授权。

## 状态与事件

仅对应原 requestId、taskId、conversationId 等精确绑定的权威快照及 task detail；原接收／开始向右，原完成／失败／取消向左。动画表示观测到原事件，不是网络送达凭证。首次进入、断线恢复不回放历史；缺失/不一致标未知、不自动重发；离线禁止授权并停止动画。原任务详情仍用既有只读审计、显式取消确认。

## 验收证据

- TypeScript 全量检查、生产 Vite renderer 构建成功。
- 新 projection 测试 7/7；既有独立身份测试 11/11。
- `node desktop/tests/vision02-routing-ui.cjs --broker-only`（依赖 npm 锁定环境）：真实 AgentNetwork / Coordinator / CollaborationBroker，受控 native worker，十个不同实际项目并发，完成第一轮后再创建一个，11 原委派/11唯一taskId/10在运行。最初共享项目被 PROJECT_BUSY 正常拒绝，修改测试为独立项目，没有调整准入逻辑。
- `node desktop/tests/vision02-routing-ui.cjs <renderer> <evidence>`：实际 renderer + 原协调器的完整 Edge/Chromium 自动验收脚本。当前云端 Chromium 包装器指向不存在的可执行文件，未完成视觉运行；不是 E2E 通过。需要隔离 Windows Edge（不要继承实际浏览器 profile）验证原授权、十行、原正反事件、取消确认、窄窗、离线禁用及原任务数。无实际模型、生产任务/关系/凭据、安装或发布。

## Windows 实拍复验

第1轮实测确认预授权、10真实受控原执行，但动画未出现；根因原 task detail 未投影 nodeId（snapshot 具有 nodeId），不能要求不存在字段。修复为必须匹配原机器限定 targetAgent、requestId、taskId、conversationId、executionId，返回有 nodeId 则也须匹配。第2轮正反动画与时间序列通过，团队专用审计入口原本禁止控权。第3轮引入单独路由任务身份，原详情完整核对后才显示既有二次取消确认（团队、收藏门禁未改），补受控原会话，实际 Windows Edge + 真实 CoordinatorService/Broker 完整通过：10并发、11唯一原taskId、原方向动画、无历史重放、详情/取消确认撤回、800宽无横向溢出、断线禁用。台账一次预授权写、零取消写、零UI委派；真正模型仍未验证。关联6套测试54/54通过；只读云沙箱首次运行25项 EROFS mkdtemp，通过正常受审执行重跑54/54。新增旧状态颜色测试8/8通过。

并发边界：真实 10 原任务来自10独立原生目标及项目，不代表单一 Codex 节点同时运行10任务。现有 AgentNetwork nodeRequest 在 context/path 创建之前拒绝 busy node（AGENT_BUSY），MachineRouter 另有项目资源 PROJECT_BUSY。保留门禁；同节点完成原会话后可再开新的原会话，UI独立展示两行。十条同目标的纯投影测试只证明UI可表示，不等同生产并发准入。
