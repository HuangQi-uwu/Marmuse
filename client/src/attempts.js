import { attemptKey } from './attempt-state.js';
import { badge, emptyState, noticeBox } from './ui-feedback.js';
import { foldHeader } from './ui-controls.js';
import { icon } from './icons.js';
import { groupResult, questionResult } from './grading.js';
import { AskPanel } from './ask.js';
import { composingKey } from './keyboard.js';
import { STATE_NOTE, STATE_TEXT } from './question-kernel.js';
import { cancelRaf, raf } from './frame.js';
import { MemoQuestion } from './question.js';
import { RenderBoundary } from './render-boundary.js';
import { React, h, memo, useEffect, useRef, useState } from './runtime.js';

function QuizCard({ anchor, index, startIndex = 0, node, subject, attempts, record, drafts, recordDraft, onDraftBlur, onAskAnswer, onAskQuestion }) {
  const state = anchor.resolution || 'missing';
  const questions = state === 'resolved' ? (node.pool[anchor.keys[0]] || []) : [];
  const anchorText = anchor.text || (anchor.keys && anchor.keys[0]) || '';

  if (state !== 'resolved') {
    return noticeBox('warn', null,
      h('div', null,
        h('b', null, STATE_TEXT[state]),
        h('div', null, STATE_NOTE[state]),
        state === 'stale' ? h('div.mm-quiz__pair', null,
          h('code', null, '正文：' + anchor.text),
          h('span', null, '→'),
          h('code', null, '题库：' + (anchor.keys[0] || '（没找到）'))) : null,
        state === 'ambiguous' ? h('ul.mm-quiz__keys', null, anchor.keys.map((key, i) => h('li', { key: i },
          h('code', null, key), ' · ' + ((node.pool[key] || []).length) + ' 题'))) : null,
        state === 'missing' ? h('div.mm-meta', { style: { marginTop: 6 } },
          '要么补一道题，要么在内容文件里写 empty_reason: 说明这里为什么不出题。') : null));
  }

  return h('div', null, questions.map((item, qi) => {
    const stateKey = attemptKey(node.id, anchor.keys[0], qi);
    const displayIndex = startIndex + qi;
    // 每道题一格边界：这一格崩了只丢它自己，同组其它题与正文照常
    return h(RenderBoundary, {
      key: qi, proto: 'question',
      title: '这道题没渲染出来',
      where: '节点 ' + ((node && node.id) || '未知') + ' · 第 ' + (displayIndex + 1) + ' 题',
    }, h(MemoQuestion, {
      key: qi, item, index: qi, displayIndex, anchorText, node, subject, stateKey,
      attempts, record, drafts, recordDraft, onDraftBlur, onAskAnswer, onAskQuestion,
    }));
  }));
}

/** 题目栏里的一张锚点卡：可折叠，头上有组号、锚点名与题号范围（Q1–Q2）。 */
function AnchorGroup({ group, ready = true, node, subject, attempts, record, drafts, recordDraft, onDraftBlur, onAskAnswer, onAskQuestion, current, open, onToggle: toggle }) {
  const state = group.anchor.resolution || 'missing';
  const count = (group.questions || []).length;
  const startNo = (typeof group.startIndex === 'number' ? group.startIndex : 0) + 1;
  const rangeText = count > 1 ? 'Q' + startNo + '–Q' + (startNo + count - 1) : count === 1 ? 'Q' + startNo : '0 题';
  const summary = groupResult(group, node, attempts);
  return h('section.mm-agroup', {
    id: 'mm-anchor-' + group.index, 'data-anchor': group.index,
    // 「当前」= 学生刚在正文里点开的那一组。标记源只有 Inspector 一处，
    // 这里只负责把它画出来：属性与样式同源（.mm-agroup[aria-current="true"]）。
    'aria-current': current ? 'true' : null,
  },
    h('div.mm-agroup__head', null,
      foldHeader('mm-agroup__title', open, toggle,
        h('span.mm-agroup__no', null, String(group.index + 1)),
        h('span.mm-agroup__text', null, group.anchor.text || '（没有锚点文字）')),
      state === 'resolved'
        ? h('span.mm-meta.mm-agroup__range', { title: summary.label, 'data-state': summary.state, 'aria-label': rangeText + '，' + summary.label }, rangeText)
        : badge('warn', null, STATE_TEXT[state]),
      h('button.mm-agroup__fold', {
        onClick: toggle, 'aria-label': open ? '收起这一组' : '展开这一组',
        'aria-expanded': open,
      }, icon(open ? 'up' : 'down', 14))),
    open ? h('div.mm-agroup__body', ready ? null : { style: { minHeight: '20em' }, 'aria-busy': true },
      ready && h(QuizCard, {
        anchor: group.anchor, index: group.index, startIndex: typeof group.startIndex === 'number' ? group.startIndex : 0,
        node, subject, attempts, record,
        drafts, recordDraft, onDraftBlur, onAskAnswer, onAskQuestion,
      })) : null);
}

