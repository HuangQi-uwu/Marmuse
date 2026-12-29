import fs from 'node:fs';
import path from 'node:path';
import { isWithin, isWithinReal } from './paths.ts';
import { readTextIfPresent } from './read-files.ts';
import { cmpCodePoints } from '../core/format.ts';
import { cleanNoteText, fileNameStem, NOTE_MAX } from './reference-format.ts';
import { refusal, type ReferenceRefusal } from './reference-errors.ts';

/** 非 Markdown 个人导入资料的来源索引（隐藏文件，不进入资料清单）。 */
const LEARNER_MANIFEST_FILE = '.learner-manifest.json';

/** 单文件 / 单次批量导入上限（本机 localhost 场景：容纳常见 PDF 教材与高清带图 PPT）。 */
export const REFERENCE_FILE_MAX_BYTES = 50 * 1024 * 1024;
export const REFERENCE_BATCH_MAX_FILES = 10;
export const REFERENCE_BATCH_MAX_BYTES = 100 * 1024 * 1024;

/** 允许通过阅读端导入到 reference/ 的文件扩展名白名单（拒绝可执行脚本与二进制程序）。 */
export const REFERENCE_UPLOAD_EXTS = new Set([
  '.pdf', '.docx', '.pptx', '.xlsx', '.epub',
  '.md', '.markdown', '.txt', '.text', '.csv', '.tsv', '.json', '.yaml', '.yml', '.html', '.htm',
  '.tex', '.py', '.js', '.ts', '.c', '.cpp', '.java', '.rs',
  '.png', '.jpg', '.jpeg', '.webp', '.svg',
]);

/** 同名文件最多试到 -999：到这一步不是碰撞，是有人在灌垃圾。 */
export const COLLISION_MAX = 999;

export interface UploadReferenceFile {
  name: string;
  data: Uint8Array;
  note?: string;
}

export function toPosix(rel: string): string {
  return rel.split(path.sep).join('/');
}

/** 扩展名去掉之后的名字（`README` 没有扩展名，别把它截成空串）。 */
export function stemOf(name: string): string {
  const ext = path.extname(name);
  return ext === '' ? name : name.slice(0, -ext.length);
}

interface LearnerManifestItem {
  added_at: string;
  note?: string;
}
export type LearnerManifest = Map<string, LearnerManifestItem>;

export function readLearnerManifest(dir: string): LearnerManifest {
  const map: LearnerManifest = new Map();
  const text = readTextIfPresent(path.join(dir, LEARNER_MANIFEST_FILE));
  if (!text) return map;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return map;
    for (const [rel, meta] of Object.entries(parsed as Record<string, unknown>)) {
      if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
        const rec = meta as Record<string, unknown>;
        const added = typeof rec.added_at === 'string' ? rec.added_at : '';
        const note = typeof rec.note === 'string' ? rec.note.trim() : '';
        map.set(rel, note ? { added_at: added, note } : { added_at: added });
      }
    }
  } catch { /* 索引损坏时降级为空，不影响资料清单读取 */ }
  return map;
}

