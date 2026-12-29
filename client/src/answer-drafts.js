import { attemptReconcileMaps, attemptStateKey } from './attempt-state.js';
import { LIMITS } from './contract.js';

// 草稿文本截断、读取、合并与保存结算。
export const DRAFT_SAVE_MS = 900;
const ANSWER_TEXT_MAX = LIMITS.answerCodePoints;

export function capAnswerText(value) {
  if (value == null) return '';
  const text = typeof value === 'string' ? value : String(value);
  const max = ANSWER_TEXT_MAX;
  if (!(max > 0) || text.length === 0) return '';
  if (text.length <= max) return text;
  let count = 0;
  let index = 0;
  while (index < text.length && count < max) {
    const code = text.codePointAt(index);
    index += code > 0xffff ? 2 : 1;
    count += 1;
  }
  return text.slice(0, index);
}

export function draftsFromPayload(node) {
  const out = new Map();
  if (!node || node.id == null) return out;
  const drafts = node.attempts?.drafts;
  if (!drafts || typeof drafts !== 'object' || Array.isArray(drafts)) return out;
  for (const [id, draft] of Object.entries(drafts)) {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) continue;
    if (typeof draft.文本 !== 'string') continue;
    const rawText = draft.文本;
    const text = rawText.trim() === '' ? '' : rawText;
    const at = typeof draft.时 === 'string' ? draft.时 : '';
    out.set(attemptStateKey(node.id, id), {
      text,
      at,
      seq: 0,
      pending: 0,
      dirty: false,
      retry: 0,
    });
  }
  return out;
}

export function mergeNodeDrafts(local, nodeId, incoming, allowSeq) {
  return attemptReconcileMaps(local, nodeId, incoming, allowSeq, true);
}

export function settleDraft(prev, job, saved) {
  const key = job?.stateKey;
  const old = prev.get(key);
  if (!old) return prev;
  const out = new Map(prev);
  const entry = { ...old, pending: Math.max(0, (old.pending || 0) - 1) };
  if (saved) {
    if (typeof saved.时 === 'string' && saved.时 !== '') entry.at = saved.时;
    entry.dirty = entry.text !== job.draftText;
    entry.retry = 0;
    entry.error = '';
  } else {
    entry.dirty = true;
    entry.retry = (old.retry || 0) + 1;
    if (entry.retry > 3) entry.error = '草稿保存失败，刷新页面前请重试。';
  }
  out.set(key, entry);
  return out;
}
