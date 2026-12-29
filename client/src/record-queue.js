import { RECORD_ERRORS } from './contract.js';
import { routeCode } from './constants.js';

// 同一页面串行写入。队首在收到最终回执前留在队列中，重试沿用原操作编号。
export function createRecordQueue(hooks, policy) {
  const pages = new Map();
  function page(key) {
    if (!pages.has(key)) pages.set(key, { jobs: [], version: '', seen: new Set(), busy: false });
    return pages.get(key);
  }
  function confirm(state, version) {
    if (typeof version !== 'string' || !version) return;
    state.version = version;
    state.seen.add(version);
  }
  function acceptVersion(key, version) {
    const state = page(key);
    if (state.jobs.length) return false;
    // 版本是内容摘要，已见过的非当前值来自旧快照。
    if (version !== state.version && state.seen.has(version)) return false;
    confirm(state, version);
    return true;
  }
  async function deliver(state, job) {
    let note = null;
    for (let retries = 0; ; retries++) {
      const request = {
        workspace: job.workspace, subject: job.subject, node: job.node,
        ...policy.fields(job), operationId: job.operationId,
        expectedVersion: state.version || job.expectedVersion || '',
      };
      let result;
      try { result = await hooks.send(request); }
      catch (error) {
        result = { status: 0, body: { error: { code: RECORD_ERRORS.network, message: String(error) } } };
      }
      const body = result.body || {};
      confirm(state, body.version);
      const conflict = result.status === 409 && routeCode(body) === RECORD_ERRORS.version;
      if (conflict && policy.canRetry?.(job, retries)) {
        note = policy.retryNote(body);
        hooks.onRefused(job, body, true);
        continue;
      }
      state.jobs.shift();
      if (result.status === 200 && body.ok) return hooks.onApplied(job, body, note);
      // 在通知界面前取走过期快照，避免误删回调中新增的任务。
      const stale = conflict && policy.snapshot ? state.jobs.splice(0) : [];
      hooks.onRefused(job, body, false);
      for (const item of stale) hooks.onRefused(item, body, false);
      return;
    }
  }
  async function drain(state) {
    state.busy = true;
    try {
      while (state.jobs.length) await deliver(state, state.jobs[0]);
    } finally {
      state.busy = false;
    }
  }
  return {
    acceptVersion,
    push(job) {
      const state = page(job.lineKey);
      if (job.expectedVersion) state.seen.add(job.expectedVersion);
      state.jobs.push(job);
      if (!state.busy) void drain(state);
    },
    pending: key => pages.get(key)?.jobs.length || 0,
  };
}
