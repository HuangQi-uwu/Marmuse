import { spineAttr } from './course-spine.js';
import { readerHost } from './reader-host.js';
import { panelRequest } from './http.js';
import { icon } from './icons.js';
import { h, useEffect, useMemo, useRef, useState } from './runtime.js';
import { iconButton, segmentedControl } from './ui-controls.js';
import { USAGE_ENDPOINT } from './usage-sync.js';
import { formatTokens } from './usage-format.js';

async function usageRequest(query = '', body = null, signal = undefined) {
  const url = USAGE_ENDPOINT + (query ? '?' + query : '');
  return panelRequest(url, body, signal, (status) => status === 404 ? '无法读取模型用量数据（若刚更新插件，请完全退出并重启 宿主应用后再试）。' : '无法读取模型用量数据。');
}

function UsageSegmentedMeter({ totals }) {
  const sum = Math.max(totals.totalTokens || 0, 1);
  const pct = (val) => Math.max(0, Math.min(100, (val / sum) * 100));
  const pieces = [
    ['lesson', '主线制课', totals.main || 0],
    ['record', '独立补课', totals.supplement || 0],
    ['ref', '课件修订', totals.revision || 0],
    ['cache', '答疑与总控', totals.dialog || 0],
  ];
  return h('div.mm-ledger__meter', null,
    h('div.mm-segbar', { 'aria-label': '模型用量分类分布' },
      pieces.map(([id, label, val]) => val > 0
        ? h('i', { key: id, className: 'mm-segbar__piece mm-segbar__' + id, style: { width: pct(val) + '%' }, title: label + ' ' + formatTokens(val) + ' tokens' })
        : null)),
    h('div.mm-seglegend', null,
      pieces.map(([id, label, val]) => h('div.mm-seglegend__item', { key: id },
        h('div.mm-seglegend__head', null, h('i', { className: 'mm-segswatch mm-segbar__' + id }), label),
        h('div.mm-seglegend__val.mm-num', null, formatTokens(val))))));
}

function usageEntryBadge(entry) {
  if (entry.kind === 'main') return { label: '主线制课', cls: 'mm-ubadge mm-ubadge--main' };
  if (entry.kind === 'supplement') return { label: '独立补课', cls: 'mm-ubadge mm-ubadge--supp' };
  if (entry.kind === 'revision') {
    return {
      label: entry.mode === 'rewrite' ? '整课重写' : '局部修复',
      cls: 'mm-ubadge mm-ubadge--rev',
    };
  }
  if (entry.kind === 'qa') return { label: '课内答疑', cls: 'mm-ubadge mm-ubadge--dialog' };
  return { label: '学习总控', cls: 'mm-ubadge mm-ubadge--dialog' };
}

function usageDateLabel(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.slice(0, 10);
}

