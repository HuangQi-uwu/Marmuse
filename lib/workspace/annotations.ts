import { createScopedLedger } from './record-scope.ts';
import { RECORD_ERRORS } from '../core/contracts.ts';
import { isDirectory } from './read-files.ts';
import { subjectDirOf } from './paths.ts';
import { lessonDirectory } from './supplements.ts';
import { revisionRead } from './revisions.ts';
import { lessonRecord, isValidNodeId, lessonNumberOf, versionOfText, emptyVersion } from './lesson-record.ts';
import { writeAtomicFile } from './atomic-file.ts';
/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · Host 数据层 —— 课件页划选标注读写（零内容解析）

   标注作为派生数据独立存盘于 `<subject_path>/annotations/<NNNN>-<节点id>.json`，
   绝不修改 `.md` / `.quiz.json`。顶层与前端同构：`{ node, operationId, updatedAt, items }`，
   单条标注 `{ id, note, updatedAt, anchor }`，单锚点 `anchor` 支持跨块。

   不兼容旧格式：读到无法识别或损坏的文件按空标注安全降级（`readAnnotations` 返回 null），
   同时保留按原文字节计算的版本号防止静默覆盖。写侧执行 schema 形状校验、`operationId`
   幂等、`expectedVersion` 乐观锁与全量替换写盘。
   ───────────────────────────────────────────────────────────────────────── */

import fs from 'node:fs';
import path from 'node:path';

import { checkOperationId, fingerprintOf, OPERATION_ID_MAX } from '../core/fence.ts';
import { errorBody } from '../core/envelope.ts';
import type { RouteErrorEnvelope } from '../core/envelope.ts';

/* ── 类型 ──────────────────────────────────────────────────────────────── */

export interface AnnotationAnchor {
  /** 所属小节标题（首个标题之前为空串） */
  section: string;
  /** 起始块 DOM 文本 FNV-1a 8 位十六进制哈希 */
  blockHash: string;
  /** 全文可读文本中的近似字符偏移（0 起） */
  hintOffset: number;
  /** 选中的可读文本原文（.katex 原子取 data-tex） */
  exact: string;
  /** 选区前上下文（通常 16–32 字） */
  prefix: string;
  /** 选区后上下文（通常 16–32 字） */
  suffix: string;
}

export type AnnotationColor = 'yellow' | 'green' | 'blue' | 'pink' | 'underline';

export interface Annotation {
  id: string;
  note: string;
  color?: AnnotationColor;
  updatedAt: string;
  anchor: AnnotationAnchor;
}

export interface AnnotationsData {
  node: string;
  operationId: string;
  updatedAt: string;
  items: Annotation[];
}

export interface AnnotationsRead {
  data: AnnotationsData;
  version: string;
  file: string;
}

export interface AnnotationsRefusal extends RouteErrorEnvelope {
  status: number;
  annotations?: AnnotationsData;
  version?: string;
}

export interface AnnotationsSuccess {
  ok: true;
  annotations: AnnotationsData;
  version: string;
}

export type AnnotationsWriteResult = AnnotationsSuccess | AnnotationsRefusal;

/* ── 常量 ──────────────────────────────────────────────────────────────── */

const BLOCK_HASH_RE = /^[0-9a-f]{8}$/;
const ANNOTATION_COLORS = new Set<string>(['yellow', 'green', 'blue', 'pink', 'underline']);

const ANNOTATIONS_MAX = 500;
const NOTE_MAX = 20000;
const EXACT_MAX = 20000;
const CONTEXT_MAX = 64;
const SECTION_MAX = 200;
const JSON_INDENT = 2;

const annotationLedger = createScopedLedger<AnnotationsSuccess>();

// 标注必须区分缺失与读取错误，避免把不可读文件当作新记录。
function readAnnotationText(file: string): string | null {
  try { return fs.readFileSync(file, 'utf8'); } catch (error) { return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : ''; }
}

function compareAnnotationKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/* ── 读取（不兼容旧格式，无法识别即安全降级为空） ───────────────────────── */

function parseAnchor(value: unknown): AnnotationAnchor | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.section !== 'string') return null;
  if (typeof raw.blockHash !== 'string' || !BLOCK_HASH_RE.test(raw.blockHash)) return null;
  if (typeof raw.hintOffset !== 'number' || !Number.isInteger(raw.hintOffset) || raw.hintOffset < 0) return null;
  if (typeof raw.exact !== 'string' || raw.exact.length === 0) return null;
  if (typeof raw.prefix !== 'string' || typeof raw.suffix !== 'string') return null;
  return {
    section: raw.section,
    blockHash: raw.blockHash,
    hintOffset: raw.hintOffset,
    exact: raw.exact,
    prefix: raw.prefix,
    suffix: raw.suffix,
  };
}

