// 教学任务按批次合并，答疑和总控按会话及轮次合并。清理、备份必须能完整读取所有来源。
import fs from 'node:fs';
import path from 'node:path';
import { workspaceConfig } from './configuration.ts';
import { writeAtomicFile } from './atomic-file.ts';
import { resolveCourseDir } from './course-index.ts';
import { readGenerations } from './course-generation.ts';
import type { GenerationUsage } from './course-generation.ts';
import { readYaml } from './library-files.ts';
import { isWithinReal, realPathOf } from './paths.ts';
import { isDirectory } from './read-files.ts';
import { RevisionError } from './revision-error.ts';

export interface SessionTurnSample {
  turn: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

interface StoredTask {
  id: string;
  kind: 'main' | 'supplement' | 'revision';
  title: string;
  node?: string;
  mode?: string;
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  turns: number;
  updatedAt: string;
}

interface StoredSession {
  id: string;
  kind: 'qa' | 'coach';
  title: string;
  node?: string;
  updatedAt: string;
  turns: Record<string, { inputTokens: number; outputTokens: number; totalTokens: number }>;
}

interface UsageLedgerFile {
  format: 1;
  tasks: Record<string, StoredTask>;
  sessions: Record<string, StoredSession>;
}

const LEDGER_NAME = 'usage-ledger.json';
const MAX_TOKEN_VALUE = 1_000_000_000;

function emptyLedger(): UsageLedgerFile {
  return { format: 1, tasks: Object.create(null), sessions: Object.create(null) };
}

function clampToken(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_TOKEN_VALUE, Math.round(n));
}

function clampTurns(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(100_000, Math.round(n));
}

function cleanText(value: unknown, max = 160): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\0]+/g, ' ').trim().slice(0, max);
}

function readJsonSafe(file: string, strict = false): Record<string, unknown> | null {
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isFile()) throw new Error('用量来源不是普通文件。');
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('用量来源格式不正确。');
    return raw as Record<string, unknown>;
  } catch {
    if (strict) throw new RevisionError(409, 'record-corrupt', '用量记录无法读取，已保留原件。');
    return null;
  }
}

function normalizeUsageObject(raw: unknown): {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  turns: number;
  updatedAt: string;
} | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const inputTokens = clampToken(obj.inputTokens);
  const outputTokens = clampToken(obj.outputTokens);
  const rawTotal = clampToken(obj.totalTokens);
  const totalTokens = rawTotal > 0 ? rawTotal : inputTokens + outputTokens;
  if (totalTokens <= 0) return null;
  const turns = Math.max(1, clampTurns(obj.turns));
  const updatedAt = typeof obj.updatedAt === 'string' && obj.updatedAt.trim() ? obj.updatedAt.trim().slice(0, 40) : '';
  return { totalTokens, inputTokens, outputTokens, turns, updatedAt };
}

function ledgerFilePath(subjectDir: string): string | null {
  const realDir = realPathOf(subjectDir);
  if (!realDir) return null;
  const stageDir = path.join(subjectDir, '.stage');
  const stageStat = fs.lstatSync(stageDir, { throwIfNoEntry: false });
  if (stageStat && !stageStat.isDirectory()) return null;
  const file = path.join(stageDir, LEDGER_NAME);
  if (!isWithinReal(realDir, file)) return null;
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) return null;
  return file;
}

function readLedger(subjectDir: string, strict = true): UsageLedgerFile {
  const file = ledgerFilePath(subjectDir);
  if (!file && strict) throw new RevisionError(409, 'record-corrupt', '用量账本路径异常，已保留原件。');
  const raw = file ? readJsonSafe(file, strict) : null;
  return decodeLedger(raw, strict);
}

