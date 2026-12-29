import { buildAnchor, blockIndexAtOffset } from './annotations-kernel.js';
import { nodeContains, documentModelFor } from './annotations-dom.js';

/**
 * 将浏览器选区端点 `(container, containerOffset)` 映射到 `docModel.fullText` 的字符偏移。
 * 端点落入不可拆分公式原子内部时，起点吸附到公式开头、终点吸附到公式末尾。
 */
export function offsetFromDomPoint(docModel, container, containerOffset, isEnd) {
  if (!docModel || !container || !Array.isArray(docModel.segments) || !docModel.segments.length) return null;
  const segs = docModel.segments;

  if (container.nodeType === 3) {
    for (let i = 0; i < segs.length; i += 1) {
      const seg = segs[i];
      if (!seg.isAtomic && seg.node === container) {
        const local = Math.max(0, Math.min(seg.text.length, Number(containerOffset) || 0));
        return seg.start + local;
      }
      if (seg.isAtomic && nodeContains(seg.node, container)) {
        return isEnd ? seg.end : seg.start;
      }
    }
    return null;
  }

  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (seg.isAtomic && nodeContains(seg.node, container)) {
      return isEnd ? seg.end : seg.start;
    }
  }

  const children = container.childNodes || [];
  const upto = Math.max(0, Math.min(children.length, Number(containerOffset) || 0));

  let lastBefore = null;
  let firstAfter = null;
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (!nodeContains(container, seg.node)) continue;
    let childIdx = -1;
    for (let c = 0; c < children.length; c += 1) {
      if (nodeContains(children[c], seg.node)) { childIdx = c; break; }
    }
    if (childIdx < 0) continue;
    if (childIdx < upto) lastBefore = seg;
    else if (!firstAfter) firstAfter = seg;
  }
  if (isEnd && lastBefore) return lastBefore.end;
  if (!isEnd && firstAfter) return firstAfter.start;
  if (lastBefore) return lastBefore.end;
  if (firstAfter) return firstAfter.start;

  const blocks = docModel.blocks || [];
  for (let i = 0; i < blocks.length; i += 1) {
    if (nodeContains(blocks[i].el, container)) {
      return isEnd ? blocks[i].end : blocks[i].start;
    }
  }
  return null;
}

/**
 * 将解析后的全文区间 `[startOffset, endOffset)` 映射为单个原生跨节点 DOM `Range`。
 * 数学原子按父节点 childIndex 整块起止，绝不拆入 `.katex` 内部。
 */
export function createRangeFromOffsets(docModel, startOffset, endOffset, rootDoc) {
  if (!docModel || !Array.isArray(docModel.segments) || !docModel.segments.length) return null;
  const doc = (rootDoc && rootDoc.ownerDocument) || rootDoc || (typeof document !== 'undefined' ? document : null);
  if (!doc || typeof doc.createRange !== 'function') return null;

  const segs = docModel.segments;
  const wantStart = Math.max(0, Math.min(docModel.fullText.length, Number(startOffset) || 0));
  const wantEnd = Math.max(0, Math.min(docModel.fullText.length, Number(endOffset) || 0));
  if (wantEnd <= wantStart) return null;

  const childIndexOf = (node) => {
    const parent = node && node.parentNode;
    if (!parent || !parent.childNodes) return -1;
    return Array.prototype.indexOf.call(parent.childNodes, node);
  };

  let from = null;
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (seg.end <= wantStart) continue;
    if (seg.isAtomic) {
      const idx = childIndexOf(seg.node);
      if (idx >= 0) from = { node: seg.node.parentNode, offset: idx };
    } else {
      const local = Math.max(0, Math.min(seg.text.length, wantStart - seg.start));
      from = { node: seg.node, offset: local };
    }
    break;
  }

  let to = null;
  for (let i = segs.length - 1; i >= 0; i -= 1) {
    const seg = segs[i];
    if (seg.start >= wantEnd) continue;
    if (seg.isAtomic) {
      const idx = childIndexOf(seg.node);
      if (idx >= 0) to = { node: seg.node.parentNode, offset: idx + 1 };
    } else {
      const local = Math.max(0, Math.min(seg.text.length, wantEnd - seg.start));
      to = { node: seg.node, offset: local };
    }
    break;
  }

  if (!from || !to) return null;
  const range = doc.createRange();
  try {
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
  } catch (error) {
    return null;
  }
  return range;
}
/** 从浏览器 `Selection` 读取新格式跨块单锚点与弹出定位框。 */
export function readAnnotationSelection(sel, doc) {
  if (!doc || !sel || typeof sel.getRangeAt !== 'function' || sel.rangeCount === 0) return null;
  let range = null;
  try { range = sel.getRangeAt(0); } catch (error) { return null; }
  if (!range || range.collapsed) return null;
  if (!nodeContains(doc, range.startContainer) || !nodeContains(doc, range.endContainer)) return null;

  const docModel = documentModelFor(doc);
  if (!docModel.fullText) return null;
  const start = offsetFromDomPoint(docModel, range.startContainer, range.startOffset, false);
  const end = offsetFromDomPoint(docModel, range.endContainer, range.endOffset, true);
  if (start == null || end == null || end <= start) return null;

  const anchor = buildAnchor(docModel, start, end);
  if (!anchor) return null;

  let box = null;
  try {
    const rect = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null;
    if (rect) box = { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right, width: rect.width, height: rect.height };
  } catch (error) { box = null; }
  return { anchor, box };
}
/**
 * 为失效标注手动重绑构造候选新锚点：
 *   · 若当前有有效选区，优先采用选区锚点；
 *   · 否则按所属小节或 `hintOffset` 找到最近非空段落构造新锚点。
 */
export function rebindAnchorFromDoc(oldAnchor, docModel, selectionAnchor) {
  if (selectionAnchor) return selectionAnchor;
  if (!docModel || !Array.isArray(docModel.blocks) || !docModel.blocks.length) return null;
  const nonEmpty = docModel.blocks.filter((b) => b.text.trim() !== '');
  if (!nonEmpty.length) return null;
  const section = String((oldAnchor && oldAnchor.section) || '');
  const hint = Number(oldAnchor && oldAnchor.hintOffset) || 0;
  let pool = section ? nonEmpty.filter((b) => b.section === section) : [];
  if (!pool.length) pool = nonEmpty;
  const idx = blockIndexAtOffset(pool, hint);
  const target = pool[idx >= 0 ? idx : 0];
  if (!target) return null;
  return buildAnchor(docModel, target.start, target.end);
}
