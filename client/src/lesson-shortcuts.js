import { activateRail, RAIL_BY_ACTION } from './rail-config.js';
import { onReaderKeyUp } from './keyboard.js';
import { useEffect, useRef } from './runtime.js';

function startReadingScroll(element, direction, event) {
  // 单击立即移一步。连续滚动按帧计时，不依赖操作系统的按键重复率。
  element.scrollBy({ top: direction * 80, behavior: 'instant' });
  const start = performance.now() + 160;
  let last = start;
  let raf;
  function stop() {
    cancelAnimationFrame(raf);
    offRelease();
    window.removeEventListener('blur', stop);
    document.removeEventListener('focusin', stop);
    document.removeEventListener('visibilitychange', stop);
  }
  function release(e) {
    if ((e.code || e.key) === (event.code || event.key) || ['Shift','Control','Meta','Alt'].includes(e.key)) stop();
  }
  function tick(now) {
    if (!element.isConnected || !element.getClientRects().length) return stop();
    if (now > start) {
      const speed = Math.min(2400, 640 + (now - start) * 1.5);
      element.scrollBy({ top: direction * speed * Math.min(50, now - last) / 1000, behavior: 'instant' });
      last = now;
    }
    raf = requestAnimationFrame(tick);
  }
  const offRelease = onReaderKeyUp(release);
  window.addEventListener('blur', stop);
  document.addEventListener('focusin', stop);
  document.addEventListener('visibilitychange', stop);
  raf = requestAnimationFrame(tick);
  return stop;
}

export function useLessonShortcuts({
  subject, node, onLesson, prefs, panels, picking, setPicking, docRef, selMenu, setSelMenu,
  annotEditor, setAnnotEditor, annotPopover, setAnnotPopover, codeFocus, setCodeFocus,
  prev, next, findOpen, toggleFind,
}) {
  const {
    leftPanel, setLeftPanel, wantRight, setWantRight, floatAskOpen, setFloatAskOpen,
    setAsked, openTab, toggleFloatAsk, toggleLeftPanel,
  } = panels;
  const scrollRun = useRef(null);
  useEffect(() => () => scrollRun.current?.(), [node.id, prefs.open]);
  useEffect(() => {
    prefs.lessonAction.current = (action, event) => {
      scrollRun.current?.();
      if (action === 'close') {
        if (codeFocus?.anchor) setCodeFocus(null);
        else if (annotEditor) setAnnotEditor(null);
        else if (annotPopover) setAnnotPopover(null);
        else if (selMenu) setSelMenu(null);
        else if (findOpen && event.target.matches?.('[data-proto="find-input"]')) toggleFind();
        else if (floatAskOpen) setFloatAskOpen(false);
        else if (leftPanel) { setLeftPanel(null); setAsked('right'); }
        else if (wantRight || picking) { setPicking(false); setWantRight(false); }
        else return false;
      } else if (action === 'up' || action === 'down') {
        const body = docRef.current?.parentElement;
        if (body) scrollRun.current = startReadingScroll(body, action === 'up' ? -1 : 1, event);
      } else if (action === 'prev' || action === 'next') {
        const target = action === 'prev' ? prev : next;
        if (target) onLesson(subject, target.id);
      } else {
        const item = RAIL_BY_ACTION.get(action);
        if (!item) return false;
        activateRail(item, { toggleFind, toggleLeftPanel, toggleFloatAsk, openTab });
      }
      return true;
    };
    return () => { prefs.lessonAction.current = null; };
  });
}
