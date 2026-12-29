import { canPickDirectory, selectDirectory } from './directory-picker.js';
import { requestJson } from './http.js';
import { icon } from './icons.js';
import { PAGE_NS, PAGE_ROW_ID, PAGE_ROW_KEY, STATUS_ENDPOINT } from './constants.js';
import { hostService } from './dsh-service.js';
import { h, useEffect, useState } from './runtime.js';


/* 插件页（配置 + 状态）的样式单独一份：宿主只按 data-plugin 认领，注入是全局的，
   `.smd-` 前缀就是边界。与阅读端 CSS 分开还有一个实际原因：阅读端那两份门
   （字号阶梯、文本 token × 表面 AA）扫的是 `const CSS = …` 这一串，插件页不属于
   阅读端的排版体系，硬塞进去会让那两门把自己的判据套到宿主详情页上。

   规则语言整份对齐实例里已安装的 dsh-ops 0.5.0（`src/client/styles.ts`）：
     · 卡片 `.smd-card`：border .5 l2 / radius-lg / padding 14 / gap 10；
     · 卡片头：标题 13/600 secondary + hint 12/1.5 tertiary；有开关的组开关在右；
     · 卡片体 `.smd-card-body`：interactive-bg-hover 下沉面板 / padding 12 / radius-md；
     · 保存/重置在卡片之后，主按钮 13px、重置是 12px 文本动作；
     · 状态卡：标题 13/600 primary + 回读时间 12 tertiary + 右侧 28px 按钮；
       卡体 lead 13 + facts（max-content 标签列 / baseline / 14px 列距 / 13px）+ note 12；
     · 页面节奏交给宿主的 32px，不在这里写 section 外边距。 */
