import { spineAttr } from './course-spine.js';
import { KB, formatBytes, courseDeletionMessage, cleanupReport, initialTargets } from './storage-result.js';
import { icon } from './icons.js';
import { ExportCourseDialog, ImportCourseDialog } from './course-package-ui.js';
import { h, useEffect, useMemo, useRef, useState } from './runtime.js';
import { segmentedControl, uiButton } from './ui-controls.js';
import { storageRequest } from './storage-api.js';
import { DeleteCourseDialog } from './delete-course-dialog.js';

function SegmentedMeter({ totals }) {
  const sum = Math.max(totals.total || 0, 1);
  const pct = (val) => Math.max(0, Math.min(100, (val / sum) * 100));
  const pieces = [
    ['ref', '参考资料', totals.ref || 0],
    ['lesson', '课件与配图', totals.lesson || 0],
    ['record', '学习记录', totals.record || 0],
    ['cache', '暂存与修订', totals.cache || 0],
  ];
  return h('div.mm-ledger__meter', null,
    h('div.mm-segbar', { 'aria-label': '空间分类分布' },
      pieces.map(([id, label, val]) => val > 0
        ? h('i', { key: id, className: 'mm-segbar__piece mm-segbar__' + id, style: { width: pct(val) + '%' }, title: label + ' ' + formatBytes(val) })
        : null)),
    h('div.mm-seglegend', null,
      pieces.map(([id, label, val]) => h('div.mm-seglegend__item', { key: id },
        h('div.mm-seglegend__head', null, h('i', { className: 'mm-segswatch mm-segbar__' + id }), label),
        h('div.mm-seglegend__val.mm-num', null, formatBytes(val))))));
}

const FILE_GROUPS = [
  { key: 'ref', title: '参考资料与来源', sub: '你导入的 PDF / PPT / 文档与抓取原文' },
  { key: 'assets', title: '配图与素材', sub: '正文引用图与未引用孤立图片' },
  { key: 'lessons', title: '课件与补充课', sub: '只读展示，保护课纲与题库完整性' },
  { key: 'records', title: '你的学习记录', sub: '作答历史、批注、实验与术语表（受保护）' },
  { key: 'cache', title: '暂存与修订历史', sub: '已完成批次与旧版本快照可安全释放' },
];

