/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 工作区存储、课程归档、安全删除与空间瘦身（lib/workspace/storage.ts）

   职责边界：
     · 只读统计 `.learning/` 共享文件、在架课程（subjects/）与已归档课程（archive/）空间；
     · 单课 5 类用途分组与原始路径树明细，识别已完成暂存、旧修订快照与未引用配图；
     · 原子归档 / 恢复上架（subjects/<slug> ↔ archive/<slug>），零 schema 破坏；
     · 互斥锁保护：正在制课/补课/修订的课程禁止归档、删课或清理暂存；
     · 全程 `lstatSync` 不跟随符号链接，`realPathOf` + `isWithinReal` 防止越界。
   ───────────────────────────────────────────────────────────────────────── */

import fs from 'node:fs';
import path from 'node:path';
import { isWithin, isWithinReal, realPathOf } from './paths.ts';
import { removeLearnerReferenceByDir } from './reference.ts';
import { RevisionError } from './revision-error.ts';
import { snapshotCourseUsage } from './usage-ledger.ts';
import { readArchiveManifest, readCourseMeta, listDirSlugs, resolveCourseDir,
  archiveRootOf, courseIndex } from './course-index.ts';
import { INCOMPLETE_SCAN, classifyCourseFiles, walkRegularFiles, fmtDate } from './storage-scan.ts';
import { isSubjectBusy } from './course-busy.ts';
import { sweepTrash } from './storage-maintenance.ts';
import type { StorageCourseSummary, StorageFileItem, StorageScope, CleanTarget, StorageOverview,
  StorageSharedFile, StorageBreakdown, StorageBucket, StorageCourseDetail, ArchivedSubjectSummary } from './storage-types.ts';

export { isSubjectBusy };
export { archiveCourse, restoreCourse, deleteCourse } from './course-archive.ts';
export type * from './storage-types.ts';
export { resolveCourseDir, sweepTrash };

type CleanupFailure = {subject: string; path: string; message: string};
export const CLEAN_TARGETS: readonly CleanTarget[] = [
  'completed-stages', 'revisions', 'unused-images', 'sources', 'retired',
] as const;

const SHARED_FILES = [
  { name: 'profile.json', label: '个人资料（称呼、背景、默认偏好）' },
  { name: 'qa-defaults.json', label: '全局默认答疑偏好（助手姓名、提示与联网）' },
  { name: 'learning-memory.json', label: '全局学习观察记忆' },
  { name: 'memory-controls.json', label: '记忆暂停与否决控制' },
  { name: 'MEMORY.yaml', label: '跨科目积累方法论' },
] as const;

function toPosix(rel: string): string {
  return rel.split(path.sep).join('/');
}

function summarizeCourse(
  subjectDir: string,
  slug: string,
  archived: boolean,
  archivedAt: string,
): { summary: StorageCourseSummary; files: StorageFileItem[]; bucketStats: Record<CleanTarget, { bytes: number; count: number }> } {
  const meta = readCourseMeta(subjectDir, slug);
  const busy = !archived && isSubjectBusy(subjectDir);
  const { files, breakdown, refCount, bucketStats } = classifyCourseFiles(subjectDir, busy || !meta.readable);
  return {
    summary: {
      slug,
      name: meta.name,
      status: meta.status,
      ...(meta.cover ? { cover: meta.cover } : {}),
      archived,
      archivedAt,
      busy,
      ...(!meta.readable ? { unreadable: true } : {}),
      planning: meta.readable && meta.lessonsTotal === 0,
      updatedAt: meta.updatedAt,
      lessonsTotal: meta.lessonsTotal,
      lessonsDone: meta.lessonsDone,
      refCount,
      ...breakdown,
    },
    files,
    bucketStats,
  };
}

/** 轻量列举已归档课程摘要（供阅读端首页底部低调折叠区使用）。 */
export function listArchivedSummaries(workspace: string): ArchivedSubjectSummary[] {
  const root = archiveRootOf(workspace);
  const slugs = listDirSlugs(root);
  if (slugs.length === 0) return [];
  const manifest = readArchiveManifest(workspace);
  const out: ArchivedSubjectSummary[] = [];
  for (const slug of slugs) {
    const dir = resolveCourseDir(workspace, slug, 'archive');
    if (!dir) continue;
    const meta = readCourseMeta(dir, slug);
    const totalBytes = walkRegularFiles(dir).reduce((sum, item) => sum + item.size, 0);
    out.push({
      slug,
      name: manifest[slug]?.name || meta.name,
      status: meta.status,
      archivedAt: manifest[slug]?.archived_at || '',
      lessonsTotal: meta.lessonsTotal,
      lessonsDone: meta.lessonsDone,
      totalBytes,
      ...(meta.cover ? { cover: meta.cover } : {}),
    });
  }
  return out;
}

