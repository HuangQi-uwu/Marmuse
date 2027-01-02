// 课件语义校验。调用方提供原文、大纲和资源检查函数，所有诊断保留来源文件及行号。
import { indexJson } from './jsonpos.ts';
import {
  FormatProblems, makeCtx, checkBlocks, checkFormula, checkInline, checkInlineHtml, figureSrcProblem, findLatexDelimiterError, parseBlocks, parseFrontMatter,
  type Block, type FormatError, type FormatNote, type FrontMatter, type LessonCtx, type QuizBlock,
} from './format.ts';
import {
  lessonReferences, reconcileAnchors, type AnchorMatch,
  type AnchorReconciliation, type DeclaredAnchor,
} from './anchors.ts';
import { checkPoolKinds } from './questions.ts';

export type {
  Block, FormatError, FormatErrorCode, FormatNote, FrontMatter, QuizBlock,
} from './format.ts';
export type { AnchorMatch, AnchorReconciliation, AnchorResolution, DeclaredAnchor } from './anchors.ts';

export interface ParseLessonOptions {
  /** 题库内容（调用方已 `JSON.parse` 的对象）。给了才做对账；`{}` 是「题库是空对象」。 */
  pool?: Record<string, unknown> | null;
  /** 题库文件在报错里显示的名字 */
  poolFile?: string;
  /** 调用方查过：题库文件在盘上存在吗。**分层只按它**：
   * 明确 `false` = 还没产出 → 题目位置相关的判定降级为一条「待对账」提示；
   * `true`（文件在，内容读不进来也算）与没告知（`undefined`）都照旧逐条阻断。 */
  poolPresent?: boolean;
  /** 题库 JSON 的**原文**：给了就按 JSON 的真实位置给键报行号（不给就全报第 1 行） */
  poolRaw?: string;
  /** 大纲里该节点的 title：给了才做「逐字一致」检查 */
  outlineTitle?: string;
  /** 节点 id：只用来把 title 不一致那条错说清楚 */
  nodeId?: string;
  /**
   * `::: figure` 的文件存在性钩子：源路径是本地相对路径时调用，返回**完整的错误信息**
   * （如 `图片文件不存在：x.png（解析到 /abs/x.png）——从科目图片库 assets/img/pool/ 挑一张，或先采图`）
   * 或 null（文件在）。
   */
  checkFigureSrc?: (src: string) => string | null;
  /** 工具、修订与补课验收均注入随包 KaTeX 校验。 */
  checkMath?: LessonCtx['checkMath'];
}

export interface LessonParseResult {
  frontMatter: FrontMatter | null;
  /** 正文起始行**下标**（0 起，与 Python 的 `parse_front_matter` 第二项同义） */
  bodyStart: number;
  blocks: Block[];
  /** 收集到的错误（不抛异常）；`file` 与 `line` 都在里面 */
  errors: FormatError[];
  /** 软提示，不影响「有没有错」 */
  notes: FormatNote[];
  /** 对账结果：即使有错也照常返回（界面要显示四态）；没给题库时为 null */
  reconciliation: AnchorReconciliation | null;
  /** 渲染器/壳要用的派生信息 */
  flags: {
    /** 正文里出现了数学式（决定壳里注不注入 KaTeX） */
    hasMath: boolean;
    /** 内容里有 `::: quiz` 题目位置（决定「该不该有题库文件」） */
    needsQuiz: boolean;
    /** 正文声明的锚点文本（按出现顺序；重复的会出现两次） */
    referencedAnchors: string[];
  };
}

// 验收和书库读取共用题型、锚点和源位置。每份原文仅建立一次 JSON 位置索引。
export function analyzeLessonPool(
  declared: readonly DeclaredAnchor[], pool: Record<string, unknown>, poolFile: string, raw?: string,
) {
  const positions = raw ? indexJson(raw) : undefined;
  const lineOf = (key: string) => positions?.at([key]).line ?? 1;
  const reconciliation = reconcileAnchors(declared, pool, { poolFile, poolLineOf: lineOf });
  const issues = checkPoolKinds(pool, { poolFile, positions });
  return { reconciliation, issues, lineOf };
}

