// 用户资料、扁平记忆卡片、用户控制各存一份。读操作不创建、迁移或覆盖任何文件。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { emptyLearnerProfile, MEMORY_KINDS, validLearnerProfile } from '../core/personalization.ts';
import type { LearnerProfile, MemoryKind, MemoryControls, ObservationStore } from '../core/personalization.ts';
import { fail } from '../core/memory-changes.ts';
import { writeAtomicFile } from './atomic-file.ts';
import { courseDirectory } from './course-settings.ts';
import { isWithinReal, realPathOf } from './paths.ts';

export function scopedRoot(workspace: string, subject = '') {
  if (!subject) return path.join(workspace, '.learning');
  return courseDirectory(workspace, subject) ?? fail('subject-invalid', '找不到科目。');
}
function safeFile(workspace: string, file: string) {
  if (!isWithinReal(realPathOf(workspace), file)) fail('path-invalid', '资料路径不在学习工作区内。');
  const directory = fs.lstatSync(path.dirname(file), { throwIfNoEntry: false });
  if (directory && !directory.isDirectory()) fail('path-invalid', '资料目录不能使用链接。');
  const entry = fs.lstatSync(file, { throwIfNoEntry: false });
  if (entry && !entry.isFile()) fail('file-shape-unknown', '资料必须是普通文件。');
  return file;
}
export function snapshot(workspace: string, file: string) {
  safeFile(workspace, file);
  const size = fs.lstatSync(file, { throwIfNoEntry: false })?.size;
  if (size === 0 || (size && size > 2_000_000)) fail('file-shape-unknown', '资料文件为空或过大，请检查原文件。');
  const text = size ? fs.readFileSync(file, 'utf8') : '';
  if (Buffer.byteLength(text) > 2_000_000) fail('file-shape-unknown', '资料文件过大，请先检查原文件。');
  return { file, text, version: createHash('sha256').update(text).digest('hex') };
}
function parsed<T>(text: string, fallback: T): T {
  if (!text) return fallback;
  try { return JSON.parse(text) as T; } catch { return fail('file-shape-unknown', '资料 JSON 无法读取，已保留原文件。'); }
}
interface Change { file: string; value: unknown; expected: unknown }

// 联动修改须在首次写入前验证全部版本和容量。后续写入失败时只撤回本次写入的内容。
export function commitPersonalization(workspace: string, changes: Change[]) {
  const plans = changes.map(({ file, value, expected }) => {
    const base = snapshot(workspace, file);
    if (expected !== base.version) fail('version-conflict', '资料已变化，请先读取新版再保存。', 409);
    const text = JSON.stringify(value, null, 2) + '\n';
    if (Buffer.byteLength(text) > 2_000_000) fail('body-invalid', '记忆容量不足，请先精简观察与证据。');
    return { file, before: base.text, text };
  });
  const written: typeof plans = [];
  try {
    for (const plan of plans) {
      writeAtomicFile(plan.file, plan.text, 0o600);
      written.push(plan);
    }
  } catch (error) {
    for (const { file, before, text } of written.reverse()) {
      if (snapshot(workspace, file).text !== text) continue;
      if (before) writeAtomicFile(file, before, 0o600);
      else fs.unlinkSync(file);
    }
    throw error;
  }
}

export function readLearnerProfile(workspace: string) {
  const base = snapshot(workspace, path.join(scopedRoot(workspace), 'profile.json'));
  const data = parsed<{ format: number; values: LearnerProfile }>(base.text, { format: 1, values: emptyLearnerProfile() });
  if (!data || data.format !== 1 || !validLearnerProfile(data.values)) {
    fail('file-shape-unknown', 'profile.json 只接受当前六项个人资料，请核对字段。原文件未改动。');
  }
  return { values: data.values, version: base.version, saved: !!base.text };
}
// 只由用户页面的路由调用。机器记忆工具没有此操作。
export function saveLearnerProfile(workspace: string, values: unknown, expected: unknown) {
  if (!validLearnerProfile(values)) fail('body-invalid', '请检查个人资料，每项最多 3000 字。');
  // 即使调用方知道旧文件的版本，也不能通过直接提交新资料覆盖不支持的格式。
  readLearnerProfile(workspace);
  commitPersonalization(workspace, [{ file: path.join(scopedRoot(workspace), 'profile.json'), value: { format: 1, values }, expected }]);
  return readLearnerProfile(workspace);
}
export function readMemoryControls(workspace: string, subject = '') {
  const base = snapshot(workspace, path.join(scopedRoot(workspace, subject), 'memory-controls.json'));
  const data = parsed<MemoryControls>(base.text, { format: 1, paused: false, rejected: [] });
  if (!data || data.format !== 1 || typeof data.paused !== 'boolean' || !Array.isArray(data.rejected)
    || !data.rejected.every(item => item && typeof item.topic === 'string' && typeof item.text === 'string' && typeof item.at === 'string')) {
    fail('file-shape-unknown', '记忆控制记录格式不正确，已保留原文件。');
  }
  return { ...data, version: base.version };
}
function validKind(value: unknown): value is MemoryKind | undefined {
  return value === undefined || (typeof value === 'string' && MEMORY_KINDS.includes(value as MemoryKind));
}
export function readLearningObservations(workspace: string, subject = '') {
  const base = snapshot(workspace, path.join(scopedRoot(workspace, subject), 'learning-memory.json'));
  const data = parsed<ObservationStore>(base.text, { format: 1, entries: [] });
  if (!data || data.format !== 1 || !Array.isArray(data.entries) || data.entries.length > 80
    || !data.entries.every(item => item && typeof item.topic === 'string' && typeof item.text === 'string'
      && typeof item.updated === 'string' && typeof item.author === 'string' && typeof item.active === 'boolean'
      && validKind(item.kind) && (item.pinned === undefined || typeof item.pinned === 'boolean')
      && Array.isArray(item.history) && item.history.every(old => old && typeof old.text === 'string' && typeof old.updated === 'string')
      && Array.isArray(item.evidence) && item.evidence.length <= 8
      && item.evidence.every(e => e && (e.subject === undefined || typeof e.subject === 'string')
        && typeof e.source === 'string' && !!e.source.trim()
        && typeof e.quote === 'string' && !!e.quote.trim()))) {
    fail('file-shape-unknown', '学习记忆格式不正确，已保留原文件。');
  }
  return { ...data, version: base.version };
}
