import { useState, useEffect, useMemo, useRef } from './runtime.js';
import { ANNOTATION_MATH_SETTLED } from './constants.js';
import { resolveAnchor } from './annotations-kernel.js';
import { ANNOTATION_COLORS, normalizeAnnotationColor, highlightNameFor, highlightActiveNameFor } from './annotations-data.js';
import { documentModelFor, invalidateDocumentModel } from './annotations-dom.js';
import { createRangeFromOffsets } from './annotations-selection.js';

/**
 * 将解析区间拆分为「纯文本 Range 列表」与「不可拆分公式原子元素列表」：
 *   · 纯文本片段走原生 `CSS.highlights`（不改 DOM）；
 *   · `.mm-math` / `.mm-math-block` 不进 `CSS.highlights`，改由整块 `data-annot-color` 包裹，
 *     彻底避免 `::highlight()` 钻进 KaTeX 矩阵内部画出高低错落的碎格子与穿括号下划线。
 */
export function buildAnnotationVisuals(docModel, startOffset, endOffset, rootDoc, legacy = false) {
  const range = createRangeFromOffsets(docModel, startOffset, endOffset, rootDoc);
  if (!range) return null;
  const doc = (rootDoc && rootDoc.ownerDocument) || rootDoc || (typeof document !== 'undefined' ? document : null);
  const segs = (docModel && Array.isArray(docModel.segments)) ? docModel.segments : [];
  const wantStart = Math.max(0, Math.min(docModel.fullText.length, Number(startOffset) || 0));
  const wantEnd = Math.max(0, Math.min(docModel.fullText.length, Number(endOffset) || 0));

  const textRanges = [];
  const mathEls = [];
  const seenMath = new Set();
  let runFrom = null;
  let runTo = null;

  const flushRun = () => {
    if (!runFrom || !runTo || !doc || typeof doc.createRange !== 'function') {
      runFrom = null;
      runTo = null;
      return;
    }
    const r = doc.createRange();
    try {
      r.setStart(runFrom.node, runFrom.offset);
      r.setEnd(runTo.node, runTo.offset);
      textRanges.push(r);
    } catch (error) { /* 忽略不可建 Range 的片段 */ }
    runFrom = null;
    runTo = null;
  };

  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (seg.end <= wantStart || seg.start >= wantEnd) continue;
    if (legacy && docModel.blocks[seg.blockIndex]?.sectionHeading) { flushRun(); continue; }
    if (seg.isAtomic) {
      flushRun();
      if (seg.node && !seenMath.has(seg.node)) {
        seenMath.add(seg.node);
        mathEls.push(seg.node);
      }
      continue;
    }
    const lo = Math.max(0, Math.min(seg.text.length, wantStart - seg.start));
    const hi = Math.max(0, Math.min(seg.text.length, wantEnd - seg.start));
    if (hi <= lo) continue;
    if (!runFrom) runFrom = { node: seg.node, offset: lo };
    runTo = { node: seg.node, offset: hi };
  }
  flushRun();

  return { range, textRanges, mathEls };
}

/* ── CSS Custom Highlight API 注册与点击命中 ─────────────────────────────── */

function getBrowserCss(cssApi) {
  if (cssApi !== undefined) return cssApi;
  if (typeof globalThis !== 'undefined' && globalThis && globalThis.CSS) return globalThis.CSS;
  if (typeof window !== 'undefined' && window && window.CSS) return window.CSS;
  return null;
}

function getHighlightCtor() {
  if (typeof globalThis !== 'undefined' && globalThis && typeof globalThis.Highlight === 'function') return globalThis.Highlight;
  if (typeof window !== 'undefined' && window && typeof window.Highlight === 'function') return window.Highlight;
  return null;
}

const decoratedMathEls = new Set();

function clearMathHighlightAttrs() {
  if (!decoratedMathEls.size) return;
  decoratedMathEls.forEach((el) => {
    try {
      if (el && typeof el.removeAttribute === 'function') {
        el.removeAttribute('data-annot-color');
        el.removeAttribute('data-annot-active');
      }
    } catch (error) { /* 忽略已脱离节点 */ }
  });
  decoratedMathEls.clear();
}

function syncMathHighlightAttrs(activeEntries, activeId) {
  clearMathHighlightAttrs();
  const entries = Array.isArray(activeEntries) ? activeEntries : [];
  let activeEntry = null;
  const applyEntry = (entry, isActive) => {
    const els = entry && Array.isArray(entry.mathEls) ? entry.mathEls : null;
    if (!els || !els.length) return;
    const color = normalizeAnnotationColor(entry.item && entry.item.color);
    for (let i = 0; i < els.length; i += 1) {
      const el = els[i];
      if (!el || typeof el.setAttribute !== 'function') continue;
      el.setAttribute('data-annot-color', color);
      if (isActive) el.setAttribute('data-annot-active', '1');
      else if (typeof el.removeAttribute === 'function') el.removeAttribute('data-annot-active');
      decoratedMathEls.add(el);
    }
  };
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!entry) continue;
    if (activeId && entry.id === activeId) {
      activeEntry = entry;
      continue;
    }
    applyEntry(entry, false);
  }
  if (activeEntry) applyEntry(activeEntry, true);
}

