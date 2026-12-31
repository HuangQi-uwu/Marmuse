import { h, useEffect, useRef, useState } from './runtime.js';
import { icon } from './icons.js';

function format(value) {
  return Number.isFinite(value) ? value.toLocaleString() : '—';
}

export function TokenMeter({ context, turns = [], more }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = e => { if (!root.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const sum = key => turns.length ? turns.reduce((n, item) => n + item[key], 0) : undefined;
  const percent = context ? Math.min(100, Math.round(context.used * 100 / context.size)) : null;
  const label = context ? (percent === 0 && context.used > 0 ? '<1%' : percent + '%') : format(sum('totalTokens'));
  return h('div.mm-token', { ref: root, onKeyDown: e => { if (e.key === 'Escape') setOpen(false); } },
    h('button', { type: 'button', 'aria-expanded': open, 'aria-label': 'Token 用量 ' + label,
      onClick: () => setOpen(!open) },
      h('i', { style: { '--used': (percent ?? 0) + '%' } }), label),
    h('div.mm-token-detail', { role: 'tooltip', 'data-open': open },
      h('b', null, '上下文窗口'),
      context ? h('div', null, format(context.used) + ' / ' + format(context.size) + ' · 剩余 ' +
        format(Math.max(0, context.size - context.used))) : h('div', null, '宿主暂未报告占用'),
      h('b', null, more ? '已加载轮次 · Token' : '会话累计 · Token'),
      turns.length ? h('div', null, '输入 ' + format(sum('inputTokens')) + ' · 输出 ' + format(sum('outputTokens')) +
        ' · 合计 ' + format(sum('totalTokens'))) : h('div', null, '暂无已结算用量')));
}

export function QuestionSelect({ label, option, disabled, change, fallback }) {
  const selected = option?.options.find(item => item.value === option.currentValue);
  const name = selected?.name || fallback || label;
  return h('label.mm-question-select', { title: label + ' · ' + name },
    h('span', null, name), icon('down', 13),
    h('select', { 'aria-label': label, disabled: disabled || !option?.options.length,
      value: selected?.value ?? '', onChange: e => change({ id: option.id, value: e.target.value }) },
      selected ? null : h('option', { value: '', disabled: true }, name),
      option?.options.map(item => h('option', { key: item.value, value: item.value },
        item.provider ? item.provider + ' · ' + item.name : item.name))));
}
