import { useCallback, useEffect, useRef, useState } from './runtime.js';
import { activeSectionIndex, resolveReadingTargets, readingPositionOf, readingPositionSettled } from './position-kernel.js';
import { readReadingPosition, writeReadingPosition } from './position-storage.js';
import { raf, cancelRaf } from './frame.js';
import { measureReadingScroller } from './position-measure.js';
import { usePositionObserver } from './position-observer.js';

/**
 * 阅读位置：捕获 + 三级降级恢复。
 *
 * @returns {{bodyRef: object, section: number, setSection: Function}}
 *   `bodyRef` 挂在 `.mm-center__body` 上（那是三栏里唯一属于正文的滚动区）；
 *   `section` 是当前读到哪一节，目录条拿它点 `aria-current`。
 */
export function useReadingPosition(nodeKey, lesson) {
  const scrollerRef = useRef(null);
  const bodyRef = useRef(null);
  const [section, setSection] = useState(0);

  // 捕获侧与恢复侧要的东西全在 ref 里：滚动监听只装一次，回调里读 ref，
  // 免得每次渲染都重装监听（重装会漏事件，也会把上一次的落盘时机弄丢）
  const lastRef = useRef(null);
  const pendingRef = useRef(0);
  const saveTimer = useRef(null);
  const canFlushRef = useRef(true);
  const restoreRef = useRef({
    done: true,
    attempts: 0,
    frame: 0,
    startedAt: 0,
    height: null,          // 上一帧量到的 maxScroll：用来判「正文还在长」
    programmatic: null,
  });

  // 同步保留内存锚点，连续滚动只在停手后写一次整张位置表。
  // 切课、离开页面与卸载时补存，定时器始终绑定原课的键和坐标。
  const flush = useCallback((defer = false) => {
    if (pendingRef.current) { cancelRaf(pendingRef.current); pendingRef.current = 0; }
    const waiting = saveTimer.current !== null;
    if (waiting) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const scroller = scrollerRef.current;
    const last = lastRef.current;
    if (!scroller || !last || !canFlushRef.current) return;
    if (!last.sections.length && !scroller.scrollTop) return;
    const at = readingPositionOf(last.sections, scroller.scrollTop, last.maxScroll);
    const before = last.saved;
    if (!waiting && before && before.sectionId === at.sectionId && before.offset === at.offset
      && before.scrollTop === at.scrollTop && before.progress === at.progress) return;
    last.saved = at;
    if (!defer) {
      writeReadingPosition(nodeKey, at);
      return;
    }
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      writeReadingPosition(nodeKey, at);
    }, 200);
  }, [nodeKey]);

  const syncSection = useCallback((now, scrollTop) => {
    if (!now || !now.sections || !now.sections.length) return;
    const idx = activeSectionIndex(now.sections, scrollTop, now.maxScroll);
    if (idx < 0) return;
    const next = typeof now.sections[idx].index === 'number' ? now.sections[idx].index : idx;
    setSection((prev) => (prev === next ? prev : next));
  }, []);

  // 同一帧只取一次最终滚动值，复用最近一次布局的章节坐标。
  const capture = useCallback(() => {
    if (pendingRef.current || !lastRef.current) return;
    pendingRef.current = raf(() => {
      pendingRef.current = 0;
      const live = scrollerRef.current;
      const latest = lastRef.current;
      if (live && latest) syncSection(latest, live.scrollTop);
      flush(true);
    });
  }, [flush, syncSection]);

  // 恢复：滚到目标；没落到位就等一帧再来一次——正文里的图与公式会把高度撑起来，
  // 只做一次的话首帧量到的几何是矮的，位置会落在半路。
  const applyRestore = useCallback(() => {
    const scroller = scrollerRef.current;
    const run = restoreRef.current;
    if (!scroller || run.done) return;
    // 兜底：别跟一篇一直在长的正文较劲，超时就停下（停在已经滚到的地方，不回顶部）
    if (Date.now() - run.startedAt > 1500) { run.done = true; return; }
    const now = lastRef.current || measureReadingScroller(scroller, true, null);
    if (!now) { run.done = true; return; }
    lastRef.current = now;                       // 捕获侧也拿它当基线，省一次查询
    const saved = run.saved;
    // 在页首或标题区离开时，首节偏移为零不能代表标题区的实际像素位置。
    const at = saved.scrollTop === 0
      ? { tier: '', top: 0, aim: 0 }
      : resolveReadingTargets(saved, now.sections, now.maxScroll);
    if (!at.tier) {
      if (scroller.scrollTop) {
        if (scroller.scrollTo) scroller.scrollTo({ top: 0, behavior: 'instant' });
        else scroller.scrollTop = 0;
        run.programmatic = 0;
      }
      syncSection(now, scroller.scrollTop);
      run.done = true;
      return;
    }
    // 这一帧的正文比上一帧高/矮（图与公式刚上屏）= 几何还在变，这一帧不作数。
    // 第一帧 `run.height` 是 null，一律算「在变」——刚上屏那一帧的几何从来不可信，
    // 就是它把目标夹成 0、判成「已到位」，于是停在顶部。
    const growing = run.height !== now.maxScroll;
    run.height = now.maxScroll;
    // 存下来的绝对像素比当下能滚的还远：正文还没长到上次读到的地方（图没上屏完），
    // 这时落点是被夹过的，不算到位——继续等，别在那儿收尾。
    const short = typeof saved.scrollTop === 'number' && isFinite(saved.scrollTop)
      && saved.scrollTop > now.maxScroll + 24;
    if (readingPositionSettled(at.aim, scroller.scrollTop, growing || short)) {
      syncSection(now, scroller.scrollTop);
      run.done = true;
      return;
    }
    // 定位用 instant：`.mm-center__body` 的 `scroll-behavior: smooth` 会让每次重试
    // 都从当前位置再滑一段，几次下来位置就飘了
    if (scroller.scrollTo) scroller.scrollTo({ top: at.top, behavior: 'instant' });
    else scroller.scrollTop = at.top;
    run.programmatic = scroller.scrollTop;
    now.saved = saved;
    run.attempts += 1;
    // 滚动区的可见上边缘 = 正文的可见上边缘。顶部那条（课件标题 + 小节跳转）**不在
    // 滚动区里**（把它从 sticky 的小节条并进了 `.mm-center__head`），所以量到的
    // 小节坐标就是正文自己的坐标，没有再叠一层浮层高度。
    syncSection(now, scroller.scrollTop);
    if (run.attempts < 40) run.frame = raf(applyRestore);
    else run.done = true;
  }, [nodeKey, syncSection]);

  const attach = useCallback((node) => {
    if (node) { scrollerRef.current = node; bodyRef.current = node; return; }
    // 卸载：停掉重试，把当下这一处位置补写一次，再回收这一篇的进度
    const run = restoreRef.current;
    if (run.frame) cancelRaf(run.frame);
    run.frame = 0;
    run.done = true;
    flush();
    canFlushRef.current = false;
    scrollerRef.current = null;
    lastRef.current = null;
    bodyRef.current = null;
    pendingRef.current = 0;
  }, [flush]);

  usePositionObserver({ nodeKey, lesson, scrollerRef, lastRef, restoreRef, pendingRef, canFlushRef, setSection, flush, capture, syncSection });

  // 上屏后从本地偏好里恢复。滚动时捕获的那一份只是「上屏那一刻的量」，
  // 所以进这一篇的第一帧要多量一次——正文里的小节几何是渲染之后才有的。
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !lesson) return undefined;
    const run = restoreRef.current;
    run.done = false;
    lastRef.current = null;
    run.programmatic = null;
    run.saved = readReadingPosition(nodeKey) || {};
    run.attempts = 0;
    run.startedAt = Date.now();
    run.height = null;
    run.frame = raf(applyRestore);
    return () => {
      if (run.frame) cancelRaf(run.frame);
      run.frame = 0;
      run.done = true;
    };
  }, [nodeKey, lesson, applyRestore]);

  return { bodyRef, section, attach };
}
