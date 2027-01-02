import { pyIsSpace, pyStrip } from './text.ts';

/** Python 的 `sorted()` 按**码位**比较；JS 的 `<` 按 UTF-16 码元，增补平面字符会分叉。 */
export function cmpCodePoints(a: string, b: string): number {
  const left = [...a];
  const right = [...b];
  const n = Math.min(left.length, right.length);
  for (let i = 0; i < n; i++) {
    const x = left[i].codePointAt(0) as number;
    const y = right[i].codePointAt(0) as number;
    if (x !== y) return x < y ? -1 : 1;
  }
  return left.length - right.length;
}

/** 把 HTML 注释换成**等长空格**：只用于按位置判断，下标与原文本一一对应。 */
export function maskComments(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, (match) => ' '.repeat(match.length));
}

/* ── 词汇表 ─────────────────────────────────────────────────────────────── */

/** `:::` 指令名：**10 个**（前 9 个照迁移前的 Python 渲染器:74；`code` 是新增的框内解释槽）。 */
export const DIRECTIVES = [
  'practice', 'quiz', 'figure', 'svg', 'code', 'tip', 'warn', 'note', 'resources', 'related', 'interactive',
] as const;

/** 块里还能写普通块的指令（其余指令的块内是字段或原文，不是 Markdown）。 */
export const CONTAINER_DIRECTIVES = ['practice', 'tip', 'warn', 'note'] as const;

/** 上色档的语言标签（13 个）：写进代码围栏里算合法（`isKnownLang` 认它）。
 *
 *  名单的来历是迁移前那份主题文件里的 `var LANGS`——那份文件随静态渲染一起退役了，
 *  所以这里不再有「必须与某份主题逐个相等」的对账对象。它今天只回答「认不认这个标签」；
 *  怎么显示由阅读端定（`client/src/` 把标签写在代码块顶上，不做着色）。 */
export const COLORED_LANGS = [
  'cpp', 'sh', 'bash', 'shell', 'term', 'html', 'js', 'javascript',
  'ts', 'typescript', 'json', 'python', 'py',
] as const;

/** 接受、但按口径不属于上色档的语言标签（14 个）。 */
export const PLAIN_LANGS = [
  'text', 'plain', 'markdown', 'md', 'http', 'yaml', 'yml', 'toml',
  'sql', 'ini', 'diff', 'mermaid', 'powershell', 'java',
] as const;

/** front matter 只有这两个字段，写别的报错。 */
export const FRONT_KEYS = ['title', 'goal'] as const;

/** 节点标题建议 ≤16 字，超了只打一行提示（不影响退出码）。 */
export const TITLE_SOFT_LIMIT = 16;

/**
 * 「什么算 HTML 标签」的唯一名单（小写）：**完整**标准 HTML 元素表 + SVG 元素名。
 *
 * 两份逐字一致，由 `scripts/tests/test_core_format.mjs` 断言：这里的集合 =
 * `docs/规范/课件内容格式.md` §2 的名单（迁移前那份 Python 渲染器的 `HTML_TAG_NAMES`
 * 随引擎一起退役了，两边对账的关系还在，只是对面换成了文档）。
 * 改名单时两处同步。
 *
 * **加名字有硬边界**：两个形状正则捕获的名字都是 `[a-zA-Z][a-zA-Z0-9]*`，**不含连字符**，
 * 所以 `<syo-editor>` 这类自定义元素加多少名字都匹配不上——它只能做成 `:::` 指令。
 * 同理这里收的是**元素名**：MathML 内层元素名（`<mrow>`、`<mi>`）不在里面，写进正文当普通文字放行。
 */
