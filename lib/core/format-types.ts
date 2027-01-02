/* ── 错误 ───────────────────────────────────────────────────────────────── */

export const ERROR_CODES = [
  'front-matter-missing', 'front-matter-unterminated', 'front-matter-unknown-field',
  'front-matter-empty-value', 'front-matter-missing-field', 'front-matter-bad-line',
  'title-mismatch',
  'heading-level', 'heading-empty', 'indented-block',
  'fence-unterminated', 'fence-unknown-lang',
  'table-separator-missing', 'table-cell-count', 'table-separator-cell',
  'list-indent', 'unknown-block', 'html-block', 'html-inline', 'html-comment',
  'math-unterminated', 'math-block-unterminated', 'math-syntax', 'math-unavailable',
  'math-legacy-delimiter', 'math-block-inline',
  'unknown-directive', 'directive-unterminated', 'directive-nested', 'interactive-invalid', 'interactive-duplicate', 'stray-colons',
  'link-scheme', 'practice-args', 'quiz-args', 'quiz-level', 'quiz-body',
  'figure-missing-alt', 'figure-body', 'figure-src',
  'svg-args', 'svg-body', 'svg-no-open', 'svg-no-close',
  // `::: code` 的框内解释槽。三条都指向**出问题那一行**（指令头或字段行）
  'code-lang', 'code-body', 'code-field',
  'links-item', 'links-empty', 'stray-empty-reason',
  'anchor-missing', 'anchor-duplicate', 'anchor-ambiguous', 'anchor-stale',
  // 起没有 `pool-missing`：题库文件确证不在是**待对账提示**，不再是错误码
  'pool-orphan', 'pool-shape', 'pool-json', 'pool-unused',
  // 题库里每道题的题型结论（词表与字段要求在 lib/core/rules.ts）；行号指向那道题在 JSON 里的位置
  'pool-unknown-kind', 'pool-ambiguous', 'pool-missing-field',
] as const;
export type FormatErrorCode = (typeof ERROR_CODES)[number];

/** 一条问题：`file:line <message>`，line 从 1 起（对齐 `render_lesson.Problems.add`）。 */
export interface FormatError {
  /** 调用方注入的文件名/相对路径；解析层不解析它 */
  file: string;
  /** 1 起；整体性问题（例如题库缺文件）用 1 */
  line: number;
  message: string;
  code: FormatErrorCode;
}

/** 软提示：`提示: …` 那一类，**不影响**「有没有错」。 */
export interface FormatNote {
  file: string;
  line: number;
  message: string;
}

/** 报错与提示两个收集器；同一条只留一次（对齐 `Problems` 的去重）。 */
export class FormatProblems {
  readonly errors: FormatError[] = [];
  readonly notes: FormatNote[] = [];
  readonly #seen = new Set<string>();

  add(file: string, line: number, message: string, code: FormatErrorCode): void {
    const where = Number.isFinite(line) ? Math.max(Math.trunc(line), 1) : 1;
    const key = `${file}\n${where}\n${message}`;
    if (this.#seen.has(key)) return; // 同一处在不同层级被查到时不重复报
    this.#seen.add(key);
    this.errors.push({ file, line: where, message, code });
  }

  note(file: string, line: number, message: string): void {
    this.notes.push({ file, line, message });
  }

  /** 有问题时按 Python 的格式逐条打印（调用方决定打到哪）。 */
  report(): string[] {
    return this.errors.map((item) => `${item.file}:${item.line} ${item.message}`);
  }
}

/** null 表示合法，字符串是公式错误，环境故障单独阻断。 */
export type MathCheck = (tex: string, displayMode: boolean) => null | string | { unavailable: string };

/** 解析与校验上下文：文件、报错/提示入口、以及正文是否含数学式。 */
export interface LessonCtx {
  file: string;
  problems: FormatProblems;
  /** 这一页有没有数学式 */
  math: { value: boolean };
  /** 可选：真排版校验钩子（由调用方注入随包 KaTeX，纯函数域自身不碰文件系统） */
  checkMath?: MathCheck;
}

export function makeCtx(
  file: string,
  checkMath?: MathCheck,
): LessonCtx {
  return { file, problems: new FormatProblems(), math: { value: false }, ...(checkMath ? { checkMath } : {}) };
}

export function checkFormula(ctx: LessonCtx, tex: string, display: boolean, line: number, poolFile?: string) {
  const issue = ctx.checkMath?.(tex, display);
  if (!issue) return;
  const file = poolFile ?? ctx.file;
  if (typeof issue === 'string') {
    const label = (poolFile ? '题库' : '') + (display ? '块级' : '行内');
    ctx.problems.add(file, line, label + '公式渲染失败（KaTeX）：' + issue, 'math-syntax');
  } else {
    ctx.problems.add(file, line, issue.unavailable, 'math-unavailable');
    // 本课的后续公式沿用同一故障，下一次校验重新加载。
    ctx.checkMath = () => issue;
  }
}

/* ── 块树（纯数据，可直接 JSON 化） ─────────────────────────────────────── */

export interface ListItem<D = BlockDatum> {
  text: string;
  /** 子列表是**一个**块（与 Python 的 `item['children']` 同构），不是块列表 */
  children: Block<D> | null;
  line: number;
}

/** 除列表外的叶子块数据：列表要靠 `items` 递归回 `Block`，所以拆出来单独命名。 */
export type BlockDatum =
  | { kind: 'h2' | 'h3'; text: string; line: number }
  | { kind: 'p'; text: string; line: number }
  | { kind: 'code'; lang: string; text: string; line: number }
  | { kind: 'table'; header: string[]; rows: string[][]; line: number }
  | { kind: 'directive'; name: 'interactive'; id: string; line: number } | PracticeBlock | QuizBlock | FigureBlock | SvgBlock | CodeBlock | CardBlock | LinksBlock;

export type Block<D = BlockDatum> =
  | D
  | { kind: 'ul' | 'ol'; items: ListItem<D>[]; line: number };

export interface PracticeBlock {
  kind: 'directive'; name: 'practice';
  level: string; title: string; body: Block[]; line: number;
}

export interface QuizBlock {
  kind: 'directive'; name: 'quiz';
  level: string; anchor: string; empty_reason: string | null; line: number;
}

export interface FigureBlock {
  kind: 'directive'; name: 'figure';
  src: string; alt: string; caption: string; line: number;
  alt_line: number; caption_line: number;
}

export interface SvgBlock {
  kind: 'directive'; name: 'svg';
  alt: string; caption: string; raw: string; line: number;
  alt_line: number; caption_line: number;
}

/** `::: code <语言>`：与围栏同一个代码块，另加两个**框内**字段位。
 *
 *  围栏（```` ```term ````）保持原样——它没有字段位，解释只能写在框外；这一条是它的字段版。
 *  两份的原文语义逐字相同：`text` 原样保留（缩进、空行、行首 `#` / `:::` 都不动）。 */
export interface CodeBlock {
  kind: 'directive'; name: 'code';
  lang: string; text: string; alt: string; caption: string; line: number;
  alt_line: number; caption_line: number;
}

export interface CardBlock {
  kind: 'directive'; name: 'tip' | 'warn' | 'note';
  title: string; body: Block[]; line: number;
}

export interface LinkItem { title: string; href: string; meta: string; line: number }

export interface LinksBlock {
  kind: 'directive'; name: 'resources' | 'related';
  items: LinkItem[]; line: number;
}

export interface FrontMatter {
  title: string; goal: string;
  titleLine: number; goalLine: number;
}
