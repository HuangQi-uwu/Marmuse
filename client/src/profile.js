import { READER_ROUTES } from './contract.js';
import { textField } from './ui-fields.js';
import { segmentedControl, uiButton } from './ui-controls.js';
import { icon } from './icons.js';
import { panelRequest } from './http.js';
import { SettingEditor } from './course-settings.js';
import { h, useEffect, useRef, useState } from './runtime.js';

const PROFILE_ENDPOINT = READER_ROUTES.profile.path;
const LEARNER_FIELDS = [
  { key: 'name', label: '称呼', singleLine: true, placeholder: '希望被怎么称呼（如昵称或名字）' },
  { key: 'background', label: '身份与教育背景', placeholder: '如：大二计算机专业、转行后端的在职工程师…' },
  { key: 'foundation', label: '已有知识基础', placeholder: '如：熟悉 Python 基础语法，刚接触异步编程…' },
  { key: 'goals', label: '长期学习目标', placeholder: '如：三个月内独立完成后端项目、准备面试…' },
  { key: 'teaching', label: '默认教学偏好', placeholder: '如：先看直观例子再推导公式，避免冗长客套（建课时由总控按需转录入课）…' },
  { key: 'constraints', label: '通用约束与环境', placeholder: '如：Windows 环境、代码优先 TypeScript、术语保留英文原词、少用缩写…' },
];
const KIND_OPTIONS = [
  ['preference', '稳定偏好'],
  ['state', '阶段状态'],
];

async function profileRequest(subject, body, signal) {
  return panelRequest(PROFILE_ENDPOINT + (subject ? '?subject=' + encodeURIComponent(subject) : ''), body, signal, '无法读取个人档案。');
}