export const PAGE_CSS = `
.smd-settings { display:flex; flex-direction:column; gap:12px; min-width:0; color:var(--dsw-alias-label-primary); font:inherit; }
.smd-settings p { margin:0; line-height:1.55; overflow-wrap:anywhere; }
.smd-group { display:flex; flex-direction:column; min-width:0; }
.smd-card { border:.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-lg); padding:14px; gap:10px; }
.smd-card .smd-group-head { align-items:flex-start; }
.smd-group-head { display:flex; align-items:flex-start; gap:16px; min-width:0; }
.smd-group-head .smd-field-text { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:2px; }
.smd-group-title { margin:0 0 4px; font-size:13px; font-weight:600; line-height:20px; color:var(--dsw-alias-label-secondary); }
.smd-card .smd-group-title { margin:0; }
.smd-card-body { display:flex; flex-direction:column; min-width:0; padding:12px; border-radius:var(--dsw-radius-md); background:var(--dsw-alias-interactive-bg-hover); }
.smd-card-body > .smd-field { padding:10px 0; }
.smd-card-body > .smd-field:first-child { padding-top:0; }
.smd-card-body > .smd-field:last-child { padding-bottom:0; }
.smd-card-body .smd-field + .smd-field { border-top:.5px solid var(--dsw-alias-border-l2); }
.smd-field { display:flex; flex-direction:column; gap:6px; padding:12px 0; min-width:0; }
.smd-field-label { font-size:13px; font-weight:500; line-height:1.5; color:var(--dsw-alias-label-primary); }
.smd-field-hint { margin:0; font-size:12px; line-height:1.5; color:var(--dsw-alias-label-tertiary); }
.smd-field-error { margin:0; font-size:12px; line-height:18px; color:var(--dsw-alias-state-error-primary); }
.smd-field-text { flex:1 1 auto; min-width:0; display:flex; flex-direction:column; gap:4px; }
.smd-inline { display:flex; flex-wrap:wrap; align-items:center; gap:10px; min-width:0; }
.smd-input { box-sizing:border-box; flex:1 1 auto; min-width:0; height:34px; padding:0 12px; border:.5px solid var(--dsw-alias-border-l4); border-radius:var(--dsw-radius-md); background:var(--dsw-alias-bg-layer-3); color:var(--dsw-alias-label-primary); font:inherit; font-size:13px; line-height:1.5; }
.smd-input:focus-visible { outline:none; border-color:var(--dsw-alias-state-business-primary); }
.smd-input:disabled { color:var(--dsw-alias-label-tertiary); cursor:default; }
.smd-input[aria-invalid=true] { border-color:var(--dsw-alias-state-error-primary); }
.smd-small { box-sizing:border-box; flex:none; height:28px; padding:0 10px; border:.5px solid var(--dsw-alias-border-l3); border-radius:var(--dsw-radius-sm); background:transparent; font:inherit; font-size:12px; line-height:18px; color:var(--dsw-alias-label-primary); cursor:pointer; }
.smd-small:disabled { opacity:.4; cursor:not-allowed; }
.smd-settings-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding-top:4px; }
.smd-primary { appearance:none; border:1px solid transparent; border-radius:var(--dsw-radius-md); padding:5px 14px; font:inherit; font-size:13px; line-height:1.5; cursor:pointer; background:var(--dsw-alias-label-primary); color:var(--dsw-alias-bg-layer-3); }
.smd-primary:disabled { opacity:.4; cursor:default; }
.smd-reset { border:none; background:none; padding:0; font:inherit; font-size:12px; line-height:1.5; color:var(--dsw-alias-label-secondary); cursor:pointer; }
.smd-reset:disabled { opacity:.4; cursor:default; }
.smd-note { margin:0; font-size:12px; line-height:1.6; color:var(--dsw-alias-label-tertiary); }
.smd-detail { display:flex; flex-direction:column; gap:12px; min-width:0; }
.smd-detail-head { display:flex; align-items:center; gap:10px; flex-wrap:wrap; min-width:0; }
.smd-detail-title { margin:0; flex:none; font-size:13px; font-weight:600; line-height:20px; color:var(--dsw-alias-label-primary); }
.smd-detail-metric { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); }
.smd-detail-action { margin-left:auto; flex:none; }
.smd-status-card { display:flex; flex-direction:column; gap:10px; padding:14px; border:.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-lg); min-width:0; }
.smd-status-body { padding:12px; border-radius:var(--dsw-radius-md); background:var(--dsw-alias-interactive-bg-hover); min-width:0; }
.smd-status-lead { margin:0 0 12px; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:1.6; }
.smd-status-note { margin:12px 0 0; color:var(--dsw-alias-label-tertiary); font-size:12px; line-height:1.6; }
.smd-facts { display:grid; gap:6px; margin:0; }
.smd-facts > div { display:grid; grid-template-columns:max-content minmax(0,1fr); align-items:baseline; column-gap:14px; }
.smd-facts dt { color:var(--dsw-alias-label-tertiary); font-size:13px; }
.smd-facts dd { margin:0; overflow-wrap:anywhere; font-size:13px; }
.smd-small:focus-visible, .smd-primary:focus-visible, .smd-reset:focus-visible, .smd-input:focus-visible { outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary)); outline-offset:-2px; }
@media (max-width:440px) { .smd-facts > div { grid-template-columns:1fr; gap:2px; } }
`;


/* ═══════════════════════════════════════════════════════════════════════
   插件页：学习工作区（原生配置 + 只读状态）

   两个官方槽位：
     · `plugins.row.config` —— 原生 config 表单（key = `<包名>#<行 id>`）。
       workspace 走宿主 `Config.workspace`（volatile），保存 / 冲突 / revision 全由
       `ConfigPageForm` 管；目录选择调官方 `uiWorkspace.pickDirectory()`，不自绘浏览框。
     · `plugins.detail.section` —— 状态卡。`plugins.detail.section` 在 bundle 页与每一行的配置页
       都会渲染，所以按参考插件（dsh-ops）的 `hasStatus` 口径：本包的 bundle 与**本行**都画，
       停用的 bundle/行不画；数据来自 `GET /api/marmuse/status`，只回事实与计数；

   细节：`plugins.detail.section` 会挂在**每个**插件页上，所以先判 subject 形态再摸 pkg
   （`item` 没有 pkg）；两个组件都只在 locale 服务就绪后注册（老宿主没有插件页就没有它）。
   文案不写中文字面量：`t(key)` 的键在下面的 DICT_ZH / DICT_EN 里成对出现。
   ═══════════════════════════════════════════════════════════════════════ */

