import type { LessonCtx, Block, PracticeBlock, QuizBlock, LinksBlock, LinkItem } from './format-types.ts';
import { isFenceLine, FIELD_RE, SCHEME_RE, LINK_ITEM_RE, PLAIN_ITEM_RE } from './format-lex.ts';
import { pyStrip } from './text.ts';
import { LAYERS } from './rules.ts';

const STRAY = 'empty_reason: 只能出现在 ::: quiz 的块里（它给无题锚点用，::: {name} 没有锚点）——删掉这一行；要留题目位置就写 ::: quiz <层级> 锚点：<锚点文本>';
const PRACTICE_FORM = '写法是 ::: practice <层级> | <标题>（中间一个竖线）';
const PRACTICE_EMPTY = 'practice 的层级与标题都要写（如 ::: practice 练习 | 第 1 步 · 跑三遍）';
const QUIZ_FORM = '写法是 ::: quiz <层级> 锚点：<锚点文本>（锚点要和题库的键逐字一致）';
const QUIZ_LEVEL = 'quiz 要写层级（{LAYERS}，见 layered-practice）';
const QUIZ_BODY = '::: quiz 的块里只写 empty_reason: <理由>（题目按锚点从 .quiz.json 取）';
const BAD_SCHEME = '链接协议不受支持';
const META_ONLY = '::: related 的条目只写 `- [标题](链接)`（说明是 resources 才有的）';
const LINK_FORM = '::: {name} 的条目写成 `- [标题](链接)`';
const PLAIN_FORM = '::: {name} 的条目写成 `- [标题](链接)`；纯文字条目（书、本地文档）写成 `- 标题 | 说明`';
const NO_TITLE = '::: {name} 的条目缺标题';
const NO_ITEMS = '::: {name} 块里没有条目（写 `- [标题](链接)`）';
const OTHER_LEVELS = new Set(['理解', '改造', '排错', '应用']);
const LAYER_SET = new Set<string>(LAYERS);

const fill = (text: string, name: string): string => text.replace('{name}', () => name);
const report = (ctx: LessonCtx, line: number, message: string, code: Parameters<LessonCtx['problems']['add']>[3]): void => ctx.problems.add(ctx.file, line, message, code);

export function rejectStrayEmptyReason(name: string, lines: string[], start: number, end: number, ctx: LessonCtx): void {
  let fenced = false;
  for (let i = start; i < end; i += 1) {
    const line = (lines[i] ?? '').trim();
    if (isFenceLine(line)) { fenced = !fenced; continue; }
    if (fenced) continue;
    if (FIELD_RE.exec(line)?.[1] === 'empty_reason') report(ctx, i + 1, fill(STRAY, name), 'stray-empty-reason');
  }
}

export function buildPractice(args: string, body: Block[], lineNo: number, ctx: LessonCtx): PracticeBlock | null {
  const parts = args.split('|');
  if (parts.length !== 2) { report(ctx, lineNo, PRACTICE_FORM, 'practice-args'); return null; }
  const level = (parts[0] ?? '').trim();
  const title = (parts[1] ?? '').trim();
  if (!level || !title) { report(ctx, lineNo, PRACTICE_EMPTY, 'practice-args'); return null; }
  return { kind: 'directive', name: 'practice', level, title, body, line: lineNo };
}

export function buildQuiz(args: string, lines: string[], start: number, end: number, lineNo: number, ctx: LessonCtx): QuizBlock | null {
  const m = /^(.*?)锚点[：:]\s*(.+)$/s.exec(args);
  if (!m) { report(ctx, lineNo, QUIZ_FORM, 'quiz-args'); return null; }
  const level = pyStrip(m[1] ?? '');
  const anchor = pyStrip(m[2] ?? '');
  if (!LAYER_SET.has(level) && !OTHER_LEVELS.has(level)) report(ctx, lineNo, QUIZ_LEVEL.replace('{LAYERS}', LAYERS.join('/')), 'quiz-level');
  if (!level) return null;
  let empty_reason: string | null = null;
  for (let i = start; i < end; i += 1) {
    const line = (lines[i] ?? '').trim();
    if (!line) continue;
    const f = FIELD_RE.exec(line);
    const value = f?.[1] === 'empty_reason' ? pyStrip(f[2] ?? '') : '';
    if (value) { empty_reason = value; continue; }
    report(ctx, i + 1, QUIZ_BODY, 'quiz-body');
  }
  return { kind: 'directive', name: 'quiz', level, anchor, empty_reason, line: lineNo };
}

export function allowedLink(href: string): boolean {
  if (/[\\\u0000-\u001f]/.test(href)) return false;
  const text = href.trim();
  if (!SCHEME_RE.test(text)) return true;
  return /^(?:https?:|mailto:)/i.test(text);
}

export function buildLinks(name: string, lines: string[], start: number, end: number, lineNo: number, ctx: LessonCtx): LinksBlock {
  const items: LinkItem[] = [];
  for (let i = start; i < end; i += 1) {
    const line = (lines[i] ?? '').trim();
    if (!line) continue;
    let title = '';
    let href = '';
    let meta = '';
    const link = LINK_ITEM_RE.exec(line);
    if (link) {
      title = link[1] ?? '';
      href = link[2] ?? '';
      if (!allowedLink(href)) report(ctx, i + 1, BAD_SCHEME, 'link-scheme');
      meta = pyStrip(link[3] ?? '');
      if (meta && name !== 'resources') { report(ctx, i + 1, META_ONLY, 'links-item'); continue; }
    } else if (name === 'resources') {
      const plain = PLAIN_ITEM_RE.exec(line);
      if (!plain) { report(ctx, i + 1, fill(PLAIN_FORM, name), 'links-item'); continue; }
      title = pyStrip(plain[1] ?? '');
      meta = pyStrip(plain[2] ?? '');
    } else {
      report(ctx, i + 1, fill(LINK_FORM, name), 'links-item');
      continue;
    }
    if (!title) { report(ctx, i + 1, fill(NO_TITLE, name), 'links-item'); continue; }
    items.push({ title, href, meta, line: i + 1 });
  }
  if (items.length === 0) report(ctx, lineNo, fill(NO_ITEMS, name), 'links-empty');
  return { kind: 'directive', name: name as LinksBlock['name'], items, line: lineNo };
}
