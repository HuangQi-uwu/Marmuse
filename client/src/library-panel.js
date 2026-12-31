import { copyTextToClipboard } from './clipboard.js';
import { readerHost } from './reader-host.js';
import { icon } from './icons.js';
import { h, useEffect, useState } from './runtime.js';
import { uiButton } from './ui-controls.js';
import { workspaceRequest } from './storage-api.js';

function folderSlugFromName(name) {
  const cleaned = String(name || '').trim().replace(/[<>:"/\\|?*\u0000-\u001f]+/gu, '').replace(/\s+/g, '-');
  return cleaned.slice(0, 60) || 'new-library';
}

function joinLibraryPath(parent, leaf) {
  const base = String(parent || '').trim();
  if (!base) return '';
  const sep = base.includes('\\') ? '\\' : '/';
  return base.replace(/[\\/]+$/, '') + sep + leaf;
}

function formatShortDate(iso) {
  if (!iso) return '';
  const text = String(iso);
  return text.length >= 10 ? text.slice(0, 10) : text;
}

function LibraryManager({ workspace, pendingWrites, onLibraryChange, onNotice }) {
  const [meta, setMeta] = useState(null);
  const [editingName, setEditingName] = useState(false);
  const [editDraft, setEditDraft] = useState('');
  const [drawer, setDrawer] = useState('');
  const [newName, setNewName] = useState('');
  const [customPathOpen, setCustomPathOpen] = useState(false);
  const [newPathOverride, setNewPathOverride] = useState('');
  const [openPath, setOpenPath] = useState('');
  const [probe, setProbe] = useState(null);
  const [probing, setProbing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [confirmForgetPath, setConfirmForgetPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pickerReady = readerHost().canPick?.();

  const load = () => {
    setRegistering(false);
    workspaceRequest()
      .then((data) => { setMeta(data); })
      .catch((reason) => setError(reason.message));
  };
  useEffect(() => { load(); }, [workspace]);

  // 打开目录抽屉内的实时路径探测（带轻量防抖）
  useEffect(() => {
    if (drawer !== 'open') { setProbe(null); setProbing(false); return undefined; }
    const trimmed = openPath.trim();
    if (!trimmed) { setProbe(null); setProbing(false); return undefined; }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setProbing(true);
      workspaceRequest({ action: 'inspect', path: trimmed }, ctrl.signal)
        .then((res) => { if (!ctrl.signal.aborted) setProbe(res.probe || null); })
        .catch((reason) => { if (!ctrl.signal.aborted) setProbe({ invalid: true, message: reason.message }); })
        .finally(() => { if (!ctrl.signal.aborted) setProbing(false); });
    }, 240);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [drawer, openPath]);

  const computedNewPath = customPathOpen && newPathOverride.trim()
    ? newPathOverride.trim()
    : joinLibraryPath(meta?.defaultParent || '', folderSlugFromName(newName));

  function openDrawer(kind) {
    setError('');
    setNotice('');
    setConfirmForgetPath('');
    setDrawer((prev) => {
      const next = prev === kind ? '' : kind;
      if (next === 'create') {
        setNewName('');
        setCustomPathOpen(false);
        setNewPathOverride('');
      }
      if (next === 'open') {
        setOpenPath('');
        setProbe(null);
      }
      return next;
    });
  }

  async function browseFor(target) {
    if (busy || picking || !pickerReady) return;
    setPicking(true);
    setError('');
    try {
      const result = await readerHost().pick();
      const picked = typeof result === 'string' ? result : result?.path;
      if (typeof picked === 'string' && picked.trim()) {
        const clean = picked.trim();
        if (target === 'open') setOpenPath(clean);
        else { setCustomPathOpen(true); setNewPathOverride(clean); }
      }
    } catch (reason) {
      const message = String(reason?.message || reason);
      if (!/cancel|取消/iu.test(message)) setError('打开目录选择器失败：' + message);
    } finally {
      setPicking(false);
    }
  }

  async function act(body, success, { refreshLibrary = true, closeDrawer = false } = {}) {
    if (busy) return;
    if (pendingWrites && ['leave', 'create', 'switch'].includes(body.action)) {
      setError('正在保存学习记录，请稍后再试。');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const data = await workspaceRequest({ workspace: meta?.workspace, ...body });
      setMeta(data);
      setRegistering(false);
      setEditingName(false);
      setConfirmForgetPath('');
      if (closeDrawer) {
        setDrawer('');
        setNewName('');
        setCustomPathOpen(false);
        setNewPathOverride('');
        setOpenPath('');
        setProbe(null);
      }
      setNotice(success);
      onNotice?.(success);
      if (refreshLibrary) onLibraryChange?.();
    } catch (reason) {
      if (body.action === 'enter') load();
      setError(reason.message);
    } finally { setBusy(false); }
  }

  function startRename() {
    if (!meta?.initialized) return;
    setEditDraft(meta.name || '栖白书库');
    setEditingName(true);
    setError('');
  }

  function saveRename() {
    const next = editDraft.trim();
    if (!next || next === meta?.name) { setEditingName(false); return; }
    void act({ action: 'rename', name: next }, '已将当前书库改名为「' + next + '」。');
  }

  async function copyCurrentPath() {
    if (!meta?.workspace) return;
    setCopied(false);
    if (!await copyTextToClipboard(meta.workspace)) {
      setError('复制失败，请手动复制书库路径。');
      return;
    }
    setError('');
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    onNotice?.('已复制书库路径');
  }

  const libraries = Array.isArray(meta?.libraries) ? meta.libraries : [];
  const connection = meta?.connected === false ? (meta.occupied ? '另一端占用' : '已选择，未进入') : '已进入';
  const createdDate = formatShortDate(meta?.createdAt);
  const canOpenSubmit = !busy && !probing && !!probe && !probe.invalid && probe.initialized && !probe.current;
  const canCreateSubmit = !busy && !!newName.trim() && !!computedNewPath.trim();

  const heroMetaParts = meta?.initialized ? [
    meta.courseCount > 0 ? meta.courseCount + ' 门在学课程' : '空白书库 · 尚未新建课程',
    meta.archivedCount > 0 ? meta.archivedCount + ' 册已归档' : '',
    createdDate ? '创建于 ' + createdDate : '',
  ].filter(Boolean) : [];

  return h('div', { 'data-proto': 'library-manager' },
    error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
    notice ? h('p.mm-profile-banner.mm-profile-banner--ok', { role: 'status' }, notice) : null,

    // 1. 当前书库 Hero 卡（单一路径 + 行内改名 + 坏态引导）
    meta?.initialized
      ? h('section.mm-lib-hero', null,
        h('div.mm-lib-hero__top', null,
          h('div.mm-lib-emblem', { 'aria-hidden': true }, icon('library', 20)),
          h('div.mm-lib-hero__main', null,
            h('div.mm-lib-hero__kicker', null, h('i.mm-lib-dot'), connection),
            h('div.mm-lib-hero__titlerow', null,
              editingName
                ? h('div.mm-lib-hero__editrow', null,
                  h('input.mm-field', {
                    value: editDraft, disabled: busy, maxLength: 80, autoFocus: true,
                    'aria-label': '书库名称',
                    onChange: (e) => setEditDraft(e.target.value),
                    onKeyDown: (e) => {
                      if (e.key === 'Enter') saveRename();
                      if (e.key === 'Escape') setEditingName(false);
                    },
                  }),
                  uiButton({ variant: 'primary', disabled: busy || !editDraft.trim(), onClick: saveRename }, '保存'),
                  uiButton({ variant: 'ghost', disabled: busy, onClick: () => setEditingName(false) }, '取消'))
                : [
                  h('h2.mm-lib-hero__name', { key: 'n', title: meta.name }, meta.name),
                  h('button.mm-lib-iconbtn', {
                    key: 'e', type: 'button', title: '修改书库名称', 'aria-label': '修改书库名称',
                    disabled: busy || meta.connected === false, onClick: startRename,
                  }, icon('edit', 14)),
                ]),
            h('div.mm-lib-hero__meta', null,
              heroMetaParts.flatMap((part, idx) => idx === 0
                ? [h('span', { key: 'p' + idx }, part)]
                : [h('span.mm-lib-hero__sep', { key: 's' + idx, 'aria-hidden': true }, '·'), h('span', { key: 'p' + idx }, part)])))),
        h('div.mm-lib-hero__pathbar', null,
          h('span.mm-lib-hero__path', { title: meta.workspace }, meta.workspace),
          typeof meta.connected === 'boolean' && uiButton({ variant: 'ghost', disabled: busy,
            onClick: () => act({ action: meta.connected ? 'leave' : 'enter', workspace: meta.workspace },
              meta.connected ? '已退出书库。' : '已进入书库。') }, meta.connected ? '退出书库' : '进入书库'),
          uiButton({ variant: 'ghost', onClick: copyCurrentPath }, icon('copy', 13), copied ? '已复制' : '复制路径')))
      : h('section.mm-lib-hero.mm-lib-hero--broken', null,
        h('div.mm-lib-hero__top', null,
          h('div.mm-lib-emblem', { 'aria-hidden': true }, icon('library', 20)),
          h('div.mm-lib-hero__main', null,
            h('div.mm-lib-hero__kicker', null, h('i.mm-lib-dot'), '当前未连接可用书库'),
            h('h2.mm-lib-hero__name', null, '尚未选择有效书库目录'),
            h('div.mm-lib-hero__meta', null,
              meta?.workspace ? '原配置路径不可用：' + meta.workspace : '可从下方直接切回已有书库，或打开本地目录、新建书库。')))),

    meta?.libraryProtocol && h('div.mm-settings__hint', null,
      [meta.pluginVersion && '插件 v' + meta.pluginVersion, '本端支持书库协议 ' + meta.libraryProtocol, '锁协议 ' + meta.lockProtocol].filter(Boolean).join(' · '),
      meta.connected && !meta.registered && (registering
        ? h('div', null, '仅向 library.json 补充协议编号，未升级的旧插件仍无法互斥。',
          uiButton({ disabled: busy, onClick: () => act({ action: 'register-protocol', confirm: true }, '已登记协议。', { refreshLibrary: false }) }, '确认登记'),
          uiButton({ disabled: busy, onClick: () => setRegistering(false) }, '取消'))
        : uiButton({ disabled: busy, onClick: () => setRegistering(true) }, '登记旧书库协议'))),

    // 2. 我的书库 + 快捷动作栏（无论当前是否初始化，都始终可打开/新建）
    h('div.mm-lib-sechead', null,
      h('h2', null, '我的书库'),
      h('div.mm-lib-sechead__ops', null,
        uiButton({ disabled: busy, onClick: () => openDrawer('open') }, icon('folder', 14), '打开目录…'),
        uiButton({ variant: 'primary', disabled: busy, onClick: () => openDrawer('create') }, icon('plus', 14), '新建书库'))),

    // 抽屉 A：新建空白书库
    drawer === 'create' ? h('section.mm-lib-drawer', null,
      h('div.mm-lib-drawer__head', null,
        h('h3', null, '新建空白书库'),
        h('button.mm-lib-iconbtn', { type: 'button', title: '关闭', 'aria-label': '关闭', onClick: () => openDrawer('create') }, icon('close', 14))),
      h('div.mm-lib-field', null,
        h('label', { htmlFor: 'mm-lib-create-name' }, '书库名称'),
        h('input.mm-field', {
          id: 'mm-lib-create-name', value: newName, disabled: busy, maxLength: 80, autoFocus: true,
          placeholder: '例如：机器学习专项、2026 备考书房',
          onChange: (e) => setNewName(e.target.value),
          onKeyDown: (e) => {
            if (e.key === 'Enter' && canCreateSubmit) {
              void act({ action: 'create', path: computedNewPath.trim(), name: newName.trim() }, '已创建并切换到新书库。', { closeDrawer: true });
            }
          },
        })),
      h('div.mm-lib-preview', null,
        h('span', null, '存放位置：', h('code', null, computedNewPath || '请先输入路径')),
        h('button.mm-lib-link', {
          type: 'button', onClick: () => {
            if (!customPathOpen && !newPathOverride) setNewPathOverride(computedNewPath);
            setCustomPathOpen((v) => !v);
          },
        }, customPathOpen ? '收起自定义路径' : '更改位置')),
      customPathOpen ? h('div.mm-lib-field', null,
        h('label', { htmlFor: 'mm-lib-create-path' }, '自定义空目录路径'),
        h('div.mm-lib-pathrow', null,
          h('input.mm-field.mm-num', {
            id: 'mm-lib-create-path', value: newPathOverride, disabled: busy,
            placeholder: '输入新的绝对目录路径或空目录',
            onChange: (e) => setNewPathOverride(e.target.value),
          }),
          pickerReady ? uiButton({ disabled: busy || picking, onClick: () => void browseFor('create') }, picking ? '选择中…' : '浏览…') : null)) : null,
      h('div.mm-lib-drawer__foot', null,
        h('span.mm-lib-drawer__note', null, '创建后保持空白书架，可随时从书架立册或导入课程包。'),
        h('div.mm-lib-drawer__btns', null,
          uiButton({ variant: 'ghost', disabled: busy, onClick: () => openDrawer('create') }, '取消'),
          uiButton({
            variant: 'primary', busy, disabled: !canCreateSubmit,
            onClick: () => void act({ action: 'create', path: computedNewPath.trim(), name: newName.trim() }, '已创建并切换到新书库。', { closeDrawer: true }),
          }, busy ? '正在创建…' : '创建并切换')))) : null,

    // 抽屉 B：打开已有本地书库（带实时探测预览）
    drawer === 'open' ? h('section.mm-lib-drawer', null,
      h('div.mm-lib-drawer__head', null,
        h('h3', null, '打开本地已有书库'),
        h('button.mm-lib-iconbtn', { type: 'button', title: '关闭', 'aria-label': '关闭', onClick: () => openDrawer('open') }, icon('close', 14))),
      h('div.mm-lib-field', null,
        h('label', { htmlFor: 'mm-lib-open-path' }, '本地目录路径'),
        h('div.mm-lib-pathrow', null,
          h('input.mm-field.mm-num', {
            id: 'mm-lib-open-path', value: openPath, disabled: busy, autoFocus: true,
            placeholder: pickerReady ? '选择或粘贴包含 .learning/subjects 的文件夹路径' : '请粘贴书库的绝对路径',
            onChange: (e) => setOpenPath(e.target.value),
            onKeyDown: (e) => {
              if (e.key === 'Enter' && canOpenSubmit) {
                void act({ action: 'switch', path: openPath.trim() }, '已切换至书库「' + (probe?.name || '栖白书库') + '」。', { closeDrawer: true });
              }
            },
          }),
          pickerReady ? uiButton({ disabled: busy || picking, onClick: () => void browseFor('open') }, picking ? '选择中…' : '浏览…') : null)),
      probing ? h('div.mm-lib-probe', null, '正在检查目录…')
        : probe ? h('div', {
          className: 'mm-lib-probe' + (probe.initialized && !probe.current ? ' mm-lib-probe--ok' : !probe.current ? ' mm-lib-probe--warn' : ''),
        },
        probe.invalid ? (probe.message || '请输入完整的本地绝对路径。')
          : probe.current ? '所选书库 · ' + connection
            : probe.initialized ? '识别到书库「' + probe.name + '」· ' + (probe.courseCount > 0 ? '含 ' + probe.courseCount + ' 门课' : '空白书库')
              : probe.exists ? '该目录不是 Marmuse 书库（未找到 .learning/subjects）。'
                : '找不到这个目录，请确认路径是否正确。') : null,
      h('div.mm-lib-drawer__foot', null,
        h('span.mm-lib-drawer__note', null, '不会改动目录内原有的课件与学习记录。'),
        h('div.mm-lib-drawer__btns', null,
          uiButton({ variant: 'ghost', disabled: busy, onClick: () => openDrawer('open') }, '取消'),
          uiButton({
            variant: 'primary', busy, disabled: !canOpenSubmit,
            onClick: () => void act({ action: 'switch', path: openPath.trim() }, '已切换至书库「' + (probe?.name || '栖白书库') + '」。', { closeDrawer: true }),
          }, busy ? '正在切换…' : '打开并切换')))) : null,

    // 3. 我的书库列表（一键切换 + 失效目录提示 + 仅从列表移除）
    libraries.length === 0
      ? h('div.mm-memory-empty', null, h('p.mm-memory-empty__desc', null, '还没有已记录的书库。点击上方「新建书库」或「打开目录…」即可开始。'))
      : h('section.mm-storage-card', null,
        libraries.map((lib) => {
          const isActive = !!lib.current && !!lib.initialized;
          const isMissing = !lib.initialized;
          const rowCls = 'mm-lib-row' + (isActive ? ' mm-lib-row--active' : '') + (isMissing ? ' mm-lib-row--missing' : '');
          return h('div', { key: lib.path, className: rowCls },
            h('div.mm-lib-row__left', null,
              h('i.mm-lib-spine'),
              h('div.mm-lib-row__info', null,
                h('div.mm-lib-row__titleline', null,
                  h('span.mm-lib-row__name', null, lib.name),
                  isMissing
                    ? h('span.mm-memory-pill', { 'data-tone': 'warn' }, lib.exists ? '目录未初始化' : '目录已移动或不存在')
                    : h('span.mm-memory-pill', null, lib.courseCount > 0 ? lib.courseCount + ' 门课' : '空白')),
                h('div.mm-lib-row__path', { title: lib.path }, lib.path))),
            h('div.mm-lib-row__ops', null,
              isActive
                ? h('span.mm-memory-pill', { 'data-tone': meta.connected === false ? 'warn' : 'accent' }, connection)
                : confirmForgetPath === lib.path
                  ? h('span.mm-frow__confirm', null,
                    uiButton({
                      className: 'mm-btn--danger-ghost', disabled: busy,
                      onClick: () => void act({ action: 'forget', path: lib.path }, '已从列表移除「' + lib.name + '」（未删除本地文件）。', { refreshLibrary: false }),
                    }, '确认移除'),
                    uiButton({ variant: 'ghost', disabled: busy, onClick: () => setConfirmForgetPath('') }, '取消'))
                  : isMissing
                    ? uiButton({ variant: 'ghost', disabled: busy, onClick: () => setConfirmForgetPath(lib.path) }, '移除记录')
                    : [
                      uiButton({ key: 'sw', disabled: busy, onClick: () => void act({ action: 'switch', path: lib.path }, '已切换至书库「' + lib.name + '」。') }, '切换'),
                      h('button.mm-lib-iconbtn.mm-lib-iconbtn--danger', {
                        key: 'rm', type: 'button', disabled: busy,
                        title: '从列表移除（不删本地文件）', 'aria-label': '从列表移除',
                        onClick: () => setConfirmForgetPath(lib.path),
                      }, icon('close', 14)),
                    ]));
        })));
}

export function LibraryPanel({ workspace, pendingWrites, onLibraryChange, onNotice }) {
  return h('div.mm-storage', { 'data-proto': 'library-panel' },
    h('h1', null, '书库'),
    h('p.mm-settings__hint', null, '每个书库是独立的本地学习目录，课程、进度、批注与资料彼此隔离。'),
    h(LibraryManager, { workspace, pendingWrites, onLibraryChange, onNotice }));
}
