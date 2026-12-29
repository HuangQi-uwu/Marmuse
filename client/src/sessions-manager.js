import { readerHost, optionalHostCall } from './reader-host.js';
import { allMarmuseSessionRows, askSessionLabel, forgetAskSessionIds } from './ask-session.js';
import { h, useEffect, useMemo, useRef, useState } from './runtime.js';
import { segmentedControl, uiButton } from './ui-controls.js';
import { sessionsRequest } from './sessions-api.js';

function inferKindFromIdOrTitle(id, title) {
  if (/^marmuse-repair-/i.test(id) || title.startsWith('栖白问题修复')) return 'repair';
  if (id.startsWith('marmuse-coach-') || title.startsWith('学习总控')) return 'coach';
  if (id.startsWith('marmuse-qa-') || title.startsWith('栖白答疑')) return 'qa';
  return 'build';
}

function fmtRelativeTime(tsOrDate) {
  if (!tsOrDate) return '';
  if (typeof tsOrDate === 'string') return tsOrDate;
  if (!Number.isFinite(tsOrDate) || tsOrDate <= 0) return '';
  return new Date(tsOrDate).toISOString().slice(0, 10);
}

const KIND_LABELS = {
  orphan: '孤立会话',
  build: '后台制课',
  qa: '课件答疑',
  coach: '学习总控',
  repair: '问题修复',
};

const KIND_RANK = { orphan: 0, build: 1, qa: 2, coach: 3, repair: 4 };

