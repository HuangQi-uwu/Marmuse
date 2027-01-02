import { reviewInteractive } from './interactive-review.ts';
import { createHash } from 'node:crypto';
import { parseLesson } from '../core/lesson.ts';

const maxBytes = 2 * 1024 * 1024;

// 用正式解析器识别引用，忽略代码围栏内的示例。静态审查不执行课件。
export function interactiveIds(markdown: string): string[] {
  if (!markdown.includes('interactive')) return [];
  const result = parseLesson(markdown, 'lesson.md');
  const ids: string[] = [];
  for (const block of result.blocks) {
    if (block.kind === 'directive' && block.name === 'interactive') ids.push(block.id);
  }
  const issue = result.errors.find(error => error.code.startsWith('interactive-'));
  if (issue) throw new Error(issue.message);
  return ids;
}

function checkHtml(id: string, html: unknown): asserts html is string {
  if (typeof html !== 'string' || !html.trim()) throw new Error('缺少交互组件 ' + id);
  if (Buffer.byteLength(html) > 256 * 1024) throw new Error(id + ' 超出 256 KiB');
  reviewInteractive(id, html);
}

export function packInteractive(markdown: string, read: (id: string) => string | undefined): string {
  const components: Record<string, string> = Object.create(null);
  let bytes = 0;
  for (const id of interactiveIds(markdown)) {
    const source = read(id);
    checkHtml(id, source);
    bytes += Buffer.byteLength(source);
    if (bytes > maxBytes) throw new Error('本课交互资源超出 2 MiB');
    components[id] = source;
  }
  if (!bytes) return '';
  const raw = JSON.stringify({ version: 1, components });
  if (Buffer.byteLength(raw) > maxBytes) throw new Error('本课交互资源超出 2 MiB');
  return raw;
}

export function checkedComponents(markdown: string, raw: string): Record<string, string> {
  if (Buffer.byteLength(raw) > maxBytes) throw new Error('本课交互资源超出 2 MiB');
  const ids = interactiveIds(markdown);
  if (!raw && !ids.length) return {};
  const bundle = raw && JSON.parse(raw);
  const items = bundle?.components;
  if (bundle?.version !== 1 || !items || typeof items !== 'object' || Array.isArray(items)) {
    throw new Error('缺少交互资源或版本无效：' + ids.join('、'));
  }
  for (const id of ids) checkHtml(id, Object.hasOwn(items, id) ? items[id] : null);
  if (Object.keys(items).length !== ids.length) throw new Error('交互组件与正文引用不一致');
  return items;
}

export function contentVersion(markdown: string, quiz: string, interactive = '') {
  return createHash('sha256').update(markdown + '\0' + quiz + (interactive ? '\0' + interactive : '')).digest('hex');
}
