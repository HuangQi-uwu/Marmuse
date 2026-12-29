import { PANE_LIMITS, clampDrawer, clampPane, planPanes } from './panes.js';
import { useCallback, useEffect, useRef, useState } from './runtime.js';

export function useLessonPanels({ node, widths, onResizePane, setPicking }) {
  const [leftPanel, setLeftPanel] = useState(null);
  const [wantRight, setWantRight] = useState(false);
  const [floatAskOpen, setFloatAskOpen] = useState(false);
  const [floatAskRect, setFloatAskRect] = useState(null);
  const [asked, setAsked] = useState(null);
  const [tab, setTab] = useState('题目');
  const [focus, setFocus] = useState(null);
  const frameRef = useRef(null);
  const [frame, setFrame] = useState(typeof window === 'undefined' ? 0 : window.innerWidth);
  const [rails, setRails] = useState(0);
  const [railWidths, setRailWidths] = useState({ left: 0, right: 0 });
  const lpNodeId = node.id;

  // 测量根节点与轨道宽度
  const lpMeasure = useCallback(() => {
    const lpRoot = frameRef.current;
    if (!lpRoot) {
      return;
    }
    setFrame(lpRoot.getBoundingClientRect().width);
    const lpBars = lpRoot.querySelectorAll('.mm-railbar');
    if (lpBars.length === 0) {
      return;
    }
    let lpLeftTotal = 0;
    let lpRightTotal = 0;
    for (let lpIndex = 0; lpIndex < lpBars.length; lpIndex += 1) {
      const lpBar = lpBars[lpIndex];
      const lpBarWidth = lpBar.getBoundingClientRect().width;
      if (lpBar.classList.contains('mm-railbar--right')) {
        lpRightTotal += lpBarWidth;
      } else {
        lpLeftTotal += lpBarWidth;
      }
    }
    const lpLeftWidth = Math.round(lpLeftTotal);
    const lpRightWidth = Math.round(lpRightTotal);
    setRails(Math.round(lpLeftTotal + lpRightTotal));
    setRailWidths((lpPrev) => {
      if (lpPrev.left === lpLeftWidth && lpPrev.right === lpRightWidth) {
        return lpPrev;
      }
      return { left: lpLeftWidth, right: lpRightWidth };
    });
  }, []);

  // 挂载后测量并监听根尺寸
  useEffect(() => {
    const lpRoot = frameRef.current;
    if (!lpRoot) {
      return undefined;
    }
    lpMeasure();
    const lpObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(lpMeasure);
    if (lpObserver) {
      lpObserver.observe(lpRoot);
    }
    return () => {
      if (lpObserver) {
        lpObserver.disconnect();
      }
    };
  }, [lpMeasure]);

  // 根据当前帧计算面板布局
  const wantLeft = leftPanel !== null;
  const lpPlan = planPanes(frame, { left: wantLeft, right: wantRight }, widths, rails, asked);
  const leftWidth = lpPlan.left;
  const rightWidth = lpPlan.right;
  const lpDrawer = lpPlan.drawer;
  const leftDrawer = lpDrawer && lpDrawer.side === 'left' ? lpDrawer.width : 0;
  const rightDrawer = lpDrawer && lpDrawer.side === 'right' ? lpDrawer.width : 0;

  let leftMode = 'off';
  let rightMode = 'off';

  if (leftWidth > 0) {
    leftMode = 'column';
  } else if (leftDrawer !== 0) {
    leftMode = 'drawer';
  }

  if (rightWidth > 0) {
    rightMode = 'column';
  } else if (rightDrawer !== 0) {
    rightMode = 'drawer';
  }

  const leftOpen = leftMode !== 'off';
  const rightOpen = rightMode !== 'off';

  // 计算面板宽度并按需预览
  const resolvedPaneWidth = useCallback((side, wanted, preview = false) => {
    const lpOther = side === 'left' ? rightWidth : leftWidth;
    const lpOwnMode = side === 'left' ? leftMode : rightMode;
    const lpClamped = lpOwnMode === 'drawer'
      ? clampDrawer(side, wanted, frame, rails, lpOther)
      : clampPane(side, wanted, frame, rails, lpOther);
    if (!preview) {
      return lpClamped;
    }
    const lpNextWidths = { ...widths, [side]: lpClamped };
    const lpNextPlan = planPanes(
      frame,
      {
        left: side === 'left' ? true : wantLeft,
        right: side === 'right' ? true : wantRight,
      },
      lpNextWidths,
      rails,
      side
    );
    if (lpNextPlan.drawer && lpNextPlan.drawer.side === side) {
      return lpNextPlan.drawer.width;
    }
    return lpNextPlan[side];
  }, [widths, frame, rails, leftWidth, rightWidth, leftMode, rightMode, wantLeft, wantRight]);

  const resize = useCallback((side, wanted) => {
    onResizePane(side, resolvedPaneWidth(side, wanted));
  }, [onResizePane, resolvedPaneWidth]);

  const reset = useCallback((side) => {
    onResizePane(side, PANE_LIMITS[side].fallback);
  }, [onResizePane]);

  // 面板与浮层动作
  const openTab = useCallback((name) => {
    setAsked('right');
    setPicking(false);
    if (name !== '题目') {
      setFloatAskOpen(false);
    }
    if (rightOpen && tab === name) {
      setWantRight(false);
    } else {
      setTab(name);
      setWantRight(true);
    }
  }, [rightOpen, tab, setPicking]);

  const toggleFloatAsk = useCallback(() => {
    setPicking(false);
    setFloatAskOpen((prev) => {
      if (!prev && wantRight && tab !== '题目') {
        setWantRight(false);
      }
      return !prev;
    });
  }, [wantRight, tab, setPicking]);

  const dockFloatAsk = useCallback(() => {
    setFloatAskOpen(false);
    setAsked('right');
    setTab('问答');
    setWantRight(true);
  }, []);

  const openQuestion = useCallback((index) => {
    setAsked('right');
    setTab('题目');
    setWantRight(true);
    setFocus({ index, node: lpNodeId });
  }, [lpNodeId]);

  const toggleLeftPanel = useCallback((target) => {
    if (leftOpen && leftPanel === target) {
      setLeftPanel(null);
      setAsked('right');
    } else {
      setLeftPanel(target);
      setAsked('left');
    }
  }, [leftOpen, leftPanel]);

  return {
    leftPanel,
    setLeftPanel,
    wantRight,
    setWantRight,
    floatAskOpen,
    setFloatAskOpen,
    floatAskRect,
    setFloatAskRect,
    setAsked,
    tab,
    setTab,
    focus,
    frameRef,
    railWidths,
    leftWidth,
    rightWidth,
    leftDrawer,
    rightDrawer,
    leftMode,
    rightMode,
    leftOpen,
    rightOpen,
    resolvedPaneWidth,
    resize,
    reset,
    openTab,
    toggleFloatAsk,
    dockFloatAsk,
    openQuestion,
    toggleLeftPanel,
  };
}
