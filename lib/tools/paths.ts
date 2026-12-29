import path from 'node:path';
import type { DomainAccess } from '../guard/access.ts';
import type { PathFacts, WorkspaceFacts } from '../guard/vault.ts';

export type { PathFacts };

function readWorkspace(access: DomainAccess): WorkspaceFacts {
  return access.read<WorkspaceFacts>('workspace');
}

function readPath(access: DomainAccess, target: string): PathFacts {
  return access.read<PathFacts>('workspace', target);
}

function fallbackTarget(subjectsDir: string, given: string): string | null {
  return subjectsDir === '' ? null : joinPath(subjectsDir, given);
}

export function pathFactsOf(access: DomainAccess, target: string): PathFacts {
  return readPath(access, target);
}

export function joinPath(base: string, name: string): string {
  return path.join(base, name);
}

export function resolveGiven(access: DomainAccess, given: string): PathFacts {
  const direct = pathFactsOf(access, given);
  if (direct.kind !== 'missing') return direct;
  const fallback = fallbackTarget(readWorkspace(access).subjectsDir, given);
  if (fallback === null) return direct;
  const found = pathFactsOf(access, fallback);
  // 若回退路径也不存在，仍返回对给定路径的直接观测结果。
  return found.kind === 'missing' ? direct : found;
}

export function subjectDirOf(access: DomainAccess, given: string): { dir: string | null; tried: string[] } {
  // 先读取工作区信息，再按实际观测顺序记录尝试过的候选路径。
  const subjectsDir = readWorkspace(access).subjectsDir;
  const tried: string[] = [];
  tried.push(given);
  const direct = pathFactsOf(access, given);
  if (direct.kind === 'dir') return { dir: direct.path, tried };
  const fallback = fallbackTarget(subjectsDir, given);
  if (fallback === null) return { dir: null, tried };
  tried.push(fallback);
  const found = pathFactsOf(access, fallback);
  if (found.kind === 'dir') return { dir: found.path, tried };
  return { dir: null, tried };
}

function selectDirectory(access: DomainAccess, root: PathFacts): string {
  // 仅选定目录；目录条目由后续重新观测读取。
  const lessons = pathFactsOf(access, joinPath(root.path, 'lessons'));
  return lessons.kind === 'dir' ? lessons.path : root.path;
}

function markdownFiles(access: DomainAccess, dir: string): string[] {
  const facts = pathFactsOf(access, dir);
  if (facts.kind !== 'dir') return [];
  return facts.entries
    .filter((name) => name.endsWith('.md'))
    .map((name) => joinPath(dir, name));
}

export function lessonFilesUnder(access: DomainAccess, target: string): string[] {
  const found = resolveGiven(access, target);
  if (found.kind !== 'dir') return [found.path];
  const dir = selectDirectory(access, found);
  return markdownFiles(access, dir);
}