const pageHost = { ctx: null, t: null };

const DICT_ZH = {
  section_title: '学习工作区',
  refresh: '刷新',
  refreshing: '刷新中…',
  loading: '读取中…',
  updated_at: '已更新 {at}',
  refresh_failed: '读不到工作区状态：{reason}',
  modules_degraded: '部分功能不可用：{names}',
  modules_loading: '正在加载：{names}',
  status_read_failed: '读不到工作区状态',
  status_lead_unregistered: '学习模式没装上',
  status_registration_failed: '预设没注册上：{reason}',
  fact_workspace: '工作区',
  workspace_unset: '还没配置',
  status_lead_ready: '工作区可用：{n} 门科目',
  status_lead_empty: '工作区已配置，但还没有科目',
  status_lead_unconfigured: '还没配置学习工作区',
  subject_more: '还有 {n} 门',
  progress_line: '已学完 {done} / 共 {total} 节',
  unreadable_line: '有 {n} 门科目读不了（{first} 等）',
  hint_config: '在工作区这一行的「配置」里更换目录。',
  config_title: '学习工作区',
  config_desc: '选择科目数据所在的目录；留空则继续使用本地书库配置。',
  config_summary: '学习工作区',
  field_workspace: '目录',
  config_placeholder: '/绝对路径/到/学习工作区',
  choose: '选择…',
  choosing: '打开中…',
  picker_unavailable: '这个宿主没有可用的目录选择器，请直接填写路径',
  picker_failed: '没选到目录：{reason}',
  save: '保存',
  saving: '保存中…',
  save_rejected: '宿主拒绝了这次写入',
  save_failed: '保存不了：{reason}',
  reset: '恢复默认',
  saved: '已保存',
  current_value: '当前使用：{path}',
  current_default: '当前使用本地书库配置；在下面选一个目录即可覆盖。',
  form_unavailable: '当前宿主不提供配置表单。',
  writable_off: '当前配置只读。',
};

const DICT_EN = {
  section_title: 'Learning workspace',
  refresh: 'Refresh',
  refreshing: 'Refreshing…',
  loading: 'Reading…',
  updated_at: 'Updated {at}',
  refresh_failed: 'Could not read the workspace status: {reason}',
  modules_degraded: 'Unavailable: {names}',
  modules_loading: 'Loading: {names}',
  status_read_failed: 'Could not read the workspace status',
  status_lead_unregistered: 'Learning mode did not start',
  status_registration_failed: 'Presets were not registered: {reason}',
  fact_workspace: 'Workspace',
  workspace_unset: 'Not configured',
  status_lead_ready: 'Workspace ready: {n} subjects',
  status_lead_empty: 'Workspace configured; no subjects yet',
  status_lead_unconfigured: 'No learning workspace configured',
  subject_more: '{n} more',
  progress_line: '{done} of {total} lessons done',
  unreadable_line: '{n} subjects could not be read ({first} and others)',
  hint_config: 'Change the directory in this row’s Configure page.',
  config_title: 'Learning workspace',
  config_desc: 'Choose the directory that holds the subject data; leave it empty to keep the local library configuration.',
  config_summary: 'Learning workspace',
  field_workspace: 'Directory',
  config_placeholder: '/absolute/path/to/learning-workspace',
  choose: 'Choose…',
  choosing: 'Opening…',
  picker_unavailable: 'This host has no directory picker; type the path instead',
  picker_failed: 'No directory selected: {reason}',
  save: 'Save',
  saving: 'Saving…',
  save_rejected: 'The host refused the write',
  save_failed: 'Could not save: {reason}',
  reset: 'Reset',
  saved: 'Saved',
  current_value: 'Currently using: {path}',
  current_default: 'Currently using the local library configuration; choose a directory below to override it.',
  form_unavailable: 'This host does not provide a config form.',
  writable_off: 'The config is read-only.',
};

function pageT(props) {
  if (props && typeof props.t === 'function') return props.t;
  if (typeof pageHost.t === 'function') return pageHost.t;
  return (key) => key;
}

