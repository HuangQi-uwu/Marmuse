import { useSearchInput } from './ui-fields.js';
import { iconButton, uiButton } from './ui-controls.js';
import { jsonPost, requestJson } from './http.js';
import { shortQuote } from './ask-reference.js';
import { GLOSSARY_ENDPOINT, formatLessonCode, routeMessage } from './constants.js';
import { GlossaryBody, GlossaryTermForm, searchGlossary } from './glossary.js';
import { onReaderKeyDown } from './keyboard.js';
import { courseChapters } from './roadmap.js';
import { React, h, useEffect, useMemo, useRef, useState } from './runtime.js';

/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 课件左栏与本课进度控件（lesson-nav.js）

   职责边界：
     · 左侧窄轨统一极简线性图标（课程 / 术语表 / 注释）；
     · 左栏课程目录树 `NodeTree`、`LessonNav` 与独立术语搜索面板 `GlossaryPane`；
     · 课内三档进度切换条 `ProgressStatusBar` 与写回接口 `sendProgressStatus`。
   ───────────────────────────────────────────────────────────────────────── */


/* ── 课程目录树与附件折叠 ────────────────────────────────────────────────── */

/** 按大纲章节顺序渲染课程目录树。 */
function NodeTree({ subject, node, onLesson, onApply }) {
  const extra = subject.supplements || [];
  const [preview, setPreview] = useState(null);
  const timer = useRef(null);
  const card = useRef(null);
  const offPreview = useRef(null);
  useEffect(() => () => {
    clearTimeout(timer.current);
    offPreview.current?.();
  }, []);
  function watchPreview() {
    const reset = event => {
      if (!card.current?.contains(event.target)) hidePreview();
    };
    document.addEventListener('scroll', reset, true);
    window.addEventListener('resize', hidePreview);
    window.addEventListener('blur', hidePreview);
    const offKey = onReaderKeyDown(hidePreview);
    offPreview.current = () => {
      offKey();
      document.removeEventListener('scroll', reset, true);
      window.removeEventListener('resize', hidePreview);
      window.removeEventListener('blur', hidePreview);
      offPreview.current = null;
    };
  }
  (React.useLayoutEffect || useEffect)(() => {
    const el = card.current;
    if (!el) return;
    el.showPopover?.();
    const rect = preview.anchor.getBoundingClientRect();
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    let x = rect.right + 10;
    let y = rect.top;
    if (x + width > window.innerWidth - 12) {
      x = rect.left - width - 10;
      if (x < 12) {
        x = Math.max(12, window.innerWidth - width - 12);
        y = rect.bottom + height < window.innerHeight - 20 ? rect.bottom + 6 : rect.top - height - 6;
      }
    }
    el.style.left = x + 'px';
    el.style.top = Math.max(12, Math.min(y, window.innerHeight - height - 12)) + 'px';
    el.scrollTop = 0;
  }, [preview]);
  const showPreview = (item, event) => {
    hidePreview();
    const anchor = event.currentTarget;
    watchPreview();
    timer.current = setTimeout(() => {
      if (anchor.isConnected) setPreview({ item, anchor });
      else hidePreview();
    }, 520);
  };
  const hidePreview = () => {
    offPreview.current?.();
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setPreview(null);
  };
  const leave = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(hidePreview, 220);
  };
  const entry = item => h('button.mm-node', {
    key: item.id, 'data-proto': 'tree-node', 'aria-current': item.id === node.id ? 'true' : null,
    onClick: () => { hidePreview(); onLesson(subject, item.id); },
    onMouseEnter: event => showPreview(item, event), onMouseLeave: leave,
  }, h('i.mm-dot.mm-dot--' + item.tier), h('span.mm-node__no', null, formatLessonCode(item.number)),
  h('span.mm-node__title', null, item.title), item.lesson_md ? null : h('span.mm-node__none', null, '无课件'));
  const previewCard = preview ? h('aside.mm-node-preview', {
    role: 'tooltip', 'aria-label': preview.item.title,
    ref: card, popover: 'manual', onMouseEnter: () => clearTimeout(timer.current), onMouseLeave: leave,
  }, h('strong.mm-node-preview__title', null, preview.item.title),
  h('span.mm-node-preview__kind', null, preview.item.kind || preview.item.type || '课程'),
  preview.item.objective ? h('p.mm-node-preview__objective', null, preview.item.objective) : null) : null;
  return h('div', null,
    previewCard,
    h('div.mm-chapter', null, h('div.mm-chapter__label', null, '补充课程 · ' + extra.length + ' 课'),
      onApply ? h('button.mm-node', { type: 'button', onClick: onApply }, '＋ 申请补充课程') : null,
      extra.map(entry)),
    courseChapters(subject).map((nodes, index) => {
    const details = subject.chapter_details?.[index];
    return h('div.mm-chapter', { key: index },
      h('div.mm-chapter__label', null,
        subject.supplemental ? '独立学习' : '第 ' + (index + 1) + ' 章',
        details && details.title ? h('span.mm-chapter__title', { title: details.objective || '' },
          ' · ' + details.title + ' · ' + nodes.length + ' 课') : null),
      nodes.map(entry));
  }));
}

/** 左栏「课程」面板：纯课程目录树与科目进度脚标。 */
export function LessonNav({ subject, node, onLesson, onApply }) {
  const done = subject.stats['已学完'] || 0;
  const total = subject.nodes.length;

  return h(React.Fragment, null,
    h('div.mm-left__head', null,
      h('b', null, subject.name),
      h('span.mm-spacer'),
      h('span.mm-meta', null, '主线 ' + total + ' 课')),
    h('div.mm-left__body', null,
      h('div.mm-left__title', { key: 'nodes-title' }, h('b', null, '课程')),
      h(NodeTree, { key: 'nodes', subject, node, onLesson, onApply })),
    h('div.mm-left__foot', null,
      (subject.status || '进行中') + ' · ' + done + '/' + total + ' 已学完'));
}

