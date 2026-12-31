import { RAIL_BY_ACTION, railAvailable } from './rail-config.js';
import { teachingAvailable } from './reader-host.js';
import { PaletteGrid, PaperTexturePicker } from './appearance.js';
import { useSettingsDialog } from './ui-dialog.js';
import { segmentedControl } from './ui-controls.js';
import { icon } from './icons.js';
import { composingKey } from './keyboard.js';
import { h, useEffect, useRef, useState } from './runtime.js';
import { PersonalProfilePage } from './profile.js';
import { QA_HINT_DESCRIPTIONS, QA_HINT_OPTIONS, QA_WEB_DESCRIPTIONS, QA_WEB_OPTIONS } from './qa-options.js';
import { QaDefaultsPanel } from './qa-settings-ui.js';
import { SavesPanel } from './saves-panel.js';
import { LibraryPanel } from './library-panel.js';
import { StoragePanel } from './storage-manager.js';
import { UsagePanel } from './usage-manager.js';
import { SessionsPanel } from './sessions-manager.js';
import { RepairPanel } from './repair.js';
import { READER_KEYS, RAIL_KEYS, KEY_ACTIONS, DEFAULT_BINDINGS, keyLabel, keyCombo, isReaderField } from './key-bindings.js';

export function SettingsDialog({
  font, onFont, prefs, subjects, unreadable = [], workspace, currentSubject = '',
  initialPage = 'appearance', initialStorageDetail = null, intentSeq = 0,
  onRestored, pendingWrites, onLibraryChange, onCourseGone, onNotice, onClosed,
}) {
  const dialog = useSettingsDialog();
  const backdropDown = useRef(false);
  const [page, setPage] = useState(initialPage || 'appearance');
  const [recording, record] = useState('');
  const [error, warn] = useState('');
  useEffect(() => { if (intentSeq > 0 && initialPage) setPage(initialPage); }, [intentSeq]);
  const { qaHint = 'guided', onQaHint, qaWeb = 'off', onQaWeb, keys, onKeys } = prefs;
  const [writing, setWriting] = useState(false);
  const close = () => { if (writing) return; prefs.setOpen(false); onClosed?.(); };
  const handleKey = e => {
    if (composingKey(e) || (!recording && e.key !== 'Escape' && isReaderField(e.target))) return;
    if (e.target.closest('dialog') !== dialog.current) return;
    const combo = keyCombo(e);
    if (recording && combo === 'Escape' && recording !== 'close') {
      e.preventDefault();
      e.stopPropagation();
      record('');
      warn('');
      return;
    }
    if (!recording && combo !== keys.close && e.key !== 'Escape') return;
    if (e.key === 'Tab') { record(''); return; }
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (!recording) { close(); return; }
    if (!combo) return;
    if (combo === 'Ctrl+,' && recording !== 'settings') { warn('Ctrl + , 用于打开学习设置'); return; }
    const occupied = KEY_ACTIONS.find(([id]) => id !== recording && keys[id] === combo);
    if (occupied) { warn(keyLabel(combo) + ' 已用于「' + occupied[1] + '」，请重新按键'); return; }
    onKeys({ ...keys, [recording]: combo });
    record(''); warn('');
  };
  const teaching = teachingAvailable();
  const nav = (id, label, iconName = id, visible = true) => visible && h('button', { key: id, type: 'button', disabled: writing, 'aria-current': page === id ? 'page' : undefined,
    onClick: () => { setPage(id); record(''); warn(''); } }, icon(iconName), label);
  const choices = (title, options, value, pick, note = '') => h('div.mm-settings__card', null,
    h('strong', null, title), segmentedControl({ className: 'mm-settings__choices',
      label: title, choices: options, selected: value, onPick: pick, plain: true }),
    note ? h('p.mm-settings__desc', null, note) : null);
  const rows = actions => h('section.mm-pref-list', null, actions.map(([id, label]) =>
    h('div.mm-settings__shortcut', { key: id }, h('span', null, label),
      h('button', { type: 'button', 'aria-label': label + ' ' + keyLabel(keys[id]), 'aria-pressed': recording === id,
        onClick: () => { warn(''); record(recording === id ? '' : id); } },
      recording === id ? '按下新快捷键…' : keyLabel(keys[id])),
      recording === id && error ? h('span.mm-settings__error', { role: 'alert' }, error) : null)));
  return h('div.mm-settings-layer', {
    onPointerDown: e => { backdropDown.current = e.target === e.currentTarget || e.target === dialog.current; },
    onClick: e => {
      if (backdropDown.current && (e.target === e.currentTarget || e.target === dialog.current)) close();
      backdropDown.current = false;
    },
  }, h('dialog.mm-pref', { ref: dialog, 'aria-label': '设置', 'aria-modal': 'true', onKeyDownCapture: handleKey,
    onCancel: e => { e.preventDefault(); close(); } },
    h('div.mm-pref-grid', null,
      h('button.mm-settings__close', { type: 'button', onClick: close, 'aria-label': '关闭设置' }, icon('close', 20)),
      h('aside.mm-settings__nav', null,
        h('div.mm-settings__group', null, h('b', null, '设置'), nav('appearance','外观'), nav('keys','快捷键')),
        h('div.mm-settings__group', null, h('b', null, 'Agent 设置'), nav('qa','答疑偏好','ask'), nav('repair','问题修复','repair', teaching)),
        h('div.mm-settings__group', null, h('b', null, '个人档案'), nav('profile','个人资料'), nav('memory','学习记忆','global')),
        h('div.mm-settings__group', null, h('b', null, '工作区'), nav('library','书库','library'), nav('saves','存档'), nav('storage','存储','storage'), nav('usage','模型用量','usage'), nav('sessions','会话管理','sessions', teaching))),
      h('main.mm-settings__body', { tabIndex: -1, key: ['appearance', 'keys', 'qa', 'repair', 'library', 'saves', 'storage', 'usage', 'sessions'].includes(page) ? page : 'profile' },
        page === 'appearance' ? h('div', null, h('h1', null, '外观'),
          h('section.mm-pref-list.mm-appearance', null,
            h(PaletteGrid),
            h(PaperTexturePicker),
            choices('课件字号', [['standard','小'],['medium','中'],['large','大'],['xlarge','特大']], font, onFont)))
        : page === 'keys' ? h('div', null, h('h1', null, '快捷键'),
          h('p.mm-settings__hint', null, '点击键位后按下新组合。再次点击可取消录入。'),
          rows(READER_KEYS), h('h3', null, '侧栏组件'),
          h('p.mm-settings__hint', null, '在课件中按住 Ctrl 查看当前键位。'),
          rows(RAIL_KEYS.filter(([id]) => railAvailable(RAIL_BY_ACTION.get(id)))),
          h('button.mm-settings__reset', { type: 'button', onClick: () => { onKeys(DEFAULT_BINDINGS); record(''); warn(''); } }, '恢复默认快捷键'))
        : page === 'qa' ? (workspace
          ? h(QaDefaultsPanel, { key: workspace, workspace, prefs, subjects, onLibraryChange, onNotice })
          : h('div', null, h('h1', null, '答疑偏好'),
            h('p.mm-settings__hint', null, '配置答疑模式的提示方式与联网偏好；正文概念疑问始终快准直达。'),
            h('section.mm-pref-list', null,
              choices('答疑提示偏好', QA_HINT_OPTIONS, qaHint, onQaHint, QA_HINT_DESCRIPTIONS[qaHint] || QA_HINT_DESCRIPTIONS.guided),
              choices('答疑联网偏好', QA_WEB_OPTIONS, qaWeb, onQaWeb, QA_WEB_DESCRIPTIONS[qaWeb] || QA_WEB_DESCRIPTIONS.off)),
            h('p.mm-settings__hint', { style: { marginTop: 12 } }, '切换后对新建答疑会话生效。')))
        : page === 'repair' ? h(RepairPanel, { key: workspace, workspace, onLibraryChange, onClose: close,
          subjects: [...subjects, ...unreadable.map(({ dir }) => ({ slug: dir, name: dir + '（读取异常）' }))] })
        : page === 'library' ? h(LibraryPanel, {
          key: workspace, workspace, pendingWrites, onLibraryChange, onNotice,
        })
        : page === 'saves' ? h(SavesPanel, { key: workspace, workspace, pending: pendingWrites, onRestored, writing, setWriting })
        : page === 'storage' ? h(StoragePanel, {
          key: workspace, workspace, initialDetail: initialStorageDetail,
          onLibraryChange, onCourseGone, onNotice,
        })
        : page === 'usage' ? h(UsagePanel, {
          key: workspace, workspace, initialDetail: initialStorageDetail,
        })
        : page === 'sessions' ? h(SessionsPanel, { key: workspace, workspace, onNotice })
        : h(PersonalProfilePage, { key: workspace, subjects, workspace, tab: page, currentSubject, onLibraryChange })))));
}
