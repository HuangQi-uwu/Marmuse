import { badge, emptyState } from './ui-feedback.js';
import { textField } from './ui-fields.js';
import { uiButton, iconButton } from './ui-controls.js';
import { React, h, useState, useEffect, useRef } from './runtime.js';
import { ANNOTATION_COLORS, ANNOTATION_COLOR_LABELS, ANNOTATION_STATE_TEXT, DEFAULT_ANNOTATION_COLOR, normalizeAnnotationColor } from './annotations-data.js';
import { shortQuote } from './ask-reference.js';
import { useBoxDrag } from './drag.js';
import { MathSpan, mathNodes } from './math.js';

/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 划选标注界面组件（annotations-ui.js）

   职责边界：
     · 注释与摘录中的公式/语境渲染（`renderAnnotationRichText` / `renderAnchorExcerpt`）；
     · 通用八向拖拽缩放几何（`resizeBoxWithAnchor`，供注释编辑卡与悬浮问答板共用）；
     · 注释编辑浮窗 `AnnotationEditor`、点击弹层 `AnnotationPopover` 与左栏列表 `AnnotationsPane`。
   DOM 文本提取、原生 Highlight 同步与串行写队列位于 `annotations-dom.js`。
   ───────────────────────────────────────────────────────────────────────── */

/* ── 标注正文/注释公式排版与语境片段 ─────────────────────────────────────── */

const BARE_TEX_CMD_RE = /\\[a-zA-Z]+/;
const BARE_TEX_SCRIPT_RE = /[A-Za-z0-9)\]}]\s*[\^_]\s*(\{[^}]+\}|[A-Za-z0-9\\])/;
const CJK_CHAR_RE = /[\u4e00-\u9fff]/;

/** 判断未包裹 `$` 的独立片段是否像裸 LaTeX（来自 `[data-tex]` 原子），供降级/失效态公式排版。 */
function looksLikeBareTex(text) {
  const s = String(text == null ? '' : text).trim();
  if (!s || s.includes('$') || CJK_CHAR_RE.test(s)) return false;
  return BARE_TEX_CMD_RE.test(s) || BARE_TEX_SCRIPT_RE.test(s);
}

/** 将注释或片段文本中的行内 `$…$` 与独立裸 TeX 交给 KaTeX 渲染。 */
function renderAnnotationRichText(text, keyPrefix) {
  const s = String(text == null ? '' : text);
  if (!s) return null;
  if (s.includes('$')) return mathNodes(s, keyPrefix);
  if (looksLikeBareTex(s)) return h(MathSpan, { key: keyPrefix + '-tex', tex: s.trim(), display: false });
  return s;
}

function renderDocRange(docModel, from, to, keyPrefix) {
  const out = [];
  const segs = (docModel && Array.isArray(docModel.segments)) ? docModel.segments : [];
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    if (seg.end <= from || seg.start >= to) continue;
    if (seg.isAtomic) {
      out.push(h(MathSpan, { key: keyPrefix + '-m-' + i, tex: seg.text, display: false }));
    } else {
      const lo = Math.max(0, from - seg.start);
      const hi = Math.min(seg.text.length, to - seg.start);
      const piece = seg.text.slice(lo, hi).replace(/\s*\n\s*/g, ' ');
      if (piece) {
        const rendered = mathNodes(piece, keyPrefix + '-t-' + i);
        if (Array.isArray(rendered)) out.push(...rendered);
        else out.push(rendered);
      }
    }
  }
  return out;
}

/**
 * 渲染带前后语境与 KaTeX 公式的标注摘录：
 *   · 已解析（resolved）且持有 `docModel.segments` 时，按原子公式段精准渲染每个 `.katex` / `[data-tex]`；
 *   · 失效或无 `docModel` 时，按 `anchor.prefix / exact / suffix` 渲染并自动识别 `$…$` 与裸 TeX。
 */