function decodeLedger(raw: Record<string, unknown> | null, strict: boolean) {
  if (!raw) return emptyLedger();
  if (raw.format !== 1 || [raw.tasks, raw.sessions].some(v => v !== undefined && (!v || typeof v !== 'object' || Array.isArray(v)))) {
    if (strict) throw new RevisionError(409, 'record-corrupt', '用量账本格式无法识别，已保留原件。');
    return emptyLedger();
  }
  const out = emptyLedger();
  if (raw.tasks && typeof raw.tasks === 'object' && !Array.isArray(raw.tasks)) {
    for (const [key, item] of Object.entries(raw.tasks as Record<string, unknown>)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const kind = rec.kind;
      if (kind !== 'main' && kind !== 'supplement' && kind !== 'revision') continue;
      const usage = normalizeUsageObject(rec);
      const id = cleanText(rec.id, 120);
      if (!usage || !id) continue;
      out.tasks[key] = {
        id,
        kind,
        title: cleanText(rec.title, 180) || id,
        ...(typeof rec.node === 'string' && rec.node.trim() ? { node: cleanText(rec.node, 80) } : {}),
        ...(typeof rec.mode === 'string' && rec.mode.trim() ? { mode: cleanText(rec.mode, 32) } : {}),
        ...usage,
      };
    }
  }
  if (raw.sessions && typeof raw.sessions === 'object' && !Array.isArray(raw.sessions)) {
    for (const [key, item] of Object.entries(raw.sessions as Record<string, unknown>)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const kind = rec.kind;
      if (kind !== 'qa' && kind !== 'coach') continue;
      const id = cleanText(rec.id, 120);
      if (!id || !rec.turns || typeof rec.turns !== 'object' || Array.isArray(rec.turns)) continue;
      const turns: StoredSession['turns'] = Object.create(null);
      for (const [tKey, tVal] of Object.entries(rec.turns as Record<string, unknown>)) {
        if (!tKey || !tVal || typeof tVal !== 'object' || Array.isArray(tVal)) continue;
        const tv = tVal as Record<string, unknown>;
        const inputTokens = clampToken(tv.inputTokens);
        const outputTokens = clampToken(tv.outputTokens);
        const totalTokens = clampToken(tv.totalTokens) || (inputTokens + outputTokens);
        if (totalTokens <= 0) continue;
        turns[tKey.slice(0, 40)] = { inputTokens, outputTokens, totalTokens };
      }
      if (strict && Object.keys(turns).length !== Object.keys(rec.turns).length) {
        throw new RevisionError(409, 'record-corrupt', '用量账本含有无法识别的轮次，已保留原件。');
      }
      if (Object.keys(turns).length === 0) continue;
      out.sessions[key] = {
        id,
        kind,
        title: cleanText(rec.title, 180) || (kind === 'qa' ? '课内答疑' : '学习总控'),
        ...(typeof rec.node === 'string' && rec.node.trim() ? { node: cleanText(rec.node, 80) } : {}),
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt.trim().slice(0, 40) : '',
        turns,
      };
    }
  }
  if (strict && (Object.keys(out.tasks).length !== Object.keys(raw.tasks ?? {}).length
      || Object.keys(out.sessions).length !== Object.keys(raw.sessions ?? {}).length)) {
    throw new RevisionError(409, 'record-corrupt', '用量账本有无法识别的记录，已保留原件。');
  }
  return out;
}

function mergeTask(prev: StoredTask | undefined, next: StoredTask): StoredTask {
  if (!prev) return next;
  return {
    ...(next.updatedAt > prev.updatedAt ? next : prev),
    totalTokens: Math.max(prev.totalTokens, next.totalTokens),
    inputTokens: Math.max(prev.inputTokens, next.inputTokens),
    outputTokens: Math.max(prev.outputTokens, next.outputTokens),
    turns: Math.max(prev.turns, next.turns),
  };
}

function mergeTurn(previous: StoredSession['turns'][string] | undefined, sample: StoredSession['turns'][string]) {
  return {
    inputTokens: Math.max(previous?.inputTokens ?? 0, sample.inputTokens),
    outputTokens: Math.max(previous?.outputTokens ?? 0, sample.outputTokens),
    totalTokens: Math.max(previous?.totalTokens ?? 0, sample.totalTokens),
  };
}

// 回档只回退学习内容。同一批次或会话轮次按累计值去重，保留两边各自独有的记录。
export function mergeUsageHistory(...sources: (string | null)[]): string | null {
  const result = emptyLedger();
  for (const text of sources) {
    if (text === null) continue;
    const raw = JSON.parse(text);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new RevisionError(409, 'record-corrupt', '用量存档已损坏。');
    const ledger = decodeLedger(raw, true);
    for (const [id, task] of Object.entries(ledger.tasks)) result.tasks[id] = mergeTask(result.tasks[id], task);
    for (const [id, session] of Object.entries(ledger.sessions)) {
      const old = result.sessions[id];
      const turns = old?.turns ?? Object.create(null);
      for (const [turn, sample] of Object.entries(session.turns)) turns[turn] = mergeTurn(turns[turn], sample);
      result.sessions[id] = { ...(old && old.updatedAt > session.updatedAt ? old : session), turns };
    }
  }
  return Object.keys(result.tasks).length || Object.keys(result.sessions).length
    ? JSON.stringify(result, null, 2) + '\n' : null;
}

