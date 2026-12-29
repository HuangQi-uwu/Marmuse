import { useEffect, useRef, useState } from './runtime.js';

const CHAT_SEL_MEANINGFUL_RE = /[\p{L}\p{N}\p{Sm}\\$]/u;

function extractChatSelectionText(selection, range) {
  let text = '';
  try {
    if (typeof range.cloneContents === 'function' && typeof document !== 'undefined') {
      const frag = range.cloneContents();
      const wrap = document.createElement('div');
      wrap.appendChild(frag);
      for (const el of wrap.querySelectorAll('.mm-chat-actions, .mm-chat-who, .mm-selbubble, button')) {
        el.remove();
      }
      for (const mathEl of wrap.querySelectorAll('[data-tex]')) {
        const tex = mathEl.getAttribute('data-tex');
        if (tex) mathEl.replaceWith(document.createTextNode(tex));
      }
      text = (wrap.textContent || '').replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    }
  } catch { /* 退回浏览器选区文本 */ }
  if (!text) text = String(selection || '').trim();
  return CHAT_SEL_MEANINGFUL_RE.test(text) ? text : '';
}

function roleOfSelection(range, container) {
  let el = range.startContainer?.nodeType === 1 ? range.startContainer : range.startContainer?.parentElement;
  while (el && el !== container) {
    const role = el.getAttribute?.('data-role');
    if (role === 'user' || role === 'assistant') return role;
    el = el.parentElement;
  }
  return 'assistant';
}

export function useChatSelection(scroll, onQuoteSelection) {
  const [selBubble, setSelBubble] = useState(null);
  const draggingSel = useRef(false);
  useEffect(() => {
    if (!onQuoteSelection || typeof document === 'undefined' || typeof window === 'undefined') return undefined;
    let settleTimer = null;
    const clearBubble = () => { setSelBubble((prev) => (prev ? null : prev)); };
    const measure = () => {
      const box = scroll.current;
      const selection = window.getSelection?.();
      if (!box || !selection || selection.rangeCount === 0 || selection.isCollapsed) {
        clearBubble();
        return false;
      }
      let range = null;
      try { range = selection.getRangeAt(0); } catch { range = null; }
      if (!range || !box.contains(range.startContainer)
        || (range.endContainer && !box.contains(range.endContainer))) {
        clearBubble();
        return false;
      }
      const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      if (startEl?.closest?.('.mm-selbubble, .mm-chat-actions, .mm-chat-who, button, summary')) {
        clearBubble();
        return false;
      }
      const text = extractChatSelectionText(selection, range);
      if (!text) { clearBubble(); return false; }
      const rawBox = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null;
      const boxRect = typeof box.getBoundingClientRect === 'function' ? box.getBoundingClientRect() : { top: 0, left: 0 };
      const width = box.clientWidth || 320;
      const relTop = rawBox ? (rawBox.top - boxRect.top + box.scrollTop) : (box.scrollTop + 16);
      const relBottom = rawBox ? (rawBox.bottom - boxRect.top + box.scrollTop) : (relTop + 22);
      const center = rawBox ? ((rawBox.left + rawBox.right) / 2 - boxRect.left) : width / 2;
      const nearTop = rawBox ? (rawBox.top - boxRect.top < 46) : false;
      const top = nearTop ? (relBottom + 8) : Math.max(6, relTop - 40);
      const inset = Math.min(44, width / 2);
      const left = Math.max(inset, Math.min(center, width - inset));
      setSelBubble({ text, role: roleOfSelection(range, box), top: Math.round(top), left: Math.round(left) });
      return true;
    };
    const onPointerDown = (e) => {
      if (e.button !== 0 || e.isPrimary === false) return;
      if (e.target?.closest?.('.mm-selbubble')) return;
      if (settleTimer !== null) { clearTimeout(settleTimer); settleTimer = null; }
      if (scroll.current?.contains(e.target) && !e.target?.closest?.('button, summary, .mm-chat-actions')) {
        draggingSel.current = true;
      } else {
        draggingSel.current = false;
        clearBubble();
      }
    };
    const onPointerUp = () => {
      if (!draggingSel.current) return;
      draggingSel.current = false;
      if (!measure()) {
        settleTimer = setTimeout(() => { settleTimer = null; measure(); }, 0);
      }
    };
    const onSelectionChange = () => {
      if (draggingSel.current) return;
      const box = scroll.current;
      const sel = window.getSelection?.();
      if (!box || !sel || sel.isCollapsed || !sel.anchorNode || !box.contains(sel.anchorNode)) {
        clearBubble();
        return;
      }
      measure();
    };
    const onKeyDown = (e) => { if (e.key === 'Escape') clearBubble(); };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      draggingSel.current = false;
      if (settleTimer !== null) clearTimeout(settleTimer);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [scroll, onQuoteSelection]);
  return { selBubble, setSelBubble };
}
