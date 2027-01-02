import type {
  Block, LessonCtx, ListItem, PracticeBlock, CardBlock, FigureBlock, SvgBlock, CodeBlock, LinksBlock,
} from './format-types.ts';
import { checkInline, checkInlineHtml } from './format-inline.ts';
import { checkFormula } from './format-types.ts';
import { pyRepr } from './format-lex.ts';

type DirectiveBlock = Extract<Block, { kind: 'directive' }>;
type RawBlock = { kind?: unknown; line?: number };
type RawDirective = { name?: unknown; line: number };
type AltCaptionFields = {
  line: number;
  alt?: string | null;
  alt_line?: number | null;
  caption?: string | null;
  caption_line?: number | null;
};

// 按顺序校验全部块
export function checkBlocks(blocks: Block[], ctx: LessonCtx): void {
  for (const block of blocks) {
    checkBlock(block, ctx);
  }
}

// 分派单个块
export function checkBlock(block: Block, ctx: LessonCtx): void {
  switch (block.kind) {
    case 'h2':
    case 'h3':
      checkInline(block.text, block.line, ctx);
      break;
    case 'p':
      checkParagraph(block, ctx);
      break;
    case 'code':
      break;
    case 'ul':
    case 'ol':
      checkList(block.items, ctx);
      break;
    case 'table':
      checkTable(block, ctx);
      break;
    case 'directive':
      checkDirective(block, ctx);
      break;
    default:
      reportUnknownBlock(block, ctx);
  }
}

function checkParagraph(block: { text: string; line: number }, ctx: LessonCtx): void {
  const trimmed = block.text.trim();
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$')) {
    const inner = trimmed.slice(2, -2);
    if (inner.length > 0 && !inner.includes('$')) {
      ctx.math.value = true;
      checkFormula(ctx, inner.trim(), true, block.line);
      return;
    }
  }
  checkInline(block.text, block.line, ctx);
}

function checkList(items: readonly ListItem[], ctx: LessonCtx): void {
  for (const item of items) {
    checkInline(item.text, item.line, ctx);
    if (item.children) {
      checkBlock(item.children, ctx);
    }
  }
}

function checkTable(
  block: { header: readonly string[]; rows: readonly (readonly string[])[]; line: number },
  ctx: LessonCtx,
): void {
  for (const cell of block.header) {
    checkInline(cell, block.line, ctx);
  }
  for (const row of block.rows) {
    for (const cell of row) {
      checkInline(cell, block.line, ctx);
    }
  }
}

function checkDirective(block: DirectiveBlock, ctx: LessonCtx): void {
  switch (block.name) {
    case 'practice':
      checkPractice(block, ctx);
      break;
    case 'tip':
    case 'warn':
    case 'note':
      checkCard(block, ctx);
      break;
    case 'interactive':
    case 'quiz':
      break;
    case 'figure':
      checkFigure(block, ctx);
      break;
    case 'svg':
      checkSvg(block, ctx);
      break;
    case 'code':
      checkCodeDirective(block, ctx);
      break;
    case 'resources':
    case 'related':
      checkLinks(block, ctx);
      break;
    default:
      reportUnknownDirective(block, ctx);
  }
}

function checkPractice(block: PracticeBlock, ctx: LessonCtx): void {
  checkInline(block.level, block.line, ctx);
  checkInline(block.title, block.line, ctx);
  checkBlocks(block.body, ctx);
}

function checkCard(block: CardBlock, ctx: LessonCtx): void {
  if (block.title) {
    checkInline(block.title, block.line, ctx);
  }
  checkBlocks(block.body, ctx);
}

function checkFigure(block: FigureBlock, ctx: LessonCtx): void {
  checkInlineHtml(block.alt, block.alt_line ?? block.line, '::: figure 的 alt:', ctx);
  checkCaption(block, ctx);
}

function checkSvg(block: SvgBlock, ctx: LessonCtx): void {
  if (block.alt) {
    checkInlineHtml(block.alt, block.alt_line ?? block.line, '::: svg 的 alt:', ctx);
  }
  checkCaption(block, ctx);
}

function checkCodeDirective(block: CodeBlock, ctx: LessonCtx): void {
  if (block.alt) {
    checkInlineHtml(block.alt, block.alt_line ?? block.line, '::: code 的 alt:', ctx);
  }
  checkCaption(block, ctx);
}

function checkCaption(block: AltCaptionFields, ctx: LessonCtx): void {
  if (block.caption) {
    checkInline(block.caption, block.caption_line ?? block.line, ctx);
  }
}

function checkLinks(block: LinksBlock, ctx: LessonCtx): void {
  for (const item of block.items) {
    checkInline(item.title, item.line, ctx);
    if (item.meta) {
      checkInline(item.meta, item.line, ctx);
    }
  }
}

function reportUnknownBlock(block: Block, ctx: LessonCtx): void {
  const raw = block as unknown as RawBlock;
  const message = `校验器不认识这种块（kind=${pyRepr(String(raw.kind))}）——这是解析器的 bug，请把这一条连同内容文件报到引擎维护者`;
  ctx.problems.add(ctx.file, raw.line ?? 1, message, 'unknown-block');
}

function reportUnknownDirective(block: DirectiveBlock, ctx: LessonCtx): void {
  const raw = block as unknown as RawDirective;
  const message = `校验器不认识这个指令（name=${pyRepr(String(raw.name))}）——这是解析器的 bug，请把这一条连同内容文件报到引擎维护者`;
  ctx.problems.add(ctx.file, raw.line, message, 'unknown-directive');
}
