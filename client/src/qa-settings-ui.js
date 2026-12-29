import { READER_ROUTES } from './contract.js';
import { panelRequest } from './http.js';
import { h, useEffect, useState } from './runtime.js';
import { segmentedControl, uiButton } from './ui-controls.js';
import { textField } from './ui-fields.js';
import { QA_HINT_OPTIONS, QA_HINT_DESCRIPTIONS, QA_WEB_OPTIONS, QA_WEB_DESCRIPTIONS } from './qa-options.js';

const QA_SETTINGS_ENDPOINT = READER_ROUTES.qaSettings.path;

function defaultValues() {
  return { name: '栖白', hintMode: 'guided', webMode: 'off', style: '' };
}

function normalizeDraft(raw) {
  const base = defaultValues();
  if (!raw || typeof raw !== 'object') return base;
  return {
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : base.name,
    hintMode: QA_HINT_OPTIONS.some(([id]) => id === raw.hintMode) ? raw.hintMode : base.hintMode,
    webMode: QA_WEB_OPTIONS.some(([id]) => id === raw.webMode) ? raw.webMode : base.webMode,
    style: typeof raw.style === 'string' ? raw.style : '',
  };
}

function sameValues(a, b) {
  return (a.name || '').trim() === (b.name || '').trim()
    && a.hintMode === b.hintMode
    && a.webMode === b.webMode
    && (a.style || '').trim() === (b.style || '').trim();
}

async function qaSettingsRequest(query = '', body = null, signal = undefined) {
  const url = QA_SETTINGS_ENDPOINT + (query ? '?' + query : '');
  return panelRequest(url, body, signal, '答疑偏好请求失败。', true);
}

function renderQaFields({ values, disabled, idPrefix, onChange }) {
  return [
    h('div.mm-settings__card.mm-qaset__card', { key: 'name' },
      h('label.mm-qaset__label', { htmlFor: idPrefix + '-name' }, '答疑助手姓名'),
      h('input.mm-field.mm-qaset__name', {
        id: idPrefix + '-name',
        type: 'text',
        value: values.name,
        maxLength: 30,
        disabled,
        placeholder: '栖白',
        autoComplete: 'off',
        onChange: (e) => onChange({ ...values, name: e.target.value }),
      }),
      h('p.mm-settings__desc', null, '留空默认使用「栖白」；答疑助手可同时看到你在个人资料里填写的称呼。')),
    h('div.mm-settings__card', { key: 'hint' },
      h('strong', null, '答疑提示偏好'),
      segmentedControl({
        className: 'mm-settings__choices',
        label: '答疑提示偏好',
        choices: QA_HINT_OPTIONS,
        selected: values.hintMode,
        disabled,
        plain: true,
        onPick: (hintMode) => onChange({ ...values, hintMode }),
      }),
      h('p.mm-settings__desc', null, QA_HINT_DESCRIPTIONS[values.hintMode] || QA_HINT_DESCRIPTIONS.guided)),
    h('div.mm-settings__card', { key: 'web' },
      h('strong', null, '答疑联网偏好'),
      segmentedControl({
        className: 'mm-settings__choices',
        label: '答疑联网偏好',
        choices: QA_WEB_OPTIONS,
        selected: values.webMode,
        disabled,
        plain: true,
        onPick: (webMode) => onChange({ ...values, webMode }),
      }),
      h('p.mm-settings__desc', null, QA_WEB_DESCRIPTIONS[values.webMode] || QA_WEB_DESCRIPTIONS.off)),
    h('div.mm-settings__card.mm-qaset__card', { key: 'style' },
      h('label.mm-qaset__label', { htmlFor: idPrefix + '-style' }, '答疑风格偏好'),
      textField({
        id: idPrefix + '-style',
        rows: 4,
        value: values.style,
        maxLength: 1000,
        disabled,
        placeholder: '如：回答尽量简短直击要点、公式推导把省略步补全、多用最小反例辨析…',
        onChange: (e) => onChange({ ...values, style: e.target.value }),
      }),
      h('p.mm-settings__desc', null, '用于校准答疑语气、详略与解释方式，不影响只读边界与「严格提示」防剧透规则。')),
  ];
}

