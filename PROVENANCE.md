# Marmuse 来源与改动记录

栖白由 HuangQi-uwu 维护，基于 Cattofu 的 StudyMate 继续开发。对照基准为 [StudyMate 提交 f281cbf](https://github.com/Miaotofu01/Study-Mate/tree/f281cbf78eb36ca769fee0d407ddc59aee9ffc9d)。[主程序许可](LICENSE) 为栖白项目的 MIT 许可，上游 StudyMate 的原始 MIT 许可完整保留于 [LICENSES/StudyMate.txt](LICENSES/StudyMate.txt)。[第三方声明](THIRD_PARTY_NOTICES.md) 列出随包组件及其许可。

栖白沿用了 StudyMate 将阅读器、科目文件和学习工具接入 DSH 的架构，也迁入了部分实现和教学资料。下文以栖白 `v0.1.0` 为核对点，按功能列出迁入内容和后续改动。路径以源码仓库为准，插件包只包含运行所需文件和随包文档。安装栖白不会自动迁移 StudyMate 的个人书库。

## 从 StudyMate 迁入的模块和资料

| 范围 | StudyMate 中的来源 | 栖白沿用的内容和后续改动 |
| --- | --- | --- |
| 阅读与课内答疑 | [lib/client.js](https://github.com/Miaotofu01/Study-Mate/blob/f281cbf78eb36ca769fee0d407ddc59aee9ffc9d/lib/client.js) 中的 `LessonPage`、`AskPanel` 和 `askSessionRows` | 课件展示、提问面板和会话列表分别迁入 `client/src/` 下的 `lesson.js`、`ask.js` 和 `ask-session.js`。后来重写了阅读位置恢复、引用和提问草稿编辑逻辑。 |
| 作答、标注与进度 | [lib/attempts.ts](https://github.com/Miaotofu01/Study-Mate/blob/f281cbf78eb36ca769fee0d407ddc59aee9ffc9d/lib/attempts.ts)、[lib/annotations.ts](https://github.com/Miaotofu01/Study-Mate/blob/f281cbf78eb36ca769fee0d407ddc59aee9ffc9d/lib/annotations.ts)、对应路由及 `schemas/` 中的记录格式 | 延续按课件保存学习记录的方式。阅读端用 `client/src/record-queue.js` 按页排队写入。后端在 `lib/workspace/` 下用 `attempt-submit.ts` 处理重复提交，用 `record-scope.ts` 隔离不同书库的写入。 |
| 书库和访问权限 | [lib/library.ts](https://github.com/Miaotofu01/Study-Mate/blob/f281cbf78eb36ca769fee0d407ddc59aee9ffc9d/lib/library.ts)、[lib/workspace.ts](https://github.com/Miaotofu01/Study-Mate/blob/f281cbf78eb36ca769fee0d407ddc59aee9ffc9d/lib/workspace.ts)、[lib/host/access.ts](https://github.com/Miaotofu01/Study-Mate/blob/f281cbf78eb36ca769fee0d407ddc59aee9ffc9d/lib/host/access.ts)、[lib/host/vault.ts](https://github.com/Miaotofu01/Study-Mate/blob/f281cbf78eb36ca769fee0d407ddc59aee9ffc9d/lib/host/vault.ts) | 科目读取和路径检查迁至 `lib/workspace/` 与 `lib/guard/`。后来按目录建立课件和记录索引，并将科目权限、字段权限和答疑授权分开校验。 |
| 宿主会话与工具 | `lib/ask/session.ts`、`lib/tools/` | 沿用学习与答疑会话的工具注册方式。将 DSH 会话调用拆到 `lib/host/dsh-session.ts`，在 `lib/tools/` 中分别处理工具派发、课件读取和交稿校验。 |
| 文件监听与界面刷新 | `lib/watch/` | 保留按文件变更通知阅读端的机制。后来按当前科目分配监听资源，并在 `lib/watch/backfill.ts` 中补查目录变化。 |
| 教学预设与技能 | `preset/learning/`、`preset/qa/`、`preset/skills/` | 沿用学习、答疑两套预设和部分技能资料，包括课程设计、课件编写、分层练习和课内答疑。栖白调整了角色分工与交稿规则。学习预设还保留了 DSH 标准预设的部分配置和注释。 |
| 数据格式、模板与测试 | `schemas/`、`templates/`、`scripts/tests/` | 沿用部分科目、大纲、题目和交接格式，以及实验示例和回归用例。栖白扩展了课件块解析、题库核对和交稿检查。 |

## 原样保留的文件

对照基准提交与当前 `v0.1.0` 的 Git 文件对象，以下 5 个文件路径和内容均相同。

- 学习与答疑预设入口 `bin/learning-preset.mjs`、`bin/qa-preset.mjs`
- 角色交接格式 `schemas/agent-handoff.schema.json`
- 实验示例 `templates/lab/0000-示例/作答/任务1.txt`、`templates/lab/solutions/0000-示例/参考解说明.md`

另有 24 个 KaTeX 文件迁移了目录，内容保持一致，详见下文。文件比对只能识别整份文件相同的情况。上表涉及的拆分、修改和局部沿用也属于来源记录的一部分。

原 [lib/fs-remove.mjs](https://github.com/Miaotofu01/Study-Mate/blob/f281cbf78eb36ca769fee0d407ddc59aee9ffc9d/lib/fs-remove.mjs) 曾原样迁至 `lib/workspace/fs-remove.mjs`。栖白在 `v0.1.0` 中已将递归删除改为用栈遍历目录，并调整了符号链接路径的处理。

## 栖白后续扩展的功能

| 用途 | 当前实现 | 与基准的关系 |
| --- | --- | --- |
| 阅读端宿主适配 | `client/src/reader-host.js`、`client/src/dsh-reader.js` | 将原有阅读器调用宿主的接口与 DSH 实现分开。 |
| 课程制作 | `lib/ask/course.ts`、`lib/ask/supplement.ts`、`lib/ask/revision.ts`、`lib/plugin/course-delivery.ts` | 在原有学习预设与交接格式上，分别管理建课、补课和修订，分开处理交稿验收和正式发布。 |
| 学习记忆与授权 | `lib/core/memory-changes.ts`、`lib/ask/supplement-context.ts` | 在修改关联记忆前核对版本，在向补课会话发送学习记录前复核授权。 |
| 存档与课程分享 | `lib/workspace/save-catalog.ts`、`lib/workspace/saves.ts`、`lib/workspace/course-package.mjs` | 分开处理存档扫描与回档执行，支持按科目导出、预览和导入课程包，并在目录切换失败时回滚。 |
| 模型用量 | `lib/workspace/usage-ledger.ts`、`client/src/usage-sync.js` | 记录和同步会话用量，按批次和轮次去重，避免回档后重复计入。 |
| 问题修复 | `lib/ask/repair.ts`、`preset/skills/repair-agent/SKILL.md` | 增加修复会话和专用技能。 |

## 产品图标与排版资源

- **产品图标**。据维护者说明，[栖白图标](docs/images/icon.png) 由项目方自主生成，已替换 StudyMate 同路径图片。此说明只针对该 PNG，不涵盖界面图形、用户封面和课件配图。
- **项目架构图**。[README 中的架构图](docs/images/architecture.png) 依据项目模块关系绘制，由 Mermaid 11.12.2 渲染。可编辑的图源位于源码仓库的 `docs/设计/项目架构.mmd`，插件无需加载 Mermaid。
- **KaTeX 0.18.7**。由基准的 lib/katex/ 迁入 `client/vendor/katex/`。脚本、CSS、20 个 WOFF2 字体及两份许可共 24 个文件，与基准中同相对路径的文件逐一比对一致。CSS 精简和仅保留 WOFF2 的处理在基准中已经存在。更新方法见 [KaTeX 说明](client/vendor/katex/README.md)。
- **学习内容**。用户书库和导入的课程包不属于插件分发清单。插件许可不能说明用户教材、图片或第三方课程的来源。

以下摘要供分发检查使用。图标按原始字节计算。KaTeX 按目录内相对路径排序，排除说明文件 README.md，将文本换行统一为 LF，字体保留原始字节。将每个文件的相对路径和 SHA-256 组成二元数组，再对整个数组的紧凑 JSON 计算 SHA-256。

```text
icon sha256 d5c27aff673305bee5c7dd8c9ba203f8332763cbb3ea247cfbbc67fa68db353a
katex sha256 9500374fb56ff8d62c56cffdd30ce7b5627ea50295652762622afcb3a0681dbc
```

## 维护时如何复核

1. 在持有上述基准提交的本地仓库中运行 `git ls-tree -r f281cbf78eb36ca769fee0d407ddc59aee9ffc9d`，在本仓运行 `git ls-tree -r HEAD`。同一 Git 对象格式下，比较文件对象 ID 可识别内容相同的文件。内容不同或路径拆分时，再核对函数和变更历史。
2. 更换依赖、图片或预设时，记录来源、版本、修改范围和对应许可。更新资源前先核对实际文件，再修订本页摘要。修改受校验的许可或声明后，同步更新 `lib/workspace/notices.mjs` 中的摘要。
3. 在源码仓运行 `npm run build:client`、`npm run check:distribution` 和 `npm run test:release`，确认来源说明、许可和分发资源一致。
