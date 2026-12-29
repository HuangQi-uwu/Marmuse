import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// 定位或校验课程记录文件
export function lessonRecord(dir: string, kind: 'attempts' | 'annotations', stem: string): string {
  const target = path.join(dir, kind);
  const status = fs.lstatSync(target, { throwIfNoEntry: false });
  if (status === undefined) {
    return path.join(target, `${stem}.json`);
  }
  if (!status.isDirectory()) {
    throw new Error(`${kind} 必须是独立目录。`);
  }
  const entries = fs.readdirSync(target, { withFileTypes: true });
  const suffix = `${stem.slice(5)}.json`;
  const candidates = entries.filter((entry) => {
    return /^[0-9]{4}-/.test(entry.name) && entry.name.slice(5) === suffix;
  });
  const candidate = candidates[0];
  if (candidate === undefined) {
    return path.join(target, `${stem}.json`);
  }
  if (candidates.length > 1 || !candidate.isFile()) {
    throw new Error(`记录重复或使用链接，请核对 ${kind}/${stem}`);
  }
  return path.join(target, candidate.name);
}

// 校验节点标识格式
export function isValidNodeId(node: unknown): node is string {
  return typeof node === 'string' && /^[a-z0-9]+([.-][a-z0-9]+)*$/.test(node);
}

// 从名称列表中取首个课时编号
export function firstLessonNumber(names: string[], nodeId: string): string | null {
  const matched = names
    .filter((name) => {
      return (
        /^[0-9]{4}-/.test(name)
        && name.endsWith('.md')
        && name.slice(5, -3) === nodeId
      );
    })
    .sort();
  const first = matched[0];
  return first === undefined ? null : first.slice(0, 4);
}

// 查询节点对应课时编号，可复用目录索引
export function lessonNumberOf(
  lessonsDir: string,
  nodeId: string,
  index?: { directory: string; numbers: ReadonlyMap<string, string> },
): string | null {
  if (index !== undefined && index.directory === lessonsDir) {
    const numbered = index.numbers.get(nodeId);
    return numbered ?? null;
  }
  try {
    const names = fs.readdirSync(lessonsDir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
    return firstLessonNumber(names, nodeId);
  } catch {
    return null;
  }
}

// 计算文本版本摘要
export function versionOfText(text: string | null): string {
  if (text === null) {
    return '';
  }
  return createHash('sha256')
    .update(text, 'utf8')
    .digest('hex')
    .slice(0, 16);
}

// 计算空文件的占位版本
export function emptyVersion(file: string): string {
  return versionOfText(`${path.basename(file)}\u0000`);
}