export const HTML_TAG_NAMES: ReadonlySet<string> = new Set(`
    a abbr acronym address animate animatemotion animatetransform applet area article aside audio b
    base basefont bdi bdo bgsound big blink blockquote body br button canvas caption center circle
    cite clippath code col colgroup content data datalist dd defs del desc details dfn dialog dir
    div dl dt ellipse em embed feblend fecolormatrix fecomponenttransfer fecomposite
    feconvolvematrix fediffuselighting fedisplacementmap fedistantlight fedropshadow feflood fefunca
    fefuncb fefuncg fefuncr fegaussianblur feimage femerge femergenode femorphology fencedframe
    feoffset fepointlight fespecularlighting fespotlight fetile feturbulence fieldset figcaption
    figure filter font footer foreignobject form frame frameset g geolocation h1 h2 h3 h4 h5 h6 head
    header hgroup hr html i iframe image img input ins isindex kbd keygen label legend li line
    lineargradient link listing main map mark marker marquee mask math menu menuitem meta metadata
    meter mpath multicol nav nextid nobr noembed noframes noscript object ol optgroup option output
    p param path pattern picture plaintext polygon polyline pre progress q radialgradient rb rect rp
    rt rtc ruby s samp script search section select selectedcontent set shadow slot small source
    spacer span stop strike strong style sub summary sup svg switch symbol table tbody td template
    text textarea textpath tfoot th thead time title tr track tspan tt u ul use var video view wbr
    xmp
`.split(/\s+/).filter(Boolean));

/* ── 形状正则（沿用迁移时的 Python 口径） ─────────────────────────────────── */



