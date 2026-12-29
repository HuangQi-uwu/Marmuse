import { useState } from './runtime.js';
import { DEFAULT_BINDINGS } from './key-bindings.js';

export function useReaderPreference(key, fallback, valid) {
  const [value, setValue] = useState(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(key));
      // 旧版没有文内查找绑定。保留用户已有的数字键和自定义组合。
      if (stored && fallback === DEFAULT_BINDINGS && !stored.find) {
        stored.find = ['Ctrl+F', 'Ctrl+Shift+F', 'Ctrl+Alt+F'].find(combo => !Object.values(stored).includes(combo));
      }
      if (stored && fallback === DEFAULT_BINDINGS && !stored.forward) {
        stored.forward = ['Shift+Escape', 'Alt+ArrowRight', 'Ctrl+Shift+ArrowRight'].find(combo => !Object.values(stored).includes(combo));
      }
      if (valid(stored)) return stored;
    } catch { /* 本地存储不可用 */ }
    return fallback;
  });
  return [value, next => {
    setValue(next);
    try { window.localStorage.setItem(key, JSON.stringify(next)); } catch { /* 当前会话仍然生效 */ }
  }];
}
