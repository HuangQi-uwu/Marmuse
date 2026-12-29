import { RAIL_BY_TARGET, RAIL_BY_ACTION } from './rail-config.js';
import { onReaderKeyDown, onReaderKeyUp } from './keyboard.js';
import { React, useEffect, useMemo, useRef, useState } from './runtime.js';
import { QA_HINT_OPTIONS, QA_WEB_OPTIONS } from './qa-options.js';
import { KEY_ACTIONS, DEFAULT_BINDINGS, keyCombo, isReaderField } from './key-bindings.js';
import { useReaderPreference } from './reader-preferences.js';
import { activeStudyMain } from './reader-focus.js';

const VALID_QA_HINTS = new Set(QA_HINT_OPTIONS.map(([id]) => id));
const VALID_QA_WEBS = new Set(QA_WEB_OPTIONS.map(([id]) => id));

export function useReaderKeys(onBack, inRightbar, onForward) {
  const root = useRef(null);
  const hideHints = useRef(null);
  const dispatch = useRef(null);
  // 鼠标点过的控件会在随后按方向键时被浏览器重新判为 :focus-visible。
  // 仅标记这次指针焦点，移焦或 Tab 后仍显示键盘焦点环。
  useEffect(() => {
    let clicked;
    const clear = () => {
      clicked?.removeAttribute('data-pointer-focus');
      clicked = null;
    };
    const pointer = event => {
      clear();
      const target = event.target.closest?.('button,a[href],summary,[role="button"],[role="tab"],[role="switch"],[role="separator"],[tabindex="0"]');
      if (!target || event.target.closest?.('.mm-asksession') || !root.current?.contains(target) || target.matches('input,textarea,select,[contenteditable]')) return;
      clicked = target;
      target.setAttribute('data-pointer-focus', '');
    };
    const blur = event => { if (event.target === clicked) clear(); };
    const off = onReaderKeyDown(e => {
      if (e.key === 'Tab') { clear(); return; }
      dispatch.current?.(e);
    });
    window.addEventListener('pointerdown', pointer, true);
    window.addEventListener('blur', blur, true);
    return () => {
      clear();
      window.removeEventListener('pointerdown', pointer, true);
      window.removeEventListener('blur', blur, true);
      off();
      hideHints.current?.();
    };
  }, []);
  const lessonAction = useRef(null);
  const [open, setOpen] = useState(false);
  // Ctrl 提示只更新窄轨提示层，不触发整棵应用和宿主答疑重渲染。
  const railHints = useRef(null);
  const [qaHint, onQaHint] = useReaderPreference('marmuse.qaHint.v1', 'guided', v => VALID_QA_HINTS.has(v));
  const [qaWeb, onQaWeb] = useReaderPreference('marmuse.qaWeb.v1', 'off', v => VALID_QA_WEBS.has(v));
  const [keys, onKeys] = useReaderPreference('marmuse.shortcuts.v2', DEFAULT_BINDINGS, v =>
    v && KEY_ACTIONS.every(([id]) => typeof v[id] === 'string' && v[id]) &&
    new Set(KEY_ACTIONS.map(([id]) => v[id])).size === KEY_ACTIONS.length);
  const actions = useMemo(() => new Map(KEY_ACTIONS.map(([id]) => [keys[id], id])), [keys]);
  (React.useLayoutEffect || useEffect)(() => {
    if (open || !railHints.current) hideHints.current?.();
    dispatch.current = e => {
      const el = root.current;
      if (!el) return;
      // 主页面拥有 Ctrl+,，即便焦点在宿主左栏或阅读端输入框。右栏副本不接管。
      if (e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && (e.code === 'Comma' || e.key === ',')) {
        if (inRightbar || open || activeStudyMain() !== el || document.querySelector('dialog[open]')) return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) setOpen(true);
        return;
      }
      if (open) return;
      const control = e.key === 'Control';
      if (control && (e.repeat || hideHints.current || !railHints.current)) return;
      // 原生编辑框的文字、方向键、删除等不查快捷键，也不触发布局测量。
      const target = e.target;
      const textField = isReaderField(target);
      const editingKey = !control && !e.altKey && (e.ctrlKey || e.metaKey
        ? /^(?:[acvxyz]|Backspace|Delete|Home|End|ArrowLeft|ArrowRight|ArrowUp|ArrowDown)$/i.test(e.key)
        : e.key !== 'Escape' && !/^F\d+$/.test(e.key));
      if (textField && editingKey) return;
      const combo = control ? '' : keyCombo(e);
      const action = actions.get(combo);
      if (!control && !action) return;
      const editing = textField ? target : target.closest?.('[role=textbox],.mm-asksession');
      if (editing && editingKey) return;
      const finding = editing?.matches('[data-proto="find-input"]');
      const ask = editing && target.closest?.('.mm-askbody');
      if (editing && !ask && !finding) return;
      if (!control && !el.getClientRects().length) return;
      if (e.target === window || e.target === document || e.target === document.body) {
        const roots = document.querySelectorAll('.mm-root');
        if (roots.length > 1) {
          const visible = Array.from(roots).filter(r => r.getClientRects().length);
          if (!visible.includes(el) || (visible.length > 1 && document.querySelector('.mm-root:hover') !== el)) return;
        }
      } else if (!el.contains(e.target)) return;
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape' && el.querySelector('.mm-code-peek')) return;
      if (e.key === 'Escape' && el.querySelector('[data-dragging]')) return;
      if (e.key.startsWith('Arrow') && e.target.closest?.('.mm-floatask__head,.mm-annot-editor__head,[role="separator"]')) return;
      if (control) {
        const layer = railHints.current;
        layer.setAttribute('data-visible', '');
        const hide = () => {
          layer.removeAttribute('data-visible');
          hideHints.current = null;
          off();
          window.removeEventListener('blur', hide);
          document.removeEventListener('visibilitychange', hide);
        };
        const off = onReaderKeyUp(key => { if (!key.ctrlKey || key.key === 'Control') hide(); });
        hideHints.current = hide;
        window.addEventListener('blur', hide);
        document.addEventListener('visibilitychange', hide);
        return;
      }
      // 查找和问答共享侧栏快捷键，关闭问答时仍优先收起当前的停靠栏或浮窗。
      if (editing) {
        const toggle = ask && (ask.closest('.mm-floatask') ? RAIL_BY_TARGET.get('float').id : RAIL_BY_TARGET.get('ask').id);
        const closingAsk = toggle && (action === toggle || action === 'close');
        const railShortcut = RAIL_BY_ACTION.has(action) && (finding || /^Ctrl\+\d$/.test(combo));
        if (!lessonAction.current || (!closingAsk && !railShortcut && action !== 'find' && action !== 'close')) return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          lessonAction.current(closingAsk ? toggle : action, e);
          if (closingAsk) el.querySelector('.mm-doc')?.focus({ preventScroll: true });
        }
        return;
      }
      if (action === 'forward') {
        if (!onForward) return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) onForward();
        return;
      }
      if (!action || (!lessonAction.current && !['settings','close'].includes(action))) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (action === 'settings') setOpen(true);
      else if (!lessonAction.current?.(action, e) && action === 'close') onBack();
    };
  });
  return { root, lessonAction, open, setOpen, railHints, qaHint, onQaHint, qaWeb, onQaWeb, keys, onKeys };
}
