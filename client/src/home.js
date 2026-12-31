import { formatLessonCode, formatLessonOrd } from './constants.js';
import { findSectionTitle } from './markdown.js';
import { teachingAvailable, teachingService } from './reader-host.js';
import { BookCover } from './book-cover.js';
import { badge, emptyState } from './ui-feedback.js';
import { uiButton } from './ui-controls.js';
import { inlineNodes } from './inline-render.js';
import { lastReadLesson, readReadingPosition } from './position-storage.js';
import { rt, tierText } from './reader-locale.js';
import { formatBytes } from './storage-result.js';
import { h, useState } from './runtime.js';

/* ── 第一级 · 主页（书房工作台）─────────────────────────────────────────── */

/**
 * 主卡放哪一门：最近改过进度的那门（`progress.yaml` 的 `updated_at`）。
 * 优先挑选已有大纲节点的科目，筹备中的空白课安静立在书架上，不抢占案头主视觉。
 */
function lastTouched(subjects, requireNodes = false) {
  let best = null;
  for (const subject of subjects) {
    if (requireNodes && (!subject.nodes || !subject.nodes.length)) continue;
    if (!best || String(subject.updated_at || '') > String(best.updated_at || '')) best = subject;
  }
  return best;
}

/** 结合本机上次阅读记录挑选最贴切的续读节点，未命中时回退至 continue_node 或首课。 */
function resolveContinueNode(subject, workspace) {
  const all = subject.nodes.concat(subject.supplements || []);
  const savedId = workspace ? lastReadLesson(workspace, subject.slug) : null;
  if (savedId) {
    const found = all.find((n) => n.id === savedId && (n.lesson || n.lesson_md));
    if (found) return found;
  }
  return subject.nodes.find((n) => n.id === subject.continue_node) || subject.nodes[0];
}

/** 从 Markdown 正文标题中反查停驻小节标题（仅在本地有阅读位置记录时读取）。 */


/**
 * 案头「正在阅读 / 从这里开始」主视觉：
 * 左侧立起 3:4 精装立体书封（带丝带书签），右侧直接落在纸面上呈现本课标题、
 * 引文目标、细丝进度条与唯一的主按钮 + 目录入口。
 */
function ContinueCard({ subjects, workspace, onLesson, onSubject }) {
  const subject = lastTouched(subjects, true) || lastTouched(subjects, false);
  if (!subject) return null;
  const node = resolveContinueNode(subject, workspace);
  if (!node) {
    return h('section.mm-block', null,
      h('h2.mm-block__title', null, rt('start')),
      emptyState(null, rt('no_nodes', { name: subject.name })));
  }
  const note = (node.notes || '').split(/(?<=[。！？；])/)[0] || '';
  const done = subject.stats['已学完'] || 0;
  const total = subject.nodes.length;
  const started = done + (subject.stats['学习中'] || 0) > 0;
  const pos = node.position_key ? readReadingPosition(node.position_key) : null;
  const readPct = pos && Number.isFinite(pos.progress) && pos.progress > 0
    ? Math.min(100, Math.max(1, Math.round(pos.progress * 100)))
    : null;
  const sectionTitle = pos?.sectionId ? findSectionTitle(node.lesson_md, pos.sectionId) : '';
  const barPct = readPct !== null ? readPct : (total ? Math.round((done / total) * 100) : 0);

  return h('section.mm-block.mm-desk', null,
    h('div.mm-desk__grid.mm-continue.mm-continue--hero', null,
      h('button.mm-desk__book', {
        type: 'button',
        'aria-label': subject.name,
        onClick: () => onSubject(subject),
      }, h(BookCover, { subject, size: 'hero', ribbon: true })),
      h('div.mm-desk__body', null,
        h('div.mm-continue__top', null,
          h('span.mm-desk__state', null, started ? rt('resume') : rt('start')),
          h('span.mm-desk__sep', { 'aria-hidden': true }, '·'),
          h('span.mm-continue__subject', null, subject.name),
          node.number ? h('span.mm-desk__sep', { 'aria-hidden': true }, '·') : null,
          node.number ? h('span.mm-desk__lesson', null, rt('lesson_badge', { n: formatLessonOrd(node.number) })) : null,
          badge(node.tier, null, h('i.mm-dot.mm-dot--' + node.tier), tierText(node.tier))),
        h('h2.mm-continue__title', null,
          h('span.mm-node__no', null, formatLessonCode(node.number)),
          node.title),
        node.objective
          ? h('p.mm-continue__goal', null, '“', inlineNodes(node.objective, 'cg' + node.id), '”')
          : note ? h('p.mm-continue__goal', null, '“', note, '”') : null,
        node.objective && note ? h('div.mm-continue__note', null, note) : null,
        h('div.mm-continue__bar', null,
          h('div.mm-desk__progress-head', null,
            h('span.mm-meta.mm-desk__progress-label', null,
              sectionTitle ? rt('reading_at', { section: sectionTitle }) : rt('progress', { done, total })),
            h('span.mm-meta.mm-desk__progress-pct', null, barPct + '%')),
          h('div.mm-progressbar', {
            role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': done,
            'aria-label': rt('subject_progress', { name: subject.name, done, total }),
          }, h('i', { style: { width: barPct + '%' } }))),
        h('div.mm-desk__actions', null,
          h('button.mm-desk__cta', {
            type: 'button', 'data-proto': 'continue',
            onClick: () => onLesson(subject, node.id),
          }, h('span.mm-continue__go', null,
            node.lesson_md ? (started ? rt('continue_reading') : rt('start_reading')) : rt('no_lesson'))),
          h('button.mm-desk__outline', {
            type: 'button',
            onClick: () => onSubject(subject),
          }, rt('view_outline', { done, total }))))));
}

