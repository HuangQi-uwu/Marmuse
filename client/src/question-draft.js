import { readerHost } from './reader-host.js';
import { encodeQuoteRef, quoteForModel } from './ask-reference.js';

// 草稿只留在当前页面内存。不同工作区和会话不共享，发送中的草稿不可淘汰。
const draftsByHost = new WeakMap();
export function questionDraft(workspace, id) {
  const host = readerHost();
  if (!draftsByHost.has(host)) draftsByHost.set(host, new Map());
  const questionDrafts = draftsByHost.get(host);
  const key = JSON.stringify([workspace, id]);
  const cached = questionDrafts.get(key);
  if (cached) {
    questionDrafts.delete(key);
    questionDrafts.set(key, cached);
    return cached;
  }
  const listeners = new Set();
  let state = { text: '', quotes: [], files: [], sending: false, issue: '' };
  function patch(update) {
    state = { ...state, ...update };
    for (const fn of listeners) fn();
  }
  const draft = {
    read: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    idle: () => !state.sending && !listeners.size,
    edit(text) { if (!state.sending) patch({ text, issue: '' }); },
    attach(files) {
      if (!state.sending) patch({ files: [...state.files, ...files], issue: '' });
    },
    remove(index) {
      if (!state.sending) patch({ files: state.files.filter((_, i) => i !== index) });
    },
    add(quote) {
      const ref = encodeQuoteRef(quote);
      if (!ref || state.sending) return 'failed';
      if (state.quotes.some(item => item.ref === ref)) return 'same';
      patch({ quotes: [...state.quotes, { ref, occurrenceId: ref }] });
      return 'in';
    },
    drop(ref) {
      if (state.sending) return 'failed';
      patch({ quotes: state.quotes.filter(item => item.ref !== ref) });
      return 'gone';
    },
    notify(_, issue) { patch({ issue }); },
    async submit(send) {
      if (state.sending || (!state.text.trim() && !state.files.length)) return false;
      const parts = state.quotes.map(item => quoteForModel(item.ref) + '\n【引用结束】');
      const body = [...parts, state.text.trim()].join('\n');
      patch({ sending: true, issue: '' });
      try {
        const result = state.files.length ? await send(body, state.files) : await send(body);
        if (result === false || result?.ok === false) throw new Error(result?.error?.message || '发送失败，草稿已保留');
        patch({ text: '', quotes: [], files: [], sending: false, issue: '' });
        return true;
      } catch (error) {
        patch({ sending: false, issue: error?.message || '发送失败，草稿已保留' });
        return false;
      }
    },
  };
  questionDrafts.set(key, draft);
  if (questionDrafts.size > 64) {
    for (const [oldKey, old] of questionDrafts) {
      if (old !== draft && old.idle()) questionDrafts.delete(oldKey);
      if (questionDrafts.size <= 64) break;
    }
  }
  return draft;
}