const normalizeKey = text => String(text || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

function sortActiveEntries(entries) {
  return entries.slice().sort((a, b) =>
    (Number(!!b.pinned) - Number(!!a.pinned))
    || (Number((b.kind || 'preference') !== 'state') - Number((a.kind || 'preference') !== 'state'))
    || String(b.updated || '').localeCompare(String(a.updated || '')));
}

// 非受控输入 + 仅在空/非空边界切换按钮态：连续打字和中文 IME 组词全程 0 次 React 重渲染。
function MemoryForm({ mode, scopeLabel, initial, busy, onCancel, onSubmit }) {
  const topicRef = useRef(null);
  const textRef = useRef(null);
  const initialCanSave = Boolean((initial?.topic || '').trim() && (initial?.text || '').trim());
  const canSaveRef = useRef(initialCanSave);
  const [canSave, setCanSave] = useState(initialCanSave);
  const [kind, setKind] = useState(initial?.kind === 'state' ? 'state' : 'preference');
  const [pinned, setPinned] = useState(!!initial?.pinned);

  function syncCanSave() {
    const next = Boolean((topicRef.current?.value || '').trim() && (textRef.current?.value || '').trim());
    if (next !== canSaveRef.current) {
      canSaveRef.current = next;
      setCanSave(next);
    }
  }

  return h('div.mm-memory-editor', { role: 'form', 'aria-label': mode === 'create' ? '添加学习记忆' : '编辑学习记忆' },
    mode === 'create' ? h('div.mm-memory-editor__head', null,
      h('strong', null, '添加到「' + scopeLabel + '」'),
      h('span.mm-memory-editor__sub', null, '写一句简明结论，后续对话与制课会自动参考')) : null,
    h('div.mm-memory-editor__row', null,
      h('input.mm-field.mm-memory-editor__topic', {
        ref: topicRef,
        type: 'text',
        defaultValue: initial?.topic || '',
        maxLength: 80,
        disabled: busy,
        placeholder: '主题，如：先看代码示例再推导',
        'aria-label': '记忆主题',
        onInput: syncCanSave,
      }),
      segmentedControl({
        className: 'mm-settings__choices mm-memory-editor__kind',
        label: '记忆类型',
        choices: KIND_OPTIONS,
        selected: kind,
        disabled: busy,
        plain: true,
        onPick: setKind,
      })),
    textField({
      ref: textRef,
      className: 'mm-memory-editor__text',
      rows: 3,
      defaultValue: initial?.text || '',
      maxLength: 1200,
      disabled: busy,
      placeholder: kind === 'state'
        ? '记录当前阶段的卡点或近期状态（30 天后自动降权）…'
        : '记录长期有效的教学偏好或学习习惯…',
      'aria-label': '记忆内容',
      onInput: syncCanSave,
    }),
    h('div.mm-memory-editor__foot', null,
      h('label.mm-memory-editor__pin', null,
        h('input', { type: 'checkbox', checked: pinned, disabled: busy, onChange: event => setPinned(event.target.checked) }),
        h('span', null, '置顶（优先带入上下文）')),
      h('div.mm-memory-editor__actions', null,
        uiButton({ variant: 'ghost', disabled: busy, onClick: onCancel }, '取消'),
        uiButton({
          variant: 'primary',
          disabled: busy || !canSave,
          onClick: () => {
            const topic = (topicRef.current?.value || '').trim();
            const text = (textRef.current?.value || '').trim();
            if (!topic || !text) return;
            onSubmit({ topic, text, kind, pinned });
          },
        }, busy ? '正在保存…' : '保存'))));
}

export function PersonalProfilePage({ subjects = [], workspace, tab, currentSubject = '', onLibraryChange }) {
  const isProfile = tab === 'profile';
  const defaultScope = currentSubject && subjects.some(s => s.slug === currentSubject) ? currentSubject : '';
  const [scope, setScope] = useState(defaultScope);
  const [loaded, setLoaded] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [formSeq, setFormSeq] = useState(0);
  const [editor, setEditor] = useState(null);
  const [creating, setCreating] = useState(false);
  const [editingTopic, setEditingTopic] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const draftRef = useRef(null);
  const baseVersionRef = useRef('');
  const dirtyRef = useRef(false);
  const fieldRefs = useRef({});

  useEffect(() => {
    setCreating(false);
    setEditingTopic('');
    setConfirmDelete('');
    setNotice('');
  }, [tab, scope]);

  // 科目列表变化后若当前选中科目已不存在，自动退回全局。
  const effectiveScope = scope && subjects.some(s => s.slug === scope) ? scope : '';
  const query = isProfile ? '' : effectiveScope;
  const key = workspace + '/' + query;
  const requestKey = useRef('');
  requestKey.current = key;
  const data = loaded?.key === key ? loaded.value : null;
  const setData = value => setLoaded(value ? { key, value } : null);

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError('');
    profileRequest(query, null, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        if (result.workspace !== workspace) throw new Error('工作区已切换，请重新打开个人档案。');
        setData(result);
        if (!dirtyRef.current) {
          draftRef.current = { ...result.profile.values };
          baseVersionRef.current = result.profile.version;
        }
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [workspace, query]);

  async function apply(body, message) {
    const started = key;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await profileRequest(query, { workspace: data.workspace, subject: query, ...body });
      if (requestKey.current !== started) return;
      setData(result);
      if (body.action === 'profile') {
        draftRef.current = { ...result.profile.values };
        baseVersionRef.current = result.profile.version;
        dirtyRef.current = false;
        setDirty(false);
        setFormSeq(n => n + 1);
        onLibraryChange?.();
      }
      if (body.action === 'save') { setCreating(false); setEditingTopic(''); }
      if (body.action === 'delete') setConfirmDelete('');
      if (message) setNotice(message);
    } catch (reason) {
      if (requestKey.current === started) {
        setError(reason.message + (body.action === 'profile' ? ' 当前草稿已保留，可还原后对照新版。' : ''));
      }
    } finally {
      setBusy(false);
    }
  }

  function currentDraft() {
    if (!draftRef.current && data) {
      draftRef.current = { ...data.profile.values };
      baseVersionRef.current = data.profile.version;
    }
    return draftRef.current || data?.profile.values || {};
  }

  function syncDirty(nextValues) {
    if (!data) return;
    const nextDirty = LEARNER_FIELDS.some(f => (nextValues[f.key] ?? '') !== (data.profile.values[f.key] ?? ''));
    if (nextDirty !== dirtyRef.current) {
      dirtyRef.current = nextDirty;
      setDirty(nextDirty);
    }
  }

  // 个人资料同样走非受控输入：仅在「未修改 ↔ 已修改」状态切换瞬间触发一次重渲染。
  function onProfileInput(field, value) {
    if (!data) return;
    const next = currentDraft();
    if (!baseVersionRef.current) baseVersionRef.current = data.profile.version;
    next[field] = value;
    syncDirty(next);
    if (notice) setNotice('');
  }

  function revertProfile() {
    if (!data) return;
    draftRef.current = { ...data.profile.values };
    baseVersionRef.current = data.profile.version;
    dirtyRef.current = false;
    setDirty(false);
    setNotice('');
    setFormSeq(n => n + 1);
  }

  if (isProfile) {
    const initialValues = dirty && draftRef.current ? draftRef.current : (data?.profile.values || {});
    const conflict = !!(dirty && data && baseVersionRef.current && baseVersionRef.current !== data.profile.version);
    const formKey = (data?.profile.version || 'empty') + ':' + formSeq;
    return h('div.mm-wrap.mm-profile', null,
      h('div.mm-profile-head', null,
        h('h1', null, '个人资料')),
      h('p.mm-settings__hint', null, '仅由你手动保存，AI 只读不改，优先于学习记忆生效。未填写项保持未知。'),
      error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
      notice ? h('p.mm-profile-banner.mm-profile-banner--ok', { role: 'status' }, notice) : null,
      !data && !error ? h('p.mm-settings__hint', { role: 'status' }, '正在读取个人资料…') : null,
      data ? h('section', null,
        h('div.mm-pref-list.mm-profile-list', { key: formKey }, LEARNER_FIELDS.map(field =>
          h('div.mm-profile-field', { key: field.key },
            h('div.mm-profile-field__head', null,
              h('label', { htmlFor: 'mm-profile-' + field.key }, field.label),
              !field.singleLine ? uiButton({
                variant: 'ghost',
                className: 'mm-profile-field__expand',
                disabled: busy,
                'aria-label': '放大编辑' + field.label,
                'aria-haspopup': 'dialog',
                onClick: () => {
                  const snapshot = { ...currentDraft() };
                  setEditor({
                    field: field.key, label: field.label, text: snapshot[field.key] || '',
                    version: baseVersionRef.current || data.profile.version,
                  });
                },
              }, '展开编辑') : null),
            field.singleLine
              ? h('input.mm-field.mm-profile-field__input', {
                id: 'mm-profile-' + field.key,
                ref: el => { fieldRefs.current[field.key] = el; },
                type: 'text',
                defaultValue: initialValues[field.key] || '',
                maxLength: 3000,
                disabled: busy,
                placeholder: field.placeholder,
                onInput: event => onProfileInput(field.key, event.target.value),
              })
              : textField({
                id: 'mm-profile-' + field.key,
                ref: el => { fieldRefs.current[field.key] = el; },
                rows: 2,
                defaultValue: initialValues[field.key] || '',
                maxLength: 3000,
                disabled: busy,
                placeholder: field.placeholder,
                onInput: event => onProfileInput(field.key, event.target.value),
              })))),
        editor ? h(SettingEditor, {
          label: editor.label,
          text: editor.text,
          maxLength: 3000,
          onCancel: () => setEditor(null),
          onApply: text => {
            const next = currentDraft();
            baseVersionRef.current = editor.version;
            next[editor.field] = text;
            const input = fieldRefs.current[editor.field];
            if (input) input.value = text;
            syncDirty(next);
            setNotice('');
            setEditor(null);
          },
        }) : null,
        conflict ? h('details.mm-profile-conflict', { open: true },
          h('summary', null, '资料已有新版，请核对后还原再编辑'),
          ...LEARNER_FIELDS.map(field => h('p', { key: field.key }, field.label + '：' + (data.profile.values[field.key] || '未填写')))) : null,
        h('div.mm-profile-footer', null,
          h('span.mm-profile-footer__state', null, dirty ? '有未保存的修改' : data.profile.saved ? '已同步到本地档案' : '尚未保存'),
          h('div.mm-profile-footer__actions', null,
            dirty ? uiButton({
              variant: 'ghost',
              disabled: busy,
              onClick: revertProfile,
            }, '还原修改') : null,
            uiButton({
              variant: 'primary',
              disabled: busy || !dirty || conflict,
              onClick: () => apply({
                action: 'profile',
                values: { ...currentDraft() },
                expectedVersion: baseVersionRef.current || data.profile.version,
              }, '个人资料已保存。'),
            }, busy ? '正在保存…' : '保存资料')))) : null);
  }

  const scopeName = effectiveScope
    ? (subjects.find(s => s.slug === effectiveScope)?.name || effectiveScope)
    : '全局跨科';
  const rejected = data?.controls.rejected || [];
  const entries = data?.observations.entries || [];
  const rejectedMatch = entry => rejected.find(item =>
    normalizeKey(item.topic) === normalizeKey(entry.topic)
    || normalizeKey(item.text) === normalizeKey(entry.text));

  const activeEntries = sortActiveEntries(entries.filter(entry => entry.active && !rejectedMatch(entry)));
  const inactiveEntries = entries.filter(entry => !entry.active || !!rejectedMatch(entry));
  const coveredRejected = new Set(inactiveEntries.map(entry => rejectedMatch(entry)?.topic).filter(Boolean));
  const standaloneRejected = rejected.filter(item => !coveredRejected.has(item.topic));
  const archiveCount = inactiveEntries.length + standaloneRejected.length;

  const isGlobalPaused = !!data?.globalPaused;
  const isPaused = !!data?.controls.paused;
  const effectivePaused = isPaused || isGlobalPaused;
  const pausedByGlobalOnly = !!effectiveScope && isGlobalPaused && !isPaused;
  const compactScopeChoices = subjects.length <= 3
    ? [['', '全局'], ...subjects.map(s => [s.slug, s.name])]
    : [['', '全局'], ['__subject__', '按科目']];

  return h('div.mm-wrap.mm-profile', null,
    h('div.mm-profile-head', null,
      h('h1', null, '学习记忆'),
      data ? uiButton({
        variant: 'primary',
        disabled: busy || creating,
        onClick: () => { setCreating(true); setEditingTopic(''); setConfirmDelete(''); setNotice(''); },
      }, icon('plus', 14), '添加记忆') : null),
    h('p.mm-settings__hint', null, '稳定偏好长期生效，阶段状态按当前章节相关性自动带入；你可以随时新增、改写、置顶或删除。'),

    h('section.mm-pref-list.mm-memory-controls', null,
      h('div.mm-settings__card', null,
        h('strong', null, '记忆范围'),
        h('div.mm-memory-scope', null,
          segmentedControl({
            className: 'mm-settings__choices',
            label: '记忆范围',
            choices: compactScopeChoices,
            selected: subjects.length <= 3 ? effectiveScope : (effectiveScope ? '__subject__' : ''),
            disabled: busy,
            plain: true,
            onPick: next => {
              if (next === '__subject__') setScope(effectiveScope || currentSubject || subjects[0]?.slug || '');
              else setScope(next);
            },
          }),
          subjects.length > 3 && effectiveScope ? h('select.mm-memory-select', {
            value: effectiveScope,
            disabled: busy,
            'aria-label': '选择科目',
            onChange: event => setScope(event.target.value),
          }, ...subjects.map(subject => h('option', { key: subject.slug, value: subject.slug }, subject.name))) : null)),
      data ? h('div.mm-settings__card', null,
        h('div.mm-memory-status', null,
          h('strong', null, effectiveScope ? '本科目记忆' : '全局学习记忆'),
          h('span.mm-memory-pill', { 'data-tone': effectivePaused ? 'muted' : 'ok' },
            pausedByGlobalOnly ? '全局已暂停' : isPaused ? '已暂停' : '启用中')),
        segmentedControl({
          className: 'mm-settings__choices',
          label: '记忆开关',
          choices: [['on', '启用'], ['off', '暂停']],
          selected: isPaused ? 'off' : 'on',
          disabled: busy || pausedByGlobalOnly,
          plain: true,
          onPick: value => {
            const nextPaused = value === 'off';
            if (nextPaused === isPaused) return;
            apply(
              { action: 'pause', paused: nextPaused, expectedVersion: data.controls.version },
              nextPaused ? '已暂停采用和自动更新。' : '已恢复记忆采用与更新。',
            );
          },
        }),
        pausedByGlobalOnly ? h('p.mm-settings__desc', null, '全局学习记忆当前已暂停；恢复全局后，本科目记忆才会生效。') : null) : null),

    error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
    notice ? h('p.mm-profile-banner.mm-profile-banner--ok', { role: 'status' }, notice) : null,
    !data && !error ? h('p.mm-settings__hint', { role: 'status' }, '正在读取学习记忆…') : null,

    data && creating ? h(MemoryForm, {
      key: 'create-' + query,
      mode: 'create',
      scopeLabel: scopeName,
      busy,
      onCancel: () => setCreating(false),
      onSubmit: form => apply({
        action: 'save',
        ...form,
        memoryVersion: data.observations.version,
      }, '记忆已保存。'),
    }) : null,

    data && !activeEntries.length && !creating ? h('div.mm-memory-empty', null,
      h('p.mm-memory-empty__title', null, '「' + scopeName + '」还没有生效的学习记忆'),
      h('p.mm-memory-empty__desc', null, '你可以直接手动添加偏好或卡点，也可以在学习对话与复盘中逐步积累。'),
      uiButton({
        disabled: busy,
        onClick: () => { setCreating(true); setNotice(''); },
      }, icon('plus', 14), '添加第一条记忆')) : null,

    data && activeEntries.length ? h('div.mm-memory-list', null, activeEntries.map(entry => {
      const kind = entry.kind === 'state' ? 'state' : 'preference';
      const isEditing = editingTopic === entry.topic;
      const isConfirming = confirmDelete === entry.topic;
      const isUserAuthor = entry.author === 'user';
      const hasDetails = (entry.evidence && entry.evidence.length > 0) || (entry.history && entry.history.length > 0);
      return h('article.mm-memory-card', {
        key: entry.topic,
        'data-pinned': entry.pinned ? 'true' : undefined,
      },
      isEditing
        ? h(MemoryForm, {
          key: 'edit-' + entry.topic,
          mode: 'edit',
          scopeLabel: scopeName,
          initial: entry,
          busy,
          onCancel: () => setEditingTopic(''),
          onSubmit: form => apply({
            action: 'save',
            originalTopic: entry.topic,
            ...form,
            memoryVersion: data.observations.version,
          }, '记忆已更新。'),
        })
        : [
          h('div.mm-memory-card__head', { key: 'head' },
            h('div.mm-memory-card__title', null,
              h('h3', null, entry.topic),
              entry.pinned ? h('span.mm-memory-pill', { 'data-tone': 'accent' }, '置顶') : null,
              h('span.mm-memory-pill', { 'data-tone': kind === 'state' ? 'warn' : 'muted' }, kind === 'state' ? '状态' : '偏好')),
            h('div.mm-memory-card__ops', null,
              uiButton({
                variant: 'ghost',
                className: 'mm-memory-op',
                disabled: busy,
                'aria-pressed': !!entry.pinned,
                title: entry.pinned ? '取消置顶' : '置顶（优先带入上下文）',
                'aria-label': (entry.pinned ? '取消置顶 ' : '置顶 ') + entry.topic,
                onClick: () => apply({
                  action: 'pin',
                  topic: entry.topic,
                  pinned: !entry.pinned,
                  memoryVersion: data.observations.version,
                }, entry.pinned ? '已取消置顶。' : '已置顶，将优先带入上下文。'),
              }, icon('pin', 14)),
              uiButton({
                variant: 'ghost',
                className: 'mm-memory-op',
                disabled: busy,
                title: '编辑',
                'aria-label': '编辑 ' + entry.topic,
                onClick: () => { setEditingTopic(entry.topic); setCreating(false); setConfirmDelete(''); },
              }, icon('edit', 14)),
              uiButton({
                variant: 'ghost',
                className: 'mm-memory-op mm-memory-op--danger',
                disabled: busy,
                title: '删除',
                'aria-label': '删除 ' + entry.topic,
                onClick: () => setConfirmDelete(isConfirming ? '' : entry.topic),
              }, icon('trash', 14)))),
          h('p.mm-memory-card__text', { key: 'text' }, entry.text),
          h('div.mm-memory-card__foot', { key: 'foot' },
            h('span.mm-memory-card__meta', null,
              (isUserAuthor ? '手动添加' : 'AI 观察') + ' · ' + String(entry.updated || '').slice(0, 10))),
          hasDetails ? h('details.mm-memory-card__details', { key: 'details' },
            h('summary', null, '查看依据与修改记录'),
            ...(entry.evidence || []).map((evidence, index) => h('div.mm-memory-evidence', { key: 'e-' + index },
              h('span.mm-memory-card__meta', null, [evidence.subject, evidence.source].filter(Boolean).join(' · ')),
              h('blockquote', null, evidence.quote))),
            ...(entry.history || []).map((old, index) => h('p.mm-memory-card__meta', { key: 'h-' + index },
              '历史 · ' + String(old.updated || '').slice(0, 10) + '：' + old.text))) : null,
          isConfirming ? h('div.mm-memory-confirm', { key: 'confirm', role: 'group', 'aria-label': '确认删除记忆' },
            h('span', null, isUserAuthor ? '确定删除这条记忆吗？' : '删除这条 AI 观察，还是同时屏蔽同主题防止再次写入？'),
            h('div.mm-memory-confirm__actions', null,
              uiButton({
                variant: 'primary',
                disabled: busy,
                onClick: () => apply({
                  action: 'delete',
                  topic: entry.topic,
                  memoryVersion: data.observations.version,
                }, '记忆已删除。'),
              }, isUserAuthor ? '确认删除' : '仅删除'),
              !isUserAuthor ? uiButton({
                disabled: busy,
                onClick: () => apply({
                  action: 'delete',
                  topic: entry.topic,
                  alsoReject: true,
                  memoryVersion: data.observations.version,
                  expectedVersion: data.controls.version,
                }, '已删除并屏蔽同主题。'),
              }, '删除并屏蔽') : null,
              uiButton({ variant: 'ghost', disabled: busy, onClick: () => setConfirmDelete('') }, '取消'))) : null,
        ]);
    })) : null,

    data && archiveCount > 0 ? h('details.mm-memory-archive', null,
      h('summary', null, '已停用或屏蔽（' + archiveCount + '）'),
      h('div.mm-memory-archive__list', null,
        ...inactiveEntries.map(entry => {
          const matched = rejectedMatch(entry);
          return h('div.mm-memory-archive__item', { key: 'in-' + entry.topic },
            h('div.mm-memory-archive__info', null,
              h('strong', null, entry.topic),
              h('span.mm-memory-pill', { 'data-tone': 'muted' }, matched ? '已屏蔽' : '已停用'),
              h('p', null, entry.text)),
            h('div.mm-memory-archive__ops', null,
              uiButton({
                variant: 'ghost',
                disabled: busy,
                onClick: () => apply(
                  matched && entry.active
                    ? { action: 'restore', topic: matched.topic, expectedVersion: data.controls.version }
                    : { action: 'reactivate', topic: entry.topic, memoryVersion: data.observations.version },
                  '已恢复生效。',
                ),
              }, '恢复'),
              uiButton({
                variant: 'ghost',
                disabled: busy,
                onClick: () => apply({
                  action: 'delete',
                  topic: entry.topic,
                  clearRejected: true,
                  memoryVersion: data.observations.version,
                  expectedVersion: data.controls.version,
                }, '已彻底移除。'),
              }, '清除')));
        }),
        ...standaloneRejected.map(item => h('div.mm-memory-archive__item', { key: 'rej-' + item.topic },
          h('div.mm-memory-archive__info', null,
            h('strong', null, item.topic),
            h('span.mm-memory-pill', { 'data-tone': 'muted' }, '已屏蔽主题'),
            h('p', null, item.text)),
          h('div.mm-memory-archive__ops', null,
            uiButton({
              variant: 'ghost',
              disabled: busy,
              onClick: () => apply({ action: 'restore', topic: item.topic, expectedVersion: data.controls.version }, '已解除屏蔽。'),
            }, '解除屏蔽')))))) : null);
}
