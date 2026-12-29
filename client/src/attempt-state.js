// 做题记录键、时钟与统一的不可变 Map 合并。
export const attemptClock = { seq: 0 };

export function attemptSeqNow() {
  return attemptClock.seq;
}

export function attemptPrefix(nodeId) {
  return nodeId + '|';
}

export function attemptNodeId(key) {
  const text = String(key);
  const cut = text.indexOf('|');
  return cut < 0 ? text : text.slice(0, cut);
}

export function attemptKey(nodeId, anchor, index) {
  return `${nodeId}|${anchor}|${index}`;
}

export function attemptStateKey(nodeId, id) {
  const text = String(id);
  const cut = text.lastIndexOf('#');
  if (cut < 0) return attemptKey(nodeId, '', text);
  return attemptKey(nodeId, text.slice(0, cut), text.slice(cut + 1));
}

export function attemptQuestionId(stateKey) {
  const text = String(stateKey);
  const first = text.indexOf('|');
  const last = text.lastIndexOf('|');
  if (first < 0 || last <= first) return '#' + text.slice(last + 1);
  return `${text.slice(first + 1, last)}#${text.slice(last + 1)}`;
}

function attemptFromDisk(last) {
  last ??= {};
  const entry = {
    at: last.时 || '',
    chosen: typeof last.选 === 'number' && Number.isFinite(last.选) ? last.选 : null,
    correct: last.对 === true,
    self: last.自评,
    reason: last.错因,
    seq: 0,
    pending: 0,
  };
  if (typeof last.作答 === 'string' && last.作答 !== '') entry.text = last.作答;
  if (typeof last.预测 === 'string' && last.预测 !== '') entry.prediction = last.预测;
  return entry;
}

function attemptsToLocal(nodeId, questions) {
  const out = new Map();
  if (!questions || typeof questions !== 'object') return out;
  for (const [id, record] of Object.entries(questions)) {
    const key = attemptStateKey(nodeId, id);
    out.set(key, attemptFromDisk(record?.上次结果));
  }
  return out;
}

export function attemptsFromPayload(node) {
  return attemptsToLocal(node?.id, node?.attempts?.questions);
}

export function attemptsFromReceipt(nodeId, attempts) {
  return attemptsToLocal(nodeId, attempts?.题);
}

// 供答题记录与草稿共用的不可变 Map 对账。
export function attemptReconcileMaps(local, nodeId, incoming, allowSeq, draftMode = false) {
  const prefix = attemptPrefix(nodeId);
  const limit = allowSeq == null ? 0 : allowSeq;
  const out = new Map(local);
  // 一次遍历已有条目，然后补入新题。其他节点及本地尚未确认的状态原样保留。
  for (const [key, old] of local) {
    if (!key.startsWith(prefix)) continue;
    if (old.pending > 0 || old.seq > limit || (draftMode && old.dirty)) continue;
    const source = incoming.get(key);
    if (!source) {
      out.delete(key);
      continue;
    }
    const next = { ...source, seq: old.seq };
    if (!draftMode && old.note) next.note = old.note;
    out.set(key, next);
  }
  for (const [key, source] of incoming) {
    if (key.startsWith(prefix) && !local.has(key)) out.set(key, { ...source, seq: 0 });
  }
  return out;
}

export function mergeNodeAttempts(local, nodeId, incoming, allowSeq) {
  return attemptReconcileMaps(local, nodeId, incoming, allowSeq, false);
}

export function settleAttempt(prev, job, note) {
  const key = job?.stateKey;
  const old = prev.get(key);
  if (!old) return prev;
  const out = new Map(prev);
  const entry = { ...old, pending: Math.max(0, (old.pending || 0) - 1) };
  if (note) entry.note = note;
  else delete entry.note;
  out.set(key, entry);
  return out;
}
