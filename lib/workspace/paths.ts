import * as fs from 'node:fs';
import * as path from 'node:path';

export function isWithin(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

export function realPathOf(target: string): string | null {
  let current = path.resolve(target);
  const tail: string[] = [];
  while (true) {
    try {
      return path.join(fs.realpathSync(current), ...tail);
    } catch {
      // 解析失败时逐级上移，保留未解析尾段。
      const parent = path.dirname(current);
      if (parent === current) return null;
      tail.unshift(path.basename(current));
      current = parent;
    }
  }
}

export function isWithinReal(realRoot: string | null, target: string): boolean {
  if (typeof realRoot !== 'string' || realRoot === '') return false;
  const real = realPathOf(target);
  return real !== null && isWithin(realRoot, real);
}

export function isSubjectSlug(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) return false;
  return !value.includes('..') && !value.endsWith('.');
}

export function subjectDirOf(workspace: unknown, subject: unknown): string | null {
  if (typeof workspace !== 'string' || workspace.length === 0 || !isSubjectSlug(subject)) return null;
  return path.resolve(workspace, '.learning', 'subjects', subject);
}

export function isNewCourseSlug(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

export function courseSlugOccupied(workspace: string, slug: string): boolean {
  const root = path.resolve(workspace, '.learning');
  for (const section of ['subjects', 'archive']) {
    const entry = path.resolve(root, section, slug);
    if (fs.lstatSync(entry, { throwIfNoEntry: false }) !== undefined) return true;
  }
  return false;
}