export const UL_RE = /^- (\S.*)$/;
export const ORDERED_RE = /^\d+\. (\S.*)$/;
export const DIRECTIVE_RE = /^:::\s*([a-zA-Z][a-zA-Z0-9_-]*)\s*(.*)$/;
export const FIELD_RE = /^([a-z_]+):\s*(.*)$/;
export const LINK_ITEM_RE = /^-\s*\[([^\]]+)\]\(([^)\s]+)\)\s*(?:\|\s*(.*))?$/;
export const PLAIN_ITEM_RE = /^-\s*([^|]+?)\s*(?:\|\s*(.*))?$/;
export const LINK_RE = /\[([^\]]*)\]\(([^)\s]*)\)/;
export const HEADING_RE = /^(#{1,6})\s*(.*)$/;
export const HTML_TAG_RE = /^<\/?([a-zA-Z][a-zA-Z0-9]*)\b/;
export const TAG_SHAPE_RE = /<\/?([a-zA-Z][a-zA-Z0-9]*)(?=[\s/>])([\s/][^<>]*)?\/?>/;
export const ASCII_WORD_RE = /^[0-9A-Za-z]$/;
export const SEPARATOR_CELL_RE = /^:?-{3,}:?$/;
/** 段内换行要不要补空格：两侧都是中日韩文字与全角标点就直接相接（中文不用空格分词）。 */
const CJK_RE = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
/** 图片源不接受外链（与 `lessonfile.SCHEME_RE` 同一形状）。 */
export const SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:/;
/** `::: svg` 的收尾判定用的两条（按行拼接后匹配）。 */
export const SVG_OPEN_RE = /<svg(?=[\s/>])/;
export const SVG_CLOSE_RE = /<\/svg\s*>/;
export const SVG_SELF_CLOSE_RE = /<svg(?=[\s/>])[^<>]*\/>/;

/* ── 围栏（口径来自迁移前的 Python 内容格式解析器，三个脚本共用的唯一判定） ─────────── */

/** 这一行是围栏标记就回信息串（``` 之后那段，可能为空串），不是回 null。 */
export function fenceMarker(line: string): string | null {
  const stripped = String(line).trim();
  const FENCE = '```';
  if (!stripped.startsWith(FENCE)) return null;
  return stripped.slice(FENCE.length).trim();
}

// 下列扫描规则通过 reader-contract 同步到浏览器。行号均为从零开始的数组下标。
export function frontMatterEnd(lines: string[]) {
  if (!lines.length || pyStrip(lines[0]).replace(/^\ufeff/, '') !== '---') return 0;
  for (let i = 1; i < lines.length; i++) {
    if (pyStrip(lines[i]) === '---') return i;
  }
  return -1;
}

export function headerField(line: string) {
  const colon = line.indexOf(':');
  if (colon < 0) return null;
  return { key: pyStrip(line.slice(0, colon)), value: pyStrip(line.slice(colon + 1)) };
}

// 只记录边界和首个非法嵌套位置。校验端报告错误，阅读端仍能展示旧课。
export function scanDirectiveBody(lines: string[], start: number, end: number) {
  let nested = -1;
  let fenced = false;
  for (let i = start; i < end; i++) {
    const text = lines[i].trim();
    if (fenceMarker(text) !== null) fenced = !fenced;
    else if (!fenced && text === ':::') return { stop: i, nested };
    else if (!fenced && nested < 0 && DIRECTIVE_RE.test(text)) nested = i;
  }
  return { stop: end, nested };
}

/** 这一行会不会翻转围栏态（开与关都算）。 */
export function isFenceLine(line: string): boolean {
  return fenceMarker(line) !== null;
}

/** 语言标签认不认；空串算认（不写标签就让阅读端按内容猜）。 */
export function isKnownLang(lang: string): boolean {
  if (!lang) return true;
  return (COLORED_LANGS as readonly string[]).includes(lang)
    || (PLAIN_LANGS as readonly string[]).includes(lang);
}
/* ── 小工具 ─────────────────────────────────────────────────────────────── */

/** `text[index]` 是反引号时返回配对的收尾下标；落单（或内容为空）返回 null。
 *
 *  **code span 的唯一判定**：`renderInline()` 与行内 HTML 检查都走它。落单的反引号是普通
 *  字符、不开启 code 区——这条规则只写一份，免得两处漂移（曾经用「反引号奇偶」判定，
 *  于是段落里一个落单的反引号就把后面的 `<b>` 全遮住了）。 */
export function codeSpanEnd(text: string, start: number): number | null {
  const close = text.indexOf('`', start + 1);
  return close > start + 1 ? close : null;
}

/** `text[index]` 是 `$` 时返回配对收尾 `$` 的下标；不成立返回 null。
 *
 *  判据（避开散文里的美元号）：开 `$` 后面紧跟非空白、收 `$` 前面也是非空白、中间非空
 *  且不跨行。**注意**：`花了 $5 和 $10` 因此**报错**（文档原来写「按字面量处理」，
 *  那是文档错——已按实现改文档）。 */
export function mathClose(text: string, index: number): number | null {
  if (index + 1 >= text.length) return null;
  if (pyIsSpace(text[index + 1])) return null;
  const close = text.indexOf('$', index + 1);
  if (close <= index + 1) return null;
  if (pyIsSpace(text[close - 1]) || text[close - 1] === '\\') return null;
  if (text.slice(index + 1, close).includes('\n')) return null;
  return close;
}

/** 行首是**真 HTML 标签**时返回标签名，否则 null（与行内检查同查 `HTML_TAG_NAMES`）。 */
export function htmlBlockTag(stripped: string): string | null {
  const tag = HTML_TAG_RE.exec(stripped);
  if (tag && HTML_TAG_NAMES.has(tag[1].toLowerCase())) return tag[1];
  return null;
}

/** `text[index] == '<'`；是**真标签**就返回标签原文，否则 null。两条判据缺一不可。 */
export function tagShapeAt(text: string, index: number): string | null {
  if (index > 0 && ASCII_WORD_RE.test(text[index - 1])) return null;
  const match = TAG_SHAPE_RE.exec(text.slice(index));
  if (!match || match.index !== 0) return null;
  if (!HTML_TAG_NAMES.has(match[1].toLowerCase())) return null;
  return match[0];
}

export const SINGLE_BLOCK_MATH_RE = /^\$\$((?:(?!\$\$).)+)\$\$$/;

/** 多行块级公式起手：`$$` 独占一行，或行首 `$$` 紧跟首行公式且同行不含收尾 `$$`（如 `$$\begin{aligned}`）。 */
export function isMultiLineMathOpen(stripped: string): boolean {
  return stripped.startsWith('$$') && !stripped.slice(2).includes('$$');
}

export const LATEX_DELIMITER_MSG = '禁止使用 \\[…\\] 或 \\(…\\) 作为公式定界符——行内改用 $…$，块级改用独占行的 $$…$$';

const LATEX_MATH_CMD_RE = /\\[a-zA-Z]+/;
const LATEX_MATH_OP_RE = /[\^_=<>±×÷∑∫∏√≤≥≠≈∈∉⊂⊆∪∩→⇒⇔∀∃∞∂∇]|(?:\S\s*[+\-*/]\s*\S)/;
const LATEX_MATH_FUNC_RE = /\b[A-Za-z]\s*\([^)]+\)/;
const LATEX_MATH_SINGLE_VAR_RE = /^[A-Za-z](?:\s*,\s*[A-Za-z])*$/;
const LATEX_PLAIN_TEXT_RE = /^[\u4e00-\u9fff\s，。！？、：；“”‘’·…—\-0-9]+$/;