export function UsagePanel({
  workspace,
  initialDetail = null,
}) {
  const [overview, setOverview] = useState(null);
  const [drill, setDrill] = useState(() => initialDetail?.slug ? { slug: initialDetail.slug, scope: initialDetail.scope || 'active' } : null);
  const [detail, setDetail] = useState(null);
  const [scopeTab, setScopeTab] = useState('all');
  const [sortBy, setSortBy] = useState('tokens');
  const [kindFilter, setKindFilter] = useState('all');
  const [error, setError] = useState('');
  const [seq, setSeq] = useState(0);
  const mounted = useRef(true);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (initialDetail?.slug) {
      setDrill({ slug: initialDetail.slug, scope: initialDetail.scope || 'active' });
    }
  }, [initialDetail?.slug, initialDetail?.scope]);

  useEffect(() => {
    setKindFilter('all');
  }, [drill?.slug, drill?.scope]);

  useEffect(() => {
    if (!workspace) return undefined;
    const ctrl = new AbortController();
    setError('');
    usageRequest('workspace=' + encodeURIComponent(workspace), null, ctrl.signal)
      .then((data) => { if (!ctrl.signal.aborted && mounted.current) setOverview(data); })
      .catch((reason) => { if (!ctrl.signal.aborted && mounted.current) setError(reason.message); });
    return () => ctrl.abort();
  }, [workspace, seq]);

  useEffect(() => {
    if (!workspace || !drill) { setDetail(null); return undefined; }
    const ctrl = new AbortController();
    setError('');
    const qs = 'workspace=' + encodeURIComponent(workspace)
      + '&detail=' + encodeURIComponent(drill.slug)
      + '&scope=' + encodeURIComponent(drill.scope);
    const production = readerHost().production;
    Promise.all([usageRequest(qs, null, ctrl.signal), production?.(workspace, drill.slug).catch(() => [])])
      .then(([data, samples]) => {
        if (ctrl.signal.aborted || !mounted.current) return;
        if (samples?.length) {
          for (const entry of data.entries) entry.production = samples.filter(item => item.key === entry.id);
        }
        setDetail(data);
      })
      .catch((reason) => { if (!ctrl.signal.aborted && mounted.current) setError(reason.message); });
    return () => ctrl.abort();
  }, [workspace, drill?.slug, drill?.scope, seq]);

  const refresh = () => setSeq((n) => n + 1);

  const visibleCourses = useMemo(() => {
    if (!overview) return [];
    const list = scopeTab === 'active' ? overview.active
      : scopeTab === 'archived' ? overview.archived
        : overview.active.concat(overview.archived);
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'zh-CN');
      if (sortBy === 'recent') return (b.updatedAt || '').localeCompare(a.updatedAt || '') || b.totalTokens - a.totalTokens;
      return b.totalTokens - a.totalTokens || a.name.localeCompare(b.name, 'zh-CN');
    });
  }, [overview, scopeTab, sortBy]);

  const maxCourseTokens = useMemo(
    () => Math.max(1, ...visibleCourses.map((c) => c.totalTokens || 0)),
    [visibleCourses],
  );

  const filteredEntries = useMemo(() => {
    const entries = detail?.entries || [];
    if (kindFilter === 'all') return entries;
    if (kindFilter === 'dialog') return entries.filter((e) => e.kind === 'qa' || e.kind === 'coach');
    return entries.filter((e) => e.kind === kindFilter);
  }, [detail, kindFilter]);

  if (!workspace) {
    return h('div.mm-storage', null,
      h('h1', null, '模型用量'),
      h('p.mm-settings__hint', null, '请先配置学习工作区。'));
  }

  /* ── 单课下钻明细 ── */
  if (drill) {
    const c = detail?.course;
    return h('div.mm-storage', null,
      h('div.mm-storage__drillhead', null,
        h('button.mm-storage__back', {
          type: 'button',
          onClick: () => setDrill(null),
        }, icon('left', 16), '返回全部课程'),
        h('div.mm-storage__drillops', null,
          iconButton('refresh', { variant: 'ghost', className: 'mm-refresh-btn', title: '刷新', onClick: refresh }))),
      error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
      !c ? (error ? null : h('p.mm-settings__hint', null, '正在读取课程用量明细…')) : [
        h('section.mm-ledger', { key: 'head' },
          h('div.mm-ledger__top', null,
            h('div.mm-storage__drilltitle', null,
              h('i.mm-spine', { 'data-palette': spineAttr(c.cover) }),
              h('strong.mm-storage__drillname', null, c.name),
              c.archived ? h('span.mm-badge', null, '已归档') : null),
            h('div.mm-ledger__total', null,
              h('strong.mm-ledger__subtotal.mm-num', null, formatTokens(c.totalTokens)),
              h('span', null, 'tokens'))),
          h('div.mm-ledger__summary', { style: { marginBottom: 10 } },
            '输入 ', h('span.mm-num', null, formatTokens(c.inputTokens)),
            ' · 输出 ', h('span.mm-num', null, formatTokens(c.outputTokens)),
            ' · 共 ', String(c.turns), ' 轮 · ', String(c.itemCount), ' 项记录'),
          h(UsageSegmentedMeter, { totals: c })),

        h('div.mm-storage__bar', { key: 'bar' },
          segmentedControl({
            className: 'mm-settings__choices',
            label: '按任务类别筛选',
            selected: kindFilter,
            choices: [
              ['all', '全部 (' + (detail.entries?.length || 0) + ')'],
              ['main', '主线制课'],
              ['supplement', '独立补课'],
              ['revision', '课件修订'],
              ['dialog', '答疑与总控'],
            ],
            onPick: setKindFilter,
            plain: true,
          })),

        filteredEntries.length === 0
          ? h('p.mm-settings__hint', { key: 'empty' }, '该分类下暂无用量记录。')
          : h('div.mm-storage-card', { key: 'list' },
            filteredEntries.map((entry) => {
              const badgeInfo = usageEntryBadge(entry);
              const date = usageDateLabel(entry.updatedAt);
              return h('div.mm-urow', { key: entry.kind + ':' + entry.id },
                h('div.mm-urow__main', null,
                  h('div.mm-urow__title', null,
                    h('span', { className: badgeInfo.cls }, badgeInfo.label),
                    h('span.mm-urow__name', { title: entry.title }, entry.title)),
                  h('div.mm-urow__meta', null,
                    [
                      date || null,
                      entry.production?.map(item => (item.actor === 'learning-coach' ? '讲解' : item.actor === 'practice-evaluator' ? '出题' : '制作合计')
                        + ' ' + (item.model || '未知模型') + ' ' + formatTokens(item.tokens)).join(' · '),
                      entry.turns + ' 轮',
                      '输入 ' + formatTokens(entry.inputTokens) + ' / 输出 ' + formatTokens(entry.outputTokens),
                    ].filter(Boolean).join(' · '))),
                h('div.mm-urow__right', null,
                  h('strong.mm-urow__tokens.mm-num', null, formatTokens(entry.totalTokens)),
                  h('span.mm-urow__unit', null, 'tokens')));
            })),
      ]);
  }

  /* ── 工作区总览 ── */
  const totals = overview?.totals;
  const totalCount = (overview?.activeCount || 0) + (overview?.archivedCount || 0);
  return h('div.mm-storage', null,
    h('div.mm-storage__headrow', null,
      h('h1', null, '模型用量'),
      iconButton('refresh', { variant: 'ghost', className: 'mm-refresh-btn', title: '刷新', onClick: refresh })),
    h('p.mm-settings__hint', null, '按课程与任务类型汇总主线制课、独立补课、课件修订以及课内答疑与总控的累计消耗。清理暂存或修订历史不会抹除此处账本。'),
    error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,

    overview ? h('section.mm-ledger', null,
      h('div.mm-ledger__top', null,
        h('div.mm-ledger__total', null,
          h('strong.mm-num', null, formatTokens(totals.totalTokens)),
          h('span', null, 'tokens 累计消耗')),
        h('div.mm-ledger__summary', null,
          '输入 ', h('span.mm-num', null, formatTokens(totals.inputTokens)),
          ' · 输出 ', h('span.mm-num', null, formatTokens(totals.outputTokens)),
          ' · ', String(totals.turns), ' 轮')),
      h(UsageSegmentedMeter, { totals })) : (error ? null : h('p.mm-settings__hint', null, '正在汇总工作区用量…')),

    overview ? h('div.mm-storage__bar', null,
      segmentedControl({
        className: 'mm-settings__choices',
        label: '课程范围',
        selected: scopeTab,
        choices: [
          ['all', '全部 (' + totalCount + ')'],
          ['active', '在架 (' + overview.activeCount + ')'],
          ['archived', '已归档 (' + overview.archivedCount + ')'],
        ],
        onPick: setScopeTab,
        plain: true,
      }),
      h('select.mm-field.mm-storage__sort', {
        'aria-label': '课程排序方式',
        value: sortBy,
        onChange: (e) => setSortBy(e.target.value),
      },
      h('option', { value: 'tokens' }, '按用量从高到低'),
      h('option', { value: 'recent' }, '按最近消耗'),
      h('option', { value: 'name' }, '按课程名称'))) : null,

    overview && visibleCourses.length === 0
      ? h('p.mm-settings__hint', null, scopeTab === 'archived' ? '目前没有已归档课程。' : '目前还没有课程用量记录。')
      : null,

    overview && visibleCourses.length > 0 ? h('div.mm-storage-card', null,
      visibleCourses.map((course) => h('div.mm-crow.mm-crow--clickable', {
        key: (course.archived ? 'a:' : 's:') + course.slug,
        onClick: () => setDrill({ slug: course.slug, scope: course.archived ? 'archive' : 'active' }),
      },
      h('div.mm-crow__info', null,
        h('i.mm-spine', { 'data-palette': spineAttr(course.cover) }),
        h('div.mm-crow__main', null,
          h('div.mm-crow__titleline', null,
            h('span.mm-crow__name', { title: course.name }, course.name),
            course.archived ? h('span.mm-badge', null, '已归档') : null),
          h('div.mm-crow__meta', null,
            course.totalTokens > 0
              ? [
                course.itemCount + ' 项记录',
                course.turns + ' 轮',
                '输入 ' + formatTokens(course.inputTokens) + ' / 输出 ' + formatTokens(course.outputTokens),
              ].join(' · ')
              : '暂无模型用量记录'))),
      h('div.mm-crow__meter', null,
        h('span.mm-crow__size.mm-num', null, formatTokens(course.totalTokens) + ' tok'),
        h('span.mm-crow__bar', null, h('i', {
          style: { width: (course.totalTokens > 0 ? Math.max(4, Math.round((course.totalTokens / maxCourseTokens) * 100)) : 0) + '%' },
        }))),
      h('div.mm-crow__ops', null,
        h('button.mm-storage__op.mm-storage__op--primary', {
          type: 'button',
          onClick: (e) => {
            e.stopPropagation();
            setDrill({ slug: course.slug, scope: course.archived ? 'archive' : 'active' });
          },
        }, '明细 ›'))))) : null);
}