export function parseLesson(source: string, file: string, options: ParseLessonOptions = {}): LessonParseResult {
  const ctx = makeCtx(file, options.checkMath);
  const { problems } = ctx;
  const lines = source.split('\n');
  const { front, bodyStart } = parseFrontMatter(lines, ctx);
  checkTitleMatch(front, options, ctx);
  const { blocks } = parseBlocks(lines, bodyStart, lines.length, ctx);
  const seen = new Set<string>();
  for (const block of blocks) {
    if (block.kind !== 'directive' || block.name !== 'interactive') continue;
    if (seen.has(block.id)) problems.add(file, block.line, '交互组件重复引用：' + block.id, 'interactive-duplicate');
    seen.add(block.id);
  }
  const refs = lessonReferences(blocks);
  checkDuplicateAnchors(refs.quizzes, ctx);
  for (const { src, line } of refs.figures) {
    const shape = figureSrcProblem(src);
    if (!shape) continue;
    const issue = shape.needsExistsCheck ? options.checkFigureSrc?.(src) : shape.message;
    if (issue) problems.add(file, line, issue, 'figure-src');
  }

  const poolFile = options.poolFile ?? '题库';
  const analysis = options.poolPresent !== false && options.pool
    ? analyzeLessonPool(refs.declared, options.pool, poolFile, options.poolRaw) : null;
  if (options.poolPresent === false) {
    // 仅明确未交题库时允许待办。存在但读不出的题库仍逐条检查锚点。
    if (refs.quizzes.length) problems.note(file, 1,
      `正文里有 ${refs.quizzes.length} 处锚点待对账：题库文件还没产出——`
      + '这是待办不是缺陷，搬入后由总控跑对账（题库一到位就照旧逐字对账）');
  } else {
    if (analysis && options.pool) checkPoolEntries(options.pool, poolFile, analysis, ctx);
    refs.quizzes.forEach((quiz, i) =>
      checkPlacement(quiz, analysis?.reconciliation.anchors[i], poolFile, ctx));
    if (analysis) {
      if (refs.quizzes.length === 0) reportUnusedPool(poolFile, problems);
      else for (const orphan of analysis.reconciliation.orphans) {
        problems.add(poolFile, orphan.line,
          `题库里的锚点「${orphan.key}」没有任何 ::: quiz 题目位置引用它——`
          + '这些题不会出现在页面上（删掉这个键，或让讲解角色在正文里补题目位置）', 'pool-orphan');
      }
    }
  }

  if (front?.title) checkInlineHtml(front.title, front.titleLine, 'front matter 的 title', ctx);
  if (front?.goal) checkInline(front.goal, front.goalLine, ctx);
  checkBlocks(blocks, ctx);
  if (analysis && options.pool) {
    for (const [key, group] of Object.entries(options.pool)) {
      const line = analysis.lineOf(key);
      visitStrings(group, text => checkPoolMathText(text, poolFile, line, ctx));
    }
  }
  return {
    frontMatter: front, bodyStart, blocks,
    errors: problems.errors, notes: problems.notes,
    reconciliation: analysis?.reconciliation ?? null,
    flags: {
      hasMath: ctx.math.value, needsQuiz: refs.quizzes.length > 0,
      referencedAnchors: refs.declared.map(item => item.text),
    },
  };
}

function checkPoolEntries(
  pool: Record<string, unknown>, file: string, analysis: ReturnType<typeof analyzeLessonPool>, ctx: LessonCtx,
): void {
  const { reconciliation, issues, lineOf } = analysis;
  for (const issue of issues) {
    ctx.problems.add(file, issue.line, issue.message, `pool-${issue.code}`);
  }
  for (const [key, group] of Object.entries(pool)) {
    if (!Array.isArray(group) || !group.length) {
      if (reconciliation.anchors.length) ctx.problems.add(file, lineOf(key),
        `锚点「${key}」的值应是非空的题目数组`, 'pool-shape');
      continue;
    }
    group.forEach((question, i) => {
      const options = question?.opts;
      if (!Array.isArray(options) || options.length < 2 || !options.every(v => typeof v === 'string')) return;
      const sizes = options.map(v => [...v.trim()].length);
      const min = Math.min(...sizes), max = Math.max(...sizes);
      if (max > min * 3 && max - min >= 12) ctx.problems.note(file, lineOf(key),
        `${key} 第 ${i + 1} 题选项长度差异较大，请检查是否暗示答案。`);
    });
  }
}

// 只有逐字命中的非空题组才能直接展示。保留正文行号，方便作者定位。
function checkPlacement(quiz: QuizBlock, match: AnchorMatch | undefined, file: string, ctx: LessonCtx): void {
  const { line, anchor, empty_reason: reason } = quiz;
  const exact = match?.candidates.find(item => item.key === anchor);
  const { problems } = ctx;
  if (match?.resolution === 'ambiguous') {
    problems.add(ctx.file, line,
      `锚点「${anchor}」在题库里对应 ${match.keys.length} 个键（${match.keys.map(key => `「${key}」`).join('、')}）——`
      + '多匹配绝不静默取一个：把正文的锚点写成其中一个键，或把题库里的重复键并掉', 'anchor-ambiguous');
  } else if (exact?.count) {
    if (reason) problems.add(ctx.file, line,
      `锚点「${anchor}」在题库里有 ${exact.count} 道题，empty_reason 是给无题锚点用的（删掉它）`, 'anchor-missing');
  } else if (reason) {
    problems.note(ctx.file, line, `${ctx.file}:${line} 锚点「${anchor}」没有题：${reason}`);
  } else if (match?.resolution === 'stale') {
    problems.add(ctx.file, line, `锚点「${anchor}」与题库键「${match.keys[0]}」只差空白——`
      + '锚点要和题库的键逐字一致（改正文或改题库）', 'anchor-stale');
  } else {
    problems.add(ctx.file, line, `锚点「${anchor}」在 ${file} 里没有题——`
      + '要么让出题角色补题，要么写一行 `empty_reason: <理由>`', 'anchor-missing');
  }
}

