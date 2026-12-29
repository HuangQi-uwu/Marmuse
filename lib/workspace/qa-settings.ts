import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  defaultQaSettings,
  QA_DEFAULTS_FILE,
  QA_SETTINGS_FILE,
  validateQaSettingsInput,
} from '../core/qa-settings.ts';
import type { QaSettings } from '../core/qa-settings.ts';
import { isSubjectSlug, isWithinReal, realPathOf } from './paths.ts';
import { RevisionError } from './revision-error.ts';

export interface GlobalQaDefaultsView {
  values: QaSettings;
  saved: boolean;
}

export interface CourseQaSettingsView {
  values: QaSettings;
  saved: boolean;
  inherited: boolean;
}

function writeAtomicJson(rootDir: string, filePath: string, payload: unknown, createOnly = false): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (!isWithinReal(realPathOf(rootDir), filePath)) {
    throw new RevisionError(400, 'path-invalid', '答疑设置路径不在工作区内。');
  }
  const entry = fs.lstatSync(filePath, { throwIfNoEntry: false });
  if (entry && !entry.isFile()) {
    throw new RevisionError(400, 'body-invalid', '答疑设置文件必须是普通文件。');
  }
  if (readQaJsonFile(rootDir, filePath) && createOnly) {
    throw new RevisionError(409, 'version-conflict', '答疑偏好已存在，请重新读取。');
  }
  const temp = `${filePath}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(payload, null, 2) + '\n', { flag: 'wx' });
    if (!createOnly) fs.renameSync(temp, filePath);
    else {
      // 硬链接仅在目标不存在时原子发布，拒绝覆盖另一窗口刚保存的配置。
      try { fs.linkSync(temp, filePath); } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
          throw new RevisionError(409, 'version-conflict', '答疑偏好已更新，请重新读取。');
        }
        throw error;
      }
    }
  } finally {
    try { fs.rmSync(temp, { force: true }); } catch { /* 清理临时文件失败时忽略 */ }
  }
}

function readQaJsonFile(rootDir: string, filePath: string): QaSettings | null {
  if (!isWithinReal(realPathOf(rootDir), filePath)) throw new RevisionError(400, 'path-invalid', '无法确认答疑设置路径。');
  const filename = path.basename(filePath);
  let text: string;
  try {
    const stat = fs.lstatSync(filePath, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isFile() || stat.size <= 0 || stat.size > 64 * 1024) {
      throw new RevisionError(409, 'record-corrupt', filename + ' 文件异常，已停止覆盖。');
    }
    text = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error instanceof RevisionError) throw error;
    throw new RevisionError(500, 'internal', filename + ' 读取失败，请检查文件权限或占用。');
  }
  try {
    const raw: unknown = JSON.parse(text);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error();
    const rec = raw as Record<string, unknown>;
    const values = rec.format === 1 ? rec.values : !('format' in rec) ? raw : null;
    if (!values || typeof values !== 'object' || !Object.keys(defaultQaSettings()).some(key => Object.hasOwn(values, key))) throw new Error();
    const checked = validateQaSettingsInput(values);
    if (checked.ok) return checked.value;
  } catch { /* 格式错误不应进入迁移逻辑 */ }
  throw new RevisionError(409, 'record-corrupt', filename + ' 格式损坏，请先修复原文件。');
}

export function readGlobalQaDefaults(workspace: string): GlobalQaDefaultsView {
  const learningDir = path.join(path.resolve(workspace), '.learning');
  const file = path.join(learningDir, QA_DEFAULTS_FILE);
  const loaded = readQaJsonFile(workspace, file);
  if (!loaded) return { values: defaultQaSettings(), saved: false };
  return { values: loaded, saved: true };
}

export function saveGlobalQaDefaults(workspace: string, input: unknown, createOnly = false): GlobalQaDefaultsView {
  const checked = validateQaSettingsInput(input);
  if (!checked.ok) throw new RevisionError(400, 'body-invalid', checked.message);
  const file = path.join(path.resolve(workspace), '.learning', QA_DEFAULTS_FILE);
  writeAtomicJson(workspace, file, { format: 1, values: checked.value }, createOnly);
  return { values: checked.value, saved: true };
}

export function readCourseQaSettings(workspace: string, subjectDir: string): CourseQaSettingsView {
  const file = path.join(subjectDir, QA_SETTINGS_FILE);
  const loaded = readQaJsonFile(subjectDir, file);
  if (loaded) return { values: loaded, saved: true, inherited: false };
  const globalDefaults = readGlobalQaDefaults(workspace);
  return { values: globalDefaults.values, saved: false, inherited: true };
}

export function saveCourseQaSettings(subjectDir: string, input: unknown): CourseQaSettingsView {
  const checked = validateQaSettingsInput(input);
  if (!checked.ok) throw new RevisionError(400, 'body-invalid', checked.message);
  const file = path.join(subjectDir, QA_SETTINGS_FILE);
  writeAtomicJson(subjectDir, file, { format: 1, values: checked.value });
  return { values: checked.value, saved: true, inherited: false };
}

/** 建课时直接拉取全局默认写入新课 qa-settings.json，不经总控调整。 */
export function seedCourseQaSettings(workspace: string, subjectDir: string): QaSettings {
  const globalDefaults = readGlobalQaDefaults(workspace);
  const file = path.join(subjectDir, QA_SETTINGS_FILE);
  writeAtomicJson(subjectDir, file, { format: 1, values: globalDefaults.values });
  return globalDefaults.values;
}

export function applyGlobalQaToCourse(workspace: string, subjectDir: string): {
  course: CourseQaSettingsView;
  global: GlobalQaDefaultsView;
} {
  const global = readGlobalQaDefaults(workspace);
  const course = saveCourseQaSettings(subjectDir, global.values);
  return { course, global };
}

export function applyGlobalQaToAllCourses(workspace: string, input?: unknown): {
  global: GlobalQaDefaultsView;
  updatedCount: number;
  updatedSlugs: string[];
} {
  const global = input !== undefined ? saveGlobalQaDefaults(workspace, input) : readGlobalQaDefaults(workspace);
  const subjectsRoot = path.join(path.resolve(workspace), '.learning', 'subjects');
  const updatedSlugs: string[] = [];
  if (fs.existsSync(subjectsRoot)) {
    const entries = fs.readdirSync(subjectsRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      if (!isSubjectSlug(entry.name)) continue;
      const dir = path.join(subjectsRoot, entry.name);
      if (!isWithinReal(realPathOf(workspace), dir)) continue;
      if (!fs.existsSync(path.join(dir, 'subject.yaml'))) continue;
      saveCourseQaSettings(dir, global.values);
      updatedSlugs.push(entry.name);
    }
  }
  return { global, updatedCount: updatedSlugs.length, updatedSlugs };
}
