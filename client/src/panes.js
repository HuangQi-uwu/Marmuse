import { uiButton, iconButton } from './ui-controls.js';
import { composingKey } from './keyboard.js';
/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 三栏布局算法、拖拽把手、窄屏抽屉与悬浮问答板（panes.js）

   职责边界：
     · 三栏宽度持久化（`usePaneWidths`）与让位分配算法（`planPanes` / `clampPane` /
       `clampDrawer` / `handleAt`，布局规则如下：右栏优先、左栏先让、中栏保底 `MIN_CENTER`）；
     · 拖拽改宽把手 `PaneHandle` 与画布不足时的覆盖抽屉 `PaneDrawer`；
     · 可拖动且支持八向缩放的悬浮问答板 `FloatingAskPane`。
   注：窄轨宽度唯一出处是 CSS 的 `--mm-rail`，运行时由 `LessonPage` 实测后传入。
   ───────────────────────────────────────────────────────────────────────── */

import { resizeBoxWithAnchor } from './annotations-ui.js';
import { useBoxDrag, useDragPreview } from './drag.js';
import { React, h, useCallback, useEffect, useRef, useState } from './runtime.js';

const PANE_KEY = 'marmuse.panes.v1';
export const PANE_LIMITS = { left: { min: 200, max: 460, fallback: 264 }, right: { min: 280, max: 640, fallback: 372 } };
const MIN_CENTER = 420;   // 中间正文栏保底宽度
const DRAWER_SLIT = 48;   // 抽屉覆盖正文时保留的可见缝隙，提示正文仍在后方

function readPaneWidths() {
  const out = { left: PANE_LIMITS.left.fallback, right: PANE_LIMITS.right.fallback };
  try {
    const raw = JSON.parse(window.localStorage.getItem(PANE_KEY) || 'null');
    // 0.96/0.97 挂载时会自动写入 446。仅迁移这一版的默认值，后续手动拖到 446 仍能记住。
    if (raw?.right === 446 && raw.widthVersion === 2) raw.right = PANE_LIMITS.right.fallback;
    for (const side of ['left', 'right']) {
      const value = raw ? Number(raw[side]) : NaN;
      if (Number.isFinite(value)) out[side] = Math.min(PANE_LIMITS[side].max, Math.max(PANE_LIMITS[side].min, value));
    }
  } catch (error) { /* 无痕模式或脏值回退默认宽 */ }
  return out;
}

function writePaneWidths(widths) {
  try { window.localStorage.setItem(PANE_KEY, JSON.stringify({ ...widths, widthVersion: 3 })); } catch (error) { /* 存储不可用时忽略 */ }
}

/** 记忆栏宽 Hook：拖动时防抖合并写入 localStorage，避免每帧卡顿。 */
export function usePaneWidths() {
  const [widths, setWidths] = useState(readPaneWidths);
  useEffect(() => {
    const timer = setTimeout(() => writePaneWidths(widths), 200);
    return () => clearTimeout(timer);
  }, [widths]);
  const resize = useCallback((side, value) => {
    setWidths((prev) => (prev[side] === value ? prev : Object.assign({}, prev, { [side]: value })));
  }, []);
  return [widths, resize];
}

/**
 * 按当前画布宽度分配三栏：
 *   · 右栏优先、左栏其次、中栏保底 `MIN_CENTER`，绝不回写记忆宽度；
 *   · 并排装不下时将最近打开的一栏（`asked`）降级为覆盖抽屉，避免静默打不开。
 */
export function planPanes(frame, want, stored, rails, asked) {
  const avail = Math.max(0, frame - rails - MIN_CENTER);
  let right = want.right ? Math.min(stored.right, avail) : 0;
  if (right < PANE_LIMITS.right.min) right = 0;
  let left = want.left ? Math.min(stored.left, Math.max(0, avail - right)) : 0;
  if (left < PANE_LIMITS.left.min) left = 0;

  const short = ['right', 'left'].filter((side) => want[side] && !(side === 'right' ? right : left));
  const owner = short.indexOf(asked) >= 0 ? asked : null;
  if (!owner) return { left, right, drawer: null };
  const other = owner === 'left' ? right : left;
  return {
    left, right,
    drawer: { side: owner, width: drawerWidth(owner, stored[owner], frame, rails, other) },
  };
}

/** 抽屉宽度：按记忆值与当前画布截断（留出 `DRAWER_SLIT`），避免横向溢出。 */
function drawerWidth(side, stored, frame, rails, other) {
  const usable = Math.max(0, frame - rails - other - DRAWER_SLIT);
  return Math.round(Math.min(usable, Math.max(PANE_LIMITS[side].min, stored)));
}