export function renderAnchorExcerpt(item, resolution, docModel, keyPrefix = 'ex', ctxMax = 14) {
  const anchor = item && item.anchor;
  if (!anchor || !anchor.exact) return null;

  const color = normalizeAnnotationColor(item && item.color);
  if (resolution && resolution.state === 'resolved' && docModel
    && typeof docModel.fullText === 'string' && Array.isArray(docModel.segments) && docModel.segments.length) {
    const full = docModel.fullText;
    const start = Math.max(0, Math.min(full.length, resolution.start));
    const end = Math.max(start, Math.min(full.length, resolution.end));
    const lineStart = full.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const rawNextNl = full.indexOf('\n', end);
    const lineEnd = rawNextNl < 0 ? full.length : rawNextNl;
    let ctxStart = Math.max(lineStart, start - ctxMax);
    let ctxEnd = Math.min(lineEnd, end + ctxMax);
    for (let i = 0; i < docModel.segments.length; i += 1) {
      const seg = docModel.segments[i];
      if (!seg.isAtomic) continue;
      if (seg.start < ctxStart && ctxStart < seg.end) {
        ctxStart = seg.text.length <= 24 ? Math.max(lineStart, seg.start) : Math.min(start, seg.end);
      }
      if (seg.start < ctxEnd && ctxEnd < seg.end) {
        ctxEnd = seg.text.length <= 24 ? Math.min(lineEnd, seg.end) : Math.max(end, seg.start);
      }
    }
    const prefixNodes = ctxStart < start ? renderDocRange(docModel, ctxStart, start, keyPrefix + '-p') : [];
    const exactNodes = renderDocRange(docModel, start, end, keyPrefix + '-e');
    const suffixNodes = end < ctxEnd ? renderDocRange(docModel, end, ctxEnd, keyPrefix + '-s') : [];
    return [
      ctxStart > lineStart ? h('span.mm-annot-ctx__dots', { key: keyPrefix + '-dl' }, '…') : null,
      ...prefixNodes,
      h('mark.mm-annot-exact', { key: keyPrefix + '-mark', 'data-color': color }, exactNodes.length ? exactNodes : renderAnnotationRichText(anchor.exact, keyPrefix + '-ef')),
      ...suffixNodes,
      ctxEnd < lineEnd ? h('span.mm-annot-ctx__dots', { key: keyPrefix + '-dr' }, '…') : null,
    ].filter(Boolean);
  }

  const rawPre = String(anchor.prefix || '').split('\n').pop() || '';
  const preUnits = [...rawPre];
  const preTrunc = preUnits.length > ctxMax;
  const pre = preTrunc ? preUnits.slice(-ctxMax).join('') : rawPre;
  const rawSuf = String(anchor.suffix || '').split('\n')[0] || '';
  const sufUnits = [...rawSuf];
  const sufTrunc = sufUnits.length > ctxMax;
  const suf = sufTrunc ? sufUnits.slice(0, ctxMax).join('') : rawSuf;
  return [
    preTrunc ? h('span.mm-annot-ctx__dots', { key: keyPrefix + '-dl' }, '…') : null,
    pre ? renderAnnotationRichText(pre, keyPrefix + '-p') : null,
    h('mark.mm-annot-exact', { key: keyPrefix + '-mark', 'data-color': color }, renderAnnotationRichText(anchor.exact, keyPrefix + '-e')),
    suf ? renderAnnotationRichText(suf, keyPrefix + '-s') : null,
    sufTrunc ? h('span.mm-annot-ctx__dots', { key: keyPrefix + '-dr' }, '…') : null,
  ].filter(Boolean);
}

/* ── 标注界面组件：可拖动可缩放编辑器 / 点击弹层 / 本页标注列表 ───────────── */

const ANNOT_EDITOR_LIMITS = { minW: 260, minH: 172, defaultW: 312, defaultH: 196, pad: 8 };
const RESIZE_DIRS = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];

export function resizeBoxWithAnchor(startRect, dir, dx, dy, bounds, limits) {
  const pad = limits.pad || 0;
  const minW = limits.minW || 240;
  const minH = limits.minH || 160;
  const maxRight = Math.max(pad + minW, bounds.w - (bounds.rightRail || 0) - pad);
  const maxBottom = Math.max(pad + minH, bounds.h - pad);
  let left = startRect.left;
  let right = startRect.left + startRect.width;
  let top = startRect.top;
  let bottom = startRect.top + startRect.height;

  if (dir.includes('e')) right = Math.min(maxRight, Math.max(left + minW, right + dx));
  if (dir.includes('w')) left = Math.max(pad, Math.min(right - minW, left + dx));
  if (dir.includes('s')) bottom = Math.min(maxBottom, Math.max(top + minH, bottom + dy));
  if (dir.includes('n')) top = Math.max(pad, Math.min(bottom - minH, top + dy));

  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.round(right - left),
    height: Math.round(bottom - top),
  };
}

