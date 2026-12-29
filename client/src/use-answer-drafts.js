import { attemptNodeId } from './attempt-state.js';
import { DRAFT_SAVE_MS, capAnswerText } from './answer-drafts.js';
import { attemptClock } from './attempt-state.js';
import { attemptJob } from './attempt-writer.js';
import { nowIso } from './constants.js';
import { useCallback, useEffect, useRef, useState } from './runtime.js';

/** 主观题草稿同步到顶层 React 状态的节流间隔（ms），避免逐字敲击触发整页重渲染。 */
const DRAFT_SYNC_MS = 180;

export function useAnswerDrafts({ workspace, slug, node, writer, retryDraft }) {
  const [drafts, setDrafts] = useState(() => new Map());
  // 草稿状态同步写入 ref，保证防抖计时器、blur 与写回执在同一 tick 内读到最新内容。
  const draftsRef = useRef(drafts);
  const draftTimers = useRef(new Map());
  const draftSyncTimer = useRef(null);
  const applyDrafts = useCallback((mutate) => {
    if (draftSyncTimer.current !== null) {
      clearTimeout(draftSyncTimer.current);
      draftSyncTimer.current = null;
    }
    const next = mutate(draftsRef.current);
    draftsRef.current = next;
    setDrafts(next);
    return next;
  }, []);
  useEffect(() => () => {
    if (draftSyncTimer.current !== null) {
      clearTimeout(draftSyncTimer.current);
      draftSyncTimer.current = null;
    }
    draftTimers.current.forEach((timer) => clearTimeout(timer));
    draftTimers.current.clear();
  }, []);
  const flushDraft = useCallback((key) => {
    if (draftSyncTimer.current !== null) {
      clearTimeout(draftSyncTimer.current);
      draftSyncTimer.current = null;
      setDrafts(draftsRef.current);
    }
    const entry = draftsRef.current.get(key);
    if (!entry || !entry.dirty) return;
    if ((entry.pending || 0) > 0) {
      const waiting = draftTimers.current.get(key);
      if (waiting) clearTimeout(waiting);
      draftTimers.current.set(key, setTimeout(() => {
        draftTimers.current.delete(key);
        flushDraft(key);
      }, DRAFT_SAVE_MS));
      return;
    }
    const at = nowIso();
    const text = entry.text;
    const seq = (attemptClock.seq += 1);
    applyDrafts((prev) => {
      const before = prev.get(key);
      if (!before) return prev;
      const next = new Map(prev);
      next.set(key, Object.assign({}, before, { seq, pending: (before.pending || 0) + 1 }));
      return next;
    });
    writer.current.push(attemptJob({
      workspace, subject: slug,
      node: attemptNodeId(key),
      stateKey: key,
      patch: {},
      seq,
      quizVersion: node?.quiz_version,
      expectedVersion: node && node.attempts ? node.attempts.version : '',
      draft: { text, at },
    }));
  }, [applyDrafts, workspace, slug, node && node.id, node?.quiz_version, node && node.attempts && node.attempts.version]);

  retryDraft.current = key => {
    // 离开本课后不使用另一课的版本号，返回原课时恢复重试。
    if (node?.id === attemptNodeId(key)) flushDraft(key);
  };
  const recordDraft = useCallback((key, value) => {
    const text = capAnswerText(value);
    const seq = (attemptClock.seq += 1);
    const prev = draftsRef.current;
    const before = prev.get(key);
    // 仅在尚未发布给 React 的输入批次内复用副本。同步、失焦或回执都会结束该批次。
    const next = draftSyncTimer.current === null ? new Map(prev) : prev;
    next.set(key, {
      text,
      at: before ? before.at : '',
      seq,
      pending: before ? before.pending : 0,
      dirty: true,
      retry: 0,
      error: '',
    });
    draftsRef.current = next;
    if (draftSyncTimer.current !== null) clearTimeout(draftSyncTimer.current);
    draftSyncTimer.current = setTimeout(() => {
      draftSyncTimer.current = null;
      setDrafts(draftsRef.current);
    }, DRAFT_SYNC_MS);
    const timer = draftTimers.current.get(key);
    if (timer) clearTimeout(timer);
    draftTimers.current.set(key, setTimeout(() => {
      draftTimers.current.delete(key);
      flushDraft(key);
    }, DRAFT_SAVE_MS));
  }, [flushDraft]);
  return { drafts, draftsRef, draftTimers, applyDrafts, recordDraft, flushDraft };
}
