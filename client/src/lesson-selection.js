import { readAnnotationSelection } from './annotations-selection.js';
import { captureQuote } from './quote.js';
import { useEffect, useRef } from './runtime.js';

export function useLessonSelection({
  subject, node, lesson, setWantRight, setAsked, setFixItems, picking, setPicking, fixing,
  docRef, setSelMenu, bodyRef,
}) {
  const appendSelectionToAsk = useRef(null);
  const pointerDownRef = useRef(null);
  const lastMenuDocRef = useRef(null);
  const selectionSnapshotRef = useRef(null);
  useEffect(() => {
    setSelMenu(null);
    lastMenuDocRef.current = null;
    selectionSnapshotRef.current = null;
    let settleTimer = null;

    // 统一划选同步：鼠标拖拽期间跳过逐字 selectionchange，松手与键盘选区统一走同一套 DOM 提取口径；
    // 划选正文仅弹出胶囊气泡，由学生主动点「提问」追加引用（天然支持多关键词提问，不静默自动填入）；
    const update = (fromSelectionChange = false, append = false) => {
      const selection = window.getSelection();
      const doc = docRef.current;
      if (!doc || !selection || selection.rangeCount === 0 || selection.isCollapsed) {
        selectionSnapshotRef.current = null;
        // 若正文容器节点刚被整树重建（如 mini-react 夹具）导致浏览器被动折叠选区，不误清刚弹出的气泡
        if (fromSelectionChange && lastMenuDocRef.current && doc !== lastMenuDocRef.current) return false;
        lastMenuDocRef.current = null;
        setSelMenu((prev) => (prev === null ? prev : null));
        return false;
      }
      let range = null;
      try { range = selection.getRangeAt(0); } catch (error) { range = null; }
      if (!range || !doc.contains(range.startContainer)
        || (range.endContainer && !doc.contains(range.endContainer))) {
        selectionSnapshotRef.current = null;
        if (fromSelectionChange && lastMenuDocRef.current && doc !== lastMenuDocRef.current) return false;
        lastMenuDocRef.current = null;
        setSelMenu((prev) => (prev === null ? prev : null));
        return false;
      }
      const previousSelection = selectionSnapshotRef.current;
      if (fromSelectionChange && previousSelection && previousSelection.doc === doc
        && previousSelection.start === range.startContainer && previousSelection.startOffset === range.startOffset
        && previousSelection.end === range.endContainer && previousSelection.endOffset === range.endOffset) {
        return true;
      }
      const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      if (startEl && typeof startEl.closest === 'function' && startEl.closest('.mm-annot')) return true;

      const annotCandidate = readAnnotationSelection(selection, doc);
      const quote = captureQuote(null, selection, doc, node.lesson || '', annotCandidate && annotCandidate.anchor);
      if (!quote && !annotCandidate) {
        lastMenuDocRef.current = null;
        setSelMenu((prev) => (prev === null ? prev : null));
        return false;
      }

      const rawBox = (annotCandidate && annotCandidate.box)
        || (typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null);
      const docRect = typeof doc.getBoundingClientRect === 'function' ? doc.getBoundingClientRect() : { top: 0, left: 0 };
      const scrollerRect = bodyRef.current && typeof bodyRef.current.getBoundingClientRect === 'function'
        ? bodyRef.current.getBoundingClientRect()
        : null;
      const docWidth = doc.clientWidth || 640;
      const boxTop = rawBox ? (rawBox.top - docRect.top) : 12;
      const boxBottom = rawBox ? (rawBox.bottom - docRect.top) : (boxTop + 22);
      const boxLeft = rawBox ? (rawBox.left - docRect.left) : 24;
      const boxCenter = rawBox ? ((rawBox.left + rawBox.right) / 2 - docRect.left) : boxLeft;
      const nearTop = scrollerRect ? (rawBox ? rawBox.top - scrollerRect.top < 48 : false) : (boxTop < 44);
      const bubbleTop = nearTop ? (boxBottom + 8) : Math.max(4, boxTop - 42);
      const inset = Math.min(110, docWidth / 2);
      const bubbleLeft = Math.max(inset, Math.min(boxCenter, docWidth - inset));

      const selectedText = ((quote && quote.text) || (annotCandidate && annotCandidate.anchor && annotCandidate.anchor.exact) || '').trim();
      const point = { node: range.startContainer, offset: range.startOffset };

      // 只记成功展示的选区，避免紧跟 pointerup 的 selectionchange 再次测量。
      selectionSnapshotRef.current = {
        doc, start: range.startContainer, startOffset: range.startOffset,
        end: range.endContainer, endOffset: range.endOffset,
      };
      if (fixing) {
        setSelMenu(null);
        if (selectedText) {
          setFixItems(items => items.some(item => item.kind === 'text' && item.text === selectedText)
            ? items : [...items, { kind: 'text', text: selectedText }]);
          if (picking) { setPicking(false); setAsked('right'); setWantRight(true); }
        }
        return true;
      }
      if (append && quote && appendSelectionToAsk.current) {
        appendSelectionToAsk.current(quote);
        return true;
      }
      lastMenuDocRef.current = doc;
      setSelMenu({
        quote, selectedText, point,
        annotAnchor: annotCandidate ? annotCandidate.anchor : null,
        top: Math.round(bubbleTop),
        left: Math.round(bubbleLeft),
        boxTop: Math.round(boxTop),
        boxBottom: Math.round(boxBottom),
        boxLeft: Math.round(boxLeft),
        clientTop: rawBox ? rawBox.top : 0,
        clientBottom: rawBox ? rawBox.bottom : 0,
      });
      return true;
    };

    const cancelSelection = () => {
      pointerDownRef.current = null;
      if (settleTimer !== null) clearTimeout(settleTimer);
      settleTimer = null;
    };
    const onSelectionChange = () => {
      if (pointerDownRef.current !== null) return;
      const active = document.activeElement;
      if (!lastMenuDocRef.current && active
        && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) return;
      const selection = window.getSelection();
      if (!lastMenuDocRef.current && (!selection || selection.isCollapsed
        || !selection.anchorNode || !docRef.current?.contains(selection.anchorNode))) return;
      if (fixing) {
        if (settleTimer !== null) clearTimeout(settleTimer);
        settleTimer = setTimeout(() => { settleTimer = null; update(true); }, 450);
      } else update(true);
    };
    const onPointerDown = (event) => {
      if (event.button !== 0 || event.isPrimary === false) return;
      cancelSelection();
      if (!docRef.current?.contains(event.target) || event.target.closest?.('.mm-annot, button, input, textarea, select')) return;
      pointerDownRef.current = event.pointerId;
      selectionSnapshotRef.current = null;
    };
    const onPointerRelease = (event) => {
      if (pointerDownRef.current === null || event.pointerId !== pointerDownRef.current) return;
      pointerDownRef.current = null;
      const append = event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;
      if (!update(false, append)) {
        // 双击选词有时在松手后才完成。新手势开始或离开时撤销补读。
        settleTimer = setTimeout(() => { settleTimer = null; update(true, append); }, 0);
      }
    };

    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointerup', onPointerRelease, true);
    document.addEventListener('pointercancel', cancelSelection, true);
    window.addEventListener('blur', cancelSelection);
    return () => {
      cancelSelection();
      selectionSnapshotRef.current = null;
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerup', onPointerRelease, true);
      document.removeEventListener('pointercancel', cancelSelection, true);
      window.removeEventListener('blur', cancelSelection);
    };
  }, [subject.slug, node.id, node.lesson, lesson, fixing, picking]);
  return { appendSelectionToAsk };
}