/** 左栏独立术语表面板：支持四档本地搜索、出处跳课、原地增删改与一键交给答疑查询。 */
export function GlossaryPane({
  subject, workspace = '', node = null, initialQuery = '', lookupSeq = 0,
  onAskGlossary = null, onLesson = null, onRefresh = null,
}) {
  const [query, setQuery] = useState(initialQuery || '');
  const [value, setValue] = useState(query);
  const [creating, setCreating] = useState(false);
  const [editingTerm, setEditingTerm] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { change, events } = useSearchInput(setValue, setQuery);
  const inputRef = useRef(null);
  const groups = subject.glossary || [];
  const allNodes = useMemo(() => (subject.nodes || []).concat(subject.supplements || []), [subject.nodes, subject.supplements]);
  const canMutate = Boolean(workspace && subject.slug);

  useEffect(() => {
    if (lookupSeq > 0) change(initialQuery || '');
  }, [lookupSeq, initialQuery]);

  useEffect(() => {
    if (lookupSeq === 0) change('');
    setCreating(false);
    setEditingTerm('');
    setConfirmDelete('');
    setError('');
  }, [subject.slug]);

  async function mutate(payload) {
    if (!canMutate) return;
    setBusy(true);
    setError('');
    try {
      const { response, body } = await requestJson(GLOSSARY_ENDPOINT, jsonPost({
        workspace,
        subject: subject.slug,
        expectedVersion: subject.glossary_version || '',
        ...payload,
      }));
      if (!response.ok || !body || body.ok !== true) {
        throw new Error(routeMessage(body) || ('更新术语表失败（HTTP ' + response.status + '）'));
      }
      setCreating(false);
      setEditingTerm('');
      setConfirmDelete('');
      if (onRefresh) onRefresh();
    } catch (err) {
      setError(String((err && err.message) || err));
    } finally {
      setBusy(false);
    }
  }

  const searched = useMemo(() => searchGlossary(groups, query), [groups, query]);
  const trimmed = value.trim();
  const countText = searched.items
    ? searched.items.length + '/' + searched.total
    : searched.total + ' 个';

  return h(React.Fragment, null,
    h('div.mm-left__head', null,
      h('b', null, '术语表'),
      h('span.mm-spacer'),
      h('span.mm-meta', { 'data-proto': 'glossary-count' }, countText),
      canMutate ? iconButton('plus', {
        variant: 'ghost',
        className: 'mm-glossary-add',
        disabled: busy || creating,
        'data-proto': 'glossary-add',
        title: '添加术语',
        onClick: () => { setCreating(true); setEditingTerm(''); setConfirmDelete(''); setError(''); },
      }) : null),
    h('div.mm-glossary-search', null,
      h('input.mm-glossary-search__input', {
        ref: inputRef,
        type: 'text',
        'data-proto': 'glossary-search',
        value,
        placeholder: '搜术语、别名或定义…',
        'aria-label': '搜索本科目术语表',
        ...events,
      }),
      trimmed ? iconButton('close', { variant: 'ghost', className: 'mm-glossary-search__clear',
        type: 'button',
        'data-proto': 'glossary-search-clear',
        title: '清空搜索',
        onClick: () => { change(''); inputRef.current?.focus?.({ preventScroll: true }); },
      }) : null),
    h('div.mm-left__body', { 'data-proto': 'glossary-panel' },
      error ? h('div.mm-term__error', { role: 'alert' }, error) : null,
      creating ? h(GlossaryTermForm, {
        key: 'create-' + (node?.id || ''),
        initial: trimmed ? { term: trimmed, def: '', source: '' } : null,
        busy,
        onCancel: () => { setCreating(false); setError(''); },
        onSubmit: form => mutate({
          action: 'save',
          ...form,
          node: node?.id || '',
          source: form.source || '手动添加',
        }),
      }) : null,
      h(GlossaryBody, {
        groups,
        result: searched,
        nodes: allNodes,
        onJumpLesson: onLesson ? (nodeId) => onLesson(subject, nodeId) : null,
        editingTerm,
        confirmDelete,
        busy,
        onStartEdit: canMutate ? (termName) => { setEditingTerm(termName); setCreating(false); setConfirmDelete(''); setError(''); } : null,
        onSaveEdit: canMutate ? (originalTerm, form) => mutate({ action: 'save', originalTerm, ...form }) : null,
        onCancelEdit: () => { setEditingTerm(''); setError(''); },
        onAskDelete: canMutate ? (termName) => { setConfirmDelete(termName); setError(''); } : null,
        onConfirmDelete: canMutate ? (termName) => mutate({ action: 'delete', term: termName }) : null,
        onCancelDelete: () => setConfirmDelete(''),
      }),
      trimmed && trimmed === query.trim() && onAskGlossary ? h('div.mm-glossary-ask', {
        'data-empty': searched.items && searched.items.length === 0 ? '1' : '0',
      },
        uiButton({ className: 'mm-glossary-ask__btn',
          type: 'button',
          'data-proto': 'glossary-ask',
          onClick: () => onAskGlossary(trimmed),
        }, '交给答疑查「' + shortQuote(trimmed, 16) + '」'),
        h('span.mm-meta', null, searched.items && searched.items.length === 0
          ? '本地术语表未命中，可带入答疑结合课件解释'
          : '想进一步理解语境或区别？可直接发给答疑')) : null),
    h('div.mm-left__foot', null, subject.name));
}
