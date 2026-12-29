import { React, useEffect, useRef } from './runtime.js';

// 仅管理原生模态框。Esc、提交中的关闭限制及嵌套设置录键由各入口判断。
export function useModalDialog(open, initialFocus) {
  const dialog = useRef(null);
  useEffect(() => {
    const el = dialog.current;
    if (!open || !el) return;
    if (!el.open) el.showModal();
    if (initialFocus) el.querySelector(initialFocus)?.focus({ preventScroll: true });
    return () => {
      if (el.open) el.close();
    };
  }, [open, initialFocus]);
  return dialog;
}

// showModal 会让整份宿主文档切换 inert，长课件需要重新计算数千个公式节点的样式。
// 设置用独立顶层遮罩，子对话框仍保留原生模态行为。
export function useSettingsDialog() {
  const dialog = useRef(null);
  (React.useLayoutEffect || useEffect)(() => {
    const el = dialog.current;
    if (!el) return;
    const layer = el.parentElement;
    const previous = document.activeElement;
    const focusMain = () => el.querySelector('main')?.focus({ preventScroll: true });
    if (!layer?.showPopover || !el.show || document.querySelector('dialog:modal')) {
      el.showModal();
      focusMain();
      return () => el.close();
    }
    // 手动控制关闭，写入期间由设置页决定是否允许退出。
    layer.popover = 'manual';
    layer.showPopover();
    el.show();
    focusMain();
    // 更换设置页可能移除聚焦控件。焦点落到 body 时仍要让 Esc 由设置页处理。
    const containFocus = event => {
      if (!el.contains(event.target) && !document.querySelector('dialog:modal')) focusMain();
    };
    const refocus = event => {
      // 焦点在设置内部移动时，浏览器可能暂时报告 body，不能抢先聚焦主面板。
      if (el.contains(event.relatedTarget)) return;
      queueMicrotask(() => {
        if (el.isConnected && el.open && document.activeElement === document.body && !document.querySelector('dialog:modal')) focusMain();
      });
    };
    const cycle = event => {
      if (event.key !== 'Tab' || event.defaultPrevented || document.querySelector('dialog:modal')) return;
      const targets = Array.from(el.querySelectorAll('button, input, textarea, select, a[href], summary, [tabindex], [contenteditable="true"]'))
        .filter(item => item.tabIndex >= 0 && !item.matches(':disabled') && item.getClientRects().length);
      const first = targets[0], last = targets[targets.length - 1];
      if (!first || (event.shiftKey ? event.target !== first : event.target !== last)) return;
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    };
    document.addEventListener('focusin', containFocus);
    el.addEventListener('focusout', refocus);
    el.addEventListener('keydown', cycle);
    return () => {
      document.removeEventListener('focusin', containFocus);
      el.removeEventListener('focusout', refocus);
      el.removeEventListener('keydown', cycle);
      el.close();
      if (layer.matches(':popover-open')) layer.hidePopover();
      if (previous?.isConnected) previous.focus?.({ preventScroll: true });
    };
  }, []);
  return dialog;
}
