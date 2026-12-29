import fs from 'node:fs';
import path from 'node:path';
import { cmpCodePoints } from '../core/format.ts';
import type { SubjectCover } from '../core/cover.ts';
import { resolveSubjectCover } from './cover.ts';
import { pick, pyStr, readYaml } from './library-files.ts';
import { localDate, localDateOf } from './local-date.ts';
import { isSubjectSlug, isWithinReal, realPathOf } from './paths.ts';
import { isDirectory } from './read-files.ts';
import { RevisionError } from './revision-error.ts';
import { writeAtomicFile } from './atomic-file.ts';

const ARCHIVE_MANIFEST = '.archive-manifest.json';
interface ArchiveManifestEntry {
  archived_at: string;
  name?: string;
}

export function subjectsRootOf(workspace: string): string {
  return path.resolve(workspace, '.learning', 'subjects');
}

export function archiveRootOf(workspace: string): string {
  return path.resolve(workspace, '.learning', 'archive');
}

export function readArchiveManifest(workspace: string, strict = false): Record<string, ArchiveManifestEntry> {
  const file = path.join(archiveRootOf(workspace), ARCHIVE_MANIFEST);
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return {};
    if (!stat.isFile()) throw new Error('manifest');
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('manifest');
    const out: Record<string, ArchiveManifestEntry> = {};
    for (const [slug, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!isSubjectSlug(slug) || !val || typeof val !== 'object' || Array.isArray(val)) {
        if (strict) throw new Error('manifest');
        continue;
      }
      const rec = val as Record<string, unknown>;
      if (strict && (typeof rec.archived_at !== 'string' || (rec.name !== undefined && typeof rec.name !== 'string'))) throw new Error('manifest');
      out[slug] = {
        ...rec,
        archived_at: typeof rec.archived_at === 'string' ? rec.archived_at : '',
        ...(typeof rec.name === 'string' ? { name: rec.name } : {}),
      };
    }
    return out;
  } catch {
    if (strict) throw new RevisionError(409, 'record-corrupt', '归档清单无法读取，已保留原件。');
    return {};
  }
}

export function writeArchiveManifest(workspace: string, manifest: Record<string, ArchiveManifestEntry>): void {
  const dir = archiveRootOf(workspace);
  const realLearning = realPathOf(path.resolve(workspace, '.learning'));
  if (!realLearning || !isWithinReal(realLearning, dir)) {
    throw new RevisionError(400, 'path-invalid', '归档目录路径越界。');
  }
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, ARCHIVE_MANIFEST);
  writeAtomicFile(file, JSON.stringify(manifest, null, 2) + '\n');
}

export function resolveCourseDir(workspace: string, slug: unknown, scope: 'active' | 'archive'): string | null {
  if (typeof workspace !== 'string' || !workspace) return null;
  if (!isSubjectSlug(slug)) return null;
  const root = scope === 'archive' ? archiveRootOf(workspace) : subjectsRootOf(workspace);
  const dir = path.resolve(root, slug);
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat || !stat.isDirectory()) return null;
  const realWorkspace = realPathOf(workspace);
  if (!isWithinReal(realWorkspace, dir)) return null;
  return dir;
}

export function listDirSlugs(dir: string): string[] {
  if (!isDirectory(dir)) return [];
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && isSubjectSlug(entry.name))
      .map((entry) => entry.name)
      .sort(cmpCodePoints);
  } catch {
    return [];
  }
}

export function readCourseMeta(subjectDir: string, slug: string) {
  let name = slug;
  let status = '';
  let updatedAt = '';
  let cover: SubjectCover | undefined;
  let readable = true;
  let lessonsTotal = 0;
  let lessonsDone = 0;

  try {
    const subject = readYaml(path.join(subjectDir, 'subject.yaml'));
    name = String(pick(subject, 'name', slug) || slug);
    status = String(pick(subject, 'status', '') || '');
    cover = resolveSubjectCover(subjectDir, pick(subject, 'cover', null)) ?? undefined;
  } catch {
    readable = false;
  }

  try {
    const curriculum = readYaml(path.join(subjectDir, 'curriculum.yaml'));
    const nodes = Array.isArray(curriculum.nodes) ? curriculum.nodes : [];
    lessonsTotal = nodes.length;
    const progress = readYaml(path.join(subjectDir, 'progress.yaml'));
    updatedAt = localDateOf(pyStr(pick(progress, 'updated_at', '')));
    const pNodes = (pick(progress, 'nodes', null) || {}) as Record<string, { status?: string }>;
    for (const node of nodes as { id?: string; status?: string }[]) {
      const id = node?.id || '';
      const rawStatus = pNodes[id]?.status ?? node?.status ?? '';
      if (rawStatus === '已学完') lessonsDone += 1;
    }
  } catch {
    readable = false;
  }

  if (!updatedAt) {
    try {
      updatedAt = localDate(fs.lstatSync(subjectDir).mtime);
    } catch {
      updatedAt = '';
    }
  }

  return { name, status, updatedAt, cover, lessonsTotal, lessonsDone, readable };
}

/** 存储和用量共用同一份目录快照；没有归档日期时保持未知。 */
export function courseIndex(workspace: string) {
  const manifest = readArchiveManifest(workspace);
  const entries = [];
  for (const scope of ['active', 'archive'] as const) {
    const archived = scope === 'archive';
    const root = archived ? archiveRootOf(workspace) : subjectsRootOf(workspace);
    for (const slug of listDirSlugs(root)) {
      const dir = resolveCourseDir(workspace, slug, scope);
      if (!dir) continue;
      const record = archived ? manifest[slug] : undefined;
      entries.push({ dir, slug, archived, archivedAt: record?.archived_at || '', name: record?.name });
    }
  }
  return entries;
}
