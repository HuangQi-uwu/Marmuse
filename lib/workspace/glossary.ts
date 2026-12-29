// 科目术语表（GLOSSARY.md）的安全读取、单课发布自动合并与阅读端增删改写入。
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import {
  glossaryTermKey, mergeGlossaryEntries, parseGlossaryDocument, parseGlossaryDelta, renderGlossaryMarkdown,
} from '../core/glossary.ts';
import type { GlossaryTerm } from '../core/glossary.ts';
import { courseDirectory } from './course-settings.ts';
import { isWithinReal, realPathOf } from './paths.ts';

const MAX_GLOSSARY_BYTES = 1_000_000;
const NODE_ID_RE = /^[a-z0-9]+([.-][a-z0-9]+)*$/;

export class GlossaryError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function fail(code: string, message: string, status = 400): never {
  throw new GlossaryError(code, message, status);
}

export function glossaryHash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function safeGlossaryFile(root: string): string {
  const file = path.join(root, 'GLOSSARY.md');
  if (!isWithinReal(realPathOf(root), file)) fail('path-invalid', '术语表路径超出当前科目目录。');
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) fail('file-shape-unknown', 'GLOSSARY.md 必须是普通文件。');
  return file;
}

function readSnapshot(root: string) {
  const file = safeGlossaryFile(root);
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && stat.size > MAX_GLOSSARY_BYTES) fail('file-shape-unknown', 'GLOSSARY.md 文件过大，请检查原文件。');
  const text = stat ? fs.readFileSync(file, 'utf8') : '';
  return { file, text, version: glossaryHash(text) };
}

function writeAtomic(file: string, text: string) {
  if (Buffer.byteLength(text) > MAX_GLOSSARY_BYTES) fail('body-invalid', '术语表容量超出上限，请先精简词条。');
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, text, { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, file);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

/** 单课发布时调用：将 `deliver/lessons/<stem>.glossary.json` 确定性去重合并进科目 `GLOSSARY.md`。 */
export function mergeSubjectGlossary(subjectDir: string, subjectName: string, nodeId: string, rawDelta: Buffer | string) {
  const deltaText = Buffer.isBuffer(rawDelta) ? rawDelta.toString('utf8') : rawDelta;
  const parsed = parseGlossaryDelta(deltaText);
  if (!parsed.ok) fail('body-invalid', parsed.error);
  if (!parsed.terms.length) return { added: 0, enriched: 0, version: readSnapshot(subjectDir).version };
  const snap = readSnapshot(subjectDir);
  const merged = mergeGlossaryEntries(snap.text, subjectName, parsed.terms, nodeId);
  if (merged.added > 0 || merged.enriched > 0) {
    writeAtomic(snap.file, merged.markdown);
  }
  return { added: merged.added, enriched: merged.enriched, version: glossaryHash(merged.markdown) };
}

function cleanText(value: unknown, max: number, label: string, required = false): string {
  if (value === undefined || value === null) {
    if (required) fail('body-invalid', `请填写${label}。`);
    return '';
  }
  if (typeof value !== 'string' || value.includes('\0')) fail('body-invalid', `${label}格式不正确。`);
  const text = value.replace(/\s+/g, ' ').trim();
  if (required && !text) fail('body-invalid', `请填写${label}。`);
  if (text.length > max) fail('body-invalid', `${label}最多 ${max} 字。`);
  return text;
}

/** 阅读端术语表增删改入口：校验工作区科目边界与 expectedVersion 乐观锁，原子写回 GLOSSARY.md。 */
export function mutateSubjectGlossary(workspace: string, subject: unknown, input: Record<string, unknown>) {
  const dir = courseDirectory(workspace, subject);
  if (!dir || typeof subject !== 'string') fail('subject-invalid', '找不到科目。');
  const snap = readSnapshot(dir);
  if (typeof input.expectedVersion !== 'string' || input.expectedVersion !== snap.version) {
    fail('version-conflict', '术语表已变化，请刷新后再保存。', 409);
  }
  const doc = parseGlossaryDocument(snap.text);
  if (!doc.groups.length) doc.groups.push({ title: '术语', terms: [] });
  const action = String(input.action || '');

  if (action === 'save') {
    const term = cleanText(input.term, 80, '术语名称', true);
    if (term.includes('**:')) fail('body-invalid', '术语名称不能包含 **: 。');
    const def = cleanText(input.def, 600, '术语定义', true);
    const source = cleanText(input.source, 120, '定义依据', false);
    const rawNode = cleanText(input.node, 80, '出处节点', false);
    const node = rawNode && NODE_ID_RE.test(rawNode) ? rawNode : '';
    const originalTerm = cleanText(input.originalTerm, 80, '原术语名称', false);
    const originalKey = originalTerm ? glossaryTermKey(originalTerm) : '';
    const nextKey = glossaryTermKey(term);

    let existingGroup = doc.groups.find(group => group.title === '术语') ?? doc.groups[0];
    let existingIndex = -1;
    if (originalKey) {
      for (const group of doc.groups) {
        const idx = group.terms.findIndex(item => glossaryTermKey(item.term) === originalKey);
        if (idx >= 0) { existingGroup = group; existingIndex = idx; break; }
      }
      if (existingIndex < 0) fail('not-found', '找不到要编辑的术语。', 404);
    }

    for (const group of doc.groups) {
      const clash = group.terms.find((item, idx) =>
        !(group === existingGroup && idx === existingIndex)
        && glossaryTermKey(item.term) === nextKey);
      if (clash) fail('body-invalid', `术语「${clash.term}」已存在，请直接编辑该词条或换个名称。`);
    }

    const prev = existingIndex >= 0 ? existingGroup.terms[existingIndex] : null;
    const entry: GlossaryTerm = {
      term,
      def,
      ...(node ? { node } : prev?.node && !Object.hasOwn(input, 'node') ? { node: prev.node } : {}),
      ...(source ? { source } : {}),
    };
    if (existingIndex >= 0) {
      existingGroup.terms[existingIndex] = entry;
    } else {
      existingGroup.terms.push(entry);
    }
    const markdown = renderGlossaryMarkdown(doc, subject);
    writeAtomic(snap.file, markdown);
    return { ok: true, glossary: doc.groups, version: glossaryHash(markdown) };
  }

  if (action === 'delete') {
    const targetTerm = cleanText(input.term, 80, '术语名称', true);
    const key = glossaryTermKey(targetTerm);
    let removed = false;
    for (const group of doc.groups) {
      const before = group.terms.length;
      group.terms = group.terms.filter(item => glossaryTermKey(item.term) !== key);
      if (group.terms.length !== before) removed = true;
    }
    if (!removed) fail('not-found', '没有找到这条术语。', 404);
    const markdown = renderGlossaryMarkdown(doc, subject);
    writeAtomic(snap.file, markdown);
    return { ok: true, glossary: doc.groups, version: glossaryHash(markdown) };
  }

  fail('body-invalid', '不支持这项术语操作。');
}