function entryTextRanges(entry) {
  if (!entry) return [];
  if (Array.isArray(entry.textRanges)) return entry.textRanges;
  return entry.range ? [entry.range] : [];
}

/** 同步活跃标注到多色原生 `CSS.highlights` + 公式整块 `data-annot-color`。 */
function syncCssHighlights(activeEntries, activeId, cssApi) {
  syncMathHighlightAttrs(activeEntries, activeId);
  const css = getBrowserCss(cssApi);
  const HighlightCtor = getHighlightCtor();
  if (!css || !css.highlights || !HighlightCtor) return false;
  try {
    const byColor = new Map();
    for (let i = 0; i < ANNOTATION_COLORS.length; i += 1) byColor.set(ANNOTATION_COLORS[i], []);
    let activeEntry = null;
    for (let i = 0; i < (activeEntries || []).length; i += 1) {
      const entry = activeEntries[i];
      if (!entry) continue;
      const color = normalizeAnnotationColor(entry.item && entry.item.color);
      const ranges = entryTextRanges(entry);
      const bucket = byColor.get(color);
      for (let r = 0; r < ranges.length; r += 1) bucket.push(ranges[r]);
      if (activeId && entry.id === activeId) activeEntry = entry;
    }
    for (let i = 0; i < ANNOTATION_COLORS.length; i += 1) {
      const c = ANNOTATION_COLORS[i];
      const list = byColor.get(c);
      const name = highlightNameFor(c);
      if (list.length > 0) css.highlights.set(name, new HighlightCtor(...list));
      else css.highlights.delete(name);
      css.highlights.delete(highlightActiveNameFor(c));
    }
    if (activeEntry) {
      const activeRanges = entryTextRanges(activeEntry);
      if (activeRanges.length > 0) {
        const activeColor = normalizeAnnotationColor(activeEntry.item && activeEntry.item.color);
        css.highlights.set(highlightActiveNameFor(activeColor), new HighlightCtor(...activeRanges));
      }
    }
    return true;
  } catch (error) {
    return false;
  }
}

function clearCssHighlights(cssApi) {
  clearMathHighlightAttrs();
  const css = getBrowserCss(cssApi);
  if (!css || !css.highlights) return;
  try {
    for (let i = 0; i < ANNOTATION_COLORS.length; i += 1) {
      const c = ANNOTATION_COLORS[i];
      css.highlights.delete(highlightNameFor(c));
      css.highlights.delete(highlightActiveNameFor(c));
    }
  } catch (error) { /* 忽略清理异常 */ }
}

/**
 * 点击坐标命中检测：
 *   1. 先检查整块高亮的公式原子元素（它们不进 `CSS.highlights`，避免碎格子）；
 *   2. 再优先调用原生 `CSS.highlights.highlightsFromPoint(x, y)` 按命中的 Range 反查标注；
 *   3. 宿主不支持时仅在点击瞬间遍历活跃文本 Range 的 `getClientRects()` 兜底。
 */
export function hitTestAnnotationAt(clientX, clientY, activeEntries, cssApi) {
  const entries = Array.isArray(activeEntries) ? activeEntries : [];
  if (!entries.length) return null;

  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i];
    const els = entry && Array.isArray(entry.mathEls) ? entry.mathEls : null;
    if (!els) continue;
    for (let m = 0; m < els.length; m += 1) {
      const el = els[m];
      if (!el || typeof el.getBoundingClientRect !== 'function') continue;
      let rect = null;
      try { rect = el.getBoundingClientRect(); } catch (error) { rect = null; }
      if (!rect || rect.width <= 0 || rect.height <= 0) continue;
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        return entry;
      }
    }
  }

  const byRange = new Map();
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const ranges = entryTextRanges(entry);
    for (let r = 0; r < ranges.length; r += 1) byRange.set(ranges[r], entry);
  }

  const css = getBrowserCss(cssApi);
  if (css && css.highlights && typeof css.highlights.highlightsFromPoint === 'function') {
    try {
      const hits = css.highlights.highlightsFromPoint(clientX, clientY);
      if (Array.isArray(hits)) {
        for (let i = 0; i < hits.length; i += 1) {
          const hit = hits[i];
          const hitRanges = (hit && Array.isArray(hit.ranges)) ? hit.ranges : [];
          for (let r = 0; r < hitRanges.length; r += 1) {
            const matched = byRange.get(hitRanges[r]);
            if (matched) return matched;
          }
        }
        return null;
      }
    } catch (error) { /* API 不可用或抛错时走点击兜底 */ }
  }

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const ranges = entryTextRanges(entry);
    for (let k = 0; k < ranges.length; k += 1) {
      const range = ranges[k];
      if (!range || typeof range.getClientRects !== 'function') continue;
      let rects = null;
      try { rects = range.getClientRects(); } catch (error) { rects = null; }
      if (!rects) continue;
      for (let r = 0; r < rects.length; r += 1) {
        const rect = rects[r];
        if (!rect || rect.width <= 0 || rect.height <= 0) continue;
        if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
          return entry;
        }
      }
    }
  }
  return null;
}

