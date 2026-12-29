import type { FrontMatter, LessonCtx } from './format-types.ts';
import { pyStrip } from './text.ts';
import { frontMatterEnd, headerField, FRONT_KEYS, TITLE_SOFT_LIMIT } from './format-lex.ts';

export interface FrontMatterResult {
  front: FrontMatter | null;
  bodyStart: number;
}

export function parseFrontMatter(lines: string[], ctx: LessonCtx): FrontMatterResult {
  const end = frontMatterEnd(lines);
  if (end === 0) {
    ctx.problems.add(ctx.file, 1, '内容文件要以 front matter 开头（第一行 ---，里面写 title 与 goal）', 'front-matter-missing');
    return { front: null, bodyStart: 0 };
  }
  if (end < 0) {
    ctx.problems.add(ctx.file, 1, 'front matter 没有结束的 --- 行', 'front-matter-unterminated');
    return { front: null, bodyStart: 0 };
  }

  const found = new Map<string, { value: string; line: number }>();
  for (let i = 1; i < end; i += 1) {
    const raw = lines[i] ?? '';
    const stripped = pyStrip(raw);
    if (stripped === '') continue;
    const field = headerField(raw);
    if (!field) {
      ctx.problems.add(ctx.file, i + 1, `front matter 的字段写成 key: value（认不出：${stripped}）`, 'front-matter-bad-line');
      continue;
    }
    if (!(FRONT_KEYS as readonly string[]).includes(field.key)) {
      ctx.problems.add(ctx.file, i + 1, `front matter 不认识的字段 ${field.key}（只有 title 与 goal）`, 'front-matter-unknown-field');
      continue;
    }
    if (field.value === '') {
      ctx.problems.add(ctx.file, i + 1, `front matter 的 ${field.key} 不能为空`, 'front-matter-empty-value');
      continue;
    }
    found.set(field.key, { value: field.value, line: i + 1 });
  }

  for (const key of FRONT_KEYS) {
    if (!found.has(key)) {
      ctx.problems.add(ctx.file, end + 1, `front matter 缺 ${key}`, 'front-matter-missing-field');
    }
  }

  const title = found.get('title');
  const goal = found.get('goal');
  if (title !== undefined && title.value.length > TITLE_SOFT_LIMIT) {
    ctx.problems.note(ctx.file, title.line, `${ctx.file}:${title.line} 标题 ${title.value.length} 字 > ${TITLE_SOFT_LIMIT}（页头与 <title> 都用它，长了会换行）`);
  }

  return {
    front: {
      title: title?.value ?? '',
      goal: goal?.value ?? '',
      titleLine: title?.line ?? 1,
      goalLine: goal?.line ?? 1
    },
    bodyStart: end + 1
  };
}
