import { raf, cancelRaf } from './frame.js';

let mathSettledQueued = false;
// 统一观察块公式。只在宽度变化或字体更新时测量，忽略缩放自身产生的高度变化。
const pendingMathFits = new Set();
const mathWidths = new Map();
let mathFitFrame = null;
let mathObserver = null;

function scheduleMathFit(element) {
  pendingMathFits.add(element);
  if (mathFitFrame !== null) return;
  mathFitFrame = raf(() => {
    mathFitFrame = null;
    const batch = Array.from(pendingMathFits).filter((el) => el.isConnected !== false);
    pendingMathFits.clear();
    // 先统一恢复自然字号，再统一读取，最后只写回超宽项。
    for (const el of batch) if (el.style.fontSize) el.style.fontSize = '';
    const updates = [];
    for (const el of batch) {
      const available = el.clientWidth;
      if (!available) continue;
      const inner = el.querySelector('.katex-html') || el.querySelector('.katex') || el;
      const needed = inner ? inner.scrollWidth : el.scrollWidth;
      if (needed <= available + 1) continue;
      const scale = Math.max(BLOCK_MATH_MIN_SCALE, available / needed);
      updates.push([el, (scale * 100).toFixed(1) + '%']);
    }
    for (const [el, size] of updates) el.style.fontSize = size;
  });
}

function refitMathFonts() {
  for (const el of mathWidths.keys()) scheduleMathFit(el);
}

export function observeBlockMath(el) {
  if (!mathWidths.size && typeof document !== 'undefined') {
    document.fonts?.addEventListener?.('loadingdone', refitMathFonts);
  }
  mathWidths.set(el, null);
  if (!mathObserver && typeof ResizeObserver === 'function') {
    mathObserver = new ResizeObserver((entries) => {
      for (const { target, contentRect } of entries) {
        if (!mathWidths.has(target) || mathWidths.get(target) === contentRect.width) continue;
        mathWidths.set(target, contentRect.width);
        scheduleMathFit(target);
      }
    });
  }
  if (mathObserver) mathObserver.observe(el);
  else scheduleMathFit(el);
  return () => {
    mathObserver?.unobserve?.(el);
    mathWidths.delete(el);
    pendingMathFits.delete(el);
    el.style.fontSize = '';
    if (mathWidths.size) return;
    mathObserver?.disconnect();
    mathObserver = null;
    if (mathFitFrame !== null) cancelRaf(mathFitFrame);
    mathFitFrame = null;
    if (typeof document !== 'undefined') document.fonts?.removeEventListener?.('loadingdone', refitMathFonts);
  };
}

export function scheduleMathSettled() {
  if (mathSettledQueued || typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  mathSettledQueued = true;
  setTimeout(() => {
    mathSettledQueued = false;
    try {
      if (typeof Event === 'function') window.dispatchEvent(new Event('marmuse:math-settled'));
    } catch (error) { /* 派发不出去不影响阅读 */ }
  }, 0);
}

const BLOCK_MATH_MIN_SCALE = 0.62;  // 不可拆超宽块级公式（如大矩阵）的最小自适配缩放比
