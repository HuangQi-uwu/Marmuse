# 栖白 Marmuse 文档索引

开始使用请看[安装与更新](使用/安装.md)和[学习与阅读](使用/使用说明.md)。维护本地版本请看[打包与核验](使用/releasing.md)。

## 按任务查找

| 想核对什么 | 先读 | 实现入口 |
| --- | --- | --- |
| 插件如何启动、各层怎样通信 | [系统架构](设计/目标态规格.md)、[宿主适配](设计/宿主适配.md)、[工程约束](规范/工程约束.md) | [宿主装配](../hosts/dsh/server/dsh-plugin.ts)、[阅读端入口](../hosts/dsh/client/entry.js) |
| 哪些文件属于科目、由谁写入 | [文件归属](规范/文件归属.md)、[领域词表](../GLOSSARY.md) | [学习库](../lib/workspace/library.ts)、[数据格式](../schemas/) |
| 大纲、讲解、出题与交稿 | [角色和技能](设计/Agent调用与Skill注入流程.md)、[课件格式](规范/课件内容格式.md)、[交接协议](规范/Agent交接协议.md) | [制作调度](../lib/ask/course.ts)、[交稿验收](../lib/plugin/course-delivery.ts) |
| 学习工具与只读答疑的边界 | [工具说明](../preset/skills/learning-system/references/tools.md) | [工具注册表](../lib/tools/index.ts)、[答疑会话](../lib/ask/session.ts) |
| 阅读、输入、快捷键和面板 | [阅读端呈现](规范/阅读端呈现.md) | [键盘处理](../client/src/keyboard.js)、[课件](../client/src/lesson.js)、[输入控件](../client/src/ui-fields.js) |
| 路由、输入限制和前后端同步 | [工程约束](规范/工程约束.md)、[测试说明](../scripts/tests/README.md) | [契约源](../lib/core/contracts.ts)、[同步脚本](../scripts/reader-contract.mjs) |

## 图解

- [栖白产品、学习数据与 DSH 的关系](images/architecture.png) · [Mermaid 源文件](设计/项目架构.mmd)
- [生成本课与交接复验](设计/当前课程生成流程.svg)
- [设置与快捷键](设计/设置与快捷键流程.svg)

## 参与维护

先读[贡献指南](../CONTRIBUTING.md)和[测试说明](../scripts/tests/README.md)。课程导入导出见[课程包](使用/课程包.md)，组件来源与许可见[来源与改动记录](../PROVENANCE.md)和[第三方声明](../THIRD_PARTY_NOTICES.md)。