/** 书架上的一册书：3:4 立体精装书封 + 书架层板阴影 + 极简书名与进度。 */
function BookSlot({ subject, active, onSubject }) {
  const done = subject.stats['已学完'] || 0;
  const total = subject.nodes.length;
  const planning = total === 0;
  const completed = total > 0 && done >= total;
  return h('button.mm-course', {
    type: 'button',
    'data-proto': 'nav-subject',
    'data-active': active ? 'true' : null,
    onClick: () => onSubject(subject),
  },
    h('div.mm-course__cover', null,
      h(BookCover, { subject, size: 'shelf', clickable: true }),
      h('span.mm-course__ledge', { 'aria-hidden': true })),
    h('div.mm-course__main', null,
      h('div.mm-course__name', null, subject.name),
      h('div.mm-course__side', null,
        planning
          ? h('span.mm-course__progress.mm-course__progress--planning', null,
            h('i.mm-dot.mm-dot--学习中', { 'aria-hidden': true }),
            rt('book_planning'))
          : h('span.mm-course__progress', null,
            completed ? rt('book_done') : rt('book_progress', { done, total })))));
}

/** 书架末尾 3:4 虚线空白书位：原地新立一册空白课的唯一入口。 */
function AddBookSlot({ onNewCourse }) {
  if (!onNewCourse) return null;
  return h('button.mm-course.mm-course--add', {
    type: 'button',
    'data-proto': 'new-course',
    onClick: onNewCourse,
  },
    h('div.mm-course__cover', null,
      h('div.mm-book-slot-add', null,
        h('span.mm-book-slot-add__plus', { 'aria-hidden': true }, '＋'),
        h('span.mm-book-slot-add__text', null, teachingAvailable() ? rt('new_course') : rt('import_course'))),
      h('span.mm-course__ledge', { 'aria-hidden': true })),
    h('div.mm-course__main', null,
      h('div.mm-course__name.mm-course__name--add', null, teachingAvailable() ? rt('new_course_slot') : rt('import_course')),
      h('div.mm-course__side', null,
        h('span.mm-course__progress', null, teachingAvailable() ? rt('new_course_sub') : rt('import_hint', { service: teachingService() })))));
}

/** 书架底部极克制「已归档」单行折叠区（无归档课程时不渲染）。 */
function ArchivedFold({ archived = [], onRestoreArchived, onOpenStorage }) {
  const [open, setOpen] = useState(false);
  const [busySlug, setBusySlug] = useState('');
  if (!archived.length) return null;

  async function restore(item) {
    if (busySlug || !onRestoreArchived) return;
    setBusySlug(item.slug);
    try { await onRestoreArchived(item); } finally { setBusySlug(''); }
  }

  return h('section.mm-archfold', { 'data-proto': 'archived-fold' },
    h('button.mm-archfold__toggle', {
      type: 'button',
      'aria-expanded': open,
      onClick: () => setOpen((v) => !v),
    },
      h('span', null, rt('archived_subjects', { n: archived.length })),
      h('span', null, open ? rt('collapse') + ' ▴' : rt('expand') + ' ▾')),
    open ? h('div.mm-archfold__list', null,
      archived.map((item) => h('div.mm-archfold__row', { key: item.slug },
        h('div.mm-archfold__left', null,
          h('i.mm-spine', { 'data-palette': item.cover?.palette || 'default' }),
          h('div', null,
            h('div.mm-archfold__name', null, item.name),
            h('div.mm-archfold__meta', null,
              (item.archivedAt ? '归档于 ' + item.archivedAt + ' · ' : '')
              + String(item.lessonsTotal || 0) + ' 课 · ',
              h('span.mm-num', null, formatBytes(item.totalBytes || 0))))),
        h('div.mm-crow__ops', null,
          onRestoreArchived ? h('button.mm-storage__op.mm-storage__op--primary', {
            type: 'button',
            disabled: busySlug === item.slug,
            onClick: () => restore(item),
          }, busySlug === item.slug ? '正在恢复…' : rt('restore_course')) : null,
          onOpenStorage ? h('button.mm-storage__op', {
            type: 'button',
            onClick: () => onOpenStorage({ slug: item.slug, scope: 'archive' }),
          }, rt('view_files') + ' ›') : null)))) : null);
}

