import { useSearchInput } from './ui-fields.js';
import { uiButton, iconButton } from './ui-controls.js';
import { composingKey } from './keyboard.js';
import { React, h, useEffect, useMemo, useRef, useState } from './runtime.js';
import { extractDocumentModel } from './annotations-dom.js';
import { offsetFromDomPoint } from './annotations-selection.js';
import { buildAnnotationVisuals } from './annotations-highlight.js';
import { ANNOTATION_MATH_SETTLED } from './constants.js';

// 标题和目标只加入查找视图，不改变已保存注释的字符偏移。
const FIND_BLOCKS = '.mm-doc__head h1, .mm-goal, .mm-sec-block > h2, [data-line]';
const FIND_PAGE_SIZE = 50;

function findLessonMatches(model, query) {
  const needle = query.trim();
  if (!needle || !model) return [];
  const literal = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const hits = [];
  let block = 0;
  for (const match of model.fullText.matchAll(new RegExp(literal, 'giu'))) {
    const start = match.index;
    const end = start + match[0].length;
    while (model.blocks[block].end <= start) block++;
    const { section, start: lo, end: hi } = model.blocks[block];
    hits.push({ start, end, section,
      before: (start - lo > 20 ? '…' : '') + model.fullText.slice(Math.max(lo, start - 20), start),
      text: match[0],
      after: model.fullText.slice(end, Math.min(end + 28, hi)) + (hi - end > 28 ? '…' : ''),
    });
  }
  return hits;
}

// 命中按正文顺序排列，只传递相交的片段，避免每个结果重新扫描全文。
function findVisuals(model, hits, doc) {
  if (!hits.length) return [];
  let first = 0;
  const segments = model.segments;
  return hits.map(({ start, end }) => {
    while (first < segments.length && segments[first].end <= start) first++;
    let last = first;
    while (last < segments.length && segments[last].start < end) last++;
    // 普通文本的定位与高亮共用同一 Range，只有跨节点或公式需要拆段。
    const seg = segments[first];
    if (last === first + 1 && !seg.isAtomic) {
      const range = doc.ownerDocument.createRange();
      range.setStart(seg.node, start - seg.start);
      range.setEnd(seg.node, end - seg.start);
      return { range, textRanges: [range], mathEls: [] };
    }
    return buildAnnotationVisuals({ fullText: model.fullText, segments: segments.slice(first, last) }, start, end, doc);
  });
}

function showFindHighlights(name, visuals, active) {
  const registry = globalThis.CSS?.highlights;
  const highlight = registry && globalThis.Highlight ? new Highlight() : null;
  const attr = active ? 'data-find-current' : 'data-find-match';
  for (const visual of visuals) {
    if (!visual) continue;
    for (const range of visual.textRanges) highlight?.add(range);
    for (const el of visual.mathEls) el.setAttribute(attr, '');
  }
  if (highlight) {
    highlight.priority = active ? 2 : 1;
    registry.set(name, highlight);
  }
  return () => {
    if (highlight && registry.get(name) === highlight) registry.delete(name);
    for (const visual of visuals) for (const el of visual?.mathEls || []) el.removeAttribute(attr);
  };
}

