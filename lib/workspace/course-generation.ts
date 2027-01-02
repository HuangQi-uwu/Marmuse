import fs from 'node:fs';
import path from 'node:path';
import { writeAtomicFile } from './atomic-file.ts';
import { ownSession, workspaceConfig } from './configuration.ts';
import { RevisionError } from './revision-error.ts';

export const lessonPrefix = 'marmuse-lesson-';

// 每个节点只保留最新批次。索引同步读改写，路径由宿主生成。
export interface Generation {
  host?: string;
  node: string;
  role: string;
  session: string;
  version: string;
  shuffleVersion?: number;
  failure?: string;
  repairable?: boolean;
  repairs?: { body: number; quiz: number };
  published?: boolean;
  usage?: GenerationUsage;
}

export interface GenerationUsage {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  turns: number;
  models: string[];
  updatedAt: string;
  lastSample?: string;
}

export function usageSampleOf(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '';
  const value = raw as Record<string, unknown>;
  const input = Number(value.inputTokens), output = Number(value.outputTokens), total = Number(value.totalTokens);
  if (![input, output, total].some(Number.isFinite)) return '';
  const inputTokens = Number.isFinite(input) ? Math.max(0, input) : 0;
  const outputTokens = Number.isFinite(output) ? Math.max(0, output) : 0;
  const totalTokens = Number.isFinite(total) ? Math.max(0, total) : inputTokens + outputTokens;
  const routes = Array.isArray(value.routes) ? value.routes : [];
  const models = routes.map(route => route && typeof route === 'object' ? String((route as Record<string, unknown>).model || '') : '')
    .filter(Boolean);
  return JSON.stringify({ inputTokens, outputTokens, totalTokens, models, batch: value.usageBatch });
}

export function addGenerationUsage(
  previous: GenerationUsage | undefined,
  raw: unknown,
  skipSample?: string,
): GenerationUsage | undefined {
  if (!raw || typeof raw !== 'object') return previous;
  const value = raw as Record<string, unknown>;
  const input = Number(value.inputTokens), output = Number(value.outputTokens), total = Number(value.totalTokens);
  if (![input, output, total].some(Number.isFinite)) return previous;
  const inputTokens = Number.isFinite(input) ? Math.max(0, input) : 0;
  const outputTokens = Number.isFinite(output) ? Math.max(0, output) : 0;
  const totalTokens = Number.isFinite(total) ? Math.max(0, total) : inputTokens + outputTokens;
  const routes = Array.isArray(value.routes) ? value.routes : [];
  const models = routes.map(route => route && typeof route === 'object' ? String((route as Record<string, unknown>).model || '') : '')
    .filter(Boolean);
  const sample = JSON.stringify({ inputTokens, outputTokens, totalTokens, models, batch: value.usageBatch });
  if (previous?.lastSample === sample) return previous;
  if (!previous && skipSample && skipSample === sample) return previous;
  return {
    totalTokens: (previous?.totalTokens || 0) + totalTokens,
    inputTokens: (previous?.inputTokens || 0) + inputTokens,
    outputTokens: (previous?.outputTokens || 0) + outputTokens,
    turns: (previous?.turns || 0) + (Number.isSafeInteger(value.calls) && Number(value.calls) > 0 ? Number(value.calls) : 1),
    models: [...new Set([...(previous?.models || []), ...models])],
    updatedAt: new Date().toISOString(),
    lastSample: sample,
  };
}

export class LessonLocks {
  private byDir = new Map<string, Map<string, string>>();
  has(dir: string, node?: string) {
    return node === undefined ? this.byDir.has(dir) : !!this.byDir.get(dir)?.has(node);
  }
  get(dir: string, node: string) { return this.byDir.get(dir)?.get(node); }
  keys() { return this.byDir.keys(); }
  set(dir: string, node: string, session: string) {
    if (!this.byDir.has(dir)) this.byDir.set(dir, new Map());
    this.byDir.get(dir)!.set(node, session);
  }
  delete(dir: string, node: string) {
    const group = this.byDir.get(dir);
    group?.delete(node);
    if (!group?.size) this.byDir.delete(dir);
  }
}
const activeJobs = new LessonLocks();
export const running = Object.freeze({
  has: activeJobs.has.bind(activeJobs),
  get: activeJobs.get.bind(activeJobs),
  keys: activeJobs.keys.bind(activeJobs),
});

/** 锁由启动方持有，迟到的重复释放不得影响后续批次。 */
export function beginGeneration(dir: string, node: string, session: string) {
  if (activeJobs.has(dir, node)) throw new RevisionError(409, 'operation-id-conflict', '本课正在制作。');
  activeJobs.set(dir, node, session);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeJobs.delete(dir, node);
  };
}

export function stageOf(dir: string, job: Generation) {
  return path.join(dir, '.stage', job.role + '-' + job.node + '-' + job.session);
}