/** 扫描整个工作区的空间总览。 */
export function inspectWorkspaceStorage(workspace: string): StorageOverview {
  const resolved = path.resolve(workspace);
  const learningDir = path.join(resolved, '.learning');
  const totals: StorageBreakdown = { ref: 0, lesson: 0, record: 0, cache: 0, total: 0, cleanable: 0 };
  const bucketMap: Record<CleanTarget, StorageBucket> = {
    'completed-stages': { id: 'completed-stages', label: '已完成制课暂存批次', desc: '课件已正式发布，仅保留旧交接临时稿件', bytes: 0, count: 0 },
    revisions: { id: 'revisions', label: '历史修订旧快照', desc: '清理不影响当前正文、题库与批注，仅无法回退至更早草稿', bytes: 0, count: 0 },
    'unused-images': { id: 'unused-images', label: '未被任何课件引用的配图', desc: '核对正文与补充课引用后的孤立图片', bytes: 0, count: 0 },
    sources: { id: 'sources', label: '抓取的原始背景来源', desc: '建课阶段缓存的原始文本，不影响已发布课件', bytes: 0, count: 0 },
    retired: { id: 'retired', label: '旧版历史退役产物', desc: '不再生成的只读旧文件，可安全清理', bytes: 0, count: 0 },
  };

  const shared: StorageSharedFile[] = [];
  for (const spec of SHARED_FILES) {
    const full = path.join(learningDir, spec.name);
    const stat = fs.lstatSync(full, { throwIfNoEntry: false });
    if (!stat || !stat.isFile()) continue;
    totals.record += stat.size;
    totals.total += stat.size;
    shared.push({
      path: `.learning/${spec.name}`,
      name: spec.name,
      label: spec.label,
      size: stat.size,
      mtime: fmtDate(stat.mtimeMs),
    });
  }

  const active: StorageCourseSummary[] = [];
  const archived: StorageCourseSummary[] = [];
  for (const entry of courseIndex(resolved)) {
    const { summary, bucketStats } = summarizeCourse(entry.dir, entry.slug, entry.archived, entry.archivedAt);
    if (entry.name) summary.name = entry.name;
    (entry.archived ? archived : active).push(summary);
    totals.ref += summary.ref;
    totals.lesson += summary.lesson;
    totals.record += summary.record;
    totals.cache += summary.cache;
    totals.total += summary.total;
    totals.cleanable += summary.cleanable;
    for (const key of CLEAN_TARGETS) {
      bucketMap[key].bytes += bucketStats[key].bytes;
      bucketMap[key].count += bucketStats[key].count;
    }
  }

  return {
    workspace: resolved,
    totals,
    activeCount: active.length,
    archivedCount: archived.length,
    buckets: CLEAN_TARGETS.map((id) => bucketMap[id]).filter((b) => b.bytes > 0),
    active,
    archived,
    shared,
  };
}

/** 查询单门课程的逐文件明细。 */
export function inspectCourseFiles(workspace: string, slug: string, scope: StorageScope): StorageCourseDetail {
  const resolved = path.resolve(workspace);
  const dir = resolveCourseDir(resolved, slug, scope);
  if (!dir) throw new RevisionError(404, 'not-found', `找不到课程：${slug}`);
  const archived = scope === 'archive';
  const manifest = archived ? readArchiveManifest(resolved) : {};
  const { summary, files } = summarizeCourse(dir, slug, archived, manifest[slug]?.archived_at || '');
  return { workspace: resolved, course: summary, files };
}

function pruneEmptyDirs(root: string, stopAt: string): void {
  let current = root;
  while (current !== stopAt && isWithin(stopAt, current)) {
    try {
      const items = fs.readdirSync(current);
      if (items.length > 0) break;
      fs.rmdirSync(current);
      current = path.dirname(current);
    } catch {
      break;
    }
  }
}

