import { fnv1a8 } from './annotations-kernel.js';

// 公式作为不可拆分原子，文档模型按正文容器缓存。
/* ── DOM 文本提取与原生 Range 映射 ────────────────────────────────────────── */

const ANNOT_TEXT_SKIP = ['mm-code__gutter', 'mm-code__bar', 'mm-math__bad', 'mm-annot'];

function hasClass(el, cls) {
  if (!el || !el.classList || typeof el.classList.contains !== 'function') return false;
  return el.classList.contains(cls);
}

function skipAnnotText(el) {
  if (!el || el.nodeType !== 1) return false;
  for (let i = 0; i < ANNOT_TEXT_SKIP.length; i += 1) {
    if (hasClass(el, ANNOT_TEXT_SKIP[i])) return true;
  }
  const tag = String(el.tagName || '').toUpperCase();
  return tag === 'SCRIPT' || tag === 'STYLE';
}

/** 识别不可拆分数学原子（`.katex` 或 `[data-tex]`），返回其 `data-tex` 原文或 null。 */
function atomicTexOf(el) {
  if (!el || el.nodeType !== 1) return null;
  if (typeof el.getAttribute === 'function') {
    const direct = el.getAttribute('data-tex');
    if (direct != null) return String(direct);
  }
  if (hasClass(el, 'katex')) {
    if (typeof el.closest === 'function') {
      const holder = el.closest('[data-tex]');
      if (holder && typeof holder.getAttribute === 'function') {
        const tex = holder.getAttribute('data-tex');
        if (tex != null) return String(tex);
      }
    }
    return String(el.textContent || '');
  }
  return null;
}

function isHeadingElement(el) {
  const tag = String((el && el.tagName) || '').toUpperCase();
  return tag === 'H1' || tag === 'H2' || tag === 'H3';
}

export function nodeContains(ancestor, descendant) {
  if (!ancestor || !descendant) return false;
  if (ancestor === descendant) return true;
  if (typeof ancestor.contains === 'function') return ancestor.contains(descendant);
  let cur = descendant.parentNode;
  while (cur) {
    if (cur === ancestor) return true;
    cur = cur.parentNode;
  }
  return false;
}

/**
 * 直接从渲染后的 `.mm-doc` 提取可读文本、块表与原子片段映射表（零 Markdown 耦合）。
 * 返回 `{ fullText, blocks, segments }`：
 *   · `blocks[]`: `{ index, el, section, text, blockHash, start, end, line }`
 *   · `segments[]`: `{ node, isAtomic, start, end, text, blockIndex }`
 */
export function extractDocumentModel(doc, selector = '[data-line]') {
  if (!doc || typeof doc.querySelectorAll !== 'function') {
    return { fullText: '', blocks: [], segments: [] };
  }
  const rawList = Array.prototype.slice.call(doc.querySelectorAll(selector));
  const leafBlocks = rawList.filter((el) => {
    if (skipAnnotText(el)) return false;
    let p = el.parentElement;
    while (p && p !== doc) {
      if (skipAnnotText(p)) return false;
      p = p.parentElement;
    }
    return true;
  });

  const blocks = [];
  const segments = [];
  const parts = [];
  let offset = 0;
  let currentSection = '';

  for (let i = 0; i < leafBlocks.length; i += 1) {
    const el = leafBlocks[i];
    if (blocks.length > 0) {
      parts.push('\n');
      offset += 1;
    }
    const blockIndex = blocks.length;
    const blockStart = offset;
    const blockParts = [];

    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        const text = String(node.nodeValue || '');
        if (text.length === 0) return;
        const start = offset;
        offset += text.length;
        parts.push(text);
        blockParts.push(text);
        segments.push({ node, isAtomic: false, start, end: offset, text, blockIndex });
        return;
      }
      if (node.nodeType !== 1) return;
      if (skipAnnotText(node)) return;
      const tex = atomicTexOf(node);
      if (tex !== null) {
        const start = offset;
        offset += tex.length;
        parts.push(tex);
        blockParts.push(tex);
        segments.push({ node, isAtomic: true, start, end: offset, text: tex, blockIndex });
        return;
      }
      const children = node.childNodes || [];
      for (let c = 0; c < children.length; c += 1) walk(children[c]);
    };

    walk(el);
    const blockText = blockParts.join('');
    let blockSection = currentSection;
    if (isHeadingElement(el) && blockText.trim()) {
      currentSection = blockText.trim();
      blockSection = currentSection;
    } else if (typeof el.closest === 'function') {
      const secWrap = el.closest('.mm-sec-block');
      if (secWrap && typeof secWrap.querySelector === 'function') {
        const h2 = secWrap.querySelector('h2');
        const title = h2 && typeof h2.textContent === 'string' ? h2.textContent.trim() : '';
        if (title) {
          currentSection = title;
          blockSection = title;
        }
      }
    }
    const rawLine = typeof el.getAttribute === 'function' ? el.getAttribute('data-line') : null;
    blocks.push({
      index: blockIndex,
      el,
      sectionHeading: String(el.tagName).toUpperCase() === 'H2',
      section: blockSection,
      text: blockText,
      blockHash: fnv1a8(blockText),
      start: blockStart,
      end: offset,
      line: rawLine == null ? null : Number(rawLine),
    });
  }

  return { fullText: parts.join(''), blocks, segments };
}

const documentModelCache = new WeakMap();

export function documentModelFor(doc) {
  if (!doc || (typeof doc !== 'object' && typeof doc !== 'function')) {
    return { fullText: '', blocks: [], segments: [] };
  }
  let model = documentModelCache.get(doc);
  if (!model) {
    model = extractDocumentModel(doc);
    documentModelCache.set(doc, model);
  }
  return model;
}

export function invalidateDocumentModel(doc) {
  if (doc && (typeof doc === 'object' || typeof doc === 'function')) documentModelCache.delete(doc);
}