/** 一行：压平空白、按码位截断；只用于 title/回执这类展示位，不改数据。 */
function pageText(value, max) {
  const text = String(value === null || value === undefined ? '' : value).replace(/\s+/gu, ' ').trim();
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

function progressOf(subject, t) {
  const stats = subject && subject.stats && typeof subject.stats === 'object' && !Array.isArray(subject.stats)
    ? subject.stats : {};
  let total = 0;
  let done = 0;
  for (const [tier, count] of Object.entries(stats)) {
    if (typeof count !== 'number' || !Number.isFinite(count)) continue;
    total += count;
    if (tier === '已学完') done += count;
  }
  return t('progress_line', { done: String(done), total: String(total) });
}

/** 状态载荷 → 卡片要画的内容（纯函数，套件直接断言；不碰 DOM）。 */
function statusView(data, t) {
  if (!data) return { state: 'loading', lead: '', facts: [], unreadable: null, unreadableTitle: '', note: '' };
  if (data.ok === false) {
    return { state: 'error', lead: t('status_read_failed'), facts: [], unreadable: null, unreadableTitle: '', note: '' };
  }
  // 预设没注册上（补丁解析不过、宿主接口缺失……）：比「没有工作区」更靠前——工作区
  // 之所以是空的，往往就是启动这一下失败了；把插件入口 catch 到的原文摆出来，别让页面
  // 只说「还没配置」。旧载荷没有这个字段，按成功算。
  if (data.registration && data.registration.ok === false) {
    const reason = pageText(data.registration.error, 200);
    return {
      state: 'error',
      lead: t('status_lead_unregistered'),
      facts: [],
      unreadable: null,
      unreadableTitle: '',
      note: reason ? t('status_registration_failed', { reason }) : '',
    };
  }
  // 科目顺序：`updated_at` 字典序最大即最新（与 lib/workspace/library.ts 的 today 判据同源，
  // 那份注释说明为什么不是按时间先后解析——日期与时间戳混用）。最新的先列。
  const subjects = (Array.isArray(data.subjects) ? data.subjects : []).slice().sort((left, right) => {
    const a = String((left && left.updated_at) || '');
    const b = String((right && right.updated_at) || '');
    return a === b ? 0 : (a > b ? -1 : 1);
  });
  const modules = Object.entries(data.modules || {});
  const unavailable = modules.filter(([, state]) => state === 'degraded').map(([name]) => name);
  const pending = modules.filter(([, state]) => state === 'loading').map(([name]) => name);
  const lead = !data.configured ? t('status_lead_unconfigured')
    : !data.initialized ? t('status_lead_empty')
      : t('status_lead_ready', { n: String(subjects.length) });
  // 状态卡只留「工作区 + 每门科目」两类事实：来源/安装方式/监听/今天这些
  // 运维向字段在窄卡里各占一行，纯属占地方；lead 已经说了科目数。
  const facts = [
    { key: 'workspace', label: t('fact_workspace'), value: data.workspace || t('workspace_unset') },
  ];
  for (const subject of subjects.slice(0, 4)) {
    facts.push({
      key: 'subject:' + (subject.slug || subject.name),
      label: subject.name || subject.slug || '',
      value: progressOf(subject, t),
    });
  }
  const unreadableList = Array.isArray(data.unreadable) ? data.unreadable : [];
  const unreadable = unreadableList.length
    ? t('unreadable_line', { n: String(unreadableList.length), first: pageText(unreadableList[0].dir, 40) })
    : null;
  const more = subjects.length > 4 ? t('subject_more', { n: String(subjects.length - 4) }) : '';
  // 只有「还没配置 / 还没有科目」时才需要那句「去配置页选目录」；正常态不再占一行。
  const note = !data.configured || !data.initialized ? t('hint_config') : more;
  return {
    state: 'ready',
    lead: [
      unavailable.length ? t('modules_degraded', { names: unavailable.join('、') }) : '',
      pending.length ? t('modules_loading', { names: pending.join('、') }) : '',
      lead,
    ].filter(Boolean).join(' · '),
    facts,
    unreadable,
    unreadableTitle: unreadableList.map(entry => `${entry.dir}: ${entry.error}`).join('\n'),
    note,
  };
}

/**
 * 状态卡的归属判据（与 dsh-ops 的 `hasStatus` 同构）：
 *   · 只认本包；
 *   · bundle 页与**本行**的配置页都画（配置在行页，状态卡跟着行页一起出现）；
 *   · 宿主把 bundle/行停用时，详情页不画状态卡（与参考插件一致）。
 * `item` 形态没有 pkg，先判 kind 再摸 pkg。
 */
function WorkspaceSection(props) {
  const subject = props && props.subject;
  if (!subject || !subject.pkg || subject.pkg.name !== PAGE_NS) return null;
  if (subject.kind === 'bundle') {
    return subject.pkg.enabled === false ? null : h(WorkspaceSectionBody, props);
  }
  if (subject.kind === 'row') {
    if (!subject.row || subject.row.rowId !== PAGE_ROW_ID || subject.row.enabled === false) return null;
    return h(WorkspaceSectionBody, props);
  }
  return null;
}

function WorkspaceSectionBody(props) {
  const t = pageT(props);
  const [snap, setSnap] = useState({ phase: 'loading', data: null, error: null, at: '' });
  const load = () => {
    setSnap(previous => ({ ...previous, phase: previous.data ? 'refreshing' : 'loading', error: null }));
    requestJson(STATUS_ENDPOINT, { headers: { accept: 'application/json' } }, { strict: true, requireOk: true })
      .then(({ body: data }) => setSnap({ phase: 'ready', data, error: null, at: new Date().toLocaleTimeString() }))
      .catch((error) => setSnap(previous => ({
        phase: 'error', data: previous.data, at: previous.at, error: pageText(error && error.message || error, 80),
      })));
  };
  useEffect(() => { load(); }, []);
  const view = statusView(snap.data, t);
  const busy = snap.phase === 'loading' || snap.phase === 'refreshing';
  return h('section', { className: 'smd-detail', 'aria-label': t('section_title') },
    h('div', { className: 'smd-status-card' },
      h('div', { className: 'smd-detail-head' },
        h('h3', { className: 'smd-detail-title' }, t('section_title')),
        snap.phase === 'ready'
          ? h('span', { className: 'smd-detail-metric' }, t('updated_at', { at: snap.at }))
          : null,
        h('button', {
          type: 'button', className: 'smd-small smd-detail-action', disabled: busy, onClick: load,
          title: snap.phase === 'refreshing' ? t('refreshing') : t('refresh'),
          'aria-label': snap.phase === 'refreshing' ? t('refreshing') : t('refresh'),
        }, icon('refresh', 14))),
      snap.phase === 'error'
        ? h('p', { className: 'smd-field-error', role: 'status' }, t('refresh_failed', { reason: snap.error || '' }))
        : null,
      view.state === 'loading'
        ? h('p', { className: 'smd-note', role: 'status' }, t('loading'))
        : null,
      view.state === 'ready'
        ? h('div', { className: 'smd-status-body' },
          h('p', { className: 'smd-status-lead' }, view.lead),
          h('dl', { className: 'smd-facts' }, view.facts.map(fact => h('div', { key: fact.key },
            h('dt', null, fact.label), h('dd', { title: fact.value }, fact.value)))),
          view.unreadable
            ? h('p', { className: 'smd-field-error', title: view.unreadableTitle }, view.unreadable)
            : null,
          view.note ? h('p', { className: 'smd-status-note' }, view.note) : null)
        : null,
      view.state === 'error'
        ? h('div', { className: 'smd-status-body' },
          h('p', { className: 'smd-note', role: 'status' }, view.lead),
          view.note ? h('p', { className: 'smd-status-note' }, view.note) : null)
        : null));
}

/** 原生配置表单（宿主 settings 服务按行 id 给的那一份）。 */
function configForm() {
  if (!pageHost.ctx) return null;
  const service = hostService(pageHost.ctx, 'configForms');
  if (!service || typeof service.get !== 'function') return null;
  try {
    const form = service.get(PAGE_ROW_ID);
    return form && typeof form.getSnapshot === 'function' ? form : null;
  } catch (error) {
    return null;
  }
}

function formSnapshot(form) {
  try {
    return form.getSnapshot();
  } catch (error) {
    return null;
  }
}

function uiWorkspaceService() {
  if (pageHost.uiWorkspace) return pageHost.uiWorkspace;
  return pageHost.ctx ? hostService(pageHost.ctx, 'uiWorkspace') : null;
}

function pickDirectoryOnce() { return selectDirectory(uiWorkspaceService()); }

function WorkspaceConfigCard(props) {
  const t = pageT(props);
  if (props && props.view === 'summary') return h('span', null, t('config_summary'));
  // 优先用插件自己拿到的完整 ConfigForm（set/unset/subscribe）；页面 props 里那份是
  // `{state, mutate}` 的窄面，只够读——不能拿来 set。
  const form = configForm() || (props && props.form && typeof props.form.set === 'function' ? props.form : null);
  if (!form) return h('p', { className: 'smd-note', role: 'status' }, t('form_unavailable'));
  return h(WorkspaceConfigBody, { ...props, form, t });
}

function WorkspaceConfigBody(props) {
  const { form } = props;
  const t = pageT(props);
  const initial = formSnapshot(form) || { status: 'unavailable', value: undefined, writable: false };
  const [snap, setSnap] = useState(initial);
  const [draft, setDraft] = useState(
    initial.value && typeof initial.value.workspace === 'string' ? initial.value.workspace : '');
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    const update = () => setSnap(formSnapshot(form) || { status: 'unavailable', value: undefined, writable: false });
    update();
    try {
      return form.subscribe(update);
    } catch (error) {
      return undefined;
    }
  }, []);
  const current = snap && snap.value && typeof snap.value.workspace === 'string' ? snap.value.workspace : '';
  const value = draft === null ? current : draft;
  const writable = !snap || snap.writable !== false;
  const canPick = canPickDirectory(uiWorkspaceService());
  const locked = busy || picking || !writable;

  const describeError = (error) => String((error && error.message) || error);

  // 统一处理保存与恢复默认的忙碌状态、结果提示和异常边界。
  async function commit(clearDraftOnReject, action) {
    if (busy || picking || !writable) return;
    setBusy(true);
    setNote(null);
    try {
      const accepted = await action();
      if (accepted) {
        setDraft(null);
        setNote({ kind: 'ok', text: t('saved') });
        return;
      }
      if (clearDraftOnReject) setDraft(null);
      setNote({
        kind: 'error',
        text: t('save_failed', { reason: t('save_rejected') }),
      });
    } catch (error) {
      setNote({
        kind: 'error',
        text: t('save_failed', { reason: pageText(describeError(error), 80) }),
      });
    } finally {
      setBusy(false);
    }
  }

  async function choose() {
    if (busy || picking) return;
    if (!canPickDirectory(uiWorkspaceService())) {
      setNote({ kind: 'error', text: t('picker_unavailable') });
      return;
    }

    setPicking(true);
    setNote(null);
    try {
      const picked = await pickDirectoryOnce();
      if (typeof picked === 'string') {
        const trimmed = picked.trim();
        if (trimmed) setDraft(trimmed);
      }
    } catch (error) {
      const message = describeError(error);
      // 用户取消不算失败，不覆盖已清空的提示。
      if (!/cancel/i.test(message) && !message.includes('取消')) {
        setNote({
          kind: 'error',
          text: t('picker_failed', { reason: pageText(message, 80) }),
        });
      }
    } finally {
      setPicking(false);
    }
  }

  async function save() {
    await commit(false, async () => {
      const trimmed = typeof value === 'string' ? value.trim() : '';
      return trimmed
        ? form.set('workspace', trimmed)
        : form.unset('workspace');
    });
  }

  async function reset() {
    // 恢复默认被拒绝时也清空草稿，避免继续展示旧值。
    await commit(true, () => form.unset('workspace'));
  }

  return h('form', {
    className: 'smd-settings',
    onSubmit: (event) => { event.preventDefault(); void save(); },
  },
    h('section', { className: 'smd-group smd-card' },
      h('div', { className: 'smd-group-head' },
        h('div', { className: 'smd-field-text' },
          h('h4', { className: 'smd-group-title' }, t('config_title')),
          h('p', { className: 'smd-field-hint' }, t('config_desc')))),
      h('div', { className: 'smd-card-body' },
        h('div', { className: 'smd-field' },
          h('label', { className: 'smd-field-label', htmlFor: 'smd-workspace' }, t('field_workspace')),
          h('div', { className: 'smd-inline' },
            h('input', {
              id: 'smd-workspace', className: 'smd-input', type: 'text', value,
              placeholder: t('config_placeholder'), disabled: locked,
              onChange: (event) => setDraft(event && event.target ? event.target.value : ''),
            }),
            h('button', {
              type: 'button', className: 'smd-small', disabled: locked,
              title: canPick ? t('choose') : t('picker_unavailable'),
              onClick: choose,
            }, picking ? t('choosing') : t('choose'))),
          h('p', { className: 'smd-field-hint' }, current ? t('current_value', { path: current }) : t('current_default')),
          !writable ? h('p', { className: 'smd-field-hint' }, t('writable_off')) : null))),
    h('div', { className: 'smd-settings-actions' },
      h('button', {
        type: 'submit', className: 'smd-primary', disabled: locked,
      }, busy ? t('saving') : t('save')),
      h('button', {
        type: 'button', className: 'smd-reset', disabled: locked, onClick: reset,
      }, t('reset'))),
    note ? h('p', { className: note.kind === 'error' ? 'smd-field-error' : 'smd-note', role: 'status' }, note.text) : null);
}

