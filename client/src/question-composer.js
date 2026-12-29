import { h, useEffect, useRef, useState } from './runtime.js';

export function QuestionComposer({ draft, send }) {
  const [state, setState] = useState(draft.read);
  const composing = useRef(false);
  const box = useRef(null);
  useEffect(() => {
    const sync = () => setState(draft.read());
    const off = draft.subscribe(sync);
    sync();
    return off;
  }, [draft]);
  const disabled = state.sending || !state.text.trim();
  const submit = async () => {
    if (disabled || composing.current) return;
    if (await draft.submit(send)) box.current?.focus();
  };
  return h('div.mm-question-composer', null,
    state.issue ? h('div.mm-chat-note', { role: 'alert' }, state.issue) : null,
    h('div.mm-question-field', null,
      h('textarea', {
        ref: box, rows: 2, 'aria-label': '本课提问', placeholder: '输入你的问题…',
        value: state.text, readOnly: state.sending,
        onChange: e => draft.edit(e.target.value),
        onCompositionStart: () => { composing.current = true; },
        onCompositionEnd: () => { composing.current = false; },
        onKeyDown: e => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent?.isComposing || composing.current || e.keyCode === 229) return;
          e.stopPropagation();
          e.preventDefault();
          if (!e.repeat) void submit();
        },
      }),
      h('div.mm-question-actions', null,
        h('span', null, 'Enter 发送 · Shift + Enter 换行'),
        h('button', { type: 'button', disabled, onClick: submit }, state.sending ? '发送中…' : '发送'))));
}
