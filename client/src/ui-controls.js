import { h } from './runtime.js';
import { icon } from './icons.js';

// 直接返回原生元素，保留调用方的 key、ref 和事件，不增加组件层或监听器。
export function uiButton(props, ...children) {
  const { variant, busy, ...rest } = props;
  rest.type ??= 'button';
  if (busy) {
    rest.disabled = true;
    rest['aria-busy'] = true;
  }
  return h(variant ? 'button.mm-btn.mm-btn--' + variant : 'button.mm-btn',
    rest, ...children);
}

export function iconButton(name, props) {
  return uiButton({ 'aria-label': props.title, ...props }, icon(name, 14));
}

export function segmentedControl({ className, label, as = 'div', choices, selected, disabled, onPick, plain = false }) {
  return h(as, { className, role: as === 'nav' ? undefined : 'group', 'aria-label': label }, choices.map(([id, text]) => {
    const props = { key: id, type: 'button', disabled, 'aria-pressed': selected === id, onClick: () => onPick(id) };
    return plain ? h('button', props, icon(id), text) : uiButton(props, text);
  }));
}

export function foldHeader(className, open, onClick, ...children) {
  return h('button', { className, type: 'button', onClick, 'aria-expanded': String(open) }, ...children);
}