function parseItem(value: unknown): Annotation | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || raw.id.trim() === '') return null;
  if (typeof raw.note !== 'string') return null;
  if (typeof raw.updatedAt !== 'string' || raw.updatedAt === '') return null;
  let color: AnnotationColor | undefined;
  if (raw.color !== undefined) {
    if (typeof raw.color !== 'string' || !ANNOTATION_COLORS.has(raw.color)) return null;
    color = raw.color as AnnotationColor;
  }
  const anchor = parseAnchor(raw.anchor);
  if (anchor === null) return null;
  const item: Annotation = { id: raw.id.trim(), note: raw.note, updatedAt: raw.updatedAt, anchor };
  if (color !== undefined) item.color = color;
  return item;
}

function toAnnotationsData(value: unknown): AnnotationsData | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.node !== 'string' || raw.node === '') return null;
  if (typeof raw.operationId !== 'string' || raw.operationId === '') return null;
  if (typeof raw.updatedAt !== 'string' || raw.updatedAt === '') return null;
  if (!Array.isArray(raw.items)) return null;
  const items: Annotation[] = [];
  const seen = new Set<string>();
  for (const entry of raw.items) {
    const item = parseItem(entry);
    if (item === null || seen.has(item.id)) return null;
    seen.add(item.id);
    items.push(item);
  }
  items.sort((a, b) => compareAnnotationKeys(a.id, b.id));
  return {
    node: raw.node,
    operationId: raw.operationId,
    updatedAt: raw.updatedAt,
    items,
  };
}

function loadAnnotations(subjectDir: string, node: string, number: string):
  { text: string | null; data: AnnotationsData | null; version: string; file: string; corrupt: boolean } {
  const file = lessonRecord(subjectDir, 'annotations', number + '-' + node);
  const text = readAnnotationText(file);
  if (text === null) return { text: null, data: null, version: emptyVersion(file), file, corrupt: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { text, data: null, version: versionOfText(text), file, corrupt: true };
  }
  const sameNode = parsed && typeof parsed === 'object' && (parsed as Record<string, unknown>).node === node;
  return { text, data: sameNode ? toAnnotationsData(parsed) : null, version: versionOfText(text), file, corrupt: false };
}

export function readAnnotations({ workspace, subject, node }:
  { workspace?: unknown; subject?: unknown; node?: unknown } = {}, index?: Parameters<typeof lessonNumberOf>[2]): AnnotationsRead | null {
  const subjectDir = lessonDirectory(subjectDirOf(workspace, subject), node);
  if (subjectDir === null || !isValidNodeId(node)) return null;
  const number = lessonNumberOf(path.join(subjectDir, 'lessons'), node, index);
  if (number === null) return null;
  const loaded = loadAnnotations(subjectDir, node, number);
  if (loaded.data === null) return null;
  return { data: loaded.data, version: loaded.version, file: loaded.file };
}

export function annotationsVersion({ workspace, subject, node }:
  { workspace?: unknown; subject?: unknown; node?: unknown } = {}, index?: Parameters<typeof lessonNumberOf>[2]): string {
  const subjectDir = lessonDirectory(subjectDirOf(workspace, subject), node);
  if (subjectDir === null || !isValidNodeId(node)) return '';
  const number = lessonNumberOf(path.join(subjectDir, 'lessons'), node, index);
  if (number === null) return '';
  return loadAnnotations(subjectDir, node, number).version;
}

/* ── 写入校验 ──────────────────────────────────────────────────────────── */

function refusal(status: number, error: string, message: string): AnnotationsRefusal {
  return { status, ...errorBody(error, message) };
}

