import { RAIL_ITEMS, RAIL_BY_TARGET } from './rail-config.js';

// 阅读器固定快捷键。
export const READER_KEYS = [
  ['settings', '打开设置', 'Ctrl+,'],
  ['close', '逐层关闭', 'Escape'],
  ['forward', '进入下一层', 'Shift+Escape'],
  ['up', '向上滚动', 'ArrowUp'],
  ['down', '向下滚动', 'ArrowDown'],
  ['prev', '上一课', 'ArrowLeft'],
  ['next', '下一课', 'ArrowRight'],
];

const KB_FIND = RAIL_BY_TARGET.get('find');
const KB_FIND_ROW = [
  KB_FIND.id,
  KB_FIND.target === 'find' ? KB_FIND.title : KB_FIND.label,
  KB_FIND.key,
];
const KB_RAIL_ROWS = [];
for (const KB_ITEM of RAIL_ITEMS) {
  if (KB_ITEM.target === 'find') {
    continue;
  }
  KB_RAIL_ROWS.push([
    KB_ITEM.id,
    KB_ITEM.label,
    KB_ITEM.key,
  ]);
}

// 侧栏首项固定为 find，其余条目保持原有相对顺序。
export const RAIL_KEYS = [KB_FIND_ROW, ...KB_RAIL_ROWS];

export const KEY_ACTIONS = [...READER_KEYS, ...RAIL_KEYS];

// 重复的 id 由后出现的值覆盖旧值，属性位置保持首次出现的位置。
export const DEFAULT_BINDINGS = Object.fromEntries(
  KEY_ACTIONS.map(([KB_ID, , KB_KEY]) => [KB_ID, KB_KEY]),
);

const KB_LABEL_BY_SEGMENT = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Escape: 'Esc',
  ' ': 'Space',
};

const KB_BLOCKED_KEYS = new Set([
  'Control',
  'Alt',
  'Shift',
  'Meta',
  'Dead',
  'Process',
  'Unidentified',
  'Tab',
  'CapsLock',
]);

const KB_DIGIT_CODE = /^Digit[0-9]$/;

export function keyLabel(key) {
  return key
    .split('+')
    .map((KB_SEGMENT) => KB_LABEL_BY_SEGMENT[KB_SEGMENT] || KB_SEGMENT)
    .join(' + ');
}

export function keyCombo(event) {
  const KB_KEY = event.key;
  if (!KB_KEY) {
    return '';
  }
  if (event.isComposing) {
    return '';
  }
  if (KB_BLOCKED_KEYS.has(KB_KEY)) {
    return '';
  }
  const KB_CODE = event.code;
  let KB_BASE = KB_KEY;
  if (typeof KB_CODE === 'string' && KB_DIGIT_CODE.test(KB_CODE)) {
    KB_BASE = KB_CODE.slice(-1);
  } else if (KB_KEY === '+') {
    KB_BASE = '=';
  } else if (KB_KEY.length === 1) {
    KB_BASE = KB_KEY.toUpperCase();
  }
  const KB_PARTS = [];
  if (event.ctrlKey) {
    KB_PARTS.push('Ctrl');
  }
  if (event.altKey) {
    KB_PARTS.push('Alt');
  }
  if (event.shiftKey) {
    KB_PARTS.push('Shift');
  }
  if (event.metaKey) {
    KB_PARTS.push('Meta');
  }
  KB_PARTS.push(KB_BASE);
  return KB_PARTS.join('+');
}

export function isReaderField(target) {
  const KB_TAG = target.tagName;
  if (KB_TAG === 'TEXTAREA' || KB_TAG === 'INPUT' || KB_TAG === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}
