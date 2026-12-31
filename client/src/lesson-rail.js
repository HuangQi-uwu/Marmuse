import { icon } from './icons.js';
import { activateRail, railAvailable, RAIL_ITEMS } from './rail-config.js';
import { React, h, useEffect } from './runtime.js';
import { keyLabel } from './key-bindings.js';

const leftItems = RAIL_ITEMS.filter(item => item.side === 'left');
const rightItems = RAIL_ITEMS.filter(item => item.side === 'right');

function railButton(item, actions, expanded, title, count, label = item.label) {
  return h('button.mm-rail', {
    type: 'button', key: item.id, 'data-action': item.id, 'data-proto': item.proto,
    'aria-expanded': expanded ? 'true' : 'false', title, onClick: () => activateRail(item, actions),
  }, h('span.mm-rail__ico', { 'aria-hidden': 'true' }, icon(item.target, 16, 'mm-rail__svg')),
    h('span.mm-rail__label', null, label),
    count ? h('span.mm-rail__count', null, String(count)) : null);
}

export function renderLeftRail(actions) {
  const { prefs, leftPanel, annotItems, leftOpen, findOpen, glossaryCount } = actions;
  const counts = { glossary: glossaryCount, annotations: annotItems.length };
  return h('div.mm-railbar', null, leftItems.map(item => {
    const find = item.target === 'find';
    const expanded = find ? findOpen : leftOpen && leftPanel === item.target;
    const title = find && !expanded ? '文内查找（' + keyLabel(prefs.keys.find) + '）'
      : (expanded ? '收起' : '展开') + (item.title || item.label);
    return railButton(item, actions, expanded, title, counts[item.target]);
  }));
}

export function renderRightRail(actions) {
  const { floatAskOpen, tab, fixItems, picking, total, dockedAskOpen, effectiveRightOpen } = actions;
  const counts = { quiz: total, repair: fixItems.length };
  const titles = {
    float: floatAskOpen ? '收起悬浮问答板' : '悬浮问答板（可拖动与缩放，不挤压正文与题目）',
    repair: picking ? '退出选取并查看修复清单' : '修复本课正文或题目',
  };
  return h('div.mm-railbar.mm-railbar--right', null, rightItems.filter(railAvailable).map(item => {
    const expanded = item.target === 'float' ? floatAskOpen : item.target === 'ask' ? dockedAskOpen
      : effectiveRightOpen && tab === item.label;
    const label = item.target === 'repair' && picking ? '选取中' : item.label;
    return railButton(item, actions, expanded, titles[item.target] || item.label, counts[item.target], label);
  }));
}

// 提示挂在课件层，避免窄轨的滚动容器裁剪文字。
export function RailHints({ keys, control }) {
  (React.useLayoutEffect || useEffect)(() => {
    const hints = control.current;
    // 首次挂载时父元素的 ref 可能尚未赋值。
    const frame = hints?.closest('.mm-lesson');
    if (!frame) return;
    const buttons = RAIL_ITEMS.filter(railAvailable).map(item => ({
      button: frame.querySelector('[data-action="' + item.id + '"]'),
      tag: hints.querySelector('[data-hint="' + item.id + '"]'),
      side: item.side,
    })).filter(pair => pair.button && pair.tag);
    const position = () => {
      const box = frame.getBoundingClientRect();
      const rects = buttons.map(({ button }) => button.getBoundingClientRect());
      rects.forEach((rect, i) => {
        const { tag, side } = buttons[i];
        const center = rect.top + rect.height / 2 - box.top;
        tag.hidden = center < 0 || center > box.height;
        tag.style.top = Math.min(box.height - 14, Math.max(14, center)) + 'px';
        tag.style[side] = (side === 'left' ? rect.right - box.left : box.right - rect.left) + 10 + 'px';
      });
    };
    // 首次布局和后续尺寸变化都由观察器定位，按键时无需测量。
    const observer = new ResizeObserver(position);
    observer.observe(frame);
    buttons.forEach(({ button }) => observer.observe(button));
    const bars = frame.querySelectorAll('.mm-railbar');
    bars.forEach(bar => bar.addEventListener('scroll', position));
    return () => {
      observer.disconnect();
      bars.forEach(bar => bar.removeEventListener('scroll', position));
    };
  }, [control]);
  return h('div.mm-rail-hints', { ref: control, 'aria-hidden': true },
    RAIL_ITEMS.filter(railAvailable).map(({ id }) =>
      h('span.mm-rail__shortcut', { key: id, 'data-hint': id }, keyLabel(keys[id]).replaceAll(' + ', '+'))));
}