function toIso(now: unknown): string {
  if (now === undefined || now === null) return new Date().toISOString();
  const date = new Date(now as string | number | Date);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

type AnnotationsVerdict = { ok: true; value: Annotation[] } | { ok: false; message: string };

function verifyAnnotations(raw: unknown): AnnotationsVerdict {
  if (!Array.isArray(raw)) {
    return { ok: false, message: 'items 必须是标注数组：整份全量替换，[] 表示清空' };
  }
  if (raw.length > ANNOTATIONS_MAX) {
    return { ok: false, message: `一次最多写 ${ANNOTATIONS_MAX} 条标注，实际 ${raw.length} 条` };
  }
  const seen = new Set<string>();
  const value: Annotation[] = [];
  for (const [index, entry] of raw.entries()) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      return { ok: false, message: `第 ${index + 1} 条标注必须是对象` };
    }
    const one = entry as Record<string, unknown>;
    const id = typeof one.id === 'string' ? one.id.trim() : '';
    if (id === '') return { ok: false, message: `第 ${index + 1} 条标注的 id 不能是空串` };
    if (seen.has(id)) return { ok: false, message: `标注 id 重复：${id}` };
    seen.add(id);

    if (typeof one.note !== 'string') return { ok: false, message: `标注 ${id} 的 note 必须是字符串` };
    const note = one.note.trim();
    const noteLength = [...note].length;
    if (noteLength > NOTE_MAX) {
      return { ok: false, message: `标注 ${id} 的 note 太长：${noteLength} 个字符（上限 ${NOTE_MAX}）` };
    }

    if (typeof one.updatedAt !== 'string' || one.updatedAt.trim() === '') {
      return { ok: false, message: `标注 ${id} 的 updatedAt 必须是非空字符串（ISO 8601）` };
    }
    const updatedAt = one.updatedAt.trim();

    let color: AnnotationColor | undefined;
    if (one.color !== undefined) {
      if (typeof one.color !== 'string' || !ANNOTATION_COLORS.has(one.color)) {
        return { ok: false, message: `标注 ${id} 的 color 只能是 yellow / green / blue / pink / underline` };
      }
      color = one.color as AnnotationColor;
    }

    const rawAnchor = one.anchor;
    if (typeof rawAnchor !== 'object' || rawAnchor === null || Array.isArray(rawAnchor)) {
      return { ok: false, message: `标注 ${id} 缺少合法的 anchor 对象` };
    }
    const a = rawAnchor as Record<string, unknown>;
    if (typeof a.section !== 'string' || [...a.section].length > SECTION_MAX) {
      return { ok: false, message: `标注 ${id} 的 anchor.section 必须是字符串（上限 ${SECTION_MAX} 字符）` };
    }
    if (typeof a.blockHash !== 'string' || !BLOCK_HASH_RE.test(a.blockHash)) {
      return { ok: false, message: `标注 ${id} 的 anchor.blockHash 必须是 8 位小写十六进制 FNV-1a 哈希` };
    }
    if (typeof a.hintOffset !== 'number' || !Number.isInteger(a.hintOffset) || a.hintOffset < 0) {
      return { ok: false, message: `标注 ${id} 的 anchor.hintOffset 必须是 >= 0 的整数` };
    }
    if (typeof a.exact !== 'string' || a.exact.length === 0) {
      return { ok: false, message: `标注 ${id} 的 anchor.exact 必须是非空字符串` };
    }
    if ([...a.exact].length > EXACT_MAX) {
      return { ok: false, message: `标注 ${id} 的 anchor.exact 过长（上限 ${EXACT_MAX} 字符）` };
    }
    if (typeof a.prefix !== 'string' || [...a.prefix].length > CONTEXT_MAX) {
      return { ok: false, message: `标注 ${id} 的 anchor.prefix 必须是字符串（上限 ${CONTEXT_MAX} 字符）` };
    }
    if (typeof a.suffix !== 'string' || [...a.suffix].length > CONTEXT_MAX) {
      return { ok: false, message: `标注 ${id} 的 anchor.suffix 必须是字符串（上限 ${CONTEXT_MAX} 字符）` };
    }

    const verified: Annotation = {
      id,
      note,
      updatedAt,
      anchor: {
        section: a.section,
        blockHash: a.blockHash,
        hintOffset: a.hintOffset,
        exact: a.exact,
        prefix: a.prefix,
        suffix: a.suffix,
      },
    };
    if (color !== undefined) verified.color = color;
    value.push(verified);
  }
  value.sort((a, b) => compareAnnotationKeys(a.id, b.id));
  return { ok: true, value };
}