function writeLedger(subjectDir: string, ledger: UsageLedgerFile): void {
  const stageDir = path.join(subjectDir, '.stage');
  const realDir = realPathOf(subjectDir);
  if (!realDir || !isWithinReal(realDir, stageDir)) {
    throw new RevisionError(400, 'path-invalid', '用量账本目录越界。');
  }
  fs.mkdirSync(stageDir, { recursive: true });
  const file = ledgerFilePath(subjectDir);
  if (!file) throw new RevisionError(400, 'path-invalid', '用量账本路径无效。');
  writeAtomicFile(file, JSON.stringify(ledger, null, 2) + '\n');
}

/** 写入或更新一条主线制课 / 独立补课 / 课件修订的用量记录（幂等覆盖同批次键）。 */
export function recordTaskUsage(
  subjectDir: string,
  entry: {
    key: string;
    id: string;
    kind: 'main' | 'supplement' | 'revision';
    title: string;
    node?: string;
    mode?: string;
    usage?: GenerationUsage;
  },
): void {
  const norm = normalizeUsageObject(entry.usage);
  if (!norm || !entry.key || !entry.id) return;
  try {
    const ledger = readLedger(subjectDir);
    const prev = ledger.tasks[entry.key];
    if (prev && prev.totalTokens === norm.totalTokens && prev.inputTokens === norm.inputTokens
        && prev.outputTokens === norm.outputTokens && prev.turns === norm.turns) {
      return;
    }
    ledger.tasks[entry.key] = mergeTask(prev, {
      id: cleanText(entry.id, 120),
      kind: entry.kind,
      title: cleanText(entry.title, 180) || cleanText(entry.id, 120),
      ...(entry.node ? { node: cleanText(entry.node, 80) } : {}),
      ...(entry.mode ? { mode: cleanText(entry.mode, 32) } : {}),
      ...norm,
      updatedAt: norm.updatedAt || new Date().toISOString(),
    });
    writeLedger(subjectDir, ledger);
    if (entry.usage?.models?.length) workspaceConfig().production?.record(subjectDir, entry.id, entry.usage.models);
  } catch {
    // 用量账本落盘失败不阻断制课、补课或修订主流程
  }
}

/** 按会话与轮次幂等入账课内答疑（qa）或学习总控（coach）的 token 消耗。 */
export function recordSessionTurns(
  subjectDir: string,
  input: {
    sessionId: string;
    kind: 'qa' | 'coach';
    title?: string;
    node?: string;
    turns: SessionTurnSample[];
  },
): { changed: boolean; totalTokens: number } {
  const id = cleanText(input.sessionId, 120);
  if (!id) return { changed: false, totalTokens: 0 };
  const ledger = readLedger(subjectDir);
  const prev = ledger.sessions[id];
  const nextTurns: StoredSession['turns'] = Object.assign(Object.create(null), prev?.turns);
  let changed = false;
  for (const item of input.turns) {
    const turnKey = cleanText(String(item.turn ?? ''), 40);
    if (!turnKey) continue;
    const inputTokens = clampToken(item.inputTokens);
    const outputTokens = clampToken(item.outputTokens);
    const totalTokens = clampToken(item.totalTokens) || (inputTokens + outputTokens);
    if (totalTokens <= 0) continue;
    const old = nextTurns[turnKey];
    if (!old || totalTokens > old.totalTokens || inputTokens > old.inputTokens || outputTokens > old.outputTokens) {
      nextTurns[turnKey] = mergeTurn(old, { inputTokens, outputTokens, totalTokens });
      changed = true;
    }
  }
  const title = cleanText(input.title, 180) || prev?.title || (input.kind === 'qa' ? '课内答疑' : '学习总控');
  const node = cleanText(input.node, 80) || prev?.node;
  if (!changed && prev && prev.title === title && prev.node === node) {
    const sum = Object.values(nextTurns).reduce((acc, t) => acc + t.totalTokens, 0);
    return { changed: false, totalTokens: sum };
  }
  if (Object.keys(nextTurns).length === 0) return { changed: false, totalTokens: 0 };
  ledger.sessions[id] = {
    id,
    kind: input.kind,
    title,
    ...(node ? { node } : {}),
    updatedAt: new Date().toISOString(),
    turns: nextTurns,
  };
  writeLedger(subjectDir, ledger);
  const sum = Object.values(nextTurns).reduce((acc, t) => acc + t.totalTokens, 0);
  return { changed: true, totalTokens: sum };
}