export function QaDefaultsPanel({ workspace, prefs, subjects = [], onLibraryChange, onNotice }) {
  const [savedValues, setSavedValues] = useState(() => normalizeDraft({
    name: '栖白',
    hintMode: prefs?.qaHint || 'guided',
    webMode: prefs?.qaWeb || 'off',
    style: '',
  }));
  const [draft, setDraft] = useState(savedValues);
  const [loaded, setLoaded] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!workspace) return undefined;
    const ctrl = new AbortController();
    setError(''); setLoaded(false); setConfirmAll(false);
    qaSettingsRequest('workspace=' + encodeURIComponent(workspace), null, ctrl.signal)
      .then(async (data) => {
        if (ctrl.signal.aborted) return;
        const remote = normalizeDraft(data.global?.values);
        // 平滑迁移：工作区尚未写过 qa-defaults.json 时，若浏览器本地曾切过非默认档位，自动同步入盘
        const legacyHint = prefs?.qaHint;
        const legacyWeb = prefs?.qaWeb;
        if (data.global?.saved === false && ((legacyHint && legacyHint !== 'guided') || (legacyWeb && legacyWeb !== 'off'))) {
          const initial = normalizeDraft({ ...remote, hintMode: legacyHint || 'guided', webMode: legacyWeb || 'off' });
          const saved = await qaSettingsRequest('', { workspace, action: 'migrate-global', values: initial }, ctrl.signal);
          if (ctrl.signal.aborted) return;
          const next = normalizeDraft(saved.global.values);
          setSavedValues(next);
          setDraft(next);
          setLoaded(true);
          return;
        }
        setSavedValues(remote);
        setDraft(remote);
        setLoaded(true);
      })
      .catch((reason) => {
        if (!ctrl.signal.aborted) {
          setError(reason.message);
          setLoaded(false);
        }
      });
    return () => ctrl.abort();
  }, [workspace, retry]);

  const dirty = !sameValues(draft, savedValues);
  const activeCount = Array.isArray(subjects) ? subjects.length : 0;

  async function saveGlobal() {
    if (busy || !workspace) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await qaSettingsRequest('', { workspace, action: 'save-global', values: draft });
      const next = normalizeDraft(res.global?.values);
      setSavedValues(next);
      setDraft(next);
      prefs?.onQaHint?.(next.hintMode);
      prefs?.onQaWeb?.(next.webMode);
      onLibraryChange?.();
      setNotice('已保存为全局默认答疑偏好（新建课程与沿用默认的课程自动生效）。');
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  async function applyAll() {
    if (busy || !workspace) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await qaSettingsRequest('', { workspace, action: 'apply-all', values: draft });
      const next = normalizeDraft(res.global?.values);
      setSavedValues(next);
      setDraft(next);
      setConfirmAll(false);
      prefs?.onQaHint?.(next.hintMode);
      prefs?.onQaWeb?.(next.webMode);
      onLibraryChange?.();
      const text = '已保存全局默认，并覆盖 ' + res.updatedCount + ' 册在架课程的答疑偏好。';
      setNotice(text);
      onNotice?.(text);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  return h('div.mm-qaset', null,
    h('h1', null, '答疑偏好'),
    h('p.mm-settings__hint', null, '新建课程默认直接拉取这里的配置（不经过学习总控）；你也可以在单门课的「课程预设」里独立微调，或在此一键覆盖全部课程。'),
    error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
    error && !loaded ? uiButton({ onClick: () => setRetry(n => n + 1) }, '重新读取') : null,
    notice ? h('p.mm-profile-banner.mm-profile-banner--ok', { role: 'status' }, notice) : null,
    h('section.mm-pref-list', null, renderQaFields({
      values: draft,
      disabled: busy || !loaded,
      idPrefix: 'mm-global-qa',
      onChange: (next) => { setDraft(next); setNotice(''); setConfirmAll(false); },
    })),
    h('div.mm-qaset__foot', null,
      h('div.mm-qaset__ops', null,
        uiButton({ variant: 'primary', busy, disabled: busy || !loaded || !dirty, onClick: saveGlobal },
          busy ? '正在保存…' : '保存为全局默认'),
        dirty ? uiButton({ variant: 'ghost', disabled: busy, onClick: () => { setDraft(savedValues); setError(''); } }, '撤销改动') : null),
      activeCount > 0
        ? (confirmAll
          ? h('div.mm-qaset__confirm', null,
            uiButton({ className: 'mm-btn--danger-ghost', busy, disabled: busy, onClick: applyAll },
              '确认覆盖全部 ' + activeCount + ' 册课程'),
            uiButton({ variant: 'ghost', disabled: busy, onClick: () => setConfirmAll(false) }, '取消'))
          : uiButton({ disabled: busy || !loaded, onClick: () => setConfirmAll(true) },
            '覆盖全部已有课程（' + activeCount + ' 册）'))
        : null),
    h('p.mm-settings__hint', { style: { marginTop: 10 } }, '修改后对新建答疑会话生效。'));
}

export function CourseQaSettings({ subject, workspace, onRefresh, onNotice }) {
  const remote = normalizeDraft(subject?.qa_settings?.values);
  const inherited = !!subject?.qa_settings?.inherited;
  const remoteKey = JSON.stringify(remote) + '|' + String(inherited);
  const [draft, setDraft] = useState(remote);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setDraft(normalizeDraft(subject?.qa_settings?.values));
  }, [subject?.slug, remoteKey]);

  if (!workspace || !subject?.slug) return null;
  const dirty = !sameValues(draft, remote);

  async function saveCourse() {
    if (busy || !dirty) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await qaSettingsRequest('', { workspace, subject: subject.slug, action: 'save-course', values: draft });
      onRefresh?.();
      setNotice('已保存本课答疑偏好，对本课新建答疑会话生效。');
      onNotice?.('已更新「' + subject.name + '」的答疑偏好。');
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  async function overwriteFromGlobal() {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await qaSettingsRequest('', { workspace, subject: subject.slug, action: 'apply-course-from-global' });
      setDraft(normalizeDraft(res.course?.values));
      onRefresh?.();
      setNotice('已用全局默认答疑设置覆盖本课。');
      onNotice?.('已用全局设置覆盖「' + subject.name + '」的答疑偏好。');
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  return h('section.mm-block.mm-qaset.mm-qaset--course', null,
    h('div.mm-qaset__head', null,
      h('div.mm-qaset__titlewrap', null,
        h('h2.mm-block__title', null, '本课答疑偏好'),
        h('span.mm-memory-pill', { 'data-tone': inherited ? undefined : 'accent' },
          inherited ? '沿用全局默认' : '本课独立配置')),
      uiButton({ variant: 'ghost', disabled: busy, onClick: overwriteFromGlobal }, '用全局设置覆盖')),
    h('p.mm-block__hint', null, '建课时默认从全局设置拉取，不经过学习总控调整；保存后对本课新建答疑会话生效，制课期间也可随时更改。'),
    error ? h('p.mm-profile-banner.mm-profile-banner--error', { role: 'alert' }, error) : null,
    notice ? h('p.mm-profile-banner.mm-profile-banner--ok', { role: 'status' }, notice) : null,
    h('div.mm-pref-list', null, renderQaFields({
      values: draft,
      disabled: busy,
      idPrefix: 'mm-course-qa-' + subject.slug,
      onChange: (next) => { setDraft(next); setNotice(''); },
    })),
    h('div.mm-qaset__ops', { style: { marginTop: 12 } },
      uiButton({ variant: 'primary', busy, disabled: busy || !dirty, onClick: saveCourse },
        busy ? '正在保存…' : '保存答疑偏好'),
      dirty ? uiButton({ disabled: busy, onClick: () => { setDraft(remote); setError(''); setNotice(''); } }, '取消') : null));
}
