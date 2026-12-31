import { formatLessonCode } from './constants.js';
import { prerequisiteTitles } from './lesson-contract.js';
import { badge, emptyState, statusButton } from './ui-feedback.js';
import { GenerateNext, courseState, hasLesson } from './course-generation.js';
import { nextProgressTier } from './progress-api.js';
import { inlineNodes } from './inline-render.js';
import { h } from './runtime.js';

export function courseChapters(subject) {
  const groups = [];
  for (const node of subject.nodes) {
    const chapter = node.chapter || 1;
    if (!groups[chapter - 1]) groups[chapter - 1] = [];
    groups[chapter - 1].push(node);
  }
  return groups;
}

/* ── 路线图：按章节排列的横条状书页目录 ─────────────────────────────────── */

export function Roadmap({ subject, onRefresh, onApply, onNode, onProgressChange, progressState }) {
  if (!subject) return null;
  if (!subject.nodes.length) {
    return emptyState(null, subject.name + ' 还没有节点——先把这个科目的大纲写出来。');
  }
  const chapters = courseChapters(subject);
  const label = '课程大纲：' + subject.name + '，' + chapters.length + ' 章、' + subject.nodes.length + ' 课。';

  return h('div', { className: 'mm-map', role: 'group', 'aria-label': label },
    h('div', { className: 'mm-map__legend' },
      h('span', null, h('i', { className: 'mm-dot mm-dot--未开始' }), '未开始'),
      h('span', null, h('i', { className: 'mm-dot mm-dot--学习中' }), '学习中'),
      h('span', null, h('i', { className: 'mm-dot mm-dot--已学完' }), '已学完')),
    h('div', { className: 'mm-map__cols' },
      onApply || subject.supplements?.length ? h(RoadmapChapter, { chapter: 0, nodes: subject.supplements || [], subject, onNode, onApply,
        details: { title: '补充课程', objective: '独立学习，不计入主线进度。' }, onProgressChange, progressState }) : null,
      subject.supplementIssues?.map(issue => h('p.mm-meta', { key: issue, role: 'alert' }, issue)),
      chapters.map((nodes, index) => h(RoadmapChapter, {
        key: index, chapter: index + 1, nodes, subject, onNode, onRefresh,
        details: subject.chapter_details?.[index], onProgressChange, progressState,
      }))),
    h(RoadmapTable, { subject, label, chapters, progressState }));
}

/** 路线图的无障碍兜底：视觉隐藏的 <table>（`.mm-vh` 是屏幕阅读器专用，视觉上看不见）。 */
function roadmapProgress(subject, node, progressState) {
  const override = progressState?.get(subject.slug + '/' + node.id);
  return override && override.workspace === subject.workspace && override.epoch === node.record_epoch ? override : null;
}

function RoadmapTable({ subject, label, chapters = courseChapters(subject), progressState }) {
  const supplements = subject.supplements || [];
  const descriptions = chapters.map((nodes, index) => {
    const details = subject.chapter_details?.[index];
    return [
      '第 ' + (index + 1) + ' 章，共 ' + nodes.length + ' 课',
      details?.title,
      details?.objective && '阶段目标：' + details.objective,
    ].filter(Boolean).join('，');
  });
  return h('div', { className: 'mm-vh' },
    h('table', null,
      h('caption', null, label),
      h('thead', null, h('tr', null,
        h('th', { scope: 'col' }, '课程'),
        h('th', { scope: 'col' }, '章节'),
        h('th', { scope: 'col' }, '前置'),
        h('th', { scope: 'col' }, '状态'))),
      h('tbody', null, supplements.concat(subject.nodes).map((node, index) => h('tr', { key: node.id },
        h('th', { scope: 'row' }, node.title),
        h('td', null, index < supplements.length ? '补充课程，独立学习，不计入主线进度' : descriptions[(node.chapter || 1) - 1]),
        h('td', null, prerequisiteTitles(node, subject.nodes)),
        h('td', null, roadmapProgress(subject, node, progressState)?.tier || node.tier))))));
}