/** 5 档高亮色盘（4 色柔和荧光笔 + 仅下划线）：编辑器、弹层与左栏就地编辑共用。 */
function AnnotationColorSwatches({ value, onChange }) {
  const active = normalizeAnnotationColor(value);
  return h('div.mm-hl-swatches', {
    role: 'group',
    'aria-label': '选择高亮样式',
    'data-proto': 'annotation-colors',
    onPointerDown: (event) => event.stopPropagation(),
  }, ANNOTATION_COLORS.map((color) => h('button', {
    key: color,
    type: 'button',
    className: 'mm-hl-dot mm-hl-dot--' + color,
    'data-proto': 'annotation-color-' + color,
    'data-color': color,
    'aria-pressed': color === active ? 'true' : 'false',
    title: ANNOTATION_COLOR_LABELS[color] || color,
    onClick: () => { if (onChange) onChange(color); },
  }, color === 'underline' ? h('span.mm-hl-dot__u', { 'aria-hidden': 'true' }, 'U') : null)));
}

// 浮层可按 Esc 关闭。原触发按钮可能随选区或弹层消失，此时焦点回到正文。
function useAnnotationDialog(onClose, label) {
  const ref = useRef(null);
  (React.useLayoutEffect || useEffect)(() => {
    const panel = ref.current;
    if (!panel) return;
    const doc = panel.ownerDocument;
    const before = doc.activeElement;
    const article = panel.closest('.mm-doc');
    (panel.querySelector('textarea') || panel).focus({ preventScroll: true });
    return () => {
      if (!panel.contains(doc.activeElement) && doc.activeElement !== doc.body) return;
      const origin = before?.isConnected && before !== doc.body ? before : article;
      origin?.focus({ preventScroll: true });
    };
  }, []);
  return {
    ref, role: 'dialog', 'aria-label': label, tabIndex: -1,
    onKeyDown(event) {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    },
  };
}

export function AnnotationEditor({
  mode, initialNote, initialColor = DEFAULT_ANNOTATION_COLOR,
  top, left, docRef, preview = null, onSave, onCancel, onDelete,
}) {
  const [note, setNote] = useState(initialNote || '');
  const [color, setColor] = useState(() => normalizeAnnotationColor(initialColor));
  const [rect, setRect] = useState(() => ({
    left: Number(left) || 8,
    top: Number(top) || 8,
    width: ANNOT_EDITOR_LIMITS.defaultW,
    height: ANNOT_EDITOR_LIMITS.defaultH,
  }));
  const { startPointer, adjustByKey, outline } = useBoxDrag(docRef, 0, rect, (start, kind, dx, dy, bounds) => {
    if (kind !== 'move') return resizeBoxWithAnchor(start, kind, dx, dy, bounds, ANNOT_EDITOR_LIMITS);
    const pad = ANNOT_EDITOR_LIMITS.pad;
    return {
      ...start,
      left: Math.round(Math.max(pad, Math.min(bounds.w - start.width - pad, start.left + dx))),
      top: Math.round(Math.max(pad, Math.min(bounds.h - start.height - pad, start.top + dy))),
    };
  }, setRect);
  const box = rect;

  useEffect(() => {
    setRect((prev) => ({
      left: Number(left) || 8,
      top: Number(top) || 8,
      width: prev.width || ANNOT_EDITOR_LIMITS.defaultW,
      height: prev.height || ANNOT_EDITOR_LIMITS.defaultH,
    }));
  }, [left, top]);

  const editor = h('div.mm-annot.mm-annot-editor', {
    ...useAnnotationDialog(onCancel, mode === 'edit' ? '编辑这条标注' : '高亮注释'),
    'data-proto': 'annotation-editor', 'data-mode': mode, 'data-color': color,
    style: {
      top: box.top + 'px',
      left: box.left + 'px',
      width: box.width + 'px',
      height: box.height + 'px',
    },
  },
    RESIZE_DIRS.map((dir) => h('div', {
      key: dir,
      className: 'mm-resize-handle mm-resize-handle--' + dir,
      'data-proto': 'annotation-editor-resize-' + dir,
      onPointerDown: (event) => startPointer(dir, event),
    })),
    h('div.mm-annot-editor__head', {
      'data-proto': 'annotation-editor-drag',
      role: 'group', tabIndex: 0, onKeyDown: adjustByKey,
      'aria-label': '注释框，方向键移动，按住 Shift 加方向键缩放',
      title: '拖动或按方向键移动，Shift 加方向键缩放',
      onPointerDown: (event) => startPointer('move', event),
    },
      h('span.mm-floatask__grip', { 'aria-hidden': 'true' }, '⋮⋮'),
      h('span.mm-annot-editor__title', null, mode === 'edit' ? '编辑这条标注' : '高亮注释'),
      h('span.mm-spacer'),
      h(AnnotationColorSwatches, { value: color, onChange: setColor }),
      iconButton('close', { variant: 'ghost',
        type: 'button', 'aria-label': '关闭注释框', title: '关闭', onClick: onCancel,
      })),
    preview ? h('div.mm-annot-editor__preview', null, preview) : null,
    textField({ className: 'mm-ta mm-annot-editor__text',
      'aria-label': '注释内容', rows: 3, value: note,
      placeholder: '写下你的注释（支持 $公式$；也可只高亮、不写注释）',
      onChange: (event) => setNote(event.target.value),
    }),
    h('div.mm-btnrow.mm-annot-editor__foot', null,
      uiButton({ variant: 'primary', 'data-proto': 'annotation-save', onClick: () => onSave(note, color) }, '保存'),
      uiButton({ 'data-proto': 'annotation-cancel', onClick: onCancel }, '取消'),
      mode === 'edit'
        ? uiButton({ variant: 'danger', 'data-proto': 'annotation-delete', onClick: onDelete }, '删除')
        : null));
  return h(React.Fragment, null, editor, outline);
}

