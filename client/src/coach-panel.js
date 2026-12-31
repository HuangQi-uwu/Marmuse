import { h, useMemo, useState, useEffect } from './runtime.js';
import { uiButton } from './ui-controls.js';
import { createAskFeed } from './ask-feed.js';
import { AskTranscript } from './ask-transcript.js';
import { QuestionComposer } from './question-composer.js';
import { questionDraft } from './question-draft.js';

export function CoachPanel({ id, workspace, reference, onRefresh, embed, empty, fallback }) {
  const [native, setNative] = useState(false);
  const [proposal, setProposal] = useState(() => reference.confirm ? reference.read().proposalId : null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => reference.confirm && reference.subscribe(() => {
    const state = reference.read();
    setProposal(state.running ? null : state.proposalId);
  }), [reference]);
  async function confirm() {
    setSaving(true);
    setError('');
    try { await reference.confirm(proposal); await onRefresh?.(); }
    catch (reason) { setError(reason.message); }
    finally { setSaving(false); }
  }
  const feed = useMemo(() => createAskFeed({ id, reference }), [id, reference]);
  const draft = useMemo(() => questionDraft(workspace, id), [workspace, id]);
  const original = () => embed?.({ reference, onRefresh, empty, fallback }) ?? fallback;
  if (!feed?.send || !feed.read()) return original();
  const toggle = embed && uiButton({ onClick: () => setNative(!native) }, native ? '返回学习总控' : '原生视图 · 工具详情');
  if (native) return h('div.mm-transcript', null, toggle, original());
  return h('div.mm-transcript.mm-question', null, toggle,
    h(AskTranscript, { source: feed, assistantName: '学习总控', emptyHint: '输入学习目标或遇到的难点' }),
    error && h('div', { role: 'alert' }, error),
    proposal && h('div', { className: 'mm-outline-confirm' },
      h('span', null, '有补充意见？在下方发送即可修改。'),
      h('button', { type: 'button', className: 'mm-desk__cta', onClick: confirm, disabled: saving },
        saving ? '保存中…' : '确认大纲')),
    h(QuestionComposer, { draft, feed, send: feed.send, label: '与学习总控对话', placeholder: '输入学习目标、难点或补充意见…' }));
}
