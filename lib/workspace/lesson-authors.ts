import { hostFile } from './configuration.ts';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isWithinReal, realPathOf } from './paths.ts';

export function authorFile(dir: string) {
  const file = path.join(dir, hostFile('lesson-authors.json'));
  if (!isWithinReal(realPathOf(dir), file)
    || (fs.lstatSync(file, { throwIfNoEntry: false }) && !fs.lstatSync(file).isFile())) throw new Error('制作会话映射路径不可用。');
  return file;
}
export function readLessonAuthors(dir: string): Record<string, { session: string; authors: Record<string, string> }> {
  const file = authorFile(dir);
  if (!fs.existsSync(file)) return {};
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!data || data.format !== 1 || !data.nodes || typeof data.nodes !== 'object' || Array.isArray(data.nodes)) throw new Error('制作会话映射格式不正确，已保留原文件。');
  return data.nodes;
}
export function saveLessonAuthor(dir: string, node: string, session: string, authors: unknown) {
  const nodes = readLessonAuthors(dir);
  const valid: Record<string, string> = {};
  if (authors && typeof authors === 'object') {
    for (const [role, id] of Object.entries(authors)) {
      if (['learning-coach', 'practice-evaluator'].includes(role) && typeof id === 'string' && /^[\w.-]{1,160}$/.test(id)) valid[role] = id;
    }
  }
  nodes[node] = { session, authors: valid };
  const file = authorFile(dir), temporary = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, JSON.stringify({ format: 1, nodes }, null, 2), { flag: 'wx' });
    fs.renameSync(temporary, file);
  } finally { fs.rmSync(temporary, { force: true }); }
}
