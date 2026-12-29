/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 工具域 —— 四个**校验**工具

   它们替掉技能里那四条 那四条 Python 引擎命令，回报的是**逐条问题**
   （文件 + 行号 + 是否阻断）与一句明确结论，不是 exit code。校验逻辑一行都不在这里重写：

     · `marmuse_validate_curriculum` → `lib/core/validate.ts` 的 validateCurriculum /
       validateProgress / validateSubject（按文件名分派；也可以直接给科目目录，一次校验三份）。
       给科目目录（或 `RESOURCES.md` 本身）时另判**「资源清单」对大纲节点的覆盖率**：每个节点
       至少一处来源、条数不超过节点数 × 2（判据全在提示上，不阻断）
     · `marmuse_validate_lesson`     → `lib/core/lesson.ts` 的 parseLesson（内容格式 +
       锚点四态对账 + 图片存在性；DOM 结构检查随静态渲染一起退役）
     · `marmuse_validate_pool`       →迁移前的 Python 图片库校验器的**行为移植**（图片库索引
       与图片目录逐行对账）。为什么是移植而不是复用：那一层在 Python 里，`lib/core/**` 里
       没有对应的纯函数实现，而 此后技能不再调 Python。另加了**按文件头复算**：
       格式与扩展名是否一致、宽高与索引的「尺寸」列是否对得上——解析在 `lib/core/image.ts`
       （纯函数，只读字节），这三条新判据全是**提示**（现存工作区里已经存在的问题不该
       升级即整片变红）
     · `marmuse_validate_handoff`    → `lib/core/validate.ts` 的 validateHandoff（盘上快照
       由 `vault.ts` 走一遍 fs，与测试里那个 walker 同一形状）。

   包内 `schemas/*.json` 是**插件自己的契约**（每个工作区都一样、随包发货），不走域 guard：
   guard 管的是学习数据。这一句是刻意的，别把 schema 也塞进数据域——它由
   `packagedSchema()` 按相对说明符动态 import，不经过 `vault.ts`。
   ───────────────────────────────────────────────────────────────────────── */

export { validateCurriculumTool } from './validate-curriculum.ts';
export { validateLessonTool } from './validate-lesson.ts';
export { validatePoolTool } from './validate-pool.ts';
export { validateHandoffTool } from './validate-handoff.ts';
