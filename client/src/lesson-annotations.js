import { hitTestAnnotationAt } from './annotations-highlight.js';
import { normalizeAnnotationColor } from './annotations-data.js';
import { rebindAnchorFromDoc } from './annotations-selection.js';
import { newId, nowIso } from './constants.js';

export function useLessonAnnotations({
  node, onAnnotationsWrite, docRef, selMenu, setSelMenu, annotEditor, setAnnotEditor, annotPopover,
  setAnnotPopover, setAnnotSelected, lastAnnotColor, setLastAnnotColor, bodyRef, annotItems,
  annotState,
}) {
  const popoverIndex = annotPopover
    ? annotItems.findIndex((one) => one.id === annotPopover.id)
    : -1;
  const popoverItem = popoverIndex >= 0 ? annotItems[popoverIndex] : null;
  const popoverResolution = popoverIndex >= 0 ? (annotState.resolutions[popoverIndex] || null) : null;

  /* ── 标注（③）的五个动作：新建 / 编辑 / 删除 / 重指 / 提问 ──────────────
     全部只改本地这一格并交给最外层的写队列（onAnnotationsWrite 收的是**下一份完整数组**）。 */

  /** 编辑器落点：默认贴在选区下方 10px（若视口下方空间不足则翻到选区上方），绝不遮挡要注释的原文。 */
  function editorPlacement(anchor) {
    const doc = docRef.current;
    const width = doc && doc.clientWidth ? doc.clientWidth : 640;
    const editorW = 312;
    const editorH = 204;
    if (anchor && typeof anchor.boxBottom === 'number') {
      const scrollerRect = bodyRef.current && typeof bodyRef.current.getBoundingClientRect === 'function'
        ? bodyRef.current.getBoundingClientRect()
        : null;
      const roomBelow = scrollerRect ? (scrollerRect.bottom - (anchor.clientBottom || 0)) : 320;
      const roomAbove = scrollerRect ? ((anchor.clientTop || 0) - scrollerRect.top) : 0;
      const placeAbove = roomBelow < editorH + 12 && roomAbove > roomBelow;
      const top = placeAbove
        ? Math.max(8, (anchor.boxTop || 0) - editorH - 10)
        : Math.max(8, anchor.boxBottom + 10);
      const left = Math.max(8, Math.min(Number(anchor.boxLeft) || 8, Math.max(8, width - editorW - 8)));
      return { top: Math.round(top), left: Math.round(left) };
    }
    const box = anchor || { top: 16, left: 16 };
    return {
      top: Math.max(8, Math.round(Number(box.top) || 0)),
      left: Math.max(8, Math.min(Math.round(Number(box.left) || 0), Math.max(8, width - editorW - 8))),
    };
  }

  function openCreateEditor() {
    if (!selMenu || !selMenu.annotAnchor) return;
    const place = editorPlacement(selMenu);
    setAnnotEditor({
      editorKey: newId('editor-'),
      mode: 'create',
      anchor: selMenu.annotAnchor,
      note: '',
      color: lastAnnotColor,
      top: place.top,
      left: place.left,
    });
    setSelMenu(null);
  }

  function openAnnotationEditor(item, anchor) {
    const popover = annotPopover;
    const place = editorPlacement(anchor || (popover ? { top: popover.top, left: popover.left } : { top: 16, left: 16 }));
    setAnnotPopover(null);
    setAnnotEditor({
      editorKey: newId('editor-'),
      mode: 'edit',
      id: item.id,
      anchor: item.anchor,
      note: item.note || '',
      color: normalizeAnnotationColor(item.color),
      top: place.top,
      left: place.left,
    });
  }

  /** 保存：新建 = 追加一条；编辑 = 更新 note / color 与 updatedAt。整份数组全量写回。 */
  function saveAnnotationDraft(noteText, pickedColor) {
    const draft = annotEditor;
    if (!draft) return;
    const note = String(noteText == null ? '' : noteText);
    const color = normalizeAnnotationColor(pickedColor || draft.color || lastAnnotColor);
    setLastAnnotColor(color);
    const stamp = nowIso();
    if (draft.mode === 'edit') {
      const nextItems = annotItems.map((one) => (one.id === draft.id
        ? Object.assign({}, one, { note, color, updatedAt: stamp })
        : one));
      onAnnotationsWrite(node, nextItems);
    } else if (draft.anchor) {
      const item = {
        id: newId('an-'),
        note,
        color,
        updatedAt: stamp,
        anchor: draft.anchor,
      };
      onAnnotationsWrite(node, annotItems.concat([item]));
    }
    setAnnotEditor(null);
    setSelMenu(null);
  }

  function saveAnnotationNoteById(id, noteText, pickedColor) {
    const note = String(noteText == null ? '' : noteText);
    const stamp = nowIso();
    const nextItems = annotItems.map((one) => {
      if (one.id !== id) return one;
      const color = pickedColor ? normalizeAnnotationColor(pickedColor) : normalizeAnnotationColor(one.color);
      if (pickedColor) setLastAnnotColor(color);
      return Object.assign({}, one, { note, color, updatedAt: stamp });
    });
    onAnnotationsWrite(node, nextItems);
  }

  function updateAnnotationColorById(id, pickedColor) {
    const color = normalizeAnnotationColor(pickedColor);
    setLastAnnotColor(color);
    const stamp = nowIso();
    const nextItems = annotItems.map((one) => (one.id === id
      ? Object.assign({}, one, { color, updatedAt: stamp })
      : one));
    onAnnotationsWrite(node, nextItems);
  }

  function deleteAnnotationById(id) {
    onAnnotationsWrite(node, annotItems.filter((one) => one.id !== id));
    setAnnotEditor(null);
    setAnnotPopover(null);
  }

  /** 失效标注手动重绑：优先使用当前有效选区，否则重指到同小节/最近段落。 */
  function reassignAnnotation(item) {
    const liveDoc = (annotState.liveRef && annotState.liveRef.current && annotState.liveRef.current.docModel) || annotState.docModel;
    const nextAnchor = rebindAnchorFromDoc(item.anchor, liveDoc, selMenu && selMenu.annotAnchor);
    if (!nextAnchor) return;
    const nextItems = annotItems.map((one) => (one.id === item.id
      ? Object.assign({}, one, { anchor: nextAnchor, updatedAt: nowIso() })
      : one));
    onAnnotationsWrite(node, nextItems);
    setSelMenu(null);
  }

  /** 点高亮正文：优先 CSS.highlights.highlightsFromPoint，不支持时点击瞬间 Range.getClientRects() 兜底。 */
  function handleDocClick(event) {
    const target = event && event.target;
    if (target && typeof target.closest === 'function') {
      if (target.closest('.mm-annot, button, a, input, textarea, select')) return;
    }
    const sel = typeof window !== 'undefined' && typeof window.getSelection === 'function' ? window.getSelection() : null;
    if (sel && !sel.isCollapsed) return;
    const liveEntries = (annotState.liveRef && annotState.liveRef.current && annotState.liveRef.current.activeEntries) || annotState.activeEntries;
    const hit = hitTestAnnotationAt(event.clientX, event.clientY, liveEntries);
    if (!hit) {
      if (annotPopover) setAnnotPopover(null);
      return;
    }
    const doc = docRef.current;
    let top = 16;
    let left = 16;
    if (doc && typeof doc.getBoundingClientRect === 'function') {
      const docRect = doc.getBoundingClientRect();
      const rangeRect = typeof hit.range.getBoundingClientRect === 'function' ? hit.range.getBoundingClientRect() : null;
      const anchorTop = rangeRect && rangeRect.height > 0 ? rangeRect.bottom : event.clientY;
      const anchorLeft = rangeRect && rangeRect.width > 0 ? rangeRect.left : event.clientX;
      const placed = editorPlacement({ top: anchorTop - docRect.top + 8, left: anchorLeft - docRect.left });
      top = placed.top;
      left = placed.left;
    }
    setAnnotEditor(null);
    setAnnotPopover({ id: hit.id, top, left });
  }

  /** 点列表里那一条：滚到对应原生 Range 并弹出注释卡。 */
  function jumpToAnnotation(id) {
    const liveEntries = (annotState.liveRef && annotState.liveRef.current && annotState.liveRef.current.activeEntries) || annotState.activeEntries;
    const entry = liveEntries.find((one) => one.id === id);
    if (!entry || !entry.range) return;
    const nodeRef = entry.range.startContainer;
    const scrollTarget = nodeRef && nodeRef.nodeType === 1 ? nodeRef : (nodeRef && nodeRef.parentElement);
    if (scrollTarget && typeof scrollTarget.scrollIntoView === 'function') {
      try { scrollTarget.scrollIntoView({ behavior: 'auto', block: 'center' }); } catch (error) { scrollTarget.scrollIntoView(); }
    }
    const doc = docRef.current;
    if (doc && typeof doc.getBoundingClientRect === 'function' && typeof entry.range.getBoundingClientRect === 'function') {
      const docRect = doc.getBoundingClientRect();
      const rangeRect = entry.range.getBoundingClientRect();
      const placed = editorPlacement({ top: rangeRect.bottom - docRect.top + 8, left: rangeRect.left - docRect.left });
      setAnnotPopover({ id, top: placed.top, left: placed.left });
    }
  }

  function toggleAnnotationSelected(id) {
    setAnnotSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  return {
    popoverItem, popoverResolution, openCreateEditor, openAnnotationEditor, saveAnnotationDraft,
    saveAnnotationNoteById, updateAnnotationColorById, deleteAnnotationById, reassignAnnotation,
    handleDocClick, jumpToAnnotation, toggleAnnotationSelected,
  };
}