function looksLikeLatexMath(inner: string): boolean {
  const s = inner.trim();
  if (!s || /^\d+$/.test(s) || LATEX_PLAIN_TEXT_RE.test(s)) return false;
  return LATEX_MATH_CMD_RE.test(s) || LATEX_MATH_OP_RE.test(s)
    || LATEX_MATH_FUNC_RE.test(s) || LATEX_MATH_SINGLE_VAR_RE.test(s);
}

/** 查找配对的 `\]` 或 `\)`（跳过 `\\` 双反斜杠）。 */
function findLatexClose(text: string, from: number, closeChar: ']' | ')'): number {
  for (let i = from; i < text.length;) {
    if (text[i] === '\\' && i + 1 < text.length) {
      if (text[i + 1] === '\\') { i += 2; continue; }
      if (text[i + 1] === closeChar) return i;
      i += 2;
      continue;
    }
    i += 1;
  }
  return -1;
}

/**
 * 扫描普通文本中是否误用了 LaTeX 原生定界符 `\[…\]` 或 `\(…\)`（正文与题库共用）：
 *   · 自动跳过行内代码（`` `…` ``）、`\$`、`$$…$$` 与 `$…$` 内部（免疫 `\\[6pt]` 等合法写法）；
 *   · 跳过 `\\` 换行符后的 `[`；
 *   · 仅当内部呈数学特征（或多行块级 `\[…\]`）时报错，放过 `\[注\]`、`\(1\)`、`\[1\]`。
 */
export function findLatexDelimiterError(text: string): string | null {
  const len = text.length;
  for (let i = 0; i < len;) {
    const ch = text[i];
    if (ch === '`') {
      const close = codeSpanEnd(text, i);
      if (close !== null) { i = close + 1; continue; }
    }
    if (ch === '$' && text.startsWith('$$', i)) {
      const close = text.indexOf('$$', i + 2);
      if (close > i + 2) { i = close + 2; continue; }
    }
    if (ch === '$') {
      const close = mathClose(text, i);
      if (close !== null) { i = close + 1; continue; }
    }
    if (ch === '\\' && i + 1 < len) {
      const next = text[i + 1];
      if (next === '\\' || next === '$') { i += 2; continue; }
      if (next === '[' || next === '(') {
        const closeChar = next === '[' ? ']' : ')';
        const close = findLatexClose(text, i + 2, closeChar);
        if (close > i + 2) {
          const inner = text.slice(i + 2, close);
          const isMultiLineBlock = next === '[' && inner.includes('\n') && inner.trim().length > 0;
          if (isMultiLineBlock || looksLikeLatexMath(inner)) {
            return LATEX_DELIMITER_MSG;
          }
          i = close + 2;
          continue;
        }
      }
    }
    i += 1;
  }
  return null;
}

