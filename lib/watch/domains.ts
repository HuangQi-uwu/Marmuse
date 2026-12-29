import { MEMORY_FILE } from '../core/memory.ts';

export const WATCH_DOMAINS = [
  'workspace',
  'learning',
  'memory',
  'subjects',
  'subject',
  'subject-memory',
  'curriculum',
  'progress',
  'lesson',
  'pool',
  'attempts',
  'annotations',
  'records',
  'reference',
  'lab',
  'misconceptions',
  'mission',
  'glossary',
  'resources',
] as const;

export type WatchDomain = (typeof WATCH_DOMAINS)[number];

const MEMORY_FILES = new Set<string>([
  MEMORY_FILE,
  'profile.json',
  'learning-memory.json',
  'memory-controls.json',
  'qa-defaults.json',
]);

const DIR_DOMAINS = new Map<string, WatchDomain>([
  ['lessons', 'lesson'],
  ['attempts', 'attempts'],
  ['annotations', 'annotations'],
  ['learning-records', 'records'],
  ['reference', 'reference'],
  ['lab', 'lab'],
]);

const ROOT_FILES = new Map<string, WatchDomain>([
  ['curriculum.yaml', 'curriculum'],
  ['progress.yaml', 'progress'],
  ['subject.yaml', 'subject'],
  ['cover-motif.svg', 'subject'],
  ['cover-preference.json', 'subject'],
  ['qa-settings.json', 'subject'],
  ['misconceptions.yaml', 'misconceptions'],
  ['MISSION.md', 'mission'],
  ['GLOSSARY.md', 'glossary'],
  ['RESOURCES.md', 'resources'],
  [MEMORY_FILE, 'subject-memory'],
  ['learning-memory.json', 'subject-memory'],
  ['memory-controls.json', 'subject-memory'],
]);

function rootDomain(name: string): WatchDomain {
  return ROOT_FILES.get(name) ?? 'subject';
}

export function domainsOfPath(relative: string): WatchDomain[] {
  const parts = String(relative ?? '').split(/[\\/]+/).filter(part => part !== '' && part !== '.');
  if (parts[0] !== '.learning') {
    return ['workspace'];
  }
  if (parts.length === 1) {
    return ['learning'];
  }
  const first = parts[1] ?? '';
  if (MEMORY_FILES.has(first)) {
    return ['memory'];
  }
  if (first !== 'subjects') {
    return ['workspace'];
  }
  if (parts.length <= 3) {
    return ['subjects'];
  }
  const key = parts[3] ?? '';
  if (parts.length === 4) {
    return [DIR_DOMAINS.get(key) ?? rootDomain(key)];
  }
  const base = parts[parts.length - 1] ?? '';
  const dirDomain = DIR_DOMAINS.get(key);
  if (dirDomain === undefined) {
    return ['subject'];
  }
  if (key === 'lessons' && base.endsWith('.quiz.json')) {
    return ['pool'];
  }
  return [dirDomain];
}

export function mergeDomains(paths: readonly string[]): WatchDomain[] {
  const domains = new Set<WatchDomain>();
  for (const path of paths) {
    for (const domain of domainsOfPath(path)) {
      domains.add(domain);
    }
  }
  if (domains.size === 0) {
    return ['workspace'];
  }
  return [...domains].sort();
}