export function writeAnnotations({
  workspace, subject, node, items, annotations, expectedVersion, operationId, now, recordEpoch,
}: {
  workspace?: unknown; subject?: unknown; node?: unknown;
  items?: unknown; annotations?: unknown; recordEpoch?: unknown;
  expectedVersion?: unknown; operationId?: unknown; now?: unknown;
} = {}): AnnotationsWriteResult {
  const verdict = checkOperationId(operationId);
  if (!verdict.ok) {
    return refusal(400, 'operation-id-invalid',
      `缺少或过长的 operationId（上限 ${OPERATION_ID_MAX} 字符）：没有它没法区分重复提交与新标注`);
  }
  const opId = verdict.id;

  const subjectDir = lessonDirectory(subjectDirOf(workspace, subject), node);
  if (subjectDir === null) {
    return refusal(400, 'subject-invalid', '科目名不合法：不能为空，也不能带 / 、\\ 或 ..');
  }
  if (!isDirectory(subjectDir)) {
    return refusal(400, 'subject-invalid', `科目不存在：${String(subject)}`);
  }
  if (!isValidNodeId(node)) {
    return refusal(400, 'node-invalid',
      `节点 id 不合法：${JSON.stringify(node)}（要匹配 curriculum.yaml 的 nodes[].id）`);
  }
  const number = lessonNumberOf(path.join(subjectDir, 'lessons'), node);
  if (number === null) {
    return refusal(400, 'lesson-missing', `找不到节点 ${node} 的课件（lessons/<NNNN>-${node}.md）：标注与课件一一对应`);
  }

  const rev = revisionRead(subjectDir, node);
  if (rev?.phase === 'copying' || (rev?.epoch || '') !== (recordEpoch ?? '')) {
    return refusal(409, 'annotations-invalid', '课件已换版，请刷新后重新标注。');
  }
  const rawList = items !== undefined ? items : annotations;
  const checked = verifyAnnotations(rawList);
  if (!checked.ok) {
    return refusal(400, 'annotations-invalid', checked.message);
  }

  const version = expectedVersion === undefined || expectedVersion === null ? '' : String(expectedVersion).trim();
  if (version === '') {
    return refusal(400, 'expected-version-required',
      '缺少 expectedVersion：先读一次 payload 拿到该课件的标注版本号再写');
  }

  const dir = path.join(subjectDir, 'annotations');
  const at = toIso(now);
  const fingerprint = fingerprintOf([
    String(subject), node,
    ...checked.value.map((one) => [
      one.id, one.note, one.updatedAt, one.color ?? '', JSON.stringify(one.anchor),
    ].join('\u0001')),
  ]);

  const ledger = annotationLedger(String(workspace));
  const lookup = ledger.lookup(opId, fingerprint);
  if (lookup.kind === 'replay') return lookup.response;
  if (lookup.kind === 'conflict') {
    return conflict(RECORD_ERRORS.operation,
      '同一个 operationId 又提交了不同的标注：换个 operationId 再写（这次不写盘）',
      subjectDir, node, number);
  }

  const current = loadAnnotations(subjectDir, node, number);
  if (current.corrupt) {
    return refusal(409, 'record-corrupt', '现有标注记录已损坏，已停止覆盖，请先备份并修复该文件。');
  }
  if (version !== current.version) {
    return conflict(RECORD_ERRORS.version,
      '标注数据已经变了：版本号对不上，这次不写（请按当前内容重来）',
      subjectDir, node, number);
  }

  const next: AnnotationsData = {
    node,
    operationId: opId,
    updatedAt: at,
    items: checked.value,
  };
  const body = `${JSON.stringify(next, null, JSON_INDENT)}\n`;

  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (error) {
    return refusal(500, 'write-failed', `建不了 annotations/ 目录：${error instanceof Error ? error.message : String(error)}`);
  }
  const file = lessonRecord(subjectDir, 'annotations', number + '-' + node);
  try {
    writeAtomicFile(file, body);
  } catch (error) {
    return refusal(500, 'write-failed', `写不了 ${path.basename(file)}：${error instanceof Error ? error.message : String(error)}`);
  }

  const response: AnnotationsWriteResult = {
    ok: true,
    annotations: next,
    version: versionOfText(body),
  };
  ledger.remember(opId, fingerprint, response);
  return response;
}

function conflict(error: string, message: string, subjectDir: string, node: string, number: string): AnnotationsRefusal {
  const current = loadAnnotations(subjectDir, node, number);
  const base: AnnotationsRefusal = refusal(409, error, message);
  base.version = current.version;
  if (current.data !== null) base.annotations = current.data;
  return base;
}