/** 并排栏拖拽/键盘调整时的画布截断。 */
export function clampPane(side, wanted, frame, rails, other) {
  const limits = PANE_LIMITS[side];
  const room = Math.max(limits.min, frame - rails - MIN_CENTER - other);
  return Math.round(Math.min(limits.max, room, Math.max(limits.min, wanted)));
}

/** 抽屉态拖拽截断（不占并排中栏预算，只受画布与 `DRAWER_SLIT` 约束）。 */
export function clampDrawer(side, wanted, frame, rails, other) {
  const limits = PANE_LIMITS[side];
  const room = Math.max(limits.min, frame - rails - other - DRAWER_SLIT);
  return Math.round(Math.min(limits.max, room, Math.max(limits.min, wanted)));
}

/**
 * 栏宽拖拽把手的边缘偏移 = 自己这一侧的窄轨宽 + 当前栏宽（收起时为 0）。
 * 必须按侧取 `railWidths[side]`，不可用两侧之和 `rails`。
 */
export function handleAt(side, railWidths, mode, column, drawer) {
  return railWidths[side] + (mode === 'drawer' ? drawer : column);
}

/** 展开面板的栏宽拖拽把手。 */
export function PaneHandle({ side, value, style, onResize, resolveWidth, onReset }) {
  const limits = PANE_LIMITS[side];
  const sign = side === 'left' ? 1 : -1;
  const guide = useRef(null);
  const { begin } = useDragPreview();
  const start = (event) => {
    const outline = guide.current;
    if (!outline) return;
    const widthAt = (dx) => resolveWidth(side, value + sign * dx, true);
    begin(event, {
      draw(dx) {
        outline.style.width = widthAt(dx) + 'px';
        outline.style.display = 'block';
      },
      clear() { outline.style.display = ''; },
      commit(dx) {
        if (dx) onResize(value + sign * dx);
      },
    });
  };

  const key = (event) => {
    if (composingKey(event)) return;
    const step = event.shiftKey ? 32 : 12;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      onResize(value + (event.key === 'ArrowLeft' ? -step : step) * sign);
      event.preventDefault();
    } else if (event.key === 'Home') { onReset(); event.preventDefault(); }
  };

  const handle = h('div.mm-panehandle', {
    role: 'separator', 'aria-orientation': 'vertical', tabIndex: 0,
    'data-side': side,
    'aria-label': (side === 'left' ? '左栏' : '右栏') + '宽度',
    'aria-valuenow': Math.round(value),
    'aria-valuemin': limits.min, 'aria-valuemax': limits.max,
    title: '拖动改宽 · 双击回默认',
    style,
    onPointerDown: start,
    onDoubleClick: onReset,
    onKeyDown: key,
  }, h('i', null));
  return h(React.Fragment, null, handle, h('div.mm-drag-outline.mm-drag-outline--pane', {
    ref: guide, 'aria-hidden': 'true', style: { [side]: 'var(--mm-rail)' },
  }));
}

/** 窄画布覆盖抽屉：通过 `body` prop 传入主体（兼容测试夹具的轻量 React 桩）。 */
export function PaneDrawer({ side, width, label, body, onClose, column = false }) {
  // 修订对话框挂在右栏内。切换为并排时保留同一棵组件树，避免丢失正在输入的意见。
  if (column) return h('aside.mm-right', { style: { width: width + 'px' } }, null,
    h('div', { style: { display: 'contents' } }, body));
  return h('aside.mm-drawer.mm-drawer--' + side, {
    style: { width: width + 'px' }, 'data-proto': 'pane-drawer', 'data-side': side,
  },
    h('div.mm-drawer__note', null,
      h('b', null, '窗口太窄'),
      h('span', null, '装不下并排的' + label + '栏，先盖在正文上；拉宽窗口就并排。'),
      uiButton({ 'data-proto': 'pane-drawer-close', onClick: onClose }, '收起')),
    h('div.mm-drawer__body', null, body));
}

/* ── 悬浮问答板 ──────────────────────────────────────────────────────────── */

const FLOAT_ASK_LIMITS = { minW: 280, minH: 260, defaultW: 400, defaultH: 540, pad: 12 };
const FLOAT_ASK_DIRS = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];

function clampFloatAskRect(rect, bounds) {
  const maxW = Math.max(FLOAT_ASK_LIMITS.minW, bounds.w - FLOAT_ASK_LIMITS.pad * 2);
  const maxH = Math.max(FLOAT_ASK_LIMITS.minH, bounds.h - FLOAT_ASK_LIMITS.pad * 2);
  const width = Math.round(Math.min(maxW, Math.max(FLOAT_ASK_LIMITS.minW, rect.width)));
  const height = Math.round(Math.min(maxH, Math.max(FLOAT_ASK_LIMITS.minH, rect.height)));
  const maxLeft = Math.max(FLOAT_ASK_LIMITS.pad, bounds.w - width - FLOAT_ASK_LIMITS.pad);
  const maxTop = Math.max(FLOAT_ASK_LIMITS.pad, bounds.h - height - FLOAT_ASK_LIMITS.pad);
  const left = Math.round(Math.min(maxLeft, Math.max(FLOAT_ASK_LIMITS.pad, rect.left)));
  const top = Math.round(Math.min(maxTop, Math.max(FLOAT_ASK_LIMITS.pad, rect.top)));
  return { left, top, width, height };
}

