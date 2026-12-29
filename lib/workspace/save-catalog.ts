import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildLibrary, buildSubject } from './library.ts';
import { isSubjectBusy } from './course-busy.ts';
import { RevisionError } from './revision-error.ts';

export const learning = (root: string) => path.join(root, '.learning');
export const vault = (root: string) => path.join(root, '.marmuse-saves');
export const stat = (file: string) => fs.lstatSync(file, { throwIfNoEntry: false });
const message = (e: unknown) => e instanceof Error ? e.message : String(e);
export function reject(reason: string): never {
  throw new RevisionError(409, 'version-conflict', reason);
}

export function directory(dir: string) {
  const info = stat(dir);
  if (info && !info.isDirectory()) reject('不是普通目录，已停止操作：' + dir);
  return !!info;
}

export function readText(file: string) {
  if (!stat(file)?.isFile()) reject('文件缺失或不是普通文件：' + file);
  return fs.readFileSync(file, 'utf8');
}

// 目录摘要包含空目录，按文件名稳定排序。只从实际目录枚举，绝不执行清单中的路径。
interface Visitor {
  directory(relative: string): void;
  file(source: string, relative: string): void;
}
export function scan(dir: string, visitor?: Visitor, snapshot = false) {
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(256 * 1024);
  let bytes = 0;
  const resources: string[] = [];
  function visit(rel: string) {
    const source = path.join(dir, rel);
    const info = stat(source);
    if (info?.isDirectory()) {
      hash.update(JSON.stringify([rel, 'dir']));
      visitor?.directory(rel);
      for (const name of fs.readdirSync(source).sort()) {
        const child = rel ? rel + '/' + name : name;
        if (snapshot && (child === '.trash' || /^(subjects|archive)\/[^/]+\/\.stage$/.test(child))) continue;
        visit(child);
      }
      return;
    }
    if (!info?.isFile()) reject('无法读取链接或特殊文件：' + rel);
    if (/\/(sources|reference|resources)\//.test(rel)) resources.push(rel.replace(/^(archive|subjects)\//, ''));
    bytes += info.size;
    hash.update(JSON.stringify([rel, info.size]));
    const fd = fs.openSync(source, 'r');
    try {
      let count;
      while ((count = fs.readSync(fd, buffer))) hash.update(buffer.subarray(0, count));
    } finally { fs.closeSync(fd); }
    visitor?.file(source, rel);
  }
  visit('');
  return { digest: hash.digest('hex'), bytes, resources };
}

export function courses(root: string) {
  return ['subjects', 'archive'].flatMap(scope => {
    const base = path.join(learning(root), scope);
    if (!directory(base)) return [];
    return fs.readdirSync(base, { withFileTypes: true }).filter(entry => entry.isDirectory())
      .map(({ name }) => ({ slug: name, dir: path.join(base, name), scope }));
  });
}

export function summarize(root: string) {
  const meta = path.join(learning(root), 'library.json');
  if (stat(meta) && !JSON.parse(readText(meta))?.name?.trim()) reject('书库名称损坏。');
  for (const file of ['profile.json', 'qa-defaults.json', 'memory-controls.json', 'learning-memory.json']) {
    const full = path.join(learning(root), file);
    if (stat(full)) JSON.parse(readText(full));
  }
  const library = buildLibrary({ workspace: root, readOnly: true });
  const items = courses(root).map(({ slug, dir, scope }) => {
    if (!stat(path.join(dir, 'subject.yaml'))?.isFile()) reject('缺少课程信息：' + slug);
    const subject = (scope === 'subjects' && library.subjects.find(s => s.slug === slug))
      || buildSubject(dir, slug, root, true);
    if (subject.supplementIssues?.length) reject(subject.supplementIssues.join('、'));
    return { slug, subject };
  });
  const nodes = items.flatMap(({ subject }) => [...subject.nodes, ...(subject.supplements || [])]);
  return {
    name: library.library_name,
    courses: items.map(({ slug, subject }) => ({ slug, name: subject.name || slug })),
    done: nodes.filter(n => n.tier === '已学完').length,
    answers: nodes.reduce((n, item) => n + Object.keys(item.attempts.questions).length, 0),
    notes: nodes.reduce((n, item) => n + item.annotations.items.length, 0),
  };
}

export function current(root: string) {
  const exists = directory(learning(root));
  const tree = exists ? scan(learning(root)) : { digest: 'missing', resources: [], bytes: 0 };
  const busy = exists && courses(root).some(item => isSubjectBusy(item.dir));
  try {
    return { ...tree, busy, stats: summarize(root), error: '' };
  } catch (e) {
    return { ...tree, busy, stats: null, error: message(e) };
  }
}

export function identity(root: string) {
  if (!directory(root)) reject('书库目录不可用，请重新连接。');
  const base = vault(root);
  if (!directory(base)) return '';
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('.writing-')) continue;
    const previous = path.join(base, entry.name, 'previous');
    if (stat(previous)) reject('上次操作中断，请先检查保留的原件：' + previous);
  }
  const file = path.join(base, 'id');
  if (!stat(file) && !fs.readdirSync(base).length) return '';
  const id = readText(file).trim();
  if (!id) reject('无法核对书库身份。');
  return id;
}

export function slotInfo(root: string, index: number, id: string) {
  const slot = path.join(vault(root), 'slot-' + index);
  const empty = { index, name: '', time: '', bytes: 0, token: 'empty', error: '', locked: false };
  try {
    if (!directory(slot)) return empty;
    const token = scan(slot).digest;
    const result = { ...empty, token };
    try {
      const meta = JSON.parse(readText(path.join(slot, 'manifest.json')));
      if (typeof meta.name === 'string') result.name = meta.name;
      if (typeof meta.time === 'string') result.time = meta.time;
      if (meta.format > 1) return { ...result, locked: true, error: '存档格式较新，请升级后再试。' };
      if (meta.id !== id) return { ...result, locked: true, error: '书库身份不匹配。' };
      const tree = scan(learning(slot));
      if (meta.format !== 1 || meta.index !== index || tree.digest !== meta.digest) reject('存档校验失败，文件缺失或已更改。');
      return { ...result, ...tree, stats: summarize(slot) };
    } catch (e) { return { ...result, error: message(e) }; }
  } catch (e) { return { ...empty, locked: true, token: '', error: message(e) }; }
}

export function listSaves(workspace: string) {
  const id = identity(workspace);
  return { workspace, current: current(workspace), slots: [1, 2, 3].map(i => slotInfo(workspace, i, id)) };
}