export function LessonFindPane({ docRef, lesson, request, onAsk }) {
  const input = useRef(null);
  const current = useRef(null);
  const [model, setModel] = useState(null);
  const [value, setValue] = useState('');
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(null);
  const [jump, setJump] = useState(0);
  const useLayout = React.useLayoutEffect || useEffect;
  // 空面板直接聚焦。首次有查询词才读正文，换词复用模型，清空或卸载时释放。
  const searching = !!query;
  useEffect(() => {
    if (!searching) { setModel(null); return; }
    let timer;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setModel(extractDocumentModel(docRef.current, FIND_BLOCKS)), 0);
    };
    refresh();
    window.addEventListener(ANNOTATION_MATH_SETTLED, refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(ANNOTATION_MATH_SETTLED, refresh);
    };
  }, [docRef, lesson, searching]);

  const hits = useMemo(() => findLessonMatches(model, query), [model, query]);
  const visuals = useMemo(() => findVisuals(model, hits, docRef.current), [model, hits, docRef]);
  const picked = useMemo(() => {
    if (!request?.point || !hits.length || index !== null) return 0;
    const pos = offsetFromDomPoint(model, request.point.node, request.point.offset, false);
    return pos == null ? 0 : Math.max(0, hits.findIndex(hit => hit.start >= pos));
  }, [model, hits, request, index]);
  const at = Math.min(index ?? picked, Math.max(0, hits.length - 1));
  const pageStart = Math.floor(at / FIND_PAGE_SIZE) * FIND_PAGE_SIZE;
  const pageEnd = Math.min(pageStart + FIND_PAGE_SIZE, hits.length);
  const selected = visuals[at];
  useLayout(() => {
    if (request?.text) {
      const text = request.text.replace(/\s+/g, ' ').trim();
      setIndex(null);
      setJump(0);
      setValue(text);
      setQuery(text);
    }
  }, [request]);
  useLayout(() => {
    if (!request) return;
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, [request]);
  useEffect(() => showFindHighlights('marmuse-find', visuals, false), [visuals]);
  useEffect(() => {
    if (!selected) return;
    const clear = showFindHighlights('marmuse-find-current', [selected], true);
    current.current?.scrollIntoView({ block: 'nearest' });
    let frame;
    if (jump) {
      const body = docRef.current?.parentElement;
      const center = (checkOnly = false) => {
        if (!body?.isConnected) return;
        const box = selected.range.getBoundingClientRect();
        const viewport = body.getBoundingClientRect();
        if (checkOnly && box.top >= viewport.top && box.bottom <= viewport.bottom) return;
        const delta = box.top - viewport.top + (box.height - body.clientHeight) / 2;
        if (box.height && Math.abs(delta) > 1) body.scrollBy({ top: delta, behavior: 'instant' });
      };
      center();
      // 跨节后先等布局稳定，窄栏多次折行时仅在目标仍在屏外才补一次校正。
      const afterLayout = callback => {
        frame = requestAnimationFrame(() => { frame = requestAnimationFrame(callback); });
      };
      afterLayout(() => {
        center();
        afterLayout(() => center(true));
      });
    }
    return () => {
      if (frame != null) cancelAnimationFrame(frame);
      clear();
    };
  }, [selected, jump, docRef]);

  const { change, events } = useSearchInput(setValue, text => {
    setQuery(text.trim());
    setIndex(0);
    setJump(1);
  });
  function go(n) {
    if (!hits.length) return;
    setJump(count => count + 1);
    setIndex((n + hits.length) % hits.length);
  }
  return h(React.Fragment, null,
    h('div.mm-left__head', null, h('b', null, '文内查找'), h('span.mm-spacer'),
      h('span.mm-meta', { 'aria-live': 'polite', 'data-proto': 'find-count' }, hits.length ? (at + 1) + '/' + hits.length : query && model ? '0/0' : ''),
      iconButton('up', { variant: 'ghost', disabled: !hits.length, title: '上一处 (Shift + Enter)', 'aria-label': '上一处', onClick: () => go(at - 1) }),
      iconButton('down', { variant: 'ghost', disabled: !hits.length, title: '下一处 (Enter)', 'aria-label': '下一处', onClick: () => go(at + 1) })),
    h('div.mm-glossary-search', null,
      h('input.mm-glossary-search__input', {
        ref: input, value, 'data-proto': 'find-input', 'aria-label': '查找本篇课件', placeholder: '输入查找内容…',
        ...events,
        onKeyDown: e => {
          if (e.key !== 'Enter' || composingKey(e)) return;
          e.preventDefault();
          go(at + (e.shiftKey ? -1 : 1));
        },
      }),
      value ? iconButton('close', { variant: 'ghost', className: 'mm-glossary-search__clear',
        'aria-label': '清空查找', onClick: () => { change(''); input.current?.focus(); },
      }) : null),
    query ? uiButton({ className: 'mm-find-ask', 'data-proto': 'find-ask', disabled: value.trim() !== query, onClick: () => onAsk(query) }, '交给答疑查找') : null,
    hits.length > FIND_PAGE_SIZE ? h('div.mm-find-pages', null,
      uiButton({ variant: 'ghost', disabled: !pageStart, onClick: () => go(pageStart - FIND_PAGE_SIZE) }, '上页'),
      h('span.mm-meta', null, (pageStart + 1) + '–' + pageEnd),
      uiButton({ variant: 'ghost', disabled: pageEnd === hits.length, onClick: () => go(pageEnd) }, '下页')) : null,
    h('div.mm-left__body', { 'data-proto': 'find-panel' },
      query && model && !hits.length ? h('p.mm-meta', null, '本篇课件中未找到原文。') : null,
      hits.slice(pageStart, pageEnd).map((hit, row) => {
        const i = pageStart + row;
        return h(React.Fragment, { key: hit.start },
          (!row || hits[i - 1].section !== hit.section) ? h('div.mm-left__title', null, hit.section || '课件开头') : null,
          h('button.mm-find-result', {
            ref: i === at ? current : null, 'aria-current': i === at ? 'true' : 'false',
            onClick: () => go(i),
          }, hit.before, h('mark.mm-find-hit', null, hit.text), hit.after));
      })));
}
