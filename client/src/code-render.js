import { copyTextToClipboard } from './clipboard.js';
import { uiButton } from './ui-controls.js';
import { onReaderKeyDown } from './keyboard.js';
import { React, h, useEffect, useRef, useState } from './runtime.js';

// 优先布局副作用，缺失时回退
const crLayoutEffect = React && typeof React.useLayoutEffect === 'function' ? React.useLayoutEffect : useEffect;
const crWordPattern = /^[\p{L}\p{N}_$]$/u;

// 规范化名称并移除末尾括号
function crNormalizeTerm(term) {
  const crRaw = term == null ? '' : String(term);
  let crValue = crRaw.trim();
  if (crValue.endsWith('()')) {
    crValue = crValue.slice(0, -2);
  }
  return crValue;
}

// 判断单个字符是否属于名称字符
function crIsWordChar(crChar) {
  return typeof crChar === 'string' && crChar.length > 0 && crWordPattern.test(crChar);
}

// 读取指定位置前的完整字符
function crCharBefore(crText, crIndex) {
  if (crIndex <= 0) {
    return '';
  }
  const crLow = crText.charCodeAt(crIndex - 1);
  if (crLow >= 0xDC00 && crLow <= 0xDFFF && crIndex >= 2) {
    const crHigh = crText.charCodeAt(crIndex - 2);
    if (crHigh >= 0xD800 && crHigh <= 0xDBFF) {
      return crText.slice(crIndex - 2, crIndex);
    }
  }
  return crText.charAt(crIndex - 1);
}

// 读取指定位置后的完整字符
function crCharAfter(crText, crIndex) {
  if (crIndex >= crText.length) {
    return '';
  }
  return String.fromCodePoint(crText.codePointAt(crIndex));
}

// 按字面量查找不重叠的命中范围
function codeTermRanges(text, term) {
  return crMatchRanges(text, crNormalizeTerm(term));
}

function crMatchRanges(crText, crNeedle) {
  if (!crNeedle) {
    return [];
  }
  const crChars = Array.from(crNeedle);
  const crGuardLeft = crIsWordChar(crChars[0]);
  const crGuardRight = crIsWordChar(crChars[crChars.length - 1]);
  const crRanges = [];
  let crFrom = 0;
  while (crFrom <= crText.length - crNeedle.length) {
    const crStart = crText.indexOf(crNeedle, crFrom);
    if (crStart < 0) {
      break;
    }
    const crEnd = crStart + crNeedle.length;
    const crLeftOk = !crGuardLeft || !crIsWordChar(crCharBefore(crText, crStart));
    const crRightOk = !crGuardRight || !crIsWordChar(crCharAfter(crText, crEnd));
    if (crLeftOk && crRightOk) crRanges.push([crStart, crEnd]);
    crFrom = crEnd;
  }
  return crRanges;
}

// 倒序定位首个命中的非命令行代码块
export function codeReferenceFor(examples, term) {
  if (!examples || examples.length === 0) {
    return null;
  }
  const crNeedle = crNormalizeTerm(term);
  if (!crNeedle) {
    return null;
  }
  const crSkipped = new Set(['sh', 'bash', 'shell', 'powershell', 'term']);
  for (let crIndex = (examples || []).length - 1; crIndex >= 0; crIndex -= 1) {
    const crBlock = examples[crIndex];
    if (!crBlock) {
      continue;
    }
    const crLang = crBlock.lang == null ? '' : String(crBlock.lang).toLowerCase();
    if (crSkipped.has(crLang)) {
      continue;
    }
    const crLines = String(crBlock.code).split('\n');
    const crHits = [];
    for (let crLine = 0; crLine < crLines.length; crLine += 1) {
      if (crMatchRanges(crLines[crLine], crNeedle).length > 0) {
        crHits.push(crLine);
      }
    }
    if (crHits.length > 0) {
      return { block: crBlock, term, hits: crHits };
    }
  }
  return null;
}

