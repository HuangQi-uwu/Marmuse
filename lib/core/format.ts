/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 纯函数域 core —— 课件内容格式的**判定**

   这份文件是 `docs/规范/课件内容格式.md` 在 JS 侧的唯一受维护实现。它接替迁移前的
   Python 渲染器里 `parse_*` 一族 + `Renderer.inline` 那份判定，以及 Python 内容格式解析器
   （围栏与语言标签）；迁移时逐条对照过旧实现，包括那些看起来多余的兜底。Python 已退役，
   现行契约以规范文档和本文件为准。

   ## 这一域的两条硬规矩（域依赖约束见 `docs/规范/工程约束.md`）

   1. **不 import 任何 `node:*`**，也不 import `lib/core/**` 之外的东西——所以这份
      解析器不知道文件系统、不知道进程、不知道工作区长什么样；
   2. **不抛异常表达「内容有问题」**：格式错误**收集**进 `errors` 数组（题库 JSON 语法错
      也一样，今天 JS 那边 `throw` 是反例），只有「调用方传了非法参数」才是编程错误。

   读文件是调用方的事：`file`（报错里显示的名字）与 `poolFile` 都由调用方注入。

   ## 编号两处对不上，按实现来

   - **`:::` 指令是 11 个**：`practice quiz figure svg code tip warn note
     resources related interactive`（`code` 是框内解释槽）。`DIRECTIVES` 是唯一名单。
   - **文档 L178-179 与实现冲突**：文档说 `花了 $5 和 $10` 按字面量处理、不报错，
     实现（迁移前的 Python 渲染器:917-920）**报错**。这里按实现（更严、更确定），
     文档已在本次一并改掉——两处现在一致了。

   ## 输出的形状

   本模块只做**纯解析与格式校验**：`parseBlocks()` 产出纯数据块树，`checkBlocks()` / `checkInline()`
   走一遍块内与行内语法校验（禁 HTML/注释、未收尾公式、数学式标记 `ctx.math.value`），
   不再拼接静态 HTML 字符串（页面由阅读端 `client/src/` 实时渲染）。
   ───────────────────────────────────────────────────────────────────────── */

export { pyStrip, pyIsSpace, pyRstrip } from './text.ts';
export {
  cmpCodePoints, maskComments, DIRECTIVES, CONTAINER_DIRECTIVES, COLORED_LANGS, PLAIN_LANGS,
  FRONT_KEYS, TITLE_SOFT_LIMIT, HTML_TAG_NAMES, UL_RE, ORDERED_RE, DIRECTIVE_RE, FIELD_RE,
  LINK_ITEM_RE, PLAIN_ITEM_RE, LINK_RE, HEADING_RE, HTML_TAG_RE, TAG_SHAPE_RE, ASCII_WORD_RE,
  SEPARATOR_CELL_RE, SCHEME_RE, fenceMarker, isFenceLine, isKnownLang, codeSpanEnd, mathClose,
  htmlBlockTag, tagShapeAt, SINGLE_BLOCK_MATH_RE, LATEX_DELIMITER_MSG, findLatexDelimiterError,
  isBlockStart, joinParagraph, splitCells, splitPipeCells, decodeImageSrc,
} from './format-lex.ts';
export { ERROR_CODES, FormatProblems, makeCtx, checkFormula } from './format-types.ts';
export type {
  FormatErrorCode, FormatError, FormatNote, MathCheck, LessonCtx, ListItem, BlockDatum, Block,
  PracticeBlock, QuizBlock, FigureBlock, SvgBlock, CodeBlock, CardBlock, LinkItem, LinksBlock,
  FrontMatter,
} from './format-types.ts';
export { parseFrontMatter } from './format-frontmatter.ts';
export type { FrontMatterResult } from './format-frontmatter.ts';
export { parseBlocks, parseFence, parseList, parseTable, parseDirective } from './format-blocks.ts';
export { rejectStrayEmptyReason, buildPractice, buildQuiz, buildLinks } from './format-directives.ts';
export { buildFigure, buildSvg, buildCode, figureSrcProblem } from './format-media.ts';
export { checkInlineHtml, checkInline } from './format-inline.ts';
export { checkBlocks, checkBlock } from './format-check.ts';
