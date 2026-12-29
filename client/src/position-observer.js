import { useCallback, useEffect } from './runtime.js';
import { resolveReadingTargets } from './position-kernel.js';
import { raf, cancelRaf } from './frame.js';
import { measureReadingScroller } from './position-measure.js';

export function usePositionObserver({ nodeKey, lesson, scrollerRef, lastRef, restoreRef, pendingRef, canFlushRef, setSection, flush, capture, syncSection }) {
  // 第一次排版取得每节的真实高度后才能跳过屏外绘制。统一估高会使跨节查找、标注和进度恢复偏移。
  // auto 让浏览器在小节重新上屏后自动记住更新的高度，不需要继续监听每一节。
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof ResizeObserver !== 'function' || !window.CSS?.supports?.('contain-intrinsic-block-size', 'auto 1px')) return;
    const blocks = scroller.querySelectorAll('.mm-sec-block');
    const observer = new ResizeObserver(entries => {
      for (const { target, contentRect } of entries) {
        if (!contentRect.height) continue;
        observer.unobserve(target);
        target.style.containIntrinsicBlockSize = 'auto ' + contentRect.height + 'px';
        target.dataset.measured = '1';
      }
    });
    for (const block of blocks) observer.observe(block);
    return () => {
      observer.disconnect();
      for (const block of blocks) {
        delete block.dataset.measured;
        block.style.containIntrinsicBlockSize = '';
      }
    };
  }, [nodeKey, lesson]);

  /**
   * 滚动区尺寸变了（右栏滑出/收起、拖栏宽、窗口缩放）就地重新锚一次。
   * 这不是「恢复」的重复：换宽度会让正文重排，`scrollTop` 停在同一像素上会挪出好几段，
   * 学生点一下题目标记回来就找不到刚才那段了。整篇只有一处位置来源，所以从
   * `resolveReadingTargets` 拿目标，不另写一套。
   */
  const reflow = useCallback(() => {
    const scroller = scrollerRef.current;
    const last = lastRef.current;
    if (!scroller || !last) return;
    const now = measureReadingScroller(scroller, true, null);
    if (!now) return;
    now.saved = last.saved;
    lastRef.current = now;
    if (!restoreRef.current.done || pendingRef.current || !last.saved || last.saved.scrollTop === 0) return;
    const at = resolveReadingTargets(last.saved, now.sections, now.maxScroll);
    if (!at.tier) return;
    if (Math.abs(scroller.scrollTop - at.top) > 1) {
      if (scroller.scrollTo) scroller.scrollTo({ top: at.top, behavior: 'instant' });
      else scroller.scrollTop = at.top;
      restoreRef.current.programmatic = scroller.scrollTop;
    }
    syncSection(now, scroller.scrollTop);
  }, [syncSection]);

  useEffect(() => {
    setSection(0);
    if (!nodeKey || !lesson) return undefined;
    canFlushRef.current = true;
    const saveBeforeHide = () => flush();
    window.addEventListener('pagehide', saveBeforeHide);
    return () => {
      window.removeEventListener('pagehide', saveBeforeHide);
      const run = restoreRef.current;
      if (run.frame) cancelRaf(run.frame);
      run.frame = 0;
      run.done = true;
      flush();
    };
  }, [nodeKey, lesson, flush]);

  // 仅监听正文。侧栏和答疑的滚动不参与阅读位置计算。
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return undefined;
    const onScroll = (event) => {
      if (event.target !== scroller) return;
      const run = restoreRef.current;
      const target = run.programmatic;
      run.programmatic = null;
      if (target !== null && Math.abs(scroller.scrollTop - target) < 1) return;
      if (!lastRef.current) return;
      run.done = true;
      capture();
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    // 课件中的图片、公式可以独立改变正文高度。合并同帧的尺寸通知。
    let frame = null;
    const schedule = () => {
      if (frame !== null) return;
      frame = raf(() => { frame = null; reflow(); });
    };
    // 开关侧栏时，宽度变化已经触发排版。在同一帧绘制前校正，避免先画新行宽再跳回原小节。
    let width;
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
      const body = entries.find(entry => entry.target === scroller);
      const resized = body && width !== undefined && body.contentRect.width !== width;
      if (body) width = body.contentRect.width;
      if (!resized) return schedule();
      if (frame !== null) cancelRaf(frame);
      frame = null;
      reflow();
    }) : null;
    if (observer) {
      observer.observe(scroller);
      const doc = scroller.querySelector('.mm-doc');
      if (doc) observer.observe(doc);
    } else {
      window.addEventListener('resize', schedule);
      scroller.addEventListener('load', schedule, true);
    }
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      if (frame !== null) cancelRaf(frame);
      if (observer) observer.disconnect();
      else {
        window.removeEventListener('resize', schedule);
        scroller.removeEventListener('load', schedule, true);
      }
    };
  }, [nodeKey, lesson, capture, reflow]);
}
