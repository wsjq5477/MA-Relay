# 原生工作台离线候选包校验

## 为什么
公司机器可能没有 npm 或外网；离线 ZIP 必须能安装原生 DSH / OpenDesk 插件且不携带开发机上的用户配置、凭据、临时运行文件。发行时只允许通过原宿主插件安装入口和原授权流程。这里仅制作候选包，不自动推送、创建 Release 或安装用户生产应用。

## 构建
在可信、已安装公版 Zod 4.2.1 的构建环境中运行：
```bash
python scripts/package-native-workbenches.py --output <candidate-output-directory> --zod-dir <official-zod-4.2.1-directory>
```
Zod 来自先前已实际安装、验收的同一公版依赖。脚本检查其 681 个文件的完整路径清单摘要和内容摘要；必须与已核对的 preview.5 依赖树完全一致。不匹配的树拒绝打包，不通过改版本字符串、补文件或忽略校验来放行。插件源采用明确运行文件白名单，不遍历加入未跟踪开发文件、测试数据、凭据或其他 node_modules；符号链接与异常路径拒绝。ZIP 固定时间戳和顺序，并在全部校验/生成成功后原子替换候选文件，失败不损坏已有包。

## 证据（02:22）
- `PYTHONDONTWRITEBYTECODE=1 python tests/native-workbench-packaging.test.py` 4/4：未跟踪文件排除、可重复 ZIP、链接拒绝、依赖清单/内容篡改拒绝且旧 ZIP 保持、模拟写入失败保持旧文件。
- 用原公版 Zod 重新打包，两件 ZIP 与此前实际原生宿主验收的 preview.5 完全逐字节一致：
  - DSH `5aef1611d11f4df1a54bb20053f89178e34c7eef5e9d5960c83e4a658c806527`（既有 Library 文件 [private fixture evidence retained outside public repo]）
  - OpenDesk `418b2fd6fb7c405a54e5d7f32d18066db3723a04257d611c44110d839fe9bc81`（既有 Library 文件 [private fixture evidence retained outside public repo]）
- 不需要重复上传字节相同的包。真实模型端到端仍另行验收。
