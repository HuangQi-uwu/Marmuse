import type { LessonCtx, Block, ListItem, CardBlock } from './format-types.ts';
import {
  scanDirectiveBody, HEADING_RE, isFenceLine, UL_RE, ORDERED_RE, htmlBlockTag, blockOpening, LATEX_DELIMITER_MSG,
  isBlockStart, joinParagraph, fenceMarker, isKnownLang, COLORED_LANGS, PLAIN_LANGS, splitCells,
  SEPARATOR_CELL_RE, pyRepr, DIRECTIVE_RE, DIRECTIVES, CONTAINER_DIRECTIVES,
} from './format-lex.ts';
import { rejectStrayEmptyReason, buildPractice, buildQuiz, buildLinks } from './format-directives.ts';
import { buildFigure, buildSvg, buildCode } from './format-media.ts';

interface ParsedBlock { block: Block | null; next: number }

function readDisplay(lines: string[], start: number, end: number, ctx: LessonCtx): ParsedBlock {
  const line = start + 1;
  const first = lines[start].trim().slice(2);
  const body = first ? [first] : [];
  for (let i = start + 1; i < end; i++) {
    const source = lines[i];
    const delimiter = source.indexOf('$$');
    if (delimiter < 0) {
      body.push(source);
      continue;
    }
    if (source.slice(delimiter + 2).trim()) {
      ctx.problems.add(ctx.file, i + 1, '块级公式 `$$…$$` 必须独占一行——行内请改用 `$…$`，或单独起行写 `$$…$$`', 'math-block-inline');
      return { block: null, next: i + 1 };
    }
    const last = source.slice(0, delimiter);
    if (last.trim()) body.push(last);
    return { block: { kind: 'p', text: '$$\n' + body.join('\n') + '\n$$', line }, next: i + 1 };
  }
  ctx.problems.add(ctx.file, line, '块级公式 `$$…$$` 没有收尾——补上收尾的 `$$`', 'math-block-unterminated');
  return { block: null, next: end };
}

function readBlock(lines: string[], index: number, end: number, ctx: LessonCtx): ParsedBlock {
  const { file, problems } = ctx;
  const line = index + 1;
  const raw = lines[index];
  const text = raw.trim();
  const skip = { block: null, next: line };
  if (!text) return skip;
  if (/^[ \t]/.test(raw)) {
    problems.add(file, line, '块级内容顶格写（只有列表嵌套才缩进 2 空格）', 'indented-block');
    return skip;
  }
  switch (blockOpening(text)) {
    case 'fence': return parseFence(lines, index, end, ctx);
    case 'directive': return parseDirective(lines, index, end, ctx);
    case 'list': return parseList(lines, index, end, ctx);
    case 'table': return parseTable(lines, index, end, ctx);
    case 'display': return readDisplay(lines, index, end, ctx);
    case 'formula': return { block: { kind: 'p', text, line }, next: line };
    case 'heading': {
      const heading = HEADING_RE.exec(text);
      if (!heading) break;
      const level = heading[1].length;
      const title = heading[2].trim();
      if (level === 1) {
        problems.add(file, line, '这一行被当成一级标题（' + text.slice(0, 24) + '…）：内容格式只有 ## 与 ###。'
          + '如果这是代码（#include / #define 这类），请放进 ``` 围栏；要分节就写 ## 标题', 'heading-level');
      } else if (level > 3) {
        problems.add(file, line, '标题只支持 ## 与 ###（四级及以下没有组件）', 'heading-level');
      } else if (!title) {
        problems.add(file, line, heading[1] + ' 后面要写标题文字', 'heading-empty');
      } else {
        if (level === 2 && [...title].length > 14) problems.note(file, line, '二级标题超过 14 字，建议缩短。');
        return { block: { kind: level === 2 ? 'h2' : 'h3', text: title, line }, next: line };
      }
      return skip;
    }
    case 'unsupported':
      problems.add(file, line, '认不出的块语法：无序列表写 `- 项`，引用块本格式不支持', 'unknown-block');
      return skip;
    case 'html':
      problems.add(file, line, '内容文件不写 HTML（读到 <' + htmlBlockTag(text) + '>）：用内容格式的块与行内语法，HTML 由渲染器产出', 'html-block');
      return skip;
    case 'comment':
      problems.add(file, line, '内容文件不写 HTML 注释：要留话就给出题角色或写进正文', 'html-comment');
      return skip;
  }
  if (['---', '***', '___'].includes(text)) {
    problems.add(file, line, '内容格式没有分隔线：要分节就写 ## 标题', 'unknown-block');
    return skip;
  }
  if (text.startsWith('\\[') && !text.includes('\\]')) {
    let next = line;
    while (next < end && !lines[next].includes('\\]')) next++;
    if (text === '\\[' || next < end) {
      problems.add(file, line, LATEX_DELIMITER_MSG, 'math-legacy-delimiter');
      return { block: null, next: Math.min(next + 1, end) };
    }
  }

  const paragraph = [text];
  let next = line;
  while (next < end) {
    const continuation = lines[next].trim();
    if (!continuation || /^[ \t]/.test(lines[next]) || isBlockStart(continuation)) break;
    paragraph.push(continuation);
    next++;
  }
  return { block: { kind: 'p', text: joinParagraph(paragraph), line }, next };
}