function checkTitleMatch(
  front: FrontMatter | null, options: ParseLessonOptions, ctx: LessonCtx,
): void {
  if (!front || !front.title || options.outlineTitle == null) return;
  if (front.title !== options.outlineTitle) {
    const node = options.nodeId ?? '';
    ctx.problems.add(ctx.file, front.titleLine,
      `front matter 的 title「${front.title}」与 curriculum.yaml 里节点 ${node} 的 `
      + `title「${options.outlineTitle}」不一致——两处必须逐字一致（改这里或改大纲，`
      + '见 docs/规范/课件内容格式.md 第 1 节）', 'title-mismatch');
  }
}

/* ── 重复锚点 ───────────────────────────────────────────────────────────── */

function checkDuplicateAnchors(quizzes: QuizBlock[], ctx: LessonCtx): void {
  const firstLine = new Map<string, number>();
  for (const quiz of quizzes) {
    const seen = firstLine.get(quiz.anchor);
    if (seen !== undefined) {
      ctx.problems.add(ctx.file, quiz.line,
        `锚点「${quiz.anchor}」重复：第 ${seen} 行已经用过同一个锚点——`
        + '同一批题会被渲染两遍（一个锚点只留一个题目位置）', 'anchor-duplicate');
    } else {
      firstLine.set(quiz.anchor, quiz.line);
    }
  }
}

// 保留语法错误的题库文件与位置。
export function poolJsonError(
  raw: string, error: unknown, poolFile: string, problems: FormatProblems,
): void {
  const message = error instanceof Error ? error.message : String(error);
  const position = /position (\d+)/.exec(message);
  let line = 1;
  if (position) line = raw.slice(0, Number(position[1])).split('\n').length;
  problems.add(poolFile, Math.max(line, 1), `题库不是合法 JSON：${message}`, 'pool-json');
}

/** 「没有题目位置却留着题库文件」：出题角色的整份交付没人用（题目全丢）。 */
export function reportUnusedPool(poolFile: string, problems: FormatProblems): void {
  problems.add(poolFile, 1,
    '内容文件里没有任何 ::: quiz 题目位置，但题库文件还在——这些题一道也不会'
    + '出现在页面上（删掉题库文件，或在正文里补上题目位置）', 'pool-unused');
}

/** 题库顶层不是对象（Python `load_quiz` 也报这一条）。 */
export function reportPoolShape(poolFile: string, problems: FormatProblems): void {
  problems.add(poolFile, 1, '题库结构应为 {"锚点文本": [题, …]}（最外层是对象）', 'pool-shape');
}

/** 一条错误的可打印形式：`<文件>:<行> <问题>`（对齐 Python 的输出契约）。 */
export function formatErrorLine(error: FormatError): string {
  return `${error.file}:${error.line} ${error.message}`;
}

/* ── 题库公式真排版校验（与 client/src/math.js 同口径） ─────────────────── */

const POOL_MATH_RE = /(\$\$[\s\S]+?\$\$|\$[^$\n]+\$)/g;
const POOL_FENCE_RE = /^\s*```/;

function stripPoolFences(text: string): string {
  let fenced = false;
  const kept: string[] = [];
  for (const line of text.split('\n')) {
    if (POOL_FENCE_RE.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (!fenced) kept.push(line);
  }
  return kept.join('\n');
}

function checkPoolMathText(
  text: string,
  poolFile: string,
  line: number,
  ctx: LessonCtx,
): void {
  const plain = stripPoolFences(text);
  const legacyErr = findLatexDelimiterError(plain);
  if (legacyErr) ctx.problems.add(poolFile, line, legacyErr, 'math-legacy-delimiter');
  if (!ctx.checkMath) return;
  for (const chunk of plain.split(/(\\\$)/)) {
    if (chunk === '' || chunk === '\\$') continue;
    for (const part of chunk.split(POOL_MATH_RE)) {
      if (!part) continue;
      if (/^\$\$[\s\S]+\$\$$/.test(part)) {
        checkFormula(ctx, part.slice(2, -2).trim(), true, line, poolFile);
      } else if (/^\$[^$\n]+\$$/.test(part)) {
        checkFormula(ctx, part.slice(1, -1), false, line, poolFile);
      }
    }
  }
}

function visitStrings(value: unknown, visit: (text: string) => void): void {
  if (typeof value === 'string') { visit(value); return; }
  if (Array.isArray(value)) { for (const item of value) visitStrings(item, visit); return; }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) visitStrings(item, visit);
  }
}