/** 按白名单类别清理可安全释放的暂存、旧修订快照、未引用配图、抓取来源或退役产物。 */
export function cleanupStorage(
  workspace: string,
  options: { subject?: string; scope?: StorageScope; targets: CleanTarget[] },
): { ok: true; freedBytes: number; removedCount: number; skippedBusy: string[]; failed: CleanupFailure[] } {
  const resolved = path.resolve(workspace);
  const targetSet = new Set(options.targets.filter((t): t is CleanTarget => CLEAN_TARGETS.includes(t)));
  if (targetSet.size === 0) {
    throw new RevisionError(400, 'body-invalid', '请至少选择一项可清理内容。');
  }

  const dirs: { slug: string; dir: string; archived: boolean }[] = [];
  if (options.subject) {
    const scope = options.scope || 'active';
    const dir = resolveCourseDir(resolved, options.subject, scope);
    if (!dir) throw new RevisionError(404, 'not-found', `找不到课程：${options.subject}`);
    dirs.push({ slug: options.subject, dir, archived: scope === 'archive' });
  } else {
    dirs.push(...courseIndex(resolved));
  }

  let freedBytes = 0;
  let removedCount = 0;
  const skippedBusy: string[] = [];
  const failed: CleanupFailure[] = [];

  for (const { slug, dir, archived } of dirs) {
    if (!archived && isSubjectBusy(dir)) {
      skippedBusy.push(slug);
      continue;
    }
    if (!readCourseMeta(dir, slug).readable) {
      failed.push({ subject: slug, path: '', message: '课程数据读取失败，已跳过清理' });
      continue;
    }
    const realDir = realPathOf(dir);
    if (!realDir) { failed.push({subject: slug, path: '', message: '课程目录不可读'}); continue; }
    const { files } = classifyCourseFiles(dir, false);
    const selected = files.filter(item => item.deletable && item.cleanTarget && targetSet.has(item.cleanTarget));
    if (selected.some(item => item.cleanTarget === 'completed-stages' || item.cleanTarget === 'revisions')) {
      try { snapshotCourseUsage(dir); }
      catch {
        failed.push({ subject: slug, path: '.stage/usage-ledger.json', message: '用量归集失败，已保留原始记录。' });
        continue;
      }
    }
    if (targetSet.has('unused-images') && files.some(file => file.refBy === INCOMPLETE_SCAN)) {
      failed.push({subject: slug, path: 'assets/img/pool', message: INCOMPLETE_SCAN});
    }
    for (const file of selected) {
      const full = path.resolve(dir, file.path);
      if (!isWithin(dir, full) || !isWithinReal(realDir, full)) {
        failed.push({subject: slug, path: file.path, message: '无法确认文件归属'}); continue;
      }
      try {
        const stat = fs.lstatSync(full, { throwIfNoEntry: false });
        if (!stat || !stat.isFile()) continue;
        fs.unlinkSync(full);
        freedBytes += stat.size;
        removedCount += 1;
        pruneEmptyDirs(path.dirname(full), dir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") failed.push({subject: slug, path: file.path, message: "文件无法删除，请检查占用或写入权限"});
      }
    }
  }

  if (failed.length && !removedCount) throw new RevisionError(409, 'operation-id-conflict', failed[0].subject + '：' + failed[0].message);
  return { ok: true, freedBytes, removedCount, skippedBusy, failed };
}

/** 在课程内删除单个受允许的安全文件（白名单校验，绝不误删核心骨架或学习记录）。 */
export function deleteSafeFile(
  workspace: string,
  slug: string,
  scope: StorageScope,
  relPath: string,
): { ok: true; path: string; freedBytes: number } {
  const resolved = path.resolve(workspace);
  const dir = resolveCourseDir(resolved, slug, scope);
  if (!dir) throw new RevisionError(404, 'not-found', '找不到目标课程。');
  if (scope === 'active' && isSubjectBusy(dir)) {
    throw new RevisionError(409, 'operation-id-conflict', '本课程正在制作或修订，请完成后再删除文件。');
  }
  if (!readCourseMeta(dir, slug).readable) {
    throw new RevisionError(409, 'record-corrupt', '课程数据读取失败，已暂停文件清理。');
  }
  const normalized = typeof relPath === 'string' ? relPath.replace(/\\/g, '/').replace(/^\/+/, '').trim() : '';
  if (!normalized || normalized.includes('..')) {
    throw new RevisionError(400, 'path-invalid', '文件路径无效。');
  }
  const realDir = realPathOf(dir);
  const full = path.resolve(dir, normalized);
  if (!isWithin(dir, full) || !isWithinReal(realDir, full)) {
    throw new RevisionError(400, 'path-invalid', '目标文件路径越界。');
  }
  const posixRel = toPosix(path.relative(dir, full));

  // 个人导入的参考资料：走 reference.ts 同源删除（同步更新 .learner-manifest.json）
  if (posixRel.startsWith('reference/')) {
    const res = removeLearnerReferenceByDir(dir, posixRel.slice('reference/'.length));
    if (!res.ok) throw new RevisionError(res.status, res.code, res.message);
    return { ok: true, path: posixRel, freedBytes: res.freedBytes };
  }

  const { files } = classifyCourseFiles(dir, false);
  const target = files.find((item) => item.path === posixRel);
  if (!target) throw new RevisionError(404, 'not-found', '找不到该文件，可能已被清理。');
  if (!target.deletable) {
    throw new RevisionError(403, 'path-invalid', '该文件为核心课纲、已引用素材或学习记录，受保护不可删除。');
  }
  const stat = fs.lstatSync(full, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) throw new RevisionError(404, 'not-found', '找不到该文件。');
  if (target.cleanTarget === 'completed-stages' || target.cleanTarget === 'revisions') snapshotCourseUsage(dir);
  fs.unlinkSync(full);
  pruneEmptyDirs(path.dirname(full), dir);
  return { ok: true, path: posixRel, freedBytes: stat.size };
}
