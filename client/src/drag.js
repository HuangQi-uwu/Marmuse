import { composingKey, onReaderKeyDown } from './keyboard.js';
import { React, h, useEffect, useRef } from './runtime.js';
import { raf, cancelRaf } from './frame.js';

// 按下时仅建立指针捕获、显示反馈。首个位移直接绘制，后续移动按帧合并。
// 由调用方提供一份拖动起点的几何快照，松手时使用最终坐标一次性提交。
export function useDragPreview() {
  const active = useRef(null);
  const cancel = () => active.current?.();
  useEffect(() => cancel, []);

  function begin(event, { draw, commit, clear }) {
    if (active.current || event.button !== 0 || event.isPrimary === false) return;
    event.preventDefault();
    const { pointerId, clientX, clientY, currentTarget: handle } = event;
    let frame = null;
    let dx = 0, dy = 0, moved = false;
    function paint() {
      frame = null;
      draw(dx, dy);
    }
    function move(e) {
      if (e.pointerId !== pointerId) return;
      dx = e.clientX - clientX;
      dy = e.clientY - clientY;
      if (!moved) {
        if (dx || dy) { moved = true; paint(); }
      } else if (frame === null) frame = raf(paint);
    }
    function stop() {
      if (!active.current) return;
      active.current = null;
      if (frame !== null) cancelRaf(frame);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', lost, true);
      window.removeEventListener('blur', stop);
      offEscape();
      handle.removeEventListener('lostpointercapture', lost);
      try {
        if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
      } catch (ignored) { /* 宿主已释放指针时仍需清理预览 */ }
      handle.removeAttribute('data-dragging');
      clear();
    }
    function lost(e) {
      if (e.pointerId === pointerId) stop();
    }
    function escape(e) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      stop();
    }
    function finish(e) {
      if (e.pointerId !== pointerId) return;
      stop();
      commit(e.clientX - clientX, e.clientY - clientY);
    }
    active.current = stop;
    try { handle.setPointerCapture?.(pointerId); } catch (ignored) { /* 窗口监听兜底 */ }
    handle.addEventListener('lostpointercapture', lost);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', lost, true);
    window.addEventListener('blur', stop);
    const offEscape = onReaderKeyDown(escape);
    handle.setAttribute('data-dragging', '1');
    paint();
  }
  return { begin, cancel };
}

// 浮窗与黑框是同一定位容器下的兄弟节点，缩放时不改变内部消息或输入框的布局。
export function useBoxDrag(containerRef, rightRail, rect, resolve, commit, fit) {
  const guide = useRef(null);
  const bounds = useRef(null);
  const { begin, cancel } = useDragPreview();
  const latest = useRef(null);
  latest.current = { rect, fit, commit };
  (React.useLayoutEffect || useEffect)(() => {
    const container = containerRef?.current;
    if (!container) return undefined;
    function measure() {
      const w = container.clientWidth, h = container.clientHeight;
      if (!w || !h) return;
      if (bounds.current?.w === w && bounds.current.h === h && bounds.current.rightRail === rightRail) return;
      cancel();
      bounds.current = { w, h, rightRail };
      const current = latest.current;
      if (current.fit) {
        const next = current.fit(current.rect, bounds.current);
        if (!current.rect || ['left', 'top', 'width', 'height'].some(k => next[k] !== current.rect[k])) current.commit(next);
      }
    }
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    if (observer) observer.observe(container);
    else window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      bounds.current = null;
      cancel();
    };
  }, [containerRef, rightRail]);

  function startPointer(mode, event) {
    if (mode === 'move' && event.target?.closest?.('button')) return;
    const box = event.currentTarget.parentElement;
    const outline = guide.current;
    const area = bounds.current;
    if (!area || !rect || !box || !outline) return;
    const at = (dx, dy) => resolve(rect, mode, dx, dy, area);
    begin(event, {
      draw(dx, dy) {
        const next = at(dx, dy);
        if (mode === 'move') {
          box.style.transform = 'translate3d(' + (next.left - rect.left) + 'px,' + (next.top - rect.top) + 'px,0)';
        } else {
          Object.assign(outline.style, {
            left: next.left + 'px', top: next.top + 'px',
            width: next.width + 'px', height: next.height + 'px', display: 'block',
          });
        }
      },
      clear() {
        box.style.transform = '';
        outline.style.display = '';
      },
      commit(dx, dy) {
        if (dx || dy) commit(at(dx, dy));
      },
    });
  }
  // 标题栏获得焦点时，方向键平移，Shift + 方向键改变宽高，与指针使用同一边界。
  function adjustByKey(event) {
    if (composingKey(event) || event.target !== event.currentTarget || !bounds.current || !rect || event.altKey || event.ctrlKey || event.metaKey) return;
    const dx = event.key === 'ArrowLeft' ? -12 : event.key === 'ArrowRight' ? 12 : 0;
    const dy = event.key === 'ArrowUp' ? -12 : event.key === 'ArrowDown' ? 12 : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
    commit(resolve(rect, event.shiftKey ? (dx ? 'e' : 's') : 'move', dx, dy, bounds.current));
  }
  return { startPointer, adjustByKey, outline: h('div.mm-drag-outline', { ref: guide, 'aria-hidden': 'true' }) };
}
