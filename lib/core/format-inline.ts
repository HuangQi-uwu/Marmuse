import type { LessonCtx } from './format-types.ts';
import { codeSpanEnd, tagShapeAt, pyRepr, findLatexDelimiterError, mathClose, LINK_RE } from './format-lex.ts';
import { pyIsSpace } from './text.ts';
import { checkFormula } from './format-types.ts';
import { allowedLink } from './format-directives.ts';

export function checkInlineHtml(text: string, line: number, where: string, ctx: LessonCtx): void {
  let commentAt = -1; let tagFirst: string | null = null;
  let tagCount = 0; let i = 0;
  while (i < text.length) {
    const tickEnd = text[i] === '`' ? codeSpanEnd(text, i) : null;
    if (tickEnd !== null) { i = tickEnd + 1; continue; }
    if (text.startsWith('<!--', i)) { if (commentAt < 0) commentAt = i; i += 1; continue; }
    const tag = text[i] === '<' ? tagShapeAt(text, i) : null;
    if (tag !== null) { tagCount += 1; if (tagFirst === null) tagFirst = tag; }
    i += 1;
  }
  if (commentAt >= 0) {
    ctx.problems.add(ctx.file, line, '内容文件不写 HTML 注释（' + where + '，第 ' + (commentAt + 1) + ' 个字符处读到 <!--）——那是手写时代留「题目位置」的写法，现在题目位置写 `::: quiz <层级> 锚点：…`，说明写进正文', 'html-comment');
  }
  if (tagFirst !== null) {
    const more = tagCount > 1 ? '（这一段还有 ' + (tagCount - 1) + ' 处）' : '';
    ctx.problems.add(ctx.file, line, '不写 HTML（' + where + '）：读到 ' + pyRepr(tagFirst) + more + '——内容文件写的是教学内容、不是标记：粗体写 `**…**`。要在页面里展示 HTML 本身，把那段放进 ``` 围栏（短片段也可以用反引号，如 `` `' + tagFirst + '` ``）', 'html-inline');
  }
}

export function checkInline(text: string, line: number, ctx: LessonCtx, checkHtml = true): void {
  if (checkHtml) {
    checkInlineHtml(text, line, '正文', ctx);
    const legacy = findLatexDelimiterError(text);
    if (legacy !== null) ctx.problems.add(ctx.file, line, legacy, 'math-legacy-delimiter');
  }
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const tickEnd = ch === '`' ? codeSpanEnd(text, i) : null;
    if (tickEnd !== null) { i = tickEnd + 1; continue; }
    if (text.startsWith('**', i)) {
      const close = text.indexOf('**', i + 2);
      if (close > i + 2) { checkInline(text.slice(i + 2, close), line, ctx, false); i = close + 2; continue; }
    } else if (ch === '*') {
      const close = text.indexOf('*', i + 1);
      if (close > i + 1 && !pyIsSpace(text[i + 1]) && !pyIsSpace(text[close - 1])) { checkInline(text.slice(i + 1, close), line, ctx, false); i = close + 1; continue; }
    }
    if (ch === '^' || ch === '~') {
      const close = text.indexOf(ch, i + 1);
      const inner = close > i + 1 ? text.slice(i + 1, close) : '';
      if (close > i + 1 && !Array.from(inner).some(pyIsSpace)) { checkInline(inner, line, ctx, false); i = close + 1; continue; }
    }
    if (ch === '\\' && text[i + 1] === '$') { i += 2; continue; }
    if (text.startsWith('$$', i)) {
      const close = text.indexOf('$$', i + 2);
      if (close > i + 2) {
        ctx.math.value = true;
        ctx.problems.add(ctx.file, line, '块级公式 `$$…$$` 必须独占一行——行内请改用 `$…$`，或单独起行写 `$$…$$`', 'math-block-inline');
        checkFormula(ctx, text.slice(i + 2, close).trim(), true, line);
        i = close + 2; continue;
      }
      ctx.problems.add(ctx.file, line, '块级公式 `$$…$$` 没有收尾——补上收尾的 `$$`', 'math-block-unterminated');
      i += 2; continue;
    }
    if (ch === '$') {
      const close = mathClose(text, i);
      if (close !== null) {
        ctx.math.value = true;
        checkFormula(ctx, text.slice(i + 1, close), false, line);
        i = close + 1; continue;
      }
      if (i + 1 < text.length && !pyIsSpace(text[i + 1])) {
        ctx.problems.add(ctx.file, line, '行内公式 `$…$` 没有收尾——补上收尾的 `$`；正文里真要写美元号就写成 `\\$`', 'math-unterminated');
      }
      i += 1; continue;
    }
    if (ch === '[') {
      const match = LINK_RE.exec(text.slice(i));
      if (match !== null && match.index === 0) {
        if (!allowedLink(match[2])) ctx.problems.add(ctx.file, line, '链接协议不受支持', 'link-scheme');
        checkInline(match[1], line, ctx, false);
        i += match[0].length; continue;
      }
    }
    i += 1;
  }
}