// 生成原文片段与高亮标记交替的节点
export function highlightedCode(text, term) {
  const crSource = String(text);
  const crRanges = codeTermRanges(crSource, term);
  if (crRanges.length === 0) {
    return [text];
  }
  const crNodes = [];
  let crCursor = 0;
  for (let crIndex = 0; crIndex < crRanges.length; crIndex += 1) {
    const crRange = crRanges[crIndex];
    crNodes.push(crSource.slice(crCursor, crRange[0]));
    crNodes.push(h('mark', {
      className: 'mm-code-match',
      key: 'cr-mark-' + crIndex
    }, crSource.slice(crRange[0], crRange[1])));
    crCursor = crRange[1];
  }
  crNodes.push(crSource.slice(crCursor));
  return crNodes;
}

// 关闭面板并还原焦点
function crDismissPeek(focus, onDismiss) {
  if (typeof onDismiss === 'function') {
    onDismiss(null);
  }
  const crAnchor = focus ? focus.anchor : null;
  if (crAnchor && typeof crAnchor.focus === 'function') {
    crAnchor.focus({ preventScroll: true });
  }
}

// 计算并写入面板固定定位
function crPositionPeek(crPanel, crAnchor) {
  const crRect = crAnchor.getBoundingClientRect();
  const crPanelRect = typeof crPanel.getBoundingClientRect === 'function' ? crPanel.getBoundingClientRect() : null;
  const crPanelWidth = crPanelRect ? crPanelRect.width : crPanel.offsetWidth;
  const crPanelHeight = crPanelRect ? crPanelRect.height : crPanel.offsetHeight;
  const crLeft = Math.max(8, Math.min(crRect.left, window.innerWidth - crPanelWidth - 8));
  const crBelow = crRect.bottom + 8;
  const crAbove = crRect.top - 8 - crPanelHeight;
  const crUseBelow = crBelow + crPanelHeight <= window.innerHeight - 8 || crAbove < 8;
  const crTopRaw = crUseBelow ? crBelow : crAbove;
  const crTop = Math.max(8, Math.min(crTopRaw, window.innerHeight - crPanelHeight - 8));
  crPanel.style.left = crLeft + 'px';
  crPanel.style.top = crTop + 'px';
  crPanel.style.visibility = 'visible';
}