function readNodeTitleMap(subjectDir: string): Map<string, string> {
  const map = new Map<string, string>();
  try {
    const curriculum = readYaml(path.join(subjectDir, 'curriculum.yaml'));
    const nodes = Array.isArray(curriculum.nodes) ? curriculum.nodes : [];
    for (const [idx, node] of (nodes as { id?: unknown; title?: unknown }[]).entries()) {
      const id = typeof node?.id === 'string' ? node.id : '';
      const title = typeof node?.title === 'string' && node.title.trim() ? node.title.trim() : id;
      if (id) map.set(id, `第 ${idx + 1} 课 · ${title}`);
    }
  } catch { /* 忽略无法读取的大纲 */ }
  const suppDir = path.join(subjectDir, 'supplements');
  if (isDirectory(suppDir)) {
    try {
      for (const entry of fs.readdirSync(suppDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const meta = readJsonSafe(path.join(suppDir, entry.name, 'lesson.json'));
        if (meta && typeof meta.title === 'string' && meta.title.trim()) {
          map.set(entry.name, meta.title.trim());
        }
      }
    } catch { /* 名称缺失时仍按节点统计。 */ }
  }
  return map;
}

function collectDiskTasks(subjectDir: string, nodeTitles: Map<string, string>, ledger: UsageLedgerFile, strict: boolean): Map<string, StoredTask> {
  const found = new Map<string, StoredTask>();

  const put = (key: string, next: StoredTask) => {
    const prev = found.get(key);
    found.set(key, mergeTask(prev, next));
  };

  // 1. 持久账本（包含历史批次与清理后留存的记录）
  for (const [key, task] of Object.entries(ledger.tasks)) {
    put(key, task);
  }

  // 2. 主线制课 .stage/generation.json（历史存量课程开箱即见）
  try {
    for (const job of readGenerations(subjectDir)) {
      const norm = normalizeUsageObject(job.usage);
      if (!norm) continue;
      const key = `main:${job.node}:${job.session}`;
      put(key, {
        id: `${job.node}:${job.session}`,
        kind: 'main',
        node: job.node,
        title: nodeTitles.get(job.node) || job.node,
        ...norm,
      });
    }
  } catch (error) { if (strict) throw error; }

  // 3. 独立补课 .stage/supplement-*/request.json
  const stageDir = path.join(subjectDir, '.stage');
  if (isDirectory(stageDir)) {
    try {
      for (const entry of fs.readdirSync(stageDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !/^supplement-[a-f0-9-]{36}$/.test(entry.name)) continue;
        const req = readJsonSafe(path.join(stageDir, entry.name, 'request.json'), strict)
          ?? readJsonSafe(path.join(stageDir, entry.name, 'request.archived.json'), strict);
        if (!req || typeof req.id !== 'string') continue;
        const norm = normalizeUsageObject(req.tokenUsage);
        if (!norm) continue;
        const plan = req.plan && typeof req.plan === 'object' ? req.plan as Record<string, unknown> : null;
        const title = cleanText(plan?.title, 180) || nodeTitles.get(req.id) || '独立补课';
        put(`supplement:${req.id}`, {
          id: req.id,
          kind: 'supplement',
          node: req.id,
          title,
          ...norm,
        });
      }
    } catch (error) { if (strict) throw error; }
  }

  // 4. 课件修订 .revisions/<node>/<id>/request.json（含独立补课目录下的 .revisions/）
  const scanRevisionsRoot = (revRoot: string) => {
    if (!isDirectory(revRoot)) return;
    try {
      for (const nodeEntry of fs.readdirSync(revRoot, { withFileTypes: true })) {
        if (!nodeEntry.isDirectory()) continue;
        const nodeDir = path.join(revRoot, nodeEntry.name);
        for (const revEntry of fs.readdirSync(nodeDir, { withFileTypes: true })) {
          if (!revEntry.isDirectory() || !/^[a-f0-9-]{36}$/.test(revEntry.name)) continue;
          const req = readJsonSafe(path.join(nodeDir, revEntry.name, 'request.json'), strict);
          if (!req || typeof req.id !== 'string') continue;
          const norm = normalizeUsageObject(req.tokenUsage);
          if (!norm) continue;
          const nodeId = typeof req.node === 'string' ? req.node : nodeEntry.name;
          const mode = typeof req.mode === 'string' ? req.mode : 'repair';
          const fallbackUpdated = typeof req.completed === 'string' ? req.completed
            : typeof req.created === 'string' ? req.created : '';
          put(`revision:${req.id}`, {
            id: req.id,
            kind: 'revision',
            node: nodeId,
            mode,
            title: nodeTitles.get(nodeId) || nodeId,
            totalTokens: norm.totalTokens,
            inputTokens: norm.inputTokens,
            outputTokens: norm.outputTokens,
            turns: norm.turns,
            updatedAt: norm.updatedAt || fallbackUpdated,
          });
        }
      }
    } catch (error) { if (strict) throw error; }
  };
  scanRevisionsRoot(path.join(subjectDir, '.revisions'));
  const suppDir = path.join(subjectDir, 'supplements');
  if (isDirectory(suppDir)) {
    try {
      for (const entry of fs.readdirSync(suppDir, { withFileTypes: true })) {
        if (entry.isDirectory()) scanRevisionsRoot(path.join(suppDir, entry.name, '.revisions'));
      }
    } catch (error) { if (strict) throw error; }
  }

  return found;
}


export function usageSnapshot(subjectDir: string, strict = false) {
  const ledger = readLedger(subjectDir, strict);
  const nodeTitles = readNodeTitleMap(subjectDir);
  const tasks = collectDiskTasks(subjectDir, nodeTitles, ledger, strict);
  return { ledger, nodeTitles, tasks };
}

export function buildPortableUsageLedger(subjectDir: string): string | null {
  const { ledger, tasks } = usageSnapshot(subjectDir, true);
  if (!tasks.size && !Object.keys(ledger.sessions).length) return null;
  return JSON.stringify({ ...ledger, tasks: Object.fromEntries(tasks) }, null, 2) + '\n';
}

export function snapshotCourseUsage(subjectDir: string): void {
  const { ledger, tasks } = usageSnapshot(subjectDir, true);
  const changed = [...tasks].some(([key, task]) => {
    const old = ledger.tasks[key];
    return !old || task.totalTokens !== old.totalTokens || task.turns !== old.turns
      || task.inputTokens !== old.inputTokens || task.outputTokens !== old.outputTokens;
  });
  if (changed) writeLedger(subjectDir, { ...ledger, tasks: Object.fromEntries(tasks) });
}

/** 校验并落盘客户端上报的答疑 / 总控会话轮次用量。 */
export function ingestSessionUsage(
  workspace: string,
  body: {
    subject: unknown;
    kind: unknown;
    sessionId: unknown;
    node?: unknown;
    title?: unknown;
    turns: unknown;
  },
): { ok: true; totalTokens: number } {
  const resolved = path.resolve(workspace);
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const dir = resolveCourseDir(resolved, subject, 'active');
  if (!dir) throw new RevisionError(404, 'not-found', '找不到目标课程。');
  const kind = body.kind;
  if (kind !== 'qa' && kind !== 'coach') {
    throw new RevisionError(400, 'body-invalid', '用量类型只接受 qa 或 coach。');
  }
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
  const validId = kind === 'qa'
    ? /^marmuse-qa-[a-f0-9-]{8,64}$/i.test(sessionId)
    : /^marmuse-coach-[a-f0-9]{16,32}-[a-f0-9-]{8,64}$/i.test(sessionId);
  if (!validId) {
    throw new RevisionError(400, 'body-invalid', '会话标识无效。');
  }
  if (!Array.isArray(body.turns) || body.turns.length === 0 || body.turns.length > 500) {
    throw new RevisionError(400, 'body-invalid', '轮次用量列表无效。');
  }
  const turns: SessionTurnSample[] = [];
  for (const raw of body.turns) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const rec = raw as Record<string, unknown>;
    const turn = cleanText(String(rec.turn ?? ''), 40);
    const inputTokens = clampToken(rec.inputTokens);
    const outputTokens = clampToken(rec.outputTokens);
    const totalTokens = clampToken(rec.totalTokens) || (inputTokens + outputTokens);
    if (!turn || totalTokens <= 0) continue;
    turns.push({ turn, inputTokens, outputTokens, totalTokens });
  }
  if (turns.length === 0) {
    return { ok: true, totalTokens: 0 };
  }
  const res = recordSessionTurns(dir, {
    sessionId,
    kind,
    node: typeof body.node === 'string' ? body.node : undefined,
    title: typeof body.title === 'string' ? body.title : undefined,
    turns,
  });
  return { ok: true, totalTokens: res.totalTokens };
}
