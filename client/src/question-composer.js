import { h, useEffect, useRef, useState } from './runtime.js';
import { icon } from './icons.js';
import { QuestionSelect, TokenMeter } from './question-controls.js';

export function QuestionComposer({ draft, send, feed, label = '本课提问', placeholder = '输入问题，或选中课文提问…' }) {
  const [state, setState] = useState(draft.read);
  const [status, setStatus] = useState({});
  const [changing, setChanging] = useState(false);
  const composing = useRef(false);
  const box = useRef(null);
  const picker = useRef(null);
  const ready = useRef(null);
  useEffect(() => {
    const sync = () => setState(draft.read());
    const off = draft.subscribe(sync);
    sync();
    return off;
  }, [draft]);
  useEffect(() => {
    if (!feed) return;
    let live = true;
    const sync = () => {
      const snapshot = feed.read();
      if (live && snapshot) setStatus({ running: snapshot.running, more: snapshot.more, ...feed.controls?.() });
    };
    const off = feed.subscribe(sync);
    sync();
    if (feed.configure && !feed.read()?.running) {
      ready.current = feed.configure().then(sync, error => {
        if (live) draft.notify('error', error.message);
      });
    }
    return () => { live = false; off(); };
  }, [feed, draft]);
  useEffect(() => {
    const el = box.current;
    if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; }
  }, [state.text]);
  const change = async setting => {
    setChanging(true);
    draft.notify('error', '');
    try {
      await ready.current;
      await feed.configure(setting);
      setStatus(prev => ({ ...prev, ...feed.controls() }));
    } catch (error) { draft.notify('error', error.message); }
    finally { setChanging(false); }
  };
  const { running, options } = status;
  const disabled = changing || running || state.sending || (!state.text.trim() && !state.files.length);
  const submit = async () => {
    if (disabled || composing.current) return;
    if (await draft.submit(async (...args) => {
      await ready.current;
      return send(...args);
    })) box.current?.focus();
  };
  const stop = async () => {
    try { await feed.stop(); }
    catch (error) { draft.notify('error', error.message); }
  };
  const attach = files => {
    draft.attach(Array.from(files));
    box.current?.focus();
  };
  const model = options?.find(item => item.id === 'model');
  const level = options?.find(item => item.id === 'thought_level');
  const locked = changing || running || state.sending;
  const stopping = running && feed?.stop;
  return h('div.mm-question-composer', {
    onPaste: e => {
      if (feed?.attachments && e.clipboardData.files.length) { e.preventDefault(); attach(e.clipboardData.files); }
    },
    onDragOver: e => { if (feed?.attachments && e.dataTransfer.types.includes('Files')) e.preventDefault(); },
    onDrop: e => {
      if (feed?.attachments && e.dataTransfer.files.length) { e.preventDefault(); attach(e.dataTransfer.files); }
    },
  },
    state.issue ? h('div.mm-chat-note', { role: 'alert' }, state.issue) : null,
    h('div.mm-question-field', null,
      state.files.length ? h('div.mm-question-files', null, state.files.map((file, i) =>
        h('button', { key: i, type: 'button', title: '移除 ' + file.name, disabled: state.sending,
          onClick: () => draft.remove(i) }, h('span', null, file.name), icon('close', 14)))) : null,
      h('textarea', {
        ref: box, rows: 1, 'aria-label': label, placeholder,
        title: 'Enter 发送 · Shift + Enter 换行', value: state.text, readOnly: state.sending,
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
        feed?.attachments ? h('input', { ref: picker, type: 'file', multiple: true, hidden: true,
          onChange: e => { attach(e.target.files); e.target.value = ''; } }) : null,
        feed?.attachments ? h('button', { type: 'button', 'aria-label': '添加附件', title: '添加文件 · 支持多选、拖放和粘贴',
          disabled: state.sending, onClick: () => picker.current.click() }, icon('plus', 19)) : null,
        feed?.configure ? h(QuestionSelect, { label: '选择模型', option: model, change,
          disabled: locked, fallback: options ? '宿主默认' : '加载模型…' }) : null,
        level ? h(QuestionSelect, { label: '选择思考强度', option: level, disabled: locked, change }) : null,
        h('span.mm-spacer'),
        feed?.controls ? h(TokenMeter, status) : null,
        h('button.mm-question-send', { type: 'button', disabled: !stopping && disabled,
          'aria-label': stopping ? '停止生成' : '发送', title: stopping ? '停止生成' : '发送 · Enter',
          onClick: stopping ? stop : submit }, stopping ? h('i') : icon('send', 18)))));
}
