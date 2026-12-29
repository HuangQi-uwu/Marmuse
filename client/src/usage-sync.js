import { READER_ROUTES } from './contract.js';
import { jsonPost, requestJson } from './http.js';
import { readerHost } from './reader-host.js';
import { useEffect } from './runtime.js';

export const USAGE_ENDPOINT = READER_ROUTES.usage.path;
const USAGE_REPORTED_FINGERPRINTS = new Map();

/** 观察在线答疑或学习总控会话，在每轮结束后幂等同步轮次 token 消耗至课程账本。 */
export function useSessionUsageSync({
  servicesVersion,
  workspace,
  subjectSlug,
  kind,
  sessionId,
  reference,
  nodeId = '',
  title = '',
}) {
  useEffect(() => {
    if (!workspace || !subjectSlug || !sessionId || !reference) return undefined;
    let source;
    try { source = readerHost().messages?.(reference); } catch { return undefined; }
    if (!source?.usage) return undefined;
    let closed = false;
    let timer = null;

    const flush = () => {
      if (closed) return;
      let turns;
      try { turns = source.usage(); } catch { return; }
      if (!Array.isArray(turns) || !turns.length) return;
      const fp = workspace + '|' + subjectSlug + '|' + sessionId + '|'
        + turns.map((t) => t.turn + ':' + t.totalTokens + ':' + t.inputTokens + ':' + t.outputTokens).join(',');
      if (USAGE_REPORTED_FINGERPRINTS.get(sessionId) === fp) return;
      USAGE_REPORTED_FINGERPRINTS.set(sessionId, fp);
      if (USAGE_REPORTED_FINGERPRINTS.size > 128) {
        USAGE_REPORTED_FINGERPRINTS.delete(USAGE_REPORTED_FINGERPRINTS.keys().next().value);
      }
      void requestJson(USAGE_ENDPOINT, jsonPost({
        workspace,
        subject: subjectSlug,
        kind,
        sessionId,
        ...(nodeId ? { node: nodeId } : {}),
        ...(title ? { title } : {}),
        turns,
      })).then(({ response }) => {
        if (!response.ok && USAGE_REPORTED_FINGERPRINTS.get(sessionId) === fp) {
          USAGE_REPORTED_FINGERPRINTS.delete(sessionId);
        }
      }).catch(() => {
        if (USAGE_REPORTED_FINGERPRINTS.get(sessionId) === fp) {
          USAGE_REPORTED_FINGERPRINTS.delete(sessionId);
        }
      });
    };

    const schedule = () => {
      if (closed) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; flush(); }, 600);
    };

    let stop;
    try { stop = source.subscribe(schedule); }
    catch { closed = true; clearTimeout(timer); return undefined; }
    schedule();
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      try { stop?.(); } catch { /* 会话已经释放 */ }
    };
  }, [servicesVersion, workspace, subjectSlug, kind, sessionId, reference, nodeId, title]);
}