export function SessionsPanel({ workspace, onNotice }) {
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState('all');
  const [hiddenIds, setHiddenIds] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [seq, setSeq] = useState(0);
  const mounted = useRef(true);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    if (!workspace) return undefined;
    const ctrl = new AbortController();
    sessionsRequest(null, workspace, ctrl.signal)
      .then((res) => { if (!ctrl.signal.aborted) setData(res); })
      .catch((reason) => { if (!ctrl.signal.aborted) setError(reason.message); });
    return () => ctrl.abort();
  }, [workspace, seq]);

  const merged = useMemo(() => {
    if (!data) return [];
    const courseNames = new Set((data.courses || []).map((c) => c.name));
    const archivedIds = new Set(data.archivedIds || []);
    const byId = new Map();

    for (const s of data.sessions || []) {
      if (hiddenIds.has(s.id) || s.hostArchived) continue;
      byId.set(s.id, { ...s });
    }

    const hostRows = allMarmuseSessionRows(readerHost().sessions, workspace);
    for (const row of hostRows) {
      const id = String(row.id || '');
      if (!id || hiddenIds.has(id) || archivedIds.has(id)) continue;
      const title = askSessionLabel(row);
      const existing = byId.get(id);
      if (existing) {
        if (title && title !== '未命名会话') existing.title = title;
        if (row.updatedAt) existing.updatedAt = fmtRelativeTime(row.updatedAt);
        continue;
      }
      const baseKind = inferKindFromIdOrTitle(id, title);
      const parts = title.split(' · ').map((p) => p.trim()).filter(Boolean);
      const maybeCourse = baseKind !== 'repair' && parts.length >= 2 ? parts[1] : '';
      const isOrphan = maybeCourse !== '' && courseNames.size > 0 && !courseNames.has(maybeCourse);
      byId.set(id, {
        id,
        kind: isOrphan ? 'orphan' : baseKind,
        title,
        courseSlug: '',
        courseName: maybeCourse ? (isOrphan ? maybeCourse + '（课程已移除）' : maybeCourse) : '当前工作区',
        archivedCourse: false,
        running: false,
        online: false,
        hostArchived: false,
        updatedAt: fmtRelativeTime(row.updatedAt),
      });
    }

    return [...byId.values()].sort((a, b) =>
      (KIND_RANK[a.kind] - KIND_RANK[b.kind])
      || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }, [data, workspace, hiddenIds]);

  const counts = useMemo(() => {
    const c = { all: merged.length, orphan: 0, build: 0, qa: 0, coach: 0, repair: 0, cleanable: 0 };
    for (const item of merged) {
      c[item.kind] = (c[item.kind] || 0) + 1;
      if (!item.running && (item.kind === 'build' || item.kind === 'orphan')) c.cleanable += 1;
    }
    return c;
  }, [merged]);

  const visible = useMemo(() => (
    filter === 'all' ? merged : merged.filter((item) => item.kind === filter)
  ), [merged, filter]);

  const caps = data?.capabilities || { canArchive: false, canDelete: false };
  const flash = (text) => { setNotice(text); onNotice?.(text); };

  async function syncHostSessions(ids, hostApplied, mode) {
    const svc = readerHost().sessions;
    const focus = readerHost().focusReader;
    const keepMarmuse = () => {
      if (typeof focus !== 'function' || typeof document === 'undefined') return;
      const main = document.querySelector('.mm-root[data-marmuse-main]');
      if (!main || !main.getClientRects().length) {
        void optionalHostCall(() => focus());
      }
    };
    const failed = [];
    const alreadyApplied = new Set(hostApplied || []);
    const remaining = (ids || []).filter((id) => !alreadyApplied.has(id));
    if (svc) {
      // 仅对服务端未处理的会话兜底调用宿主客户端方法；已由服务端归档/删除的不再重复触发宿主导航。
      for (const id of remaining) {
        try {
          await svc.clean?.(id, mode);
        } catch {
          failed.push({ id, message: '宿主同步失败，请重试。' });
        }
      }
      await optionalHostCall(() => svc.refresh?.());
    }
    keepMarmuse();
    if (typeof setTimeout === 'function') {
      setTimeout(keepMarmuse, 80);
    }
    return failed;
  }

  async function handleClean(ids, mode) {
    if (busy || !ids.length) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await sessionsRequest({ workspace, action: mode, sessionIds: ids });
      const syncFailed = await syncHostSessions(res.processed || [], res.hostApplied || [], mode);
      const failed = [...(res.failed || []), ...syncFailed];
      const skipped = (res.skippedRunning || []).length + (res.skippedProtected || []).length;
      const done = (res.processed || []).filter(id => !syncFailed.some(item => item.id === id));
      forgetAskSessionIds(done);
      setHiddenIds(prev => new Set([...prev, ...done]));
      setSeq(n => n + 1);
      const action = res.hostApplied?.length ? (mode === 'delete' && caps.canDelete ? '清理' : '归档') : '解除关联';
      flash('已' + action + ' ' + done.length + ' 条，跳过 ' + skipped + ' 条，失败 ' + failed.length + ' 条。');
      if (failed.length) setError(failed.map(item => item.id + '：' + item.message).join(' '));
    } catch (reason) {
      setError(reason.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function handleResetCoach(item) {
    if (busy || !item.courseSlug) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await sessionsRequest({ workspace, action: 'reset-coach', subject: item.courseSlug });
      const failed = res.failed || [];
      const eligible = (res.oldSessionIds || []).filter(id => !failed.some(item => item.id === id));
      const syncFailed = await syncHostSessions(eligible, res.hostArchived || [], 'archive');
      const allFailed = [...failed, ...syncFailed];
      const done = eligible.filter(id => !syncFailed.some(item => item.id === id));
      setHiddenIds(prev => new Set([...prev, ...done]));
      setSeq(n => n + 1);
      flash('总控已解绑 ' + res.oldSessionIds.length + ' 条，服务端已归档 ' + res.hostArchived.length + ' 条。');
      if (allFailed.length) setError(allFailed.map(item => item.message).join(' '));
    } catch (reason) {
      setError(reason.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function handleBatchClean() {
    const ids = merged.filter((item) => !item.running && (item.kind === 'build' || item.kind === 'orphan')).map((item) => item.id);
    if (!ids.length) return;
    void handleClean(ids, caps.canDelete ? 'delete' : 'archive');
  }

  if (!data && !error) {
    return h('div.mm-storage', null, h('h1', null, '会话管理'), h('p.mm-settings__hint', null, '正在汇总栖白关联会话…'));
  }

  const capMessage = caps.canDelete
    ? '当前宿主支持直接归档或删除栖白会话，并同步清理本机关联记录。'
    : caps.canArchive
      ? '当前宿主支持将栖白会话归档移出活跃列表，并同步清理本机关联记录。'
      : '当前宿主未向插件开放会话删除接口：点击清理将解除栖白侧关联与记忆（重置总控与遗忘答疑），请在宿主会话列表手动归档历史记录。';

  return h('div.mm-storage', { 'data-proto': 'sessions-manager' },
    h('h1', null, '会话管理'),
    h('p.mm-settings__hint', null, '整理栖白产生的后台制课、课件答疑、学习总控与孤立会话，保持工作区与会话栏清爽。'),
    error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
    notice ? h('p.mm-profile-banner.mm-profile-banner--ok', { role: 'status' }, notice) : null,

    h('section.mm-sess-banner', null,
      h('div.mm-sess-banner__stats', null,
        h('strong', null, '共 ' + counts.all + ' 条栖白会话'),
        h('span', null, counts.cleanable > 0
          ? '其中 ' + counts.cleanable + ' 条已完结制课与孤立会话可安全清理（不影响已发布课件与笔记）'
          : '所有已完结后台制课与孤立会话均已清理干净')),
      uiButton({ variant: 'primary', busy, disabled: busy || counts.cleanable === 0, onClick: handleBatchClean },
        busy ? '正在处理…' : '一键清理已完结与孤立 (' + counts.cleanable + ')')),

    h('div.mm-host-cap', null, capMessage),

    h('div.mm-storage__bar', null,
      segmentedControl({
        className: 'mm-settings__choices',
        label: '会话分类',
        plain: true,
        choices: [
          ['all', '全部 (' + counts.all + ')'],
          ['orphan', '孤立 (' + counts.orphan + ')'],
          ['build', '制课 (' + counts.build + ')'],
          ['qa', '答疑 (' + counts.qa + ')'],
          ['coach', '总控 (' + counts.coach + ')'],
          ['repair', '修复 (' + counts.repair + ')'],
        ],
        selected: filter,
        onPick: setFilter,
      })),

    visible.length === 0
      ? h('div.mm-memory-empty', null, h('p.mm-memory-empty__desc', null, '该分类下没有待整理的栖白会话。'))
      : h('section.mm-storage-card', null,
        visible.map((item) => h('div', { key: item.id, className: 'mm-srow' + (item.kind === 'orphan' ? ' mm-srow--orphan' : '') },
          h('div.mm-srow__main', null,
            h('div.mm-srow__title', null,
              h('span', null, item.title),
              h('span.mm-memory-pill', {
                'data-tone': item.running ? 'accent' : item.kind === 'orphan' ? 'warn' : undefined,
              }, item.running ? '运行中' : KIND_LABELS[item.kind])),
            h('div.mm-srow__sub', null,
              h('span', null, item.courseName || '工作区会话'),
              item.updatedAt ? h('span', null, '· ' + item.updatedAt) : null,
              item.online ? h('span', null, '· 在线') : null)),
          h('div.mm-crow__ops', null,
            item.running
              ? h('span.mm-frow__lock', null, '运行锁定')
              : item.kind === 'repair' ? h('span.mm-frow__lock', null, '保留修复记录')
              : item.kind === 'coach' && item.courseSlug && !item.archivedCourse
                ? h('button.mm-storage__op.mm-storage__op--primary', {
                  type: 'button',
                  disabled: busy,
                  onClick: () => handleResetCoach(item),
                }, '重置总控')
                : [
                  h('button.mm-storage__op', {
                    key: 'arch',
                    type: 'button',
                    disabled: busy,
                    onClick: () => handleClean([item.id], 'archive'),
                  }, caps.canArchive ? '归档' : '解绑'),
                  caps.canDelete ? h('button.mm-storage__op.mm-storage__op--danger', {
                    key: 'del',
                    type: 'button',
                    disabled: busy,
                    onClick: () => handleClean([item.id], 'delete'),
                  }, '删除') : null,
                ])))));
}