function RoadmapChapter({ chapter, onRefresh, onApply, nodes, subject, onNode, details, onProgressChange, progressState }) {
  const numText = chapter > 0 ? String(chapter).padStart(2, '0') : '';
  return h('div', { className: 'mm-map__chapter' },
    h('div', { className: 'mm-map__chaptername' },
      h('div', { className: 'mm-map__chapterhead' },
        numText ? h('span', { className: 'mm-map__chapternum', 'aria-hidden': true }, numText) : null,
        h('div', { className: 'mm-map__chapterlabel' }, chapter === 0 ? '共 ' + nodes.length + ' 课' : '第 ' + chapter + ' 章 · ' + nodes.length + ' 课')),
      details && details.title ? h('div', { className: 'mm-map__chaptertitle' }, details.title) : null,
      details && details.objective ? h('div', { className: 'mm-map__chaptergoal' }, details.objective) : null),
    h('div', { className: 'mm-map__cards' },
      onApply ? h('article.mm-card.mm-card--apply', null,
        h('button.mm-card__open', { type: 'button', 'data-proto': 'supplement-open', 'aria-haspopup': 'dialog', onClick: onApply },
          h('div.mm-card__head', null,
            h('span.mm-card__title', null, '＋ 申请补充课程'),
            badge(null, null, '按需学习')),
          h('div.mm-card__goal', null, '补一补基础，深入感兴趣的话题，或把零散的疑问放在一起讲。')),
        h('div.mm-card__side', null,
          h('span.mm-card__state', null, '每次生成一节课'))) : null,
      (chapter === 0 ? subject.supplementJobs || [] : []).filter(job => job.phase !== 'complete').map(job => h('article.mm-card.mm-card--supplement-job', { key: job.id, 'data-job': job.id },
        h('div.mm-card__open.mm-card__open--static', null,
          h('div.mm-card__head', null,
            h('span.mm-card__title', null, job.title),
            badge(null, null, job.phase === 'writing' ? '制作中' : job.phase === 'planning' ? '方案确认中' : '生成失败')),
          job.message ? h('div.mm-card__goal', null, job.message) : null),
        h('div.mm-card__side', null,
          h('span.mm-card__state', null, '请到学习总控查看或恢复')))),
      nodes.map((node) => h(RoadmapCard, { key: node.id, node, subject, onNode, onRefresh, onProgressChange, progressState }))));
}

function RoadmapCard({ node, subject, onNode, onRefresh, onProgressChange, progressState }) {
  const kindClass = node.kind === '实操' ? '实操' : '概念';
  const entry = roadmapProgress(subject, node, progressState);
  const tier = entry?.tier || node.tier;
  const nextTier = nextProgressTier(tier);
  return h('article', {
    className: 'mm-card mm-card--' + kindClass,
    'data-node': node.id,
  },
    h('button.mm-card__open', { type: 'button', 'data-proto': 'open-node', onClick: () => onNode(node.id) },
      h('div.mm-card__head', null,
        h('span', { className: 'mm-node__no' }, formatLessonCode(node.number)),
        h('span', { className: 'mm-dot mm-dot--' + tier }),
        h('span', { className: 'mm-card__title' }, node.title),
        badge('kind', null, node.kind)),
      node.objective ? h('div.mm-card__goal', null, inlineNodes(node.objective, 'co' + node.id)) : null),
    h('div.mm-card__side', null,
      statusButton(tier, {
        className: 'mm-card__status', 'data-proto': 'roadmap-progress', 'data-tier': tier,
        disabled: !!entry?.busy || typeof onProgressChange !== 'function',
        title: '切换为「' + nextTier + '」',
        'aria-label': node.title + '，当前' + tier + '，点击切换为' + nextTier,
        onClick: (event) => {
          event.stopPropagation();
          onProgressChange(subject, node, nextTier);
        },
      }, entry?.busy ? '更新中…' : tier),
      h('div.mm-card__foot', null,
        !hasLesson(node) && onRefresh && subject.settings
          ? h(GenerateNext, { subject, onRefresh, target: node, inline: true })
          : h('span.mm-card__state', null, courseState(subject, node)),
        entry?.error ? h('span', { className: 'mm-meta', role: 'status' }, entry.error) : null)));
}