/**
 * 注册插件页的两个槽位与 zh/en 字典。
 *
 * locale 服务按需两段式：没有它（或老宿主）就不注册这两个面，阅读端一个字节都不受影响。
 * 槽位注册带 `locale: PAGE_NS`，切语言时框架按 locale revision 重绘，文案跟着换。
 */
export function registerPluginPage(ctx, onWorkspace) {
  const start = (lctx) => {
    const locale = (lctx && lctx.locale) || hostService(ctx, 'locale');
    if (!locale || typeof locale.register !== 'function' || typeof locale.bind !== 'function') return;
    pageHost.ctx = ctx;
    let disposeLocale;
    try {
      disposeLocale = locale.register(PAGE_NS, { zh: DICT_ZH, en: DICT_EN });
    } catch (error) {
      console.warn('[marmuse] 插件页字典没注册上：' + String((error && error.message) || error));
      return;
    }
    try {
      if (typeof ctx.effect === 'function') ctx.effect(() => disposeLocale, 'marmuse: 插件页字典');
    } catch (error) {
      // effect 挂不上也别把字典留在原地：dispose 一次，与上面同一种「这一个功能不可用」
      try { disposeLocale(); } catch (disposeError) { /* 忽略 */ }
      return;
    }
    pageHost.t = locale.bind(PAGE_NS);
    // ui-workspace 的服务是配置卡「选择…」的宿主目录选择器：两段式拿，拿不到也不算失败
    // （DSH Desktop 还有 preload 的系统文件管理器桥，见 pickDirectoryOnce）。
    if (typeof ctx.inject === 'function') {
      try {
        ctx.inject(['uiWorkspace'], (serviceCtx) => {
          const ws = (serviceCtx && serviceCtx.uiWorkspace) || hostService(ctx, 'uiWorkspace') || null;
          pageHost.uiWorkspace = ws;
          onWorkspace?.(ws);
        });
      } catch {
        // 没有 uiWorkspace 的宿主：bridge 或手填路径
      }
    }
    try {
      ctx.slots.inject('plugins.detail.section', () => ctx.slots.register({
        name: 'plugins.detail.section',
        id: PAGE_NS + '.workspace',
        order: 50,
        locale: PAGE_NS,
      }, WorkspaceSection));
      ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
        name: 'plugins.row.config',
        key: PAGE_ROW_KEY,
        locale: PAGE_NS,
      }, WorkspaceConfigCard));
    } catch (error) {
      console.warn('[marmuse] 插件页槽位没注册上：' + String((error && error.message) || error));
    }
  };
  try {
    if (typeof ctx.inject === 'function') ctx.inject(['locale'], start);
    else start(ctx);
  } catch (error) {
    start(ctx);
  }
}
