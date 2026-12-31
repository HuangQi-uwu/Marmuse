import { hostFile } from './configuration.ts';
import fs from 'node:fs';
import path from 'node:path';
import { readSupplementPlan, readSupplementRequest, saveSupplementRequest, supplementRequests, type SupplementRequest as RequestState } from './supplements.ts';

// 申请按科目管理。宿主重启只恢复状态，不自动重放制作。
const requests = new Map<string, RequestState>();
const unsaved = new WeakSet<RequestState>();

// 同一科目只有一个当前申请。归档保留原稿，避免取消或重启后读回旧申请。
function archiveRequest(stage: string) {
  fs.renameSync(path.join(stage, 'request.json'), path.join(stage, 'request.archived.json'));
}

export function commitRequest(dir: string, job: RequestState) {
  const previous = requests.get(hostFile(dir));
  saveSupplementRequest(job);
  if (previous && previous.stage !== job.stage) {
    try { archiveRequest(previous.stage); }
    catch (error) {
      archiveRequest(job.stage);
      throw error;
    }
  }
  requests.set(hostFile(dir), job);
}

export function currentRequest(dir: string) {
  const cached = requests.get(hostFile(dir));
  if (cached && cached.phase !== 'writing' && !fs.existsSync(cached.stage)) requests.delete(hostFile(dir));
  if (!cached || !requests.has(hostFile(dir))) {
    const latest = supplementRequests(dir).at(-1)?.job;
    if (latest) requests.set(hostFile(dir), latest);
    return latest;
  }
  // 即使本进程已有缓存，也须核对原申请，不能覆盖外部换入的旧记录。
  if (!isCurrentRequest(dir, cached)) throw new Error('补课申请已变更，请核对原件。');
  return cached;
}

export function ownWriter(id: unknown) {
  return typeof id === 'string' && /^marmuse-supplement-[a-f0-9-]{36}$/.test(id);
}

export function supplementStatus(dir: string) {
  const job = currentRequest(dir);
  if (!job) return null;
  let plan = job.plan, message = job.message;
  if (job.phase === 'planning') {
    try { plan = readSupplementPlan(dir, job.stage) ?? undefined; }
    catch { message = '方案尚不完整，请在对话中让总控重新整理。'; }
  }
  const stem = '0001-' + job.id;
  const hasDraft = ['review.json', stem + '.md']
    .some(file => fs.lstatSync(path.join(job.stage, file), { throwIfNoEntry: false })?.isFile());
  return { id: job.id, phase: job.phase, recent: job.recent, usage: job.usage, plan, message: job.message || message,
    note: job.note, title: plan?.title, recoverable: job.phase === 'failed' && hasDraft,
    canRepair: job.phase === 'failed' && hasDraft && ownWriter(job.writerSession) && !!job.message };
}

export function isCurrentRequest(dir: string, job: RequestState) {
  if (requests.get(hostFile(dir)) !== job) return false;
  const saved = readSupplementRequest(job.stage)?.job;
  return !!saved && saved.id === job.id && saved.phase === (unsaved.has(job) ? 'writing' : job.phase) && saved.runtime === job.runtime
    && saved.writerSession === job.writerSession && saved.recent === job.recent
    && JSON.stringify(saved.plan) === JSON.stringify(job.plan);
}

export function cancelRequest(dir: string, job: RequestState) {
  if (!isCurrentRequest(dir, job)) return;
  for (const row of supplementRequests(dir)) if (row.job.stage !== job.stage) archiveRequest(row.job.stage);
  archiveRequest(job.stage);
  requests.delete(hostFile(dir));
}

export function finishRequest(dir: string, job: RequestState, failure?: string) {
  if (requests.get(hostFile(dir)) !== job) return;
  if (!isCurrentRequest(dir, job)) {
    requests.delete(hostFile(dir));
    return;
  }
  const result: RequestState = failure !== undefined
    ? { ...job, phase: 'failed', message: failure }
    : { ...job, phase: 'complete', message: '', request: '', note: undefined };
  try {
    saveSupplementRequest(result);
    requests.delete(hostFile(dir));
  } catch (error) {
    // 保留可复验状态，避免当前宿主永久显示“制作中”。
    const interrupted: RequestState = { ...job, phase: 'failed', message: '补课状态保存失败，请检查工作区后复验原稿。' };
    unsaved.add(interrupted);
    requests.set(hostFile(dir), interrupted);
    throw error;
  }
}