// 每个读取器都返回下一个未消费的位置。嵌套指令传入自己的结束行，不能越过父块。
export function parseBlocks(lines: string[], start: number, end: number, ctx: LessonCtx) {
  const blocks: Block[] = [];
  let next = start;
  while (next < end) {
    const result = readBlock(lines, next, end, ctx);
    if (result.block) blocks.push(result.block);
    next = result.next;
  }
  return { blocks, next };
}

/** ``` 围栏 → 代码块（块内原文逐字保留，收尾按 strip() 判）。 */
export function parseFence(
  lines: string[], index: number, end: number, ctx: LessonCtx,
): { block: Block | null; next: number } {
  const { file, problems } = ctx;
  const language = fenceMarker(lines[index]) ?? '';
  if (!isKnownLang(language)) {
    problems.add(file, index + 1,
      `不认识的语言标签 \`${language}\`——会着色的写 `
      + `${COLORED_LANGS.join(' / ')}；不上色写 text`
      + `（${PLAIN_LANGS.slice(1).join(' / ')} 也认），`
      + '或者干脆不写语言标签（阅读端按内容猜）', 'fence-unknown-lang');
  }
  const body: string[] = [];
  let cursor = index + 1;
  while (cursor < end && !isFenceLine(lines[cursor])) {
    body.push(lines[cursor]);
    cursor += 1;
  }
  if (cursor >= end) {
    problems.add(file, index + 1, '代码围栏没有闭合（块尾补一行 ```）', 'fence-unterminated');
    return { block: null, next: end };
  }
  return {
    block: { kind: 'code', lang: language, text: body.join('\n'), line: index + 1 },
    next: cursor + 1,
  };
}

/** 列表 → 一层 items；缩进 2 格的行是上一层最后一项的子列表。 */
export function parseList(
  lines: string[], index: number, end: number, ctx: LessonCtx, indent = 0,
): { block: Block; next: number } {
  const { file, problems } = ctx;
  const ordered = ORDERED_RE.test(lines[index].trim());
  const marker = ordered ? ORDERED_RE : UL_RE;
  const items: ListItem[] = [];
  const lineNo = index + 1;
  while (index < end) {
    const raw = lines[index];
    const stripped = raw.trim();
    if (!stripped) break;
    const lead = raw.length - raw.replace(/^ +/, '').length;
    if (lead < indent) break;
    if (lead > indent) {
      problems.add(file, index + 1, `列表嵌套只缩进 2 空格（这一行缩进了 ${lead} 格）`, 'list-indent');
      index += 1;
      continue;
    }
    const match = marker.exec(stripped);
    if (!match) break;
    const item: ListItem = { text: match[1], children: null, line: index + 1 };
    index += 1;
    if (index < end) {
      const follow = lines[index];
      const followLead = follow.length - follow.replace(/^ +/, '').length;
      if (follow.trim() && followLead === indent + 2
          && (UL_RE.test(follow.trim()) || ORDERED_RE.test(follow.trim()))) {
        const child = parseList(lines, index, end, ctx, indent + 2);
        item.children = child.block as unknown as Block;   // 与 Python 的 block dict 同构
        index = child.next;
      }
    }
    items.push(item);
  }
  return { block: { kind: ordered ? 'ol' : 'ul', items, line: lineNo }, next: index };
}

