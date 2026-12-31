import { h, memo, React, useState, useRef, useEffect } from './runtime.js';
import { AskMessage } from './ask-message.js';
import { useChatSelection } from './use-chat-selection.js';

// 消息源提供读写与订阅，停止和重连由宿主按需提供。
export const AskTranscript = memo(function AskTranscript({
  source, nativeView, onQuote, onQuoteSelection, assistantName = '栖白', learnerName = '', emptyHint = '选中课件原文，或直接输入问题',
}) {
  const [data, setData] = useState(() => source.read());
  const [limit, setLimit] = useState(40);
  const [issue, setIssue] = useState('');
  const [busy, setBusy] = useState(false);
  const scroll = useRef(null);
  const follow = useRef(true);
  const [away, setAway] = useState(false);
  const anchor = useRef(null);
  const lock = useRef(false);
  const { selBubble, setSelBubble } = useChatSelection(scroll, onQuoteSelection);
  useEffect(() => {
    let previous;
    const sync = () => {
      const next = source.read();
      if (next !== previous) setData(next);
      previous = next;
    };
    let unsubscribe;
    try { unsubscribe = source.subscribe(sync); }
    catch { setData(null); return undefined; }
    sync();
    return unsubscribe;
  }, [source]);
  const rows = data?.messages || [];
  const start = Math.max(0, rows.length - limit);
  const useChatLayout = React.useLayoutEffect || useEffect;
  useChatLayout(() => {
    const box = scroll.current;
    if (!box) return;
    if (data?.historyError && !data.loading) anchor.current = null;
    if (anchor.current && anchor.current.first !== rows[0]?.id && start > 0) {
      setLimit(rows.length);
      return;
    }
    if (anchor.current && (anchor.current.start !== start || anchor.current.first !== rows[0]?.id)) {
      box.scrollTop = box.scrollHeight - anchor.current.distance;
      anchor.current = null;
    } else if (follow.current) box.scrollTop = box.scrollHeight;
  }, [data, start]);
  async function act(fn) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setIssue('');
    try { await fn(); }
    catch (error) { anchor.current = null; setIssue(error.message || '操作失败，请重试'); }
    finally { lock.current = false; setBusy(false); }
  }
  function earlier() {
    const box = scroll.current;
    follow.current = false;
    anchor.current = { start, first: rows[0]?.id, distance: box.scrollHeight - box.scrollTop };
    if (start) setLimit(n => n + 40);
    else void act(source.older);
  }
  // 未识别的宿主快照交回原生聊天组件，保留已挂载的输入框。
  if (!data && nativeView) return nativeView();
  const last = rows.at(-1);
  const failed = last?.failed && source.retryFailed;
  const stream = data?.stream;
  const sameTurn = stream && last?.role === 'assistant' && last.turn === stream.turn;
  return h('div.mm-chat', { ref: scroll, 'aria-label': '答疑消息', onScroll: e => {
    const box = e.currentTarget;
    follow.current = box.scrollHeight - box.clientHeight - box.scrollTop < 56;
    setAway(!follow.current);
  } },
    start || (data?.more && source.older) ? h('button.mm-chat-earlier', {
      type: 'button', disabled: busy || data.loading, onClick: earlier,
    }, data.loading ? '加载中…' : data.historyError ? '加载失败，点击重试' : '查看更早的消息') : null,
    !rows.length && !data?.running ? h('p.mm-chat-note', null, data ? emptyHint : '正在读取会话…') : null,
    rows.slice(start).map(item => h(AskMessage, { key: item.id, item,
      assistantName, learnerName,
      retry: item === last && !busy && !data.running && (failed || source.retry) ? () => act(failed || source.retry) : null,
      onQuote: item.role === 'assistant' && !busy && !data.running ? onQuote : null })),
    data?.running ? h(AskMessage, { key: 'stream', item: { role: 'assistant', text: '', ...stream },
      assistantName, learnerName,
      pending: true, continued: !!sameTurn }) : null,

    data?.historyError && source.reload ? h('button.mm-chat-earlier', {
      type: 'button', disabled: busy, onClick: () => act(source.reload),
    }, '消息更新中断，点击重连') : null,
    away && h('button.mm-chat-follow', { type: 'button', onClick: () => {
      follow.current = true;
      setAway(false);
      scroll.current.scrollTop = scroll.current.scrollHeight;
    } }, '↓ 回到最新'),
    issue ? h('div.mm-chat-note', { role: 'alert' }, issue) : null,
    selBubble && onQuoteSelection ? h('div.mm-annot.mm-selbubble', {
      role: 'toolbar',
      'aria-label': '答疑划选操作',
      'data-proto': 'chat-selection-bubble',
      style: { top: selBubble.top + 'px', left: selBubble.left + 'px' },
      onMouseDown: (e) => e.preventDefault(),
    },
      h('button.mm-selbubble__btn', {
        type: 'button',
        'data-proto': 'chat-quote-selection',
        onClick: () => {
          const picked = selBubble;
          setSelBubble(null);
          try { window.getSelection?.()?.removeAllRanges?.(); } catch { /* 忽略 */ }
          onQuoteSelection(picked);
        },
      }, '引用')) : null);
});
