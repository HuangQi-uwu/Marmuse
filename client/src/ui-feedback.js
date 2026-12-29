import { h } from './runtime.js';

export function badge(tone, props, ...children) {
  return h(tone ? 'span.mm-chip.mm-chip--' + tone : 'span.mm-chip', props, ...children);
}

export function statusButton(tier, props, ...children) {
  return h('button.mm-chip.mm-chip--btn.mm-chip--' + tier, { type: 'button', ...props }, ...children);
}

export function emptyState(props, ...children) {
  return h('div.mm-empty', props, ...children);
}

export function noticeBox(tone, props, ...children) {
  const { as = 'div', ...attrs } = props || {};
  return h(as + '.mm-note' + (tone ? '.mm-note--' + tone : ''), attrs, ...children);
}