export function StoragePanel({
  workspace,
  initialDetail = null,
  onLibraryChange,
  onCourseGone,
  onNotice,
}) {
  const [overview, setOverview] = useState(null);
  const [drill, setDrill] = useState(() => initialDetail?.slug ? { slug: initialDetail.slug, scope: initialDetail.scope || 'active' } : null);
  const [detail, setDetail] = useState(null);
  const [scopeTab, setScopeTab] = useState('active');
  const [sortBy, setSortBy] = useState('size');
  const [drillMode, setDrillMode] = useState('grouped');
  const [openGroups, setOpenGroups] = useState({});
  const [reclaimOpen, setReclaimOpen] = useState(false);
  const [reclaimChecked, setReclaimChecked] = useState(initialTargets);
  const [incomplete, setIncomplete] = useState('');
  useEffect(() => { setIncomplete(''); setReclaimChecked(initialTargets); }, [workspace]);
  const [confirmFile, setConfirmFile] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [exportTarget, setExportTarget] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [seq, setSeq] = useState(0);
  const mounted = useRef(true);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (initialDetail?.slug) {
      setDrill({ slug: initialDetail.slug, scope: initialDetail.scope || 'active' });
    }
  }, [initialDetail?.slug, initialDetail?.scope]);

  useEffect(() => {
    if (!workspace) return undefined;
    const ctrl = new AbortController();
    setError('');
    const qs = 'workspace=' + encodeURIComponent(workspace);
    storageRequest(qs, null, ctrl.signal)
      .then((data) => { if (!ctrl.signal.aborted) setOverview(data); })
      .catch((reason) => { if (!ctrl.signal.aborted) setError(reason.message); });
    return () => ctrl.abort();
  }, [workspace, seq]);

  useEffect(() => {
    setOpenGroups({});
    setConfirmFile('');
  }, [drill?.slug, drill?.scope]);

  useEffect(() => {
    if (!workspace || !drill) { setDetail(null); return undefined; }
    const ctrl = new AbortController();
    setError('');
    const qs = 'workspace=' + encodeURIComponent(workspace)
      + '&detail=' + encodeURIComponent(drill.slug)
      + '&scope=' + encodeURIComponent(drill.scope);
    storageRequest(qs, null, ctrl.signal)
      .then((data) => { if (!ctrl.signal.aborted) setDetail(data); })
      .catch((reason) => { if (!ctrl.signal.aborted) setError(reason.message); });
    return () => ctrl.abort();
  }, [workspace, drill?.slug, drill?.scope, seq]);

  const refresh = () => setSeq((n) => n + 1);
  const flash = (text) => { setNotice(text); onNotice?.(text); };

  async function doArchive(course) {
    if (busy || course.busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await storageRequest('', { workspace, action: 'archive', subject: course.slug });
      if (drill?.slug === course.slug) setDrill({ slug: course.slug, scope: 'archive' });
      onCourseGone?.(course.slug, 'archive', course.name);
      onLibraryChange?.();
      refresh();
      flash('已归档「' + course.name + '」，文件完整保留，随时可恢复上架。');
    } catch (reason) {
      setError(reason.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function doRestore(course) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await storageRequest('', { workspace, action: 'restore', subject: course.slug });
      if (drill?.slug === course.slug) setDrill({ slug: course.slug, scope: 'active' });
      onLibraryChange?.();
      refresh();
      flash('已将「' + course.name + '」恢复上架。');
    } catch (reason) {
      setError(reason.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function doReclaim() {
    if (busy || !overview) return;
    const targets = overview.buckets.map((b) => b.id).filter((id) => reclaimChecked[id]);
    if (!targets.length) return;
    setBusy(true); setError(''); setNotice('');
    try {
      setIncomplete('');
      const res = await storageRequest('', { workspace, action: 'cleanup', targets });
      setReclaimOpen(false);
      onLibraryChange?.();
      refresh();
      const message = cleanupReport(res);
      if (res.failed?.length || res.skippedBusy?.length) setIncomplete(message);
      else flash(message);
    } catch (reason) {
      setError(reason.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function doDeleteFile(course, file) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await storageRequest('', {
        workspace,
        action: 'delete-file',
        subject: course.slug,
        scope: course.archived ? 'archive' : 'active',
        path: file.path,
      });
      setConfirmFile('');
      onLibraryChange?.();
      refresh();
      flash('已删除「' + file.name + '」，释放 ' + formatBytes(res.freedBytes) + '。');
    } catch (reason) {
      setError(reason.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const courseList = useMemo(() => {
    if (!overview) return [];
    const base = scopeTab === 'archived' ? overview.archived : overview.active;
    return base.slice().sort((a, b) => {
      if (sortBy === 'size') return (b.total - a.total) || a.name.localeCompare(b.name, 'zh');
      if (sortBy === 'updated') return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      return a.name.localeCompare(b.name, 'zh');
    });
  }, [overview, scopeTab, sortBy]);

  const maxCourseBytes = useMemo(() => Math.max(...courseList.map((c) => c.total || 0), 1), [courseList]);

  if (!workspace) {
    return h('div.mm-storage', null,
      h('h1', null, '存储'),
      h('p.mm-settings__hint', null, '当前还没有书库。请先在“书库”设置中创建或切换书库。'));
  }

  if (!overview && !error) {
    return h('div.mm-storage', null, h('h1', null, '存储'), h('p.mm-settings__hint', null, '正在统计工作区文件与空间占用…'));
  }

  // 第 2 层：单课程逐文件钻取
  if (drill) {
    const c = detail?.course;
    const files = detail?.files || [];
    return h('div.mm-storage', { 'data-proto': 'storage-drill' },
      h('div.mm-storage__drillhead', null,
        h('button.mm-storage__back', {
          type: 'button',
          onClick: () => { setDrill(null); setConfirmFile(''); setError(''); },
        }, icon('left', 15), '返回存储'),
        segmentedControl({
          className: 'mm-settings__choices',
          label: '文件视图',
          plain: true,
          choices: [['grouped', '按用途分类'], ['tree', '按原始目录']],
          selected: drillMode,
          onPick: setDrillMode,
        })),
      error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
      notice ? h('p.mm-profile-banner.mm-profile-banner--ok', { role: 'status' }, notice) : null,
      !c ? h('p.mm-settings__hint', null, '正在读取课程文件明细…') : [
        h('section.mm-ledger', { key: 'head' },
          h('div.mm-ledger__top', null,
            h('div.mm-storage__drilltitle', null,
              h('i.mm-spine', { 'data-palette': spineAttr(c.cover) }),
              h('strong.mm-storage__drillname', null, c.name),
              c.archived ? h('span.mm-memory-pill', null, '已归档') : null,
              c.unreadable ? h('span.mm-memory-pill', { 'data-tone': 'warn' }, '课程数据不可读 · 暂停清理') : c.busy ? h('span.mm-memory-pill', { 'data-tone': 'warn' }, '制课中 · 已锁定') : null),
            h('div.mm-storage__drillops', null,
              h('strong.mm-ledger__subtotal.mm-num', null, formatBytes(c.total)),
              uiButton({ disabled: busy, onClick: () => setExportTarget(c) }, '导出'),
              c.archived
                ? uiButton({ disabled: busy, onClick: () => doRestore(c) }, '恢复上架')
                : uiButton({ disabled: busy || c.busy, onClick: () => doArchive(c) }, '归档'),
              uiButton({ className: 'mm-btn--danger-ghost', disabled: busy || c.busy, onClick: () => setDeleteTarget(c) }, '删除课程'))),
          h(SegmentedMeter, { totals: c })),

        drillMode === 'grouped'
          ? FILE_GROUPS.map((g) => {
            const items = files.filter((f) => f.group === g.key).sort((a, b) => b.size - a.size);
            if (!items.length) return null;
            const gBytes = items.reduce((s, f) => s + f.size, 0);
            const open = !!openGroups[g.key];
            return h('section.mm-fgroup', { key: g.key },
              h('button.mm-fgroup__head', {
                type: 'button',
                'aria-expanded': open,
                onClick: () => setOpenGroups((prev) => ({ ...prev, [g.key]: !prev[g.key] })),
              },
                h('div.mm-fgroup__left', null,
                  h('span.mm-fgroup__arrow', { 'aria-hidden': true }, open ? '▾' : '▸'),
                  h('div', null,
                    h('div.mm-fgroup__title', null, g.title, h('span.mm-fgroup__count', null, ' (' + items.length + ')')),
                    h('div.mm-fgroup__sub', null, g.sub))),
                h('span.mm-fgroup__size.mm-num', null, formatBytes(gBytes))),
              open ? h('div.mm-fgroup__body', null,
                items.map((f) => {
                  const confirming = confirmFile === f.path;
                  return h('div.mm-frow', { key: f.path },
                    h('div.mm-frow__main', null,
                      h('div.mm-frow__name', null,
                        h('span', { title: f.path }, f.name),
                        f.source === 'learner' ? h('span.mm-memory-pill', { 'data-tone': 'accent' }, '我加的') : null,
                        f.unused ? h('span.mm-memory-pill', { 'data-tone': 'warn' }, '未引用') : null,
                        f.refBy && !f.unused ? h('span.mm-memory-pill', null, f.refBy) : null,
                        f.locked ? h('span.mm-memory-pill', { 'data-tone': 'warn' }, '锁定中') : null),
                      f.note ? h('div.mm-frow__note', null, f.note) : null),
                    h('div.mm-frow__right', null,
                      h('span.mm-frow__size.mm-num', null, formatBytes(f.size)),
                      f.deletable && !c.busy
                        ? (confirming
                          ? h('span.mm-frow__confirm', null,
                            uiButton({ className: 'mm-btn--danger-ghost', disabled: busy, onClick: () => doDeleteFile(c, f) }, '确认删除'),
                            uiButton({ variant: 'ghost', disabled: busy, onClick: () => setConfirmFile('') }, '取消'))
                          : uiButton({ className: 'mm-storage__op mm-storage__op--danger', disabled: busy, onClick: () => setConfirmFile(f.path) },
                            f.group === 'cache' || f.unused ? '清理' : '删除'))
                        : h('span.mm-frow__lock', null, f.locked ? '进行中' : '受保护')));
                })) : null);
          })
          : h('section.mm-storage-card', { key: 'tree' },
            h('div.mm-ftree__dir', null,
              h('span.mm-num', null, '.learning/' + (c.archived ? 'archive' : 'subjects') + '/' + c.slug + '/'),
              h('span.mm-num', null, formatBytes(c.total))),
            files.slice().sort((a, b) => a.path.localeCompare(b.path)).map((f) =>
              h('div.mm-ftree__row', { key: f.path },
                h('span.mm-ftree__path.mm-num', { title: f.path }, f.path),
                h('span.mm-ftree__meta', null,
                  h('span.mm-ftree__date', null, f.mtime),
                  h('span.mm-frow__size.mm-num', null, formatBytes(f.size)))))),
      ],
      exportTarget ? h(ExportCourseDialog, {
        course: exportTarget,
        workspace,
        scope: exportTarget.archived ? 'archive' : 'active',
        onClose: () => setExportTarget(null),
        onExported: (res) => {
          setExportTarget(null);
          flash(res.savedTo ? '已保存到 ' + res.savedTo : '已请求下载 ' + res.filename + '，请查看下载记录。');
        },
      }) : null,
      deleteTarget ? h(DeleteCourseDialog, {
        course: deleteTarget,
        workspace,
        onClose: () => setDeleteTarget(null),
        onArchiveInstead: (course) => { setDeleteTarget(null); void doArchive(course); },
        onDeleted: (res) => {
          setDeleteTarget(null);
          setDrill(null);
          onCourseGone?.(res.slug, 'delete', res.name);
          onLibraryChange?.();
          refresh();
          flash(courseDeletionMessage(res));
        },
      }) : null);
  }

  // 第 1 层：存储总览
  const buckets = overview?.buckets || [];
  const selectedReclaimBytes = buckets.reduce((sum, b) => sum + (reclaimChecked[b.id] ? b.bytes : 0), 0);

  return h('div.mm-storage', { 'data-proto': 'storage-overview' },
    h('div.mm-storage__headrow', null,
      h('h1', null, '存储'),
      uiButton({ onClick: () => setImportOpen(true) }, icon('import', 14), '导入课程包')),
    h('p.mm-settings__hint', null, '查看工作区所有课程与文件的空间占用，归档不常用课纲，或安全释放已完成暂存。'),
    error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
    incomplete ? h('div.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, incomplete,
      uiButton({ disabled: busy, onClick: () => setReclaimOpen(true) }, '重新选择清理项目')) : null,
    notice ? h('p.mm-profile-banner.mm-profile-banner--ok', { role: 'status' }, notice) : null,

    overview ? h('section.mm-ledger', null,
      h('div.mm-ledger__top', null,
        h('div.mm-ledger__total', null,
          h('strong.mm-num', null, formatBytes(overview.totals.total)),
          h('span', null, '总占用')),
        h('div.mm-ledger__summary', null,
          overview.activeCount + ' 册在架 · ' + overview.archivedCount + ' 册已归档',
          overview.totals.cleanable > 0 ? ' · 含 ' + formatBytes(overview.totals.cleanable) + ' 可安全释放' : '')),
      h(SegmentedMeter, { totals: overview.totals })) : null,

    overview && overview.totals.cleanable > 0 && buckets.length > 0 ? h('section.mm-reclaim', null,
      h('div.mm-reclaim__head', null,
        h('div.mm-reclaim__text', null,
          '可安全释放 ', h('strong.mm-num', null, formatBytes(overview.totals.cleanable)),
          '（已完成暂存、历史修订与未引用配图，不影响当前课件与批注）'),
        uiButton({ onClick: () => setReclaimOpen((v) => !v) }, reclaimOpen ? '收起明细' : '查看并清理')),
      reclaimOpen ? h('div.mm-reclaim__drawer', null,
        buckets.map((b) => h('label.mm-reclaim__row', { key: b.id },
          h('div.mm-reclaim__left', null,
            h('input', {
              type: 'checkbox',
              checked: !!reclaimChecked[b.id],
              disabled: busy,
              onChange: (e) => setReclaimChecked((prev) => ({ ...prev, [b.id]: e.target.checked })),
            }),
            h('div', null,
              h('div.mm-reclaim__title', null, b.label + '（' + b.count + ' 项）'),
              h('div.mm-reclaim__desc', null, b.desc))),
          h('span.mm-reclaim__size.mm-num', null, formatBytes(b.bytes)))),
        h('div.mm-reclaim__foot', null,
          h('span.mm-reclaim__hint', null, '正在制作或修订的课程暂存会自动跳过锁定'),
          uiButton({ variant: 'primary', busy, disabled: busy || selectedReclaimBytes <= 0, onClick: doReclaim },
            busy ? '正在清理…' : '释放选中 ' + formatBytes(selectedReclaimBytes)))) : null) : null,

    overview ? h('div.mm-storage__bar', null,
      segmentedControl({
        className: 'mm-settings__choices',
        label: '存储范围',
        plain: true,
        choices: [
          ['active', '在架 (' + overview.activeCount + ')'],
          ['archived', '已归档 (' + overview.archivedCount + ')'],
          ['shared', '共享文件'],
        ],
        selected: scopeTab,
        onPick: setScopeTab,
      }),
      scopeTab !== 'shared' ? h('select.mm-field.mm-storage__sort', {
        'aria-label': '排序方式',
        value: sortBy,
        onChange: (e) => setSortBy(e.target.value),
      },
        h('option', { value: 'size' }, '按空间从大到小'),
        h('option', { value: 'updated' }, '按最近更新'),
        h('option', { value: 'name' }, '按书名排序')) : null) : null,

    overview && scopeTab === 'shared'
      ? (overview.shared.length === 0
        ? h('div.mm-memory-empty', null, h('p.mm-memory-empty__desc', null, '当前工作区还没有写入共享个人档案文件。'))
        : h('section.mm-storage-card', null,
          overview.shared.map((sf) => h('div.mm-frow', { key: sf.path },
            h('div.mm-frow__main', null,
              h('div.mm-frow__name', null, sf.label),
              h('div.mm-frow__note.mm-num', null, sf.path + (sf.mtime ? ' · 更新于 ' + sf.mtime : ''))),
            h('span.mm-frow__size.mm-num', null, formatBytes(sf.size))))))
      : overview && courseList.length === 0
        ? h('div.mm-memory-empty', null,
          h('p.mm-memory-empty__desc', null, scopeTab === 'archived'
            ? '还没有已归档的课程。把暂时不学的书归档后，书架会更清爽，文件也会完整保留。'
            : '书架当前还没有在架课程。'))
        : overview ? h('section.mm-storage-card', null,
          courseList.map((c) => {
            const relPct = Math.max(4, Math.round(((c.total || 0) / maxCourseBytes) * 100));
            return h('div.mm-crow', { key: c.slug },
              h('div.mm-crow__info', null,
                h('i.mm-spine', { 'data-palette': spineAttr(c.cover) }),
                h('div.mm-crow__main', null,
                  h('div.mm-crow__titleline', null,
                    h('span.mm-crow__name', { title: c.name }, c.name),
                    c.unreadable ? h('span.mm-memory-pill', { 'data-tone': 'warn' }, '课程数据不可读 · 暂停清理') : c.busy ? h('span.mm-memory-pill', { 'data-tone': 'warn' }, '制课中') : null,
                    c.planning ? h('span.mm-memory-pill', null, '大纲规划中') : null,
                    !c.archived && !c.busy && c.cleanable >= 100 * KB
                      ? h('span.mm-memory-pill', { 'data-tone': 'accent' }, '可瘦身 ' + formatBytes(c.cleanable)) : null),
                  h('div.mm-crow__meta', null,
                    (c.archived && c.archivedAt ? '归档于 ' + c.archivedAt + ' · ' : '')
                    + c.lessonsTotal + ' 课 · ' + c.refCount + ' 份资料'
                    + (c.updatedAt ? ' · 更新于 ' + c.updatedAt : '')))),
              h('div.mm-crow__meter', null,
                h('span.mm-crow__size.mm-num', null, formatBytes(c.total)),
                h('span.mm-crow__bar', null, h('i', { style: { width: relPct + '%' } }))),
              h('div.mm-crow__ops', null,
                h('button.mm-storage__op.mm-storage__op--primary', {
                  type: 'button',
                  onClick: () => { setDrill({ slug: c.slug, scope: c.archived ? 'archive' : 'active' }); setError(''); },
                }, '文件 ›'),
                c.archived
                  ? h('button.mm-storage__op', { type: 'button', disabled: busy, onClick: () => doRestore(c) }, '恢复上架')
                  : h('button.mm-storage__op', {
                    type: 'button',
                    disabled: busy || c.busy,
                    title: c.busy ? '制课进行中，完成后可归档' : '归档此课程',
                    onClick: () => doArchive(c),
                  }, '归档'),
                h('button.mm-storage__op.mm-storage__op--danger', {
                  type: 'button',
                  disabled: busy || c.busy,
                  title: c.busy ? '制课进行中，完成后可删除' : '删除此课程',
                  onClick: () => setDeleteTarget(c),
                }, '删除')));
          })) : null,

    importOpen ? h(ImportCourseDialog, {
      workspace,
      onClose: () => setImportOpen(false),
      onInstalled: (res) => {
        setImportOpen(false);
        onLibraryChange?.();
        refresh();
        flash('已导入课程「' + res.name + '」。');
      },
    }) : null,

    deleteTarget ? h(DeleteCourseDialog, {
      course: deleteTarget,
      workspace,
      onClose: () => setDeleteTarget(null),
      onArchiveInstead: (course) => { setDeleteTarget(null); void doArchive(course); },
      onDeleted: (res) => {
        setDeleteTarget(null);
        onCourseGone?.(res.slug, 'delete', res.name);
        onLibraryChange?.();
        refresh();
        flash(courseDeletionMessage(res));
      },
    }) : null);
}