function readObject(file: string) {
  try {
    if (fs.lstatSync(file).isFile()) return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { /* 写作中可能正在替换任务单，读不到时不交接。 */ }
  return null;
}

export function validJob(job: Generation) {
  const usage = job && job.usage;
  if (!job || typeof job.node !== 'string' || !/^[a-z0-9]+([.-][a-z0-9]+)*$/.test(job.node)
      || job.role !== 'practice-evaluator'
      // 兼容旧工作区中 format 2 的批次路径，新会话只使用栖白前缀。
      || typeof job.session !== 'string' || !/^(?:marmuse|studymate)-lesson-[a-f0-9-]{36}$/.test(job.session)
      || typeof job.version !== 'string' || !/^[a-f0-9]{64}$/.test(job.version)
      || (job.published !== undefined && typeof job.published !== 'boolean')
      || (job.repairable !== undefined && typeof job.repairable !== 'boolean')
      || (job.repairs !== undefined && (!job.repairs || ![job.repairs.body, job.repairs.quiz].every(n => Number.isSafeInteger(n) && n >= 0)))
      || (job.failure !== undefined && typeof job.failure !== 'string')
      || (usage !== undefined && (!usage || typeof usage !== 'object'
        || !Number.isFinite(usage.totalTokens) || !Number.isFinite(usage.inputTokens)
        || !Number.isFinite(usage.outputTokens) || !Number.isFinite(usage.turns)
        || !Array.isArray(usage.models)))) return null;
  return job;
}

export function readGenerations(dir: string): Generation[] {
  const root = path.join(dir, '.stage');
  const stat = fs.lstatSync(root, { throwIfNoEntry: false });
  if (!stat) return [];
  const fail = () => { throw new RevisionError(409, 'record-corrupt', '制作索引 generation.json 格式无效，仅接受 format:2/jobs 与独立出题角色，已保留原件。'); };
  if (!stat.isDirectory()) return fail();
  const file = path.join(root, 'generation.json');
  const entry = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!entry) return [];
  if (!entry.isFile()) return fail();
  let value;
  try { value = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fail(); }
  if (!value || value.format !== 2 || !Array.isArray(value.jobs)) return fail();
  const seen = new Set<string>();
  for (const job of value.jobs) {
    if (!validJob(job) || seen.has(job.node)) return fail();
    seen.add(job.node);
  }
  return value.jobs;
}
export function readGeneration(dir: string, node: string) {
  return readGenerations(dir).find(job => job.node === node);
}

export function saveGeneration(dir: string, job: Generation) {
  if (!validJob(job)) throw new RevisionError(409, 'record-corrupt', '制作作业格式无效，未更新索引。');
  const root = path.join(dir, '.stage');
  if (!fs.lstatSync(root).isDirectory()) throw new Error('请核对暂存目录。');
  const jobs = [...readGenerations(dir).filter(old => old.node !== job.node), job];
  writeAtomicFile(path.join(root, 'generation.json'), JSON.stringify({ format: 2, jobs }));
}

function readTicket(dir: string, slug: string, job: Generation) {
  const stage = stageOf(dir, job);
  if (!fs.lstatSync(path.dirname(stage), { throwIfNoEntry: false })?.isDirectory()
      || !fs.lstatSync(stage, { throwIfNoEntry: false })?.isDirectory()) return null;
  const t = readObject(path.join(stage, 'task.json'));
  if (!t || t.batch !== path.basename(stage) || t.subject !== slug || t.task !== 'bundle'
      || t.role !== job.role || t.node !== job.node || typeof t.phase !== 'string') return null;
  return t;
}

export function ticketPhase(dir: string, slug: string, job: Generation): string | null {
  return job.published === true ? 'complete' : readTicket(dir, slug, job)?.phase ?? null;
}

// 只在制作任务中推进交稿。状态查询始终只读。
export function collectHandoff(dir: string, slug: string, job: Generation): string | null {
  const ticket = readTicket(dir, slug, job);
  if (ticket?.phase !== 'writing-quiz') return ticket?.phase ?? null;
  const stage = stageOf(dir, job);
  const handoff = readObject(path.join(stage, 'handoff.json'));
  if (handoff?.role !== job.role || !['succeeded', 'blocked'].includes(handoff.status)) return ticket.phase;
  const phase = handoff.status === 'succeeded' ? 'review' : 'blocked';
  writeAtomicFile(path.join(stage, 'task.json'), JSON.stringify({ ...ticket, phase }));
  return phase;
}

export function generationStatus(dir: string, job: Generation | null, phase: string | null,
  version: string, next?: string) {
  if (!job || (phase === 'complete' && !job.usage)) return null;
  const active = running.get(dir, job.node) === job.session;
  if (!active && next !== job.node && !job.usage) return null;
  if (phase === 'complete' && job.usage) {
    return { node: job.node, active: false, recoverable: false, phase: 'complete', message: '', partial: false, usage: job.usage, ...(job.repairs && { repairs: job.repairs }) };
  }
  const signed = phase === 'review' || phase === 'copying';
  const stale = version !== job.version;
  const message = stale ? '大纲或预设已变更，旧稿不能直接发布。'
    : typeof job.failure === 'string' ? job.failure.slice(0, 240)
    : phase === 'blocked' ? '制作已阻断，请查看制作会话。'
    : signed ? '发布中断，可复验原稿，无需重新制作。' : '制作中断，请先核对制作会话是否已结束。';
  return {
    ...(job.repairs && { repairs: job.repairs }),
    ...(!active && !stale && ownSession(job) && (phase === 'draft-ready' || (phase === 'review' && job.repairable)) && { repairable: true }),
    ...(phase === 'writing-quiz' && !active && !stale && workspaceConfig().resumeDraft && ownSession(job)
      && { resumable: true }),
    node: job.node, active, recoverable: !active && signed && !stale,
    phase: active ? (phase === 'copying' ? 'publishing' : signed ? 'review' : 'writing') : 'failed',
    message: active ? '' : message,
    partial: phase === 'copying',
    usage: job.usage,
  };
}
