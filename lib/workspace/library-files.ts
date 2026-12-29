import fs from 'node:fs';
import path from 'node:path';
import { splitLines } from '../core/text.ts';
import { cmpCodePoints } from '../core/format.ts';
import { readOptionalText } from './read-files.ts';
import { parseYaml } from '../core/yaml.ts';

type DirEntry = { name: string; isFile(): boolean };
type StatEntry = { isDirectory(): boolean; isFile(): boolean };

// 按 Python 风格拆行。
export function pySplitLines(text: string): string[] {
  const lines = splitLines(String(text));
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

// 转成 Python 风格的字符串。
export function pyStr(value: unknown): string {
  if (value === null || value === undefined) return 'None';
  if (value === true) return 'True';
  if (value === false) return 'False';
  return String(value);
}

// 只读取对象自身属性。
export function pick(
  object: Record<string, unknown> | null | undefined,
  key: string,
  fallback: unknown,
): unknown {
  if (object === null || object === undefined) return fallback;
  if (Object.hasOwn(object, key)) return object[key];
  return fallback;
}

function hasCode(error: unknown, code: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  return (error as { code?: unknown }).code === code;
}

// 列出目录并排序。
export function listNames(
  dir: string,
  { filesOnly = true, suffix = '' }: { filesOnly?: boolean; suffix?: string } = {},
): string[] {
  let entries: DirEntry[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return [];
    throw new Error('无法列出目录 ' + path.basename(dir), { cause: error });
  }
  return entries
    .filter((entry) => (filesOnly === false || entry.isFile()) && entry.name.endsWith(suffix))
    .map((entry) => entry.name)
    .sort(cmpCodePoints);
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// 读取 YAML 映射。
export function readYaml(file: string): Record<string, unknown> {
  const text = readOptionalText(file);
  if (text === null) return {};
  const data = parseYaml(text, { file });
  if (!isMapping(data)) throw new Error(path.basename(file) + ' 必须是 YAML 映射。');
  return data;
}

// 读取 YAML 列表。
export function readYamlList(file: string): unknown[] {
  const text = readOptionalText(file);
  if (text === null) return [];
  const data = parseYaml(text, { file });
  if (data === null) return [];
  if (Array.isArray(data)) return data;
  let shape: string;
  if (typeof data === 'object') {
    const keys = Object.keys(data);
    shape = keys.length > 0 ? '映射（顶层键：' + keys.join('、') + '）' : '空映射 {}';
  } else {
    shape = '一个 ' + typeof data + ' 值';
  }
  throw new Error(file + ' 顶层必须是 YAML 列表，这里读到的是' + shape + '；没有记录时写 []');
}

// 递归收集普通文件名。
export function collectFileNames(root: string, depth = 0): string[] {
  if (depth > 32) return [];
  let entries: DirEntry[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const names: string[] = [];
  for (const entry of entries) {
    const entryPath = path.join(root, entry.name);
    let info: StatEntry;
    try {
      info = fs.statSync(entryPath);
    } catch {
      continue;
    }
    if (info.isDirectory()) {
      for (const child of collectFileNames(entryPath, depth + 1)) names.push(child);
    } else if (info.isFile()) {
      names.push(entry.name);
    }
  }
  return names;
}

// 建立课时文件索引。
export function indexLessons(lessonsDir: string): {
  directory: string;
  files: Map<string, string>;
  numbers: Map<string, string>;
} {
  const files = new Map<string, string>();
  const numbers = new Map<string, string>();
  for (const name of listNames(lessonsDir, { suffix: '.md' })) {
    const id = name.slice(0, -3).replace(/^\d+-/, '');
    if (!files.has(id)) files.set(id, name);
    if (/^\d{4}-/.test(name) && !numbers.has(id)) numbers.set(id, name.slice(0, 4));
  }
  return { directory: lessonsDir, files, numbers };
}

// 提取文件名开头的课时编号。
export function lessonNumber(fileName: string | null): string {
  if (!fileName) return '';
  const prefix = fileName.slice(0, -3);
  const match = /^\d+/.exec(prefix);
  return match === null ? '' : match[0];
}