/** 管道表：第二行必须是分隔行（格子数与表头一致、每格都是 `---` 形状）；各行列数也要一致。 */
export function parseTable(
  lines: string[], index: number, end: number, ctx: LessonCtx,
): { block: Block | null; next: number } {
  const { file, problems } = ctx;
  const rows: string[] = [];
  let cursor = index;
  while (cursor < end && lines[cursor].trim().startsWith('|')) {
    rows.push(lines[cursor]);
    cursor += 1;
  }
  const lineNo = index + 1;
  if (rows.length < 2) {
    problems.add(file, lineNo, '表格第二行必须是分隔行（| --- | --- |），第一行是表头',
      'table-separator-missing');
    return { block: null, next: cursor };
  }
  const header = splitCells(rows[0]);
  const separator = splitCells(rows[1]);
  if (separator.length !== header.length) {
    problems.add(file, lineNo + 1,
      `表格分隔行有 ${separator.length} 格，表头是 ${header.length} 格——`
      + '两行的格子数必须一样（如 `| --- | --- |`）', 'table-cell-count');
    return { block: null, next: cursor };
  }
  const bad = separator.filter((cell) => !SEPARATOR_CELL_RE.test(cell));
  if (bad.length > 0) {
    const shown = bad.map((cell) => (cell === '' ? '空的一格' : pyRepr(cell))).join('、');
    problems.add(file, lineNo + 1,
      `表格分隔行的每一格都要写成 ---（现在是 ${shown}）——`
      + '这一行只标明哪几列，不写内容', 'table-separator-cell');
    return { block: null, next: cursor };
  }
  const body: string[][] = [];
  for (let offset = 2; offset < rows.length; offset++) {
    const cells = splitCells(rows[offset]);
    if (cells.length !== header.length) {
      problems.add(file, lineNo + offset,
        `表格这一行有 ${cells.length} 格，表头是 ${header.length} 格`
        + '（单元格里的竖线写成 \\|）', 'table-cell-count');
      continue;
    }
    body.push(cells);
  }
  return { block: { kind: 'table', header, rows: body, line: lineNo }, next: cursor };
}

/* ── `:::` 指令 ─────────────────────────────────────────────────────────── */

/** `::: <名字> [参数]` … `:::` —— 认不出的名字/写法都带行号报错。 */
export function parseDirective(
  lines: string[], index: number, end: number, ctx: LessonCtx,
): { block: Block | null; next: number } {
  const { file, problems } = ctx;
  const stripped = lines[index].trim();
  const lineNo = index + 1;
  if (stripped === ':::') {
    problems.add(file, lineNo, '多出来的 :::（没有对应的指令开始）', 'stray-colons');
    return { block: null, next: index + 1 };
  }
  const match = DIRECTIVE_RE.exec(stripped);
  if (!match) {
    problems.add(file, lineNo, '指令写法是 ::: <名字> [参数]（这一行认不出）', 'unknown-directive');
    return { block: null, next: index + 1 };
  }
  const name = match[1];
  const args = match[2].trim();
  const known = (DIRECTIVES as readonly string[]).includes(name);
  if (!known) {
    problems.add(file, lineNo,
      `未知指令 ::: ${name}（可用：${DIRECTIVES.join('、')}）`, 'unknown-directive');
  }

  const { stop: cursor, nested } = scanDirectiveBody(lines, index + 1, end);
  if (nested >= 0) {
    problems.add(file, nested + 1,
      `指令块不能嵌套（::: ${name} 里又开了一个指令）——把一个块拆成两个平级的块`,
      'directive-nested');
  }
  let bodyEnd: number;
  let nextIndex: number;
  if (cursor >= end) {
    problems.add(file, lineNo, `指令 ::: ${name} 没有闭合（块尾补一行 :::）`, 'directive-unterminated');
    bodyEnd = end;
    nextIndex = end;
  } else {
    bodyEnd = cursor;
    nextIndex = cursor + 1;
  }
  if (!known) return { block: null, next: nextIndex };

  if (name !== 'quiz') rejectStrayEmptyReason(name, lines, index + 1, bodyEnd, ctx);

  if ((CONTAINER_DIRECTIVES as readonly string[]).includes(name)) {
    const { blocks: body } = parseBlocks(lines, index + 1, bodyEnd, ctx);
    if (name === 'practice') {
      return { block: buildPractice(args, body, lineNo, ctx), next: nextIndex };
    }
    return {
      block: { kind: 'directive', name: name as CardBlock['name'], title: args, body, line: lineNo },
      next: nextIndex,
    };
  }

  if (name === 'quiz') {
    return { block: buildQuiz(args, lines, index + 1, bodyEnd, lineNo, ctx), next: nextIndex };
  }
  if (name === 'interactive') {
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(args) || lines.slice(index + 1, bodyEnd).some(line => line.trim())) {
      problems.add(file, lineNo, '交互块只写 ::: interactive 组件名 和结束行，名称用小写字母开头，可含数字和连字符。', 'interactive-invalid');
      return { block: null, next: nextIndex };
    }
    return { block: { kind: 'directive', name: 'interactive', id: args, line: lineNo }, next: nextIndex };
  }
  if (name === 'figure') {
    return { block: buildFigure(args, lines, index + 1, bodyEnd, lineNo, ctx), next: nextIndex };
  }
  if (name === 'svg') {
    return { block: buildSvg(args, lines, index + 1, bodyEnd, lineNo, ctx), next: nextIndex };
  }
  if (name === 'code') {
    return { block: buildCode(args, lines, index + 1, bodyEnd, lineNo, ctx), next: nextIndex };
  }
  return { block: buildLinks(name, lines, index + 1, bodyEnd, lineNo, ctx), next: nextIndex };
}