/**
 * React Hook：解析当前课件页标注并驱动原生 `CSS.highlights`。
 * 仅在标注列表、课件正文变化、公式完成排版或正文容器重建时重绑 Range。
 */
export function useAnnotationHighlights(docRef, annotations, lesson, activeId) {
  const [state, setState] = useState({ docModel: { fullText: '', blocks: [], segments: [] }, resolutions: [], activeEntries: [] });
  const liveRef = useRef({ docEl: null, docModel: { fullText: '', blocks: [], segments: [] }, resolutions: [], activeEntries: [] });
  const items = useMemo(() => (annotations && Array.isArray(annotations.items) ? annotations.items : []), [annotations]);
  const [mathTick, setMathTick] = useState(0);

  useEffect(() => {
    const doc = docRef.current;
    invalidateDocumentModel(doc);
    return () => invalidateDocumentModel(doc);
  }, [docRef, lesson, mathTick]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
    let queued = false;
    let timer = null;
    const onMathSettled = () => {
      if (queued) return;
      queued = true;
      timer = setTimeout(() => {
        queued = false;
        timer = null;
        setMathTick((n) => n + 1);
      }, 0);
    };
    window.addEventListener(ANNOTATION_MATH_SETTLED, onMathSettled);
    return () => {
      window.removeEventListener(ANNOTATION_MATH_SETTLED, onMathSettled);
      if (timer !== null) clearTimeout(timer);
    };
  }, []);

  const compute = (doc) => {
    if (!doc || !items.length) {
      clearCssHighlights();
      const empty = { docEl: doc, docModel: { fullText: '', blocks: [], segments: [] }, resolutions: [], activeEntries: [] };
      liveRef.current = empty;
      return empty;
    }
    const docModel = documentModelFor(doc);
    const resolutions = [];
    const activeEntries = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const resolved = resolveAnchor(item.anchor, docModel);
      resolutions.push(resolved);
      if (resolved.state === 'resolved') {
        const visuals = buildAnnotationVisuals(docModel, resolved.start, resolved.end, doc, resolved.legacy);
        if (visuals) {
          activeEntries.push({
            id: item.id,
            item,
            resolved,
            range: visuals.range,
            textRanges: visuals.textRanges,
            mathEls: visuals.mathEls,
          });
        }
      }
    }
    syncCssHighlights(activeEntries, activeId);
    const result = { docEl: doc, docModel, resolutions, activeEntries };
    liveRef.current = result;
    return result;
  };

  useEffect(() => {
    if (!items.length && !liveRef.current.resolutions.length) return undefined;
    const result = compute(docRef.current);
    setState({ docModel: result.docModel, resolutions: result.resolutions, activeEntries: result.activeEntries });
    return () => clearCssHighlights();
  }, [docRef, items, lesson, mathTick]);

  // 选择另一条标注时只替换活动高亮与公式激活态，保留普通高亮与已有 Range。
  useEffect(() => {
    const entries = liveRef.current.activeEntries;
    if (!entries.length) return;
    syncMathHighlightAttrs(entries, activeId);
    const css = getBrowserCss();
    const HighlightCtor = getHighlightCtor();
    if (!css?.highlights || !HighlightCtor) return;
    const entry = entries.find((one) => one.id === activeId);
    try {
      for (let i = 0; i < ANNOTATION_COLORS.length; i += 1) {
        css.highlights.delete(highlightActiveNameFor(ANNOTATION_COLORS[i]));
      }
      const activeRanges = entryTextRanges(entry);
      if (entry && activeRanges.length > 0) {
        const color = normalizeAnnotationColor(entry.item && entry.item.color);
        css.highlights.set(highlightActiveNameFor(color), new HighlightCtor(...activeRanges));
      }
    } catch (error) { /* 宿主不支持活动高亮时保留普通高亮 */ }
  }, [activeId]);

  // 正文容器重建（如测试夹具整树重挂）时静默刷新 Range 到活 DOM
  useEffect(() => {
    const doc = docRef.current;
    if (!doc || !items.length) return;
    if (liveRef.current.docEl !== doc) {
      invalidateDocumentModel(doc);
      compute(doc);
    }
  });

  return {
    docModel: state.docModel,
    resolutions: state.resolutions,
    activeEntries: state.activeEntries,
    liveRef,
  };
}
