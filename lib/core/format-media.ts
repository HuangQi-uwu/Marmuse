import type { LessonCtx, FigureBlock, SvgBlock, CodeBlock } from './format-types.ts';
import { FIELD_RE, maskComments, SVG_OPEN_RE, SVG_CLOSE_RE, SVG_SELF_CLOSE_RE,
  isKnownLang, COLORED_LANGS, PLAIN_LANGS, decodeImageSrc, SCHEME_RE } from './format-lex.ts';
import { pyStrip } from './text.ts';

type Field = { key: 'alt' | 'caption'; value: string };

const readField = (line: string): Field | null => {
  const match = FIELD_RE.exec(line.trim());
  const key = match?.[1];
  return key === 'alt' || key === 'caption' ? { key, value: pyStrip(match?.[2] ?? '') } : null;
};
const report = (ctx: LessonCtx, line: number, message: string, code: Parameters<LessonCtx['problems']['add']>[3]): void => {
  ctx.problems.add(ctx.file, line, message, code);
};

export function buildFigure(args: string, lines: string[], start: number, end: number, lineNo: number, ctx: LessonCtx): FigureBlock | null {
  if (args === '') {
    report(ctx, lineNo, '写法是 ::: figure <相对路径>（图从科目图片库 assets/img/pool/ 挑）', 'figure-body');
    return null;
  }
  let alt = '', caption = '', altLine = lineNo, captionLine = lineNo;
  for (let i = start; i < end; i += 1) {
    const line = lines[i] ?? '';
    if (line.trim() === '') continue;
    const field = readField(line);
    if (!field) { report(ctx, i + 1, '::: figure 的块里只写 alt: 与 caption: 两行', 'figure-body'); continue; }
    if (field.key === 'alt') { alt = field.value; altLine = i + 1; }
    else { caption = field.value; captionLine = i + 1; }
  }
  if (alt === '') report(ctx, lineNo, '::: figure 缺 alt:（裂图时读屏软件与学生都只剩空白）', 'figure-missing-alt');
  return { kind: 'directive', name: 'figure', src: args, alt, caption, line: lineNo, alt_line: altLine, caption_line: captionLine };
}

export function buildSvg(args: string, lines: string[], start: number, end: number, lineNo: number, ctx: LessonCtx): SvgBlock {
  if (args !== '') report(ctx, lineNo, '::: svg 不带参数：说明写在块里的 alt: / caption: 两行', 'svg-args');
  let alt = '', caption = '', altLine = lineNo, captionLine = lineNo, rawStart = end;
  for (let i = start; i < end; i += 1) {
    const line = lines[i] ?? '';
    if (line.trim() === '') continue;
    const field = readField(line);
    if (field) {
      if (field.key === 'alt') { alt = field.value; altLine = i + 1; }
      else { caption = field.value; captionLine = i + 1; }
      continue;
    }
    if (!line.trim().startsWith('<')) {
      report(ctx, i + 1, '::: svg 的块里先写 alt:/caption:，接着是 <svg>…</svg> 原文（这一行都不是）', 'svg-body');
      continue;
    }
    rawStart = i;
    break;
  }
  const raw = rawStart === end ? '' : lines.slice(rawStart, end).join('\n');
  const masked = maskComments(raw);
  if (!SVG_OPEN_RE.test(masked)) report(ctx, lineNo, '::: svg 块里没有 <svg>…</svg> 原文（内联图直接贴进来）', 'svg-no-open');
  else if (!SVG_CLOSE_RE.test(masked) && !SVG_SELF_CLOSE_RE.test(masked)) {
    report(ctx, lineNo, '::: svg 块里的 <svg> 没有 </svg> 收尾（原样透传前先补全，否则页面结构会从这里断掉；自闭合的 <svg/> 也算收尾）', 'svg-no-close');
  }
  return { kind: 'directive', name: 'svg', alt, caption, raw, line: lineNo, alt_line: altLine, caption_line: captionLine };
}

export function buildCode(args: string, lines: string[], start: number, end: number, lineNo: number, ctx: LessonCtx): CodeBlock {
  const lang = pyStrip(args);
  if (!isKnownLang(lang)) {
    const message = /(?:^|\s)(?:alt|caption):/.test(lang)
      ? `::: code 后面只写一个语言标签，alt: / caption: 写在块里的单独两行（现在是 \`${lang}\`）`
      : `::: code 后面只写一个语言标签（如 \`::: code term\`），现在是 \`${lang}\`——不认识的语言标签。会着色的写 ${COLORED_LANGS.join(' / ')}；不上色写 text（${PLAIN_LANGS.slice(1).join(' / ')} 也认），或者干脆不写语言标签（阅读端按内容猜）`;
    report(ctx, lineNo, message, 'code-lang');
  }
  let alt = '', caption = '', altLine = lineNo, captionLine = lineNo, textStart = end;
  for (let i = start; i < end; i += 1) {
    const line = lines[i] ?? '';
    if (line.trim() === '') continue;
    const field = readField(line);
    if (!field) { textStart = i; break; }
    if (field.key === 'alt') altLine = i + 1;
    else captionLine = i + 1;
    if (field.value === '') {
      report(ctx, i + 1, `::: code 的 ${field.key}: 后面没写内容——写一句，或者把这一行删掉`, 'code-field');
      continue;
    }
    if (field.key === 'alt') alt = field.value;
    else caption = field.value;
  }
  const text = textStart === end ? '' : lines.slice(textStart, end).join('\n');
  if (textStart === end) report(ctx, lineNo, '::: code 块里没有代码原文——字段行之后写原文（只想留个位置就先别开这个块）', 'code-body');
  return { kind: 'directive', name: 'code', lang, text, alt, caption, line: lineNo, alt_line: altLine, caption_line: captionLine };
}

export function figureSrcProblem(src: string): { message: string; needsExistsCheck: boolean } | null {
  const decoded = decodeImageSrc(src);
  if (SCHEME_RE.test(src) || SCHEME_RE.test(decoded) || decoded.startsWith('/') || decoded.startsWith('\\')) {
    return { message: `::: figure 只接受本地相对路径（现在是 ${src}）——图从科目图片库 assets/img/pool/ 挑`, needsExistsCheck: false };
  }
  return { message: '', needsExistsCheck: true };
}