export function AnnotationPopover({
  item, resolution = null, docModel = null, top, left,
  onColorChange = null, onEdit, onDelete, onClose,
}) {
  const note = String((item && item.note) || '');
  const color = normalizeAnnotationColor(item && item.color);
  const excerptNodes = renderAnchorExcerpt(item, resolution, docModel, 'pop-' + ((item && item.id) || 'x'), 16);
  return h('div.mm-annot.mm-annot-popover', {
    ...useAnnotationDialog(onClose, '标注'),
    'data-proto': 'annotation-popover', 'data-annotation-id': item && item.id, 'data-color': color,
    style: { top: top + 'px', left: left + 'px' },
  },
    h('div.mm-annot-popover__head', null,
      h('b', null, '标注'),
      onColorChange ? h(AnnotationColorSwatches, { value: color, onChange: onColorChange }) : null,
      h('span.mm-spacer'),
      uiButton({ variant: 'ghost', 'data-proto': 'annotation-popover-close', title: '关掉', onClick: onClose }, '关闭')),
    excerptNodes ? h('p.mm-annot-popover__excerpt', null, excerptNodes) : null,
    note.trim()
      ? h('p.mm-annot-popover__note', null, renderAnnotationRichText(note, 'popn-' + ((item && item.id) || 'x')))
      : null,
    h('div.mm-btnrow', null,
      uiButton({ 'data-proto': 'annotation-edit', onClick: onEdit }, '编辑'),
      uiButton({ variant: 'danger', 'data-proto': 'annotation-delete', onClick: onDelete }, '删除')));
}

function InlineAnnotationEditor({ initialNote, initialColor = DEFAULT_ANNOTATION_COLOR, onSave, onCancel, onDelete }) {
  const [note, setNote] = useState(initialNote || '');
  const [color, setColor] = useState(() => normalizeAnnotationColor(initialColor));
  const boxRef = useRef(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof el.focus !== 'function') return;
    try { el.focus({ preventScroll: true }); } catch (error) { el.focus(); }
  }, []);
  return h('div.mm-annotitem__editor', { 'data-proto': 'annotation-inline-editor' },
    h('div.mm-annotitem__editor-bar', null,
      h('span.mm-meta', null, '高亮样式'),
      h(AnnotationColorSwatches, { value: color, onChange: setColor })),
    textField({ className: 'mm-ta mm-annot-editor__text',
      ref: boxRef, rows: 3, value: note,
      placeholder: '写下你的注释（支持 $公式$；也可只高亮、不写注释）',
      onChange: (event) => setNote(event.target.value),
    }),
    h('div.mm-btnrow', null,
      uiButton({ variant: 'primary',
        type: 'button', 'data-proto': 'annotation-inline-save',
        onClick: () => onSave(note, color),
      }, '保存'),
      uiButton({ 'data-proto': 'annotation-inline-cancel',
        onClick: onCancel,
      }, '取消'),
      uiButton({ 'data-proto': 'annotation-inline-delete',
        onClick: onDelete,
      }, '删除')));
}