/** 逐题快速索引固定在题卡滚动区上方，与正文下方的 Q1..QN 严格一一对应。 */
function QuestionList({ node, subject, groups, attempts, record, drafts, recordDraft, onDraftBlur, onAskAnswer, onAskQuestion, current, focus }) {
  const list = useRef(null);
  const pendingJump = useRef(null);
  const [collapsed, setCollapsed] = useState(() => new Set());
  // 先绘制首屏和直接跳转的题组。其余按帧补齐，避免一次挂载全课公式。
  const [limit, setLimit] = useState(2);
  const [requested, setRequested] = useState(() => new Set());
  const requestGroup = index => setRequested(prev =>
    index < limit || prev.has(index) ? prev : new Set(prev).add(index));
  useEffect(() => {
    if (limit >= groups.length) return;
    let frame = raf(() => { frame = raf(() => setLimit(n => n + 2)); });
    return () => cancelRaf(frame);
  }, [limit, groups.length]);
  const cancelJump = () => {
    if (pendingJump.current !== null) cancelRaf(pendingJump.current);
    pendingJump.current = null;
  };
  const expandGroup = (groupIndex) => {
    requestGroup(groupIndex);
    setCollapsed((prev) => {
      if (!prev.has(groupIndex)) return prev;
      const next = new Set(prev);
      next.delete(groupIndex);
      return next;
    });
  };
  const toggleGroup = (groupIndex) => {
    requestGroup(groupIndex);
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(groupIndex)) next.delete(groupIndex);
      else next.add(groupIndex);
      return next;
    });
  };
  const scrollToSelector = (selector, fallbackSelector = '') => {
    cancelJump();
    // 屏外题组先按估高占位，或刚从折叠态展开。长题进入视口后高度会变，只校正题卡区，不滚动正文。
    let remaining = 6;
    const align = () => {
      const pane = list.current;
      const target = pane?.querySelector(selector) || (fallbackSelector ? pane?.querySelector(fallbackSelector) : null);
      if (pane && target) {
        const offset = target.getBoundingClientRect().top - pane.getBoundingClientRect().top - 8;
        const top = Math.max(0, Math.min(pane.scrollHeight - pane.clientHeight, pane.scrollTop + offset));
        if (Math.abs(top - pane.scrollTop) > 1) pane.scrollTop = top;
      }
      pendingJump.current = --remaining ? raf(align) : null;
    };
    align();
  };
  const jumpToGroup = (groupIndex) => {
    expandGroup(groupIndex);
    scrollToSelector('[data-anchor="' + groupIndex + '"]');
  };
  const jumpToQuestion = (groupIndex, qNo) => {
    expandGroup(groupIndex);
    scrollToSelector('[data-q="' + qNo + '"]', '[data-anchor="' + groupIndex + '"]');
  };
  // 同一正文标记连点也要重新定位。手动跳题不改变正文选中的标记。
  (React.useLayoutEffect || useEffect)(() => {
    if (current != null) jumpToGroup(current);
    return cancelJump;
  }, [current, focus]);
  if (!groups.length) return emptyState(null, '这一课的正文里没有题目标记。');

  let offset = 0;
  const numberedGroups = groups.map((group) => {
    const startIndex = typeof group.startIndex === 'number' ? group.startIndex : offset;
    offset = startIndex + (group.questions || []).length;
    return typeof group.startIndex === 'number' ? group : { ...group, startIndex };
  });

  const jumpItems = [];
  numberedGroups.forEach((group, idx) => {
    if (idx > 0) jumpItems.push(h('span.mm-qjump__sep', { key: 'sep-' + group.index, 'aria-hidden': true }));
    const anchorText = group.anchor.text || '（没有锚点文字）';
    const key0 = group.anchor.keys && group.anchor.keys[0];
    const qs = group.questions || [];
    if (!qs.length) {
      const { state, label } = groupResult(group, node, attempts);
      jumpItems.push(h('button.mm-qjump__btn.mm-qjump__btn--group', {
        key: 'g-' + group.index, type: 'button', 'data-state': state,
        title: '第 ' + (group.index + 1) + ' 组「' + anchorText + '」· ' + label,
        'aria-label': '第 ' + (group.index + 1) + ' 组，' + label,
        onClick: () => jumpToGroup(group.index),
      }, '组' + (group.index + 1)));
      return;
    }
    qs.forEach((_, qi) => {
      const qNo = group.startIndex + qi + 1;
      const attempt = key0 && node ? attempts.get(attemptKey(node.id, key0, qi)) : undefined;
      const { state, label } = questionResult(attempt);
      jumpItems.push(h('button.mm-qjump__btn', {
        key: 'q-' + group.index + '-' + qi, type: 'button',
        'data-state': state, 'data-q-jump': qNo,
        title: 'Q' + qNo + ' · 第 ' + (group.index + 1) + ' 组「' + anchorText + '」· ' + label,
        'aria-label': '第 ' + qNo + ' 题，' + label,
        onClick: () => jumpToQuestion(group.index, qNo),
      }, String(qNo)));
    });
  });

  return h('div.mm-questions', null,
    h('nav.mm-qjump', { 'aria-label': '跳到指定题目' }, jumpItems),
    h('div.mm-question-cards', { ref: list, onWheel: cancelJump, onPointerDown: cancelJump, onKeyDown: e => { if (!composingKey(e)) cancelJump(); } },
      numberedGroups.map((group) => h(MemoAnchorGroup, {
        key: group.index, group, node, subject, attempts, record,
        drafts, recordDraft, onDraftBlur, onAskAnswer, onAskQuestion,
        current: group.index === current,
        ready: group.index < limit || group.index === current || requested.has(group.index),
        open: !collapsed.has(group.index),
        onToggle: () => toggleGroup(group.index),
      }))));
}

