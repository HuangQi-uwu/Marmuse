import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { localDate } from './local-date.ts';
import { removeTreeSync } from './fs-remove.mjs';
import { isWithinReal, realPathOf } from './paths.ts';
import { RevisionError } from './revision-error.ts';
import { isSubjectBusy } from './course-busy.ts';
import { switchDirectory } from './directory-transfer.ts';
import { readArchiveManifest, writeArchiveManifest, readCourseMeta, resolveCourseDir, archiveRootOf, subjectsRootOf } from './course-index.ts';
import { classifyCourseFiles } from './storage-scan.ts';
import { sweepTrash, trashRootOf } from './storage-maintenance.ts';
import type { StorageScope } from './storage-types.ts';

/** 将在架课程原子归档到 `.learning/archive/<slug>/`。 */
export function archiveCourse(workspace: string, slug: string): { ok: true; slug: string; name: string; archivedAt: string } {
  const resolved = path.resolve(workspace);
  const srcDir = resolveCourseDir(resolved, slug, 'active');
  if (!srcDir) throw new RevisionError(404, 'not-found', '找不到要归档的课程。');
  if (isSubjectBusy(srcDir)) {
    throw new RevisionError(409, 'operation-id-conflict', '本课程正在制作课件或修订中，请完成后再归档。');
  }
  const archiveRoot = archiveRootOf(resolved);
  const dstDir = path.resolve(archiveRoot, slug);
  if (fs.lstatSync(dstDir, { throwIfNoEntry: false })) {
    throw new RevisionError(409, 'name-conflict', '归档库中已存在同名目录标识的课程，请先处理冲突。');
  }
  const realLearning = realPathOf(path.join(resolved, '.learning'));
  if (!isWithinReal(realLearning, dstDir)) {
    throw new RevisionError(400, 'path-invalid', '归档目标路径越界。');
  }
  const meta = readCourseMeta(srcDir, slug);
  fs.mkdirSync(archiveRoot, { recursive: true });
  const archivedAt = localDate();
  const manifest = readArchiveManifest(resolved, true);
  manifest[slug] = { archived_at: archivedAt, name: meta.name };
  switchDirectory(srcDir, dstDir, null, () => writeArchiveManifest(resolved, manifest));
  return { ok: true, slug, name: meta.name, archivedAt };
}

/** 将已归档课程原子恢复回 `.learning/subjects/<slug>/`。 */
export function restoreCourse(workspace: string, slug: string): { ok: true; slug: string; name: string } {
  const resolved = path.resolve(workspace);
  const srcDir = resolveCourseDir(resolved, slug, 'archive');
  if (!srcDir) throw new RevisionError(404, 'not-found', '找不到要恢复的已归档课程。');
  const subjectsRoot = subjectsRootOf(resolved);
  const dstDir = path.resolve(subjectsRoot, slug);
  if (fs.lstatSync(dstDir, { throwIfNoEntry: false })) {
    throw new RevisionError(409, 'name-conflict', '书架上已有同名目录的课程，无法直接恢复上架。');
  }
  const realLearning = realPathOf(path.join(resolved, '.learning'));
  if (!isWithinReal(realLearning, dstDir)) {
    throw new RevisionError(400, 'path-invalid', '恢复目标路径越界。');
  }
  const meta = readCourseMeta(srcDir, slug);
  fs.mkdirSync(subjectsRoot, { recursive: true });
  const manifest = readArchiveManifest(resolved, true);
  switchDirectory(srcDir, dstDir, null, () => {
    if (!Object.hasOwn(manifest, slug)) return;
    delete manifest[slug];
    writeArchiveManifest(resolved, manifest);
  });
  return { ok: true, slug, name: meta.name };
}

/** 彻底删除一门课程（支持活跃与归档；含内容课程必须匹配 confirmName）。 */
export function deleteCourse(
  workspace: string,
  slug: string,
  scope: StorageScope,
  confirmName: unknown,
): { ok: true; slug: string; name: string; freedBytes: number; pendingRemoval: boolean } {
  const resolved = path.resolve(workspace);
  const dir = resolveCourseDir(resolved, slug, scope);
  if (!dir) throw new RevisionError(404, 'not-found', '找不到要删除的课程。');
  if (scope === 'active' && isSubjectBusy(dir)) {
    throw new RevisionError(409, 'operation-id-conflict', '本课程正在制作课件或修订中，请完成后再删除。');
  }
  const meta = readCourseMeta(dir, slug);
  const { breakdown, refCount } = classifyCourseFiles(dir, false);
  const needNameMatch = !meta.readable || meta.lessonsTotal > 0 || refCount > 0;
  if (needNameMatch) {
    const typed = typeof confirmName === 'string' ? confirmName.trim() : '';
    if (typed !== meta.name.trim()) {
      throw new RevisionError(400, 'body-invalid', `请输入完整课程名「${meta.name}」以确认删除。`);
    }
  }
  const freedBytes = breakdown.total;
  // 先原子移入 `.learning/.trash/` 再物理删除：若因句柄占用导致移动失败，原课程丝毫无损、绝不留下半删坏目录；
  // 移动一旦成功，书架与 subjects/ 立即干净，即便后续物理清理偶发延迟也不影响任何读写。
  const trashRoot = trashRootOf(resolved);
  const realLearning = realPathOf(path.join(resolved, '.learning'));
  if (!isWithinReal(realLearning, trashRoot)) {
    throw new RevisionError(400, 'path-invalid', '临时回收目录路径越界。');
  }
  sweepTrash(resolved);
  fs.mkdirSync(trashRoot, { recursive: true });
  const quarantined = path.join(trashRoot, `${slug}-${randomUUID()}`);
  const manifest = scope === 'archive' ? readArchiveManifest(resolved, true) : null;
  switchDirectory(dir, quarantined, null, () => {
    if (!manifest || !Object.hasOwn(manifest, slug)) return;
    delete manifest[slug];
    writeArchiveManifest(resolved, manifest);
  });
  let pendingRemoval = true;
  try {
    removeTreeSync(quarantined);
    pendingRemoval = !!fs.lstatSync(quarantined, { throwIfNoEntry: false });
    if (fs.readdirSync(trashRoot).length === 0) fs.rmdirSync(trashRoot);
  } catch {
    // 已安全移出 subjects/archive，残余文件交由 sweepTrash 后续清扫
  }
  return { ok: true, slug, name: meta.name, freedBytes: pendingRemoval ? 0 : freedBytes, pendingRemoval };
}
