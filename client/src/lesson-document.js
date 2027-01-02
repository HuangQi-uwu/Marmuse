import { formatLessonOrd } from './constants.js';
import { badge, statusButton } from './ui-feedback.js';
import { uiButton } from './ui-controls.js';
import { ProgressStatusBar } from './progress-bar.js';
import { nextProgressTier } from './progress-api.js';
import { Blocks } from './block-render.js';
import { inlineNodes } from './inline-render.js';
import { React, h, memo } from './runtime.js';

/** 仅当正文小节数组或渲染上下文真正变化时重渲染正文，避免作答/草稿/栏切换拖累大篇幅正文与公式。 */
const LessonSections = memo(function LessonSections({ sections, ctx }) {
  return h(React.Fragment, null, sections.map((section) => h('section.mm-sec-block', {
    key: section.id, id: section.id, 'data-section': section.index,
  },
    h('h2', { 'data-line': section.line }, section.title),
    h(Blocks, { blocks: section.blocks, ctx }))));
});

export function renderLessonHeading({
  subject, node, lesson, annotations, onProgressChange, progressBusy, activeSection,
}) {
  return h('div.mm-center__head', null,
    h('span.mm-center__no', null, (subject.supplemental ? node.number : '第 ' + formatLessonOrd(node.number) + ' 课')),
    h('span.mm-center__name', null, node.title),
    onProgressChange
      ? statusButton(node.tier, {
        'data-proto': 'progress-cycle',
        disabled: !!progressBusy,
        title: '当前：' + node.tier + '（点击切换学习状态）',
        onClick: () => onProgressChange(subject, node, nextProgressTier(node.tier)),
      }, h('i.mm-dot.mm-dot--' + node.tier), node.tier)
      : badge(node.tier, { title: '旧词表：' + node.raw_status },
        h('i.mm-dot.mm-dot--' + node.tier), node.tier),
    annotations?.note ? h('span.mm-meta.mm-meta--warn', { role: 'status' }, annotations.note) : null,
    // 小节跳转：原来在滚动区里 sticky 着（`.mm-secsbar`），现在挂在顶部这一条上——
    // 这一条不跟正文滚，所以跳转一直在，还不占正文的滚动高度。
    h('nav.mm-secs', { 'aria-label': '本节目录' }, lesson.sections.map((section) => h('button.mm-sec', {
      key: section.id, 'aria-current': section.index === activeSection ? 'true' : 'false',
      onClick: () => {
        const el = document.getElementById(section.id);
        // 交互课件直接定位，避免平滑滚动激活沿途的离屏画布并改变目标偏移。
        if (el) el.scrollIntoView({ behavior: lesson.blocks.some(block => block.type === 'interactive') ? 'instant' : 'smooth', block: 'start' });
      },
    }, section.title))));
}

export function renderLessonContent({
  subject, node, lesson, onLesson, onProgressChange, progressBusy, progressError, prev, next,
  markerCtx,
}) {
  return [
    h('header.mm-doc__head', null,
      h('p.mm-hero__eyebrow', null, subject.name + ' · ' + (subject.supplemental ? node.number : '第 ' + formatLessonOrd(node.number) + ' 课')),
      h('h1', null, node.title),
      node.objective ? h('p.mm-goal', null, h('b', null, '本节目标：'), inlineNodes(node.objective, 'goal')) : null),
    h(LessonSections, { sections: lesson.sections, ctx: markerCtx }),
    onProgressChange ? h(ProgressStatusBar, {
      tier: node.tier,
      busy: progressBusy,
      error: progressError,
      onPick: (nextTier) => onProgressChange(subject, node, nextTier),
    }) : null,
    h('nav.mm-navfoot', null,
      prev ? uiButton({ onClick: () => onLesson(subject, prev.id) }, '← ' + prev.title) : h('span'),
      next ? uiButton({ onClick: () => onLesson(subject, next.id) }, next.title + ' →') : h('span.mm-meta', null, '这是最后一个节点'))
  ];
}