/**
 * 右栏检查器（规格 §4.1）：单列展示「题目」或「问答」，由右侧窄轨直接切屏（不渲染冗余顶部标签栏）。
 * `focus` 每次点标记都换一个新对象，所以同一个标记连点两次也会重新滚过去；
 * 它同时带着**哪一课**（`node`）——换课之后那一组不该还自称「当前」。
 */
export function Inspector({ tab, node, workspace, learnerName = '', subjects = [], subject, groups, attempts, record, drafts, recordDraft, onDraftBlur, onAskAnswer, onAskQuestion, focus, quotes, onQuoteClear, qaHint = '', qaWeb = '' }) {
  // 只有「这一课里点过的那一组」才算当前：focus 是 LessonPage 的状态，换课不重挂，
  // 不按 node 收一下的话，下一课会凭空冒出一个「当前」标记（点都没点过）。
  const current = focus && focus.node === node.id ? focus.index : null;
  return h('div.mm-inspector', null,
    h('div.mm-right__body', { role: 'region', 'aria-label': tab, 'data-view': tab },
      tab === '题目'
        ? h(QuestionList, { key: node.id, node, subject, groups, attempts, record, drafts, recordDraft, onDraftBlur, onAskAnswer, onAskQuestion, current, focus })
        // `key` 按这一课认：切节点时把面板重挂一遍——它手里的会话与那条 retain 都跟着换，
        // 否则下一课会带着上一课的答疑会话（引用本身住在 MarmuseApp，不受重挂影响）
        : h(RenderBoundary, { key: subject.slug + '/' + node.id, proto: 'ask', title: '答疑显示失败，请收起后重新打开' },
          h(AskPanel, { key: JSON.stringify([workspace, subject.slug, node.id]), workspace, learnerName, subjects, subject, node, quotes, onQuoteClear, hintMode: qaHint, webMode: qaWeb }))));
}

function sameAnchorGroupProps(prev, next) {
  if (prev.group !== next.group || prev.node !== next.node || prev.subject !== next.subject
    || prev.current !== next.current || prev.open !== next.open || prev.ready !== next.ready || prev.record !== next.record || prev.recordDraft !== next.recordDraft
    || prev.onDraftBlur !== next.onDraftBlur || prev.onAskAnswer !== next.onAskAnswer
    || prev.onAskQuestion !== next.onAskQuestion) {
    return false;
  }
  const anchor = next.group && next.group.anchor;
  const key0 = anchor && anchor.keys && anchor.keys[0];
  if (!key0 || !next.node) return prev.attempts === next.attempts && prev.drafts === next.drafts;
  const count = (next.group.questions || []).length;
  for (let qi = 0; qi < count; qi += 1) {
    const stateKey = attemptKey(next.node.id, key0, qi);
    if (prev.attempts.get(stateKey) !== next.attempts.get(stateKey)) return false;
    const prevDraft = prev.drafts ? prev.drafts.get(stateKey) : undefined;
    const nextDraft = next.drafts ? next.drafts.get(stateKey) : undefined;
    if (prevDraft !== nextDraft) return false;
  }
  return true;
}

const MemoAnchorGroup = memo(AnchorGroup, sameAnchorGroupProps);