function renderAnnotationList({
  items, states, docModel = null, selected, hasSelection, onToggleSelect, onJump, onReassign, onEdit,
  editingId = null, onInlineSave = null, onInlineCancel = null, onInlineDelete = null,
}) {
  return h('ul.mm-annotlist', null, items.map((item, index) => {
    const info = states[index] || { state: 'missing' };
    const stale = info.state !== 'resolved';
    const excerptNodes = renderAnchorExcerpt(item, info, docModel, 'lst-' + item.id, 12);
    const isEditing = editingId === item.id;
    const color = normalizeAnnotationColor(item.color);
    return h('li.mm-annotitem', {
      key: item.id, 'data-annotation-id': item.id, 'data-state': info.state, 'data-color': color,
    },
      h('label.mm-annotitem__pick', { title: '选中这条标注，带着它一起提问' },
        h('input', {
          type: 'checkbox', 'data-proto': 'annotation-pick',
          checked: selected.has(item.id),
          onChange: () => onToggleSelect(item.id),
        })),
      h('button.mm-annotitem__main', { type: 'button', 'data-proto': 'annotation-jump', onClick: () => onJump(item.id) },
        item.note?.trim() ? h('span.mm-annotitem__note', null,
          renderAnnotationRichText(shortQuote(item.note, 80), 'ln-' + item.id)) : null,
        h('span.mm-annotitem__excerpt', null, excerptNodes || '（原文已变）'),
        stale
          ? badge('学习中', { 'data-proto': 'annotation-state' }, ANNOTATION_STATE_TEXT[info.state] || ANNOTATION_STATE_TEXT.missing)
          : null),
      uiButton({ variant: 'ghost',
        type: 'button', 'data-proto': 'annotation-edit',
        onClick: () => onEdit(item),
      }, isEditing ? '收起' : '编辑'),
      stale ? uiButton({ variant: 'ghost',
        type: 'button', 'data-proto': 'annotation-reassign',
        onClick: () => onReassign(item),
      }, hasSelection ? '重新绑定到当前选区' : '重新指定到当前段落') : null,
      isEditing && onInlineSave ? h(InlineAnnotationEditor, {
        key: item.id,
        initialNote: item.note || '',
        initialColor: color,
        onSave: (note, nextColor) => onInlineSave(item.id, note, nextColor),
        onCancel: onInlineCancel,
        onDelete: () => onInlineDelete && onInlineDelete(item.id),
      }) : null);
  }));
}

/** 左栏独立本页注释面板：由左侧窄轨「注释」按钮切换展示（位于「术语表」下方）。
 *  点击「编辑」直接在左栏条目下方就地展开输入框，不移动正文滚动条。 */
export function AnnotationsPane({
  annotations, resolutions, docModel = null, selected, error, hasSelection, pending = 0,
  onToggleSelect, onJump, onReassign, onEdit, onSaveEdit, onDelete, onAsk, subtitle,
}) {
  const items = (annotations && Array.isArray(annotations.items)) ? annotations.items : [];
  const [editingId, setEditingId] = useState(null);
  const states = Array.isArray(resolutions) ? resolutions : [];
  const bad = items.filter((_, i) => (states[i] ? states[i].state : 'missing') !== 'resolved').length;
  const activeEditingId = editingId && items.some((one) => one.id === editingId) ? editingId : null;
  const handleEdit = (item) => {
    if (typeof onSaveEdit === 'function') {
      setEditingId((cur) => (cur === item.id ? null : item.id));
    } else if (typeof onEdit === 'function') {
      onEdit(item);
    }
  };
  return h(React.Fragment, null,
    h('div.mm-left__head', { 'data-proto': 'annotations-head' },
      h('b', null, '本页注释'),
      pending ? h('span.mm-meta', { role: 'status' }, '正在保存…') : null,
      bad ? badge('学习中', { 'data-proto': 'annotations-badcount' }, bad + ' 条待重指') : null,
      h('span.mm-spacer'),
      h('span.mm-meta', null, items.length + ' 条')),
    h('div.mm-left__body.mm-annotpanel.mm-annotpanel--pane', { 'data-proto': 'annotations-panel' },
      error ? h('p.mm-annot__error', { role: 'status' }, error) : null,
      items.length
        ? renderAnnotationList({
          items, states, docModel, selected, hasSelection, onToggleSelect, onJump, onReassign,
          onEdit: handleEdit,
          editingId: activeEditingId,
          onInlineSave: onSaveEdit ? (id, note, nextColor) => { onSaveEdit(id, note, nextColor); setEditingId(null); } : null,
          onInlineCancel: () => setEditingId(null),
          onInlineDelete: onDelete ? (id) => { onDelete(id); setEditingId(null); } : null,
        })
        : emptyState(null, '这一页还没有注释。划选正文后点「注释」即可添加。')),
    h('div.mm-left__foot', null,
      items.length
        ? h('div.mm-annotpanel__ask.mm-annotpanel__ask--pane', null,
          uiButton({ 'data-proto': 'annotations-ask',
            disabled: selected.size === 0,
            onClick: onAsk,
          }, '带着 ' + selected.size + ' 条注释提问'),
          h('span.mm-meta', null, '拼成一条引用送进右栏答疑草稿'))
        : (subtitle || '本页注释')));
}