// 段落边界和块读取共用同一组起始标记。仅在块首成立的诊断由读取器处理。
export function blockOpening(text: string) {
  if (text.startsWith('#')) return 'heading';
  if (text.startsWith(':::')) return 'directive';
  if (text.startsWith('|')) return 'table';
  if (isFenceLine(text)) return 'fence';
  if (UL_RE.test(text) || ORDERED_RE.test(text)) return 'list';
  if (text.startsWith('$$')) {
    if (SINGLE_BLOCK_MATH_RE.test(text)) return 'formula';
    if (isMultiLineMathOpen(text)) return 'display';
  }
  if (text === '\\[') return 'legacy';
  if (text.startsWith('---')) return 'dash';
  if (/^(?:>|[+*] )/.test(text)) return 'unsupported';
  if (text.startsWith('<!--')) return 'comment';
  if (htmlBlockTag(text)) return 'html';
  return 'paragraph';
}

export function isBlockStart(stripped: string): boolean {
  return blockOpening(stripped) !== 'paragraph';
}

/** 段内换行：两侧都是中文就直接相接，否则按一个空格接（英文单词之间要空格）。 */
export function joinParagraph(parts: string[]): string {
  let text = parts[0];
  for (const part of parts.slice(1)) {
    const gap = CJK_RE.test(text[text.length - 1]) && CJK_RE.test(part[0]) ? '' : ' ';
    text += gap + part;
  }
  return text;
}

/** 管道表一行 → 单元格（`\|` 是转义字面竖线；`` `…` `` 与 `$…$` 内的 `|` 不切列）。 */
export function splitCells(row: string): string[] {
  return splitPipeCells(row, codeSpanEnd, mathClose);
}

// 分隔、转义与空列行为共用。旧阅读端对不规范的行内标记仍按宽松模式显示。
export function splitPipeCells(row: string, codeEnd: typeof codeSpanEnd, formulaEnd: typeof mathClose): string[] {
  let text = row.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  const cells: string[] = [];
  let buf = '';
  for (let index = 0; index < text.length;) {
    const char = text[index];
    if (char === '\\' && index + 1 < text.length && text[index + 1] === '|') {
      buf += '|';
      index += 2;
      continue;
    }
    if (char === '\\' && index + 1 < text.length && text[index + 1] === '$') {
      buf += '\\$';
      index += 2;
      continue;
    }
    if (char === '`') {
      const close = codeEnd(text, index);
      if (close !== null) {
        buf += text.slice(index, close + 1);
        index = close + 1;
        continue;
      }
    }
    if (char === '$') {
      const close = formulaEnd(text, index);
      if (close !== null) {
        buf += text.slice(index, close + 1);
        index = close + 1;
        continue;
      }
    }
    if (char === '|') {
      cells.push(buf.trim());
      buf = '';
      index += 1;
      continue;
    }
    buf += char;
    index += 1;
  }
  cells.push(buf.trim());
  return cells;
}

/** 图片源去掉 query/fragment 并做百分号解码（对齐 Python 的 `unquote(src.split('#')[0]…)`）。
 *
 *  `decodeURIComponent` 遇到坏转义会抛，Python 的 `unquote` 是原样留下——所以自己解。 */
export function decodeImageSrc(src: string): string {
  const bare = src.split('#', 1)[0].split('?', 1)[0];
  return bare.replace(/(?:%[0-9A-Fa-f]{2})+/g, (match) => {
    const bytes: number[] = [];
    for (let index = 0; index < match.length; index += 3) {
      bytes.push(Number.parseInt(match.slice(index + 1, index + 3), 16));
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
    } catch {
      return match; // 坏转义：Python 的 unquote 也是原样留下，不抛
    }
  });
}

/** Python 的 `repr()` 只在这两条错误信息里用得到：单引号包裹，内部单引号反斜杠转义。 */
export function pyRepr(text: string): string {
  return `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}