function defaultFloatAskRect(bounds) {
  const width = Math.min(FLOAT_ASK_LIMITS.defaultW, Math.max(FLOAT_ASK_LIMITS.minW, bounds.w - bounds.rightRail - 32));
  const height = Math.min(FLOAT_ASK_LIMITS.defaultH, Math.max(FLOAT_ASK_LIMITS.minH, Math.round(bounds.h * 0.72)));
  return clampFloatAskRect({
    left: bounds.w - bounds.rightRail - 16 - width,
    top: bounds.h - 16 - height,
    width,
    height,
  }, bounds);
}

/**
 * 悬浮问答板：支持标题栏拖动与四边+四角八向缩放，与停靠右栏「问答」严格互斥。
 * 复用同一套 `AskPanel` 与记忆会话，点「停靠」可无缝切回停靠右栏。
 */
export function FloatingAskPane({ frameRef, rightRail, rect, onRectChange, onDock, onClose, body }) {
  const { startPointer, adjustByKey, outline } = useBoxDrag(frameRef, rightRail || 0, rect,
    (start, mode, dx, dy, bounds) => mode === 'move'
      ? clampFloatAskRect({ ...start, left: start.left + dx, top: start.top + dy }, bounds)
      : resizeBoxWithAnchor(start, mode, dx, dy, bounds, FLOAT_ASK_LIMITS),
    onRectChange,
    (saved, bounds) => saved ? clampFloatAskRect(saved, bounds) : defaultFloatAskRect(bounds));

  const handleRef = useRef(null);
  (React.useLayoutEffect || useEffect)(() => {
    if (!rect) return;
    const handle = handleRef.current;
    const previous = handle?.ownerDocument.activeElement;
    handle?.closest('.mm-floatask')?.focus({ preventScroll: true });
    return () => {
      if (handle?.closest('.mm-floatask')?.contains(handle.ownerDocument.activeElement)) {
        previous?.focus({ preventScroll: true });
      }
    };
  }, [!!rect]);


  const current = rect || { left: 0, top: 0, width: FLOAT_ASK_LIMITS.defaultW, height: FLOAT_ASK_LIMITS.defaultH };
  const panel = h('aside.mm-floatask', {
    'data-proto': 'floating-ask', tabIndex: -1,
    role: 'dialog',
    'aria-label': '悬浮问答板',
    style: {
      left: current.left + 'px',
      top: current.top + 'px',
      visibility: rect ? 'visible' : 'hidden',
      width: current.width + 'px',
      height: current.height + 'px',
    },
  },
    FLOAT_ASK_DIRS.map((dir) => h('div', {
      key: dir,
      className: 'mm-resize-handle mm-resize-handle--' + dir + (dir === 'se' ? ' mm-floatask__resize--br' : ''),
      'data-proto': dir === 'nw' ? 'float-ask-resize-tl' : (dir === 'se' ? 'float-ask-resize-br' : 'float-ask-resize-' + dir),
      title: '拖动边缘或边角调整大小',
      onPointerDown: (event) => startPointer(dir, event),
    })),
    h('div.mm-floatask__head', {
      'data-proto': 'float-ask-drag',
      ref: handleRef, role: 'group', tabIndex: 0, onKeyDown: adjustByKey,
      'aria-label': '悬浮问答板，方向键移动，按住 Shift 加方向键缩放',
      title: '拖动或按方向键移动，Shift 加方向键缩放',
      onPointerDown: (event) => startPointer('move', event),
    },
      h('span.mm-floatask__grip', { 'aria-hidden': 'true' }, '⋮⋮'),
      h('span.mm-floatask__title', null, '悬浮问答'),
      h('span.mm-spacer'),
      uiButton({ variant: 'ghost',
        type: 'button', 'data-proto': 'float-ask-dock',
        title: '停靠回右栏',
        onClick: onDock,
      }, '停靠'),
      iconButton('close', { variant: 'ghost',
        type: 'button', 'data-proto': 'float-ask-close',
        'aria-label': '关闭悬浮问答板', title: '关闭悬浮问答板（Esc）',
        onClick: onClose,
      })),
    h('div.mm-floatask__body', null, body));
  return h(React.Fragment, null, panel, outline);
}