// 代码片段定位浮层
export function CodePeek({ focus, onDismiss, onJump }) {
  const crPanelRef = useRef(null);
  const crTerm = focus.term == null ? '' : focus.term;
  const crBlock = focus.block;
  const crLang = crBlock.lang || 'text';
  const crLines = String(crBlock.code).split('\n');
  const crVisibleSet = new Set();
  const crHitList = Array.isArray(focus.hits) ? focus.hits : [];
  for (let crIndex = 0; crIndex < crHitList.length; crIndex += 1) {
    const crHit = crHitList[crIndex];
    if (!Number.isInteger(crHit)) {
      continue;
    }
    const crFrom = Math.max(0, crHit - 2);
    const crTo = Math.min(crLines.length - 1, crHit + 2);
    for (let crNo = crFrom; crNo <= crTo; crNo += 1) {
      crVisibleSet.add(crNo);
    }
  }
  const crVisible = Array.from(crVisibleSet).sort((crA, crB) => crA - crB);
  const crRows = [];
  for (let crIndex = 0; crIndex < crVisible.length; crIndex += 1) {
    const crNo = crVisible[crIndex];
    if (crIndex > 0 && crNo !== crVisible[crIndex - 1] + 1) {
      crRows.push(h('span', {
        className: 'mm-code-peek__line',
        'aria-hidden': 'true',
        key: 'cr-gap-' + crNo
      }, '…'));
    }
    crRows.push(h('span', {
      className: 'mm-code-peek__line',
      key: 'cr-line-' + crNo
    },
      h('span', {
        className: 'mm-code-peek__no',
        'aria-hidden': 'true',
        'data-no': crNo + 1
      }),
      h('span', null, highlightedCode(crLines[crNo], crTerm))
    ));
  }

  // 面板初始化、定位与事件绑定
  crLayoutEffect(() => {
    const crPanel = crPanelRef.current;
    const crAnchor = focus.anchor;
    if (!crPanel || !crAnchor || !crAnchor.isConnected) {
      return undefined;
    }
    if (typeof crPanel.showPopover === 'function') {
      if (typeof crPanel.setAttribute === 'function') {
        crPanel.setAttribute('popover', 'manual');
      } else {
        crPanel.popover = 'manual';
      }
      crPanel.showPopover();
    }
    const crReposition = () => {
      crPositionPeek(crPanel, crAnchor);
    };
    crReposition();
    crPanel.focus({ preventScroll: true });
    const crHandlePointerDown = (crEvent) => {
      const crTarget = crEvent.target;
      if (!crPanel.contains(crTarget) && !crAnchor.contains(crTarget)) {
        crDismissPeek(focus, onDismiss);
      }
    };
    document.addEventListener('pointerdown', crHandlePointerDown, true);
    const crRemoveKey = onReaderKeyDown((crEvent) => {
      if (crEvent.key !== 'Escape') {
        return;
      }
      crEvent.preventDefault();
      crEvent.stopPropagation();
      crDismissPeek(focus, onDismiss);
    });
    document.addEventListener('scroll', crReposition, true);
    window.addEventListener('resize', crReposition);
    return () => {
      crRemoveKey();
      document.removeEventListener('pointerdown', crHandlePointerDown, true);
      document.removeEventListener('scroll', crReposition, true);
      window.removeEventListener('resize', crReposition);
      if (typeof crPanel.hidePopover === 'function') {
        crPanel.hidePopover();
      }
    };
  }, [focus, onDismiss]);

  return h('aside', {
    className: 'mm-code-peek',
    role: 'dialog',
    tabIndex: -1,
    'data-proto': 'code-peek',
    'aria-label': crTerm + ' 相关代码',
    ref: crPanelRef
  },
    h('div', { className: 'mm-code-peek__head' },
      h('b', null, crTerm, ' · ', crLang),
      h('span', { className: 'mm-spacer' }),
      uiButton({ onClick: () => onJump(focus) }, '查看完整代码'),
      uiButton({
        'aria-label': '关闭相关代码',
        onClick: () => crDismissPeek(focus, onDismiss)
      }, '关闭')
    ),
    h('pre', null,
      h('code', null, crRows)
    )
  );
}

// 复制按钮与状态复位
export function CodeCopyButton({ code, label }) {
  const [crState, crSetState] = useState('idle');
  const crTimerRef = useRef(null);
  const crAliveRef = useRef(true);

  useEffect(() => {
    crAliveRef.current = true;
    return () => {
      crAliveRef.current = false;
      if (crTimerRef.current !== null) {
        clearTimeout(crTimerRef.current);
        crTimerRef.current = null;
      }
    };
  }, []);

  const crHandleCopy = () => {
    copyTextToClipboard(code).then((crOk) => {
      if (!crAliveRef.current) {
        return;
      }
      if (crTimerRef.current !== null) {
        clearTimeout(crTimerRef.current);
      }
      crSetState(crOk ? 'copied' : 'failed');
      crTimerRef.current = setTimeout(() => {
        crTimerRef.current = null;
        crSetState('idle');
      }, 1800);
    });
  };
  const crText = crState === 'copied' ? '已复制' : crState === 'failed' ? '复制失败' : '复制';

  return h('button', {
    type: 'button',
    className: 'mm-code__copy',
    'data-proto': 'code-copy',
    'data-state': crState,
    'aria-label': label || '复制代码',
    title: label || '复制这段代码（不含行号）',
    onClick: crHandleCopy
  }, crText);
}