/**
 * 书架：统一陈列所有在架科目（不再单独折叠已学完科目），末尾附空白新建位。
 */
function SubjectList({ subjects, archived, activeSlug, onSubject, onNewCourse, onRestoreArchived, onOpenStorage }) {
  return h('section.mm-block.mm-shelf', null,
    h('div.mm-shelf__head', null,
      h('h2.mm-block__title', null, rt('bookshelf')),
      h('span.mm-shelf__hint', null, rt('bookshelf_hint'))),
    subjects.length === 0
      ? emptyState(null, rt('no_subjects'))
      : h('div.mm-courses', null,
        subjects.map((subject) =>
          h(BookSlot, { key: subject.slug, subject, active: subject.slug === activeSlug, onSubject })),
        h(AddBookSlot, { onNewCourse })),
    h(ArchivedFold, { archived, onRestoreArchived, onOpenStorage }));
}

function Unreadable({ items, onRetry }) {
  return h('div.mm-unreadable', null,
    h('div', { style: { fontWeight: 600, marginBottom: 6, color: 'var(--mm-text)' } },
      items.length === 1 ? rt('unreadable_one') : rt('unreadable_many', { n: items.length })),
    ...items.map((item) => h('div', { key: item.dir, style: { marginTop: 6 } },
      h('div', null, item.dir),
      h('div.mm-meta', { style: { whiteSpace: 'pre-wrap', marginTop: 2 } }, item.error))),
    onRetry ? uiButton({ style: { marginTop: 12 }, onClick: onRetry }, rt('retry')) : null);
}

export function EmptyLibrary({ unreadable, archived = [], workspace, onRetry, onNewCourse, onRestoreArchived, onOpenStorage }) {
  const hasUnreadable = !!(unreadable && unreadable.length);
  return h('div.mm-wrap.mm-wrap--home', null,
    hasUnreadable
      ? emptyState(null,
        h(Unreadable, { items: unreadable, onRetry }),
        h('div.mm-meta', { style: { marginTop: 6 } }, workspace))
      : h('section.mm-empty-study', null,
        onNewCourse ? h('button.mm-course.mm-course--add.mm-empty-study__book', {
          type: 'button',
          'data-proto': 'new-course',
          onClick: onNewCourse,
        },
          h('div.mm-book-slot-add', null,
            h('span.mm-book-slot-add__plus', { 'aria-hidden': true }, '＋'),
            h('span.mm-book-slot-add__text', null, teachingAvailable() ? rt('new_course_slot') : rt('import_course')))) : null,
        h('h1.mm-empty-study__title', null, rt('empty_workspace')),
        h('p.mm-empty-study__desc', null, teachingAvailable() ? '写下想学的主题与目标，学习总控会与你一起定制大纲、生成讲义与分层练习。' : rt('import_hint', { service: teachingService() })),
        onNewCourse ? h('button.mm-desk__cta', {
          type: 'button',
          'data-proto': 'new-course-cta',
          onClick: onNewCourse,
        }, teachingAvailable() ? rt('empty_create_cta') : rt('import_course')) : null,
        workspace ? h('div.mm-meta.mm-empty-study__path', null, workspace) : null),
    h(ArchivedFold, { archived, onRestoreArchived, onOpenStorage }));
}

export function HomePage({
  subjects, archived = [], workspace, libraryName = '', unreadable,
  onSubject, onLesson, onRetry, onNewCourse, onRestoreArchived, onOpenStorage,
}) {
  const active = lastTouched(subjects, true) || lastTouched(subjects, false);
  const customTitle = libraryName && libraryName !== '栖白书库' ? libraryName : rt('home');
  return h('div.mm-wrap.mm-wrap--home', null,
    h('header.mm-hero', null,
      h('h1.mm-hero__title', null, customTitle),
      subjects.length ? h('span.mm-hero__sub', null, rt('book_count', { n: subjects.length })) : null),
    unreadable && unreadable.length
      ? h('div', { style: { marginBottom: 20 } }, h(Unreadable, { items: unreadable, onRetry }))
      : null,
    h(ContinueCard, { subjects, workspace, onLesson, onSubject }),
    h(SubjectList, { subjects, archived, activeSlug: active?.slug || '', onSubject, onNewCourse, onRestoreArchived, onOpenStorage }));
}
