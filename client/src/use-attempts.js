import { attemptNodeId, attemptPrefix } from './attempt-state.js';
import { draftsFromPayload, mergeNodeDrafts, settleDraft } from './answer-drafts.js';
import { attemptClock, attemptsFromPayload, attemptsFromReceipt, mergeNodeAttempts, settleAttempt } from './attempt-state.js';
import { attemptJob, createAttemptWriter, refusalNote, sendAttempt } from './attempt-writer.js';
import { routeCode } from './constants.js';
import { React, useCallback, useEffect, useRef, useState } from './runtime.js';
import { useAnswerDrafts } from './use-answer-drafts.js';

export function useAttempts({ workspace, slug, node, reload, readSeq }) {
  const [attempts, setAttempts] = useState(() => new Map());
  /* 作答与草稿串行写队列（单节点 FIFO + 版本号乐观锁） */
  const quizVersions = useRef(new Map());
  const recordScope = useRef('');
  const retryDraft = useRef(null);
  const writer = useRef(null);
  const { drafts, draftsRef, draftTimers, applyDrafts, recordDraft, flushDraft } =
    useAnswerDrafts({ workspace, slug, node, writer, retryDraft });
  if (writer.current === null) {
    writer.current = createAttemptWriter({
      send: sendAttempt,
      onApplied: (job, body, note) => {
        if (quizVersions.current.get(job.lineKey) !== job.quizVersion) return;
        if (job.kind === 'draft') {
          const saved = body && body.attempts && body.attempts['草稿']
            ? body.attempts['草稿'][job.questionId] : null;
          applyDrafts((prev) => settleDraft(prev, job, saved));
          return;
        }
        const incoming = attemptsFromReceipt(job.node, body.attempts);
        setAttempts((prev) => mergeNodeAttempts(settleAttempt(prev, job, note), job.node, incoming, job.seq));
        reload();
      },
      onRefused: (job, body, retrying) => {
        if (quizVersions.current.get(job.lineKey) !== job.quizVersion) return;
        if (job.kind === 'draft') {
          if (retrying) return;
          applyDrafts((prev) => settleDraft(prev, job, null));
          if (routeCode(body) === 'questions-invalid') { reload(); return; }
          if (routeCode(body) === 'version-conflict') {
            applyDrafts((prev) => {
              const entry = prev.get(job.stateKey);
              if (!entry) return prev;
              const next = new Map(prev);
              next.set(job.stateKey, Object.assign({}, entry, {
                error: '这道题在其他页面也被修改了，当前草稿仍保留，请手动重试。',
              }));
              return next;
            });
            reload();
            return;
          }
          const before = draftsRef.current.get(job.stateKey);
          const retry = before && before.retry ? before.retry : 0;
          if (retry > 3) return;
          const timer = draftTimers.current.get(job.stateKey);
          if (timer) clearTimeout(timer);
          draftTimers.current.set(job.stateKey, setTimeout(() => {
            draftTimers.current.delete(job.stateKey);
            retryDraft.current?.(job.stateKey);
          }, 1500 * retry));
          return;
        }
        if (retrying) return;
        setAttempts((prev) => settleAttempt(prev, job, refusalNote(body, false)));
        reload();
      },
    });
  }
  const record = useCallback((key, patch) => {
    const seq = (attemptClock.seq += 1);
    setAttempts((prev) => {
      const before = prev.get(key);
      const next = new Map(prev);
      next.set(key, Object.assign(
        { at: '刚刚', chosen: null, correct: false, self: undefined, reason: undefined },
        before,
        patch,
        { seq, pending: (before && before.pending ? before.pending : 0) + 1, note: undefined },
      ));
      return next;
    });
    writer.current.push(attemptJob({
      workspace, subject: slug,
      node: attemptNodeId(key),
      stateKey: key,
      patch,
      seq,
      quizVersion: node?.quiz_version,
      expectedVersion: node && node.attempts ? node.attempts.version : '',
    }));
  }, [workspace, slug, node && node.id, node?.quiz_version, node && node.attempts && node.attempts.version]);

  // 本地题目键以节点开头，同名节点跨科目时不能继承旧的待写状态。
  (React.useLayoutEffect || useEffect)(() => {
    if (!slug) return;
    const scope = workspace + '/' + slug;
    if (recordScope.current && recordScope.current !== scope) {
      quizVersions.current.clear();
      draftTimers.current.forEach(timer => clearTimeout(timer));
      draftTimers.current.clear();
      applyDrafts(() => new Map());
      setAttempts(new Map());
    }
    recordScope.current = scope;
  }, [workspace, slug]);

  // 合并盘上作答与草稿（受 readSeq 栅栏保护，不覆盖未落盘的本地新作答）
  useEffect(() => {
    if (!node || !node.attempts) return;
    const line = JSON.stringify([workspace, slug, node.id]);
    const versions = quizVersions.current;
    if (versions.has(line) && versions.get(line) !== node.quiz_version) {
      const prefix = attemptPrefix(node.id);
      for (const [key, timer] of draftTimers.current) {
        if (key.startsWith(prefix)) { clearTimeout(timer); draftTimers.current.delete(key); }
      }
      const withoutOldQuestions = prev => new Map([...prev].filter(([key]) => !key.startsWith(prefix)));
      setAttempts(withoutOldQuestions);
      applyDrafts(withoutOldQuestions);
    }
    versions.set(line, node.quiz_version);
    writer.current.acceptVersion(line, node.attempts.version);
    for (const [key, entry] of draftsRef.current) {
      if (key.startsWith(attemptPrefix(node.id)) && entry.dirty && !entry.pending && !entry.error
          && entry.retry && !draftTimers.current.has(key)) retryDraft.current?.(key);
    }
    setAttempts((prev) => mergeNodeAttempts(prev, node.id, attemptsFromPayload(node), readSeq));
    applyDrafts((prev) => mergeNodeDrafts(prev, node.id, draftsFromPayload(node), readSeq));
  }, [workspace, slug, node && node.id, node?.quiz_version, node && node.attempts && node.attempts.version]);
  return { attempts, record, drafts, recordDraft, flushDraft };
}