export function writeLearnerManifest(
  dir: string,
  realBoundary: string | null,
  updates: Record<string, LearnerManifestItem | null>,
): void {
  const file = path.join(dir, LEARNER_MANIFEST_FILE);
  if (!isWithin(dir, file) || !isWithinReal(realBoundary, file)) return;
  const current = readLearnerManifest(dir);
  for (const [rel, meta] of Object.entries(updates)) {
    if (meta === null) current.delete(rel);
    else current.set(rel, meta);
  }
  if (current.size === 0) {
    fs.rmSync(file, { force: true });
    return;
  }
  const obj: Record<string, LearnerManifestItem> = {};
  for (const [rel, meta] of [...current.entries()].sort((a, b) => cmpCodePoints(a[0], b[0]))) {
    obj[rel] = meta.note ? { added_at: meta.added_at, note: meta.note } : { added_at: meta.added_at };
  }
  const temp = path.join(dir, `${LEARNER_MANIFEST_FILE}.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(temp, JSON.stringify(obj, null, 2) + '\n', { flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

/** now 可注入（测试用）：Date / 毫秒数 / 可解析的字符串都行，读不出来的退回当前时间。 */
export function toIso(now: unknown): string {
  if (now === undefined || now === null) return new Date().toISOString();
  const date = new Date(now as string | number | Date);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

/**
 * 校验并将一批多格式个人参考资料原样落盘到指定 `reference/` 目录（同时更新隐藏来源索引）。
 * 供「建课附带资料」与「课纲导入资料」共用，保证同一套白名单、防重名与路径边界。
 */
export function stageReferenceFiles(
  dir: string,
  realBoundary: string | null,
  files: UploadReferenceFile[],
  now?: unknown,
): { ok: true; relPaths: string[]; items: { path: string; note: string }[] } | ReferenceRefusal {
  if (!Array.isArray(files) || files.length === 0) {
    return refusal(400, 'body-invalid', '请选择至少一个要导入的资料文件。');
  }
  if (files.length > REFERENCE_BATCH_MAX_FILES) {
    return refusal(400, 'body-invalid', `单次最多导入 ${REFERENCE_BATCH_MAX_FILES} 个文件，请分批添加。`);
  }
  let totalBytes = 0;
  const prepared: { stem: string; ext: string; data: Uint8Array; note: string }[] = [];
  for (const item of files) {
    const rawName = typeof item?.name === 'string' ? path.basename(item.name.replace(/\\/g, '/')) : '';
    const ext = path.extname(rawName).toLowerCase();
    if (!rawName || !ext || !REFERENCE_UPLOAD_EXTS.has(ext)) {
      return refusal(400, 'body-invalid', `暂不支持导入「${rawName || '未知文件'}」（仅支持文档、文本、代码与图片格式）。`);
    }
    const data = item?.data;
    if (!(data instanceof Uint8Array) || data.byteLength === 0) {
      return refusal(400, 'body-invalid', `文件「${rawName}」内容为空，无法导入。`);
    }
    if (data.byteLength > REFERENCE_FILE_MAX_BYTES) {
      return refusal(413, 'body-invalid', `文件「${rawName}」超过单文件 50 MB 上限。`);
    }
    const note = cleanNoteText(item?.note);
    if (note === null) {
      return refusal(400, 'body-invalid', `资料用途备注不能超过 ${NOTE_MAX} 字。`);
    }
    totalBytes += data.byteLength;
    if (totalBytes > REFERENCE_BATCH_MAX_BYTES) {
      return refusal(413, 'body-invalid', '本次导入文件总大小超过 100 MB 上限，请分批导入。');
    }
    prepared.push({ stem: fileNameStem(stemOf(rawName)), ext, data, note });
  }

  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (error) {
    return refusal(500, 'write-failed', `建不了 reference/ 目录：${error instanceof Error ? error.message : String(error)}`);
  }

  const written: string[] = [];
  const items: { path: string; note: string }[] = [];
  const manifestUpdates: Record<string, LearnerManifestItem> = {};
  const addedAt = toIso(now);
  try {
    for (const item of prepared) {
      let full: string | null = null;
      for (let index = 1; index <= COLLISION_MAX; index++) {
        const candidate = path.join(dir, `${item.stem}${index === 1 ? '' : `-${index}`}${item.ext}`);
        if (!isWithin(dir, candidate) || !isWithinReal(realBoundary, candidate)) {
          throw refusal(400, 'path-invalid', '目标文件路径超出科目目录范围，已拒绝写入。');
        }
        try {
          fs.writeFileSync(candidate, item.data, { flag: 'wx' });
          full = candidate;
          break;
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === 'EEXIST' || code === 'EISDIR') continue;
          throw refusal(500, 'write-failed', `写不了 ${path.basename(candidate)}：${error instanceof Error ? error.message : String(error)}`);
        }
      }
      if (full === null) {
        throw refusal(409, 'name-conflict', `同名文件太多（试到 -${COLLISION_MAX}）：请改名后再导入。`);
      }
      const rel = toPosix(path.relative(dir, full));
      written.push(full);
      items.push({ path: rel, note: item.note });
      manifestUpdates[rel] = item.note ? { added_at: addedAt, note: item.note } : { added_at: addedAt };
    }
    writeLearnerManifest(dir, realBoundary, manifestUpdates);
    return { ok: true, relPaths: items.map((one) => one.path), items };
  } catch (error) {
    for (const full of written) {
      try { fs.rmSync(full, { force: true }); } catch { /* 尽量回滚 */ }
    }
    if (error && typeof error === 'object' && 'status' in error && 'ok' in error) {
      return error as ReferenceRefusal;
    }
    return refusal(500, 'write-failed', `导入资料失败：${error instanceof Error ? error.message : String(error)}`);
  }
}
