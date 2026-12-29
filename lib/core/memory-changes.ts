import { allowedObservation, MEMORY_KINDS, memoryInjectionIssue, memoryTopicKey, observationKind } from './personalization.ts';
import type { LearningEvidence, LearningObservation, MemoryKind, MemoryControls, ObservationStore } from './personalization.ts';

export class PersonalizationError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) { super(message); this.code = code; this.status = status; }
}
export function fail(code: string, message: string, status = 400): never { throw new PersonalizationError(code, message, status); }

type Policy = (subject: string) => MemoryControls;

function normalizeEvidence(policy: Policy, value: unknown, subject: string, agent: string): LearningEvidence[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 8) fail('body-invalid', '每条观察最多提供 8 项依据。');
  return value.map(raw => {
    if (!raw || typeof raw !== 'object') fail('body-invalid', '依据格式不正确。');
    const item = raw as LearningEvidence;
    const rawSubject = typeof item.subject === 'string' ? item.subject.trim() : subject;
    if (subject && rawSubject && rawSubject !== subject) fail('body-invalid', '科目记忆的依据需属于当前科目。');
    if (typeof item.source !== 'string' || !item.source.trim() || item.source.length > 120 || item.source.includes('\0')
      || typeof item.quote !== 'string' || !item.quote.trim() || item.quote.length > 800 || item.quote.includes('\0')) {
      fail('body-invalid', '每项依据需包含来源说明（1–120 字）与摘要或原话（1–800 字）。');
    }
    if (rawSubject && policy(rawSubject).paused) {
      fail('body-invalid', '来源科目已暂停记忆。');
    }
    const source = item.source.trim() === 'conversation' ? 'conversation:' + agent : item.source.trim();
    return { ...(rawSubject ? { subject: rawSubject } : {}), source, quote: item.quote.trim() };
  });
}
function parseKind(value: unknown, fallback: MemoryKind): MemoryKind {
  if (value === undefined || value === '') return fallback;
  if (typeof value === 'string' && MEMORY_KINDS.includes(value as MemoryKind)) return value as MemoryKind;
  fail('body-invalid', '记忆类型仅支持 preference（稳定偏好）或 state（阶段状态）。');
}
function parseTopicAndText(input: Record<string, unknown>) {
  const topic = typeof input.topic === 'string' ? input.topic.trim() : '';
  if (!topic || topic.length > 80 || topic.includes('\0')) fail('body-invalid', '主题需为 1–80 字。');
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text || text.length > 1200 || text.includes('\0')) fail('body-invalid', '记忆内容需为 1–1200 字。');
  return { topic, text };
}
export function planObservation(
  store: ObservationStore, policy: Policy, subject: string, input: Record<string, unknown>, agent: string, now: string,
) {
  if (agent.startsWith('marmuse-supplement-')) fail('body-invalid', '补课制作会话不能修改长期观察。');
  if (input.action !== 'retire' && input.action !== 'upsert') fail('body-invalid', '未知的学习记忆操作。');
  const controls = policy(subject);
  const globalControls = policy('');
  if (controls.paused || globalControls.paused) fail('body-invalid', '学习记忆已暂停，不能更新。');
  const topic = typeof input.topic === 'string' ? input.topic.trim() : '';
  if (!topic || topic.length > 80 || topic.includes('\0')) fail('body-invalid', '主题需为 1–80 字。');
  const key = memoryTopicKey(topic);
  const old = store.entries.find(item => memoryTopicKey(item.topic) === key);
  if (old?.author === 'user' && old.pinned) {
    fail('body-invalid', '这条置顶记忆由学习者维护，不能自动修改或停用。');
  }
  let entries: LearningObservation[];
  if (input.action === 'retire') {
    if (!old) fail('not-found', '没有这条观察。', 404);
    entries = store.entries.map(item => item === old ? { ...item, active: false, updated: now } : item);
  } else {
    const { text } = parseTopicAndText({ topic, text: input.text });
    const issue = memoryInjectionIssue(topic) ?? memoryInjectionIssue(text);
    if (issue) fail('body-invalid', issue);
    if ([...globalControls.rejected, ...controls.rejected].some(item => memoryTopicKey(item.topic) === key || memoryTopicKey(item.text) === memoryTopicKey(text))) {
      fail('body-invalid', '用户已否决这一主题或判断，不得改名重建。');
    }
    const evidence = normalizeEvidence(policy, input.evidence, subject, agent);
    const kind = parseKind(input.kind, old ? observationKind(old) : 'preference');
    const entry: LearningObservation = {
      topic,
      text,
      kind,
      ...(old?.pinned ? { pinned: true } : {}),
      evidence,
      author: agent,
      active: true,
      updated: now,
      history: old ? [...old.history, { text: old.text, updated: old.updated }].slice(-5) : [],
    };
    if (!subject && evidence.some(e => e.subject && !allowedObservation(entry, policy(e.subject)))) {
      fail('body-invalid', '来源科目已暂停或否决这一判断。');
    }
    entries = [...store.entries.filter(item => item !== old), entry];
    if (entries.length > 80) {
      const retired = entries.findIndex(item => !item.active);
      if (retired >= 0) entries.splice(retired, 1);
    }
    if (entries.length > 80) fail('body-invalid', '本科目或全局已有 80 个主题，请先合并或删除已有主题。');
  }
  return { entries, topic, active: input.action !== 'retire' };
}

