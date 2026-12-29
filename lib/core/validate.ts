/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 纯函数域 —— 数据层校验与交接门禁

   「数据层门禁」：`schemas/*.json` 校验、引用完整性、大纲 DAG 无环与
   位次不倒挂、章节连续；外加 Agent 交接协议那道机器门禁，以及「资源清单」对大纲节点的
   覆盖率（「够了」的判据）。这一层把这几类校验都做成
   **纯函数**：出入都是已经解析好的值 + 调用方注入的盘上快照，**不碰文件系统**
   （域依赖约束见 `docs/规范/工程约束.md`）。好处是每一条规则都能拿内联字符串当输入断言，现造即弃。

   统一的回报形状是 `{file, line, column?, message, blocking}` 的**逐条问题**——替掉
   「读 exit code」。`file` 由调用方注入：这一层不知道盘上文件叫什么，也不该知道。

   行号来自 `lib/core/yamlpos.ts` / `lib/core/jsonpos.ts`（真实解析位置，不是文本搜索）。
   调用方没给原文时行号退化成 1——**退化成 1 而不是猜一个**，猜出来的行号比没有更坏。
   ───────────────────────────────────────────────────────────────────────── */

export type { YamlDocumentInput, StudyProblem, ValidationReport } from './validate-report.ts';
export { validateCurriculum } from './validate-curriculum.ts';
export { validateProgress } from './validate-progress.ts';
export type { ProgressInput } from './validate-progress.ts';
export { validateSubject } from './validate-subject.ts';
export type { SubjectInput } from './validate-subject.ts';
export { RESOURCE_ENTRY_LIMIT, validateResources } from './validate-resources.ts';
export type { ResourcesInput } from './validate-resources.ts';
export { validateHandoff } from './validate-handoff.ts';
export type { StageEntry, HandoffInput, HandoffVerdict } from './validate-handoff.ts';