export function planMemoryControl(
  observations: ObservationStore & { version: string }, controls: MemoryControls, input: Record<string, unknown>, now: string,
) {
  const action = input.action;
  if (typeof action !== 'string' || !['pause', 'restore', 'save', 'reject', 'delete', 'reactivate', 'pin'].includes(action)) {
    fail('body-invalid', '不支持这项记忆操作。');
  }
  let { entries } = observations;
  let { paused, rejected } = controls;
  const matching = (name: string) => entries.find(item => memoryTopicKey(item.topic) === memoryTopicKey(name));
  function allow(item: LearningObservation, original = '') {
    const keys = [item.topic, original].filter(Boolean).map(memoryTopicKey);
    const cleaned = rejected.filter(r => !keys.includes(memoryTopicKey(r.topic)) && memoryTopicKey(r.text) !== memoryTopicKey(item.text));
    if (cleaned.length !== rejected.length) rejected = cleaned;
  }
  function deny({ topic, text }: LearningObservation) {
    if (!rejected.some(r => memoryTopicKey(r.topic) === memoryTopicKey(topic))) {
      rejected = [...rejected, { topic, text, at: now }];
    }
  }

  if (action === 'pause') {
    if (typeof input.paused !== 'boolean') fail('body-invalid', '需要指定暂停状态。');
    paused = input.paused;
  } else if (action === 'restore') {
    rejected = rejected.filter(item => item.topic !== input.topic);
  } else if (action === 'save') {
    const { topic, text } = parseTopicAndText(input);
    const original = typeof input.originalTopic === 'string' ? input.originalTopic.trim() : '';
    const existing = matching(original || topic);
    if (original && !existing) fail('not-found', '找不到要编辑的记忆。', 404);
    const conflict = matching(topic);
    if (conflict && conflict !== existing) fail('body-invalid', '已有同名主题「' + conflict.topic + '」，请换个标题或直接编辑该条目。');
    const kind = parseKind(input.kind, existing ? observationKind(existing) : 'preference');
    const pinned = typeof input.pinned === 'boolean' ? input.pinned : !!existing?.pinned;
    const updated: LearningObservation = {
      topic,
      text,
      kind,
      ...(pinned ? { pinned: true } : {}),
      evidence: existing?.evidence ?? [],
      author: 'user',
      active: true,
      updated: now,
      history: existing && existing.text !== text
        ? [...existing.history, { text: existing.text, updated: existing.updated }].slice(-5)
        : (existing?.history ?? []),
    };
    entries = existing
      ? observations.entries.map(item => item === existing ? updated : item)
      : [...observations.entries, updated];
    if (entries.length > 80) fail('body-invalid', '最多保留 80 条记忆，请先删除不需要的条目。');
    allow(updated, original);
  } else {
    const topic = typeof input.topic === 'string' ? input.topic.trim() : '';
    if (action === 'reject' && observations.version !== input.memoryVersion) fail('version-conflict', '观察已变化，请读取新版再否决。', 409);
    const target = entries.find(item => item.topic === topic);
    if (!target) fail('not-found', '没有这条记忆。', 404);
    switch (action) {
      case 'reject':
        deny(target);
        break;
      case 'delete':
        entries = entries.filter(item => item !== target);
        if (input.alsoReject === true) deny(target);
        else if (input.clearRejected === true) allow(target);
        break;
      case 'reactivate':
        entries = entries.map(item => item === target ? { ...item, active: true, updated: now } : item);
        allow(target);
        break;
      case 'pin': {
        if (typeof input.pinned !== 'boolean') fail('body-invalid', '请指定要置顶的主题和状态。');
        const next = { ...target };
        if (input.pinned) next.pinned = true;
        else delete next.pinned;
        entries = entries.map(item => item === target ? next : item);
        break;
      }
    }
  }
  const memory = entries !== observations.entries ? { format: 1, entries } : undefined;
  const settings = !memory || rejected !== controls.rejected ? { format: 1, paused, rejected } : undefined;
  return { memory, settings };
}
