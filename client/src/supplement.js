import { CoachPanel } from './coach-panel.js';
import { useChatSurface } from './chat-surface.js';
import { useReaderServices } from './use-reader-services.js';
import { textField } from './ui-fields.js';
import { useModalDialog } from './ui-dialog.js';
import { uiButton, iconButton } from './ui-controls.js';
import { jsonPost, requestJson } from './http.js';
import { readAskSessionMemory } from './ask-session.js';
import { readerHost, optionalHostCall } from './reader-host.js';
import { COURSE_ENDPOINT, routeMessage } from './constants.js';
import { useSessionUsageSync } from './usage-sync.js';
import { h, useEffect, useMemo, useRef, useState } from './runtime.js';

async function courseSupplement(workspace, subject, fields = {}) {
  const { response, body } = await requestJson(COURSE_ENDPOINT + 'supplement', jsonPost({ workspace, subject: subject.slug, expectedVersion: subject.settings?.version, ...fields }), { strict: true });
  if (body.coach) throw Object.assign(new Error(body.message), { coach: body.coach, coachId: body.coachId });
  if (!response.ok) throw new Error(routeMessage(body) || '无法连接学习总控。');
  return body;
}

function CoachRecovery({ error, connect, busy }) {
  if (!error?.coach) return null;
  return h('div.mm-btnrow', null, ['restore', 'new'].map(action =>
    action === 'restore' && error.coach !== 'archived' ? null : uiButton({
      key: action, disabled: busy, type: 'button', onClick: () => connect({ coachAction: action, coachId: error.coachId }),
    }, action === 'new' ? '新建学习总控' : '取消归档并恢复')));
}

export function SupplementForm({ subject, workspace, onClose, onSubmitted }) {
  const dialog = useModalDialog(true, 'textarea');
  const [request, setRequest] = useState('');
  const [recent, setRecent] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(recovery = {}) {
    if (busy || !request.trim()) return;
    setBusy(true);
    try {
      const result = await courseSupplement(workspace, subject, { action: 'apply', request, recent, ...recovery });
      onSubmitted(result);
    } catch (reason) { setError(reason); setBusy(false); }
  }
  return h('dialog.mm-editor.mm-application', { ref: dialog, 'aria-label': '申请补充课程',
    onCancel: event => { event.preventDefault(); if (!busy) onClose(); } },
    h('div.mm-btnrow', null, h('h2.mm-block__title', null, '申请补充课程'), h('span.mm-spacer'),
      iconButton('close', { onClick: onClose, disabled: busy, 'aria-label': '关闭申请表' })),
    h('p.mm-meta', null, '每次单独生成一节课，可以把几个问题放在一起。主线课程和进度保持不变。'),
    textField({ value: request, disabled: busy, maxLength: 6000, 'aria-label': '补课需求',
      placeholder: '想补哪些知识？比如，矩阵乘法我会算，但看不懂它的几何意义，想从一个简单的例子学起。',
      onChange: event => setRequest(event.target.value) }),
    error ? h('p', { role: 'alert' }, error.message) : null,
    h(CoachRecovery, { error, connect: submit, busy }),
    h('div.mm-btnrow.mm-application__bottom', null,
      h('label.mm-application__option', null,
        h('input', { type: 'checkbox', role: 'switch', checked: recent, disabled: busy,
          onChange: event => setRecent(event.target.checked), 'aria-describedby': 'mm-recent-hint' }),
        '结合近期学习情况',
        h('span.mm-meta', { id: 'mm-recent-hint' }, '参考你在本科目最近的作答和答疑提问，让讲解更贴合你的需要。仅用于这节补课。'),
        recent ? h('span.mm-meta', null, '仅参考已提交的作答和本次运行中仍在线的答疑。宿主可能保留制作会话。') : null),
      uiButton({ variant: 'primary', busy, disabled: !request.trim(), onClick: () => submit() },
        busy ? '正在提交…' : '提交申请')));
}

function SupplementReview({ application, subject, workspace, onUpdate, onRefresh, onRead }) {
  const { id, phase, plan, message, recent, usage } = application;
  const [historyFor, setHistoryFor] = useState(null);
  const history = useMemo(() => {
    if (!recent || phase !== 'planning' || !plan || !workspace) return [];
    const keys = new Set(subject.nodes.concat(subject.supplements || []).map(n => JSON.stringify([workspace, subject.slug, n.id])));
    return Object.entries(readAskSessionMemory()).reverse()
      .filter(([key, value]) => keys.has(key) && typeof value === 'string' && value.startsWith('marmuse-qa-'))
      .slice(0, 4).map(([, value]) => value);
  }, [recent, phase, plan?.version, workspace, subject]);
  const recoverable = !!application.recoverable;
  const canRepair = !!application.canRepair;
  const [note, setNote] = useState(application.note || '');
  const [pollError, setPollError] = useState('');
  const sending = useRef(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setNote(application.note || ''), [plan?.version]);
  const completed = phase === 'complete';
  useEffect(() => {
    if (completed) { onRefresh?.(); return undefined; }
    if (busy || phase === 'failed') return undefined;
    let active = true, timer;
    async function poll() {
      try {
        const result = await courseSupplement(workspace, subject, { action: 'status' });
        if (active && !sending.current) { onUpdate(result.application); setPollError(''); }
      } catch (reason) { if (active) setPollError(reason.message); }
      if (active) timer = setTimeout(poll, 2200);
    }
    timer = setTimeout(poll, 1500);
    return () => { active = false; clearTimeout(timer); };
  }, [workspace, subject.slug, id, phase, busy, onRefresh]);
  async function act(action) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true); setError(''); setPollError('');
    try {
      const result = await courseSupplement(workspace, subject, { action, id, planVersion: plan?.version, note,
        ...(action === 'confirm' && historyFor === id && history.length ? { qaHistory: history } : {}) });
      onUpdate(result.application);
    } catch (reason) { setError(reason.message); onRefresh?.(); }
    finally { sending.current = false; setBusy(false); }
  }
  const ready = !!plan && (phase === 'planning' || phase === 'failed');
  return h('section.mm-review', { 'aria-label': '补课申请' },
    h('strong', { role: 'status' }, completed ? '补课已生成' : phase === 'writing' ? '正在制作补充课程…'
      : phase === 'failed' ? '补课未能发布' : ready ? '请确认这节课的安排' : '已提交申请。请在上方回答总控的问题，方案准备好后会在这里显示。'),
    plan ? h('h3', null, plan.title) : null,
    ready ? h('div', null, h('p', null, plan.objective), h('p', null, plan.outline), h('p', null, plan.practice),
      h('label', null, '补充意见（选填）',
        textField({ rows: 3, maxLength: 3000, value: note, disabled: busy,
          placeholder: '还希望老师了解什么？可以补充你的基础、想看的例子或练习偏好。',
          onChange: event => setNote(event.target.value) }))) : null,
    recent ? h('p.mm-meta', null, usage || '确认生成时，将参考本科目近期作答和答疑提问。') : null,
    history.length ? h('label.mm-application__option', null,
      h('input', { type: 'checkbox', role: 'switch', checked: historyFor === id, disabled: busy,
        onChange: event => setHistoryFor(event.target.checked ? id : null) }),
      '也参考本机关联的历史答疑',
      h('span.mm-meta', null, '仅本次补课，最多核对本科目 4 个会话。与在线答疑合计最多引用 4 条提问。')) : null,
    message || error || pollError ? h('p', { role: 'alert' }, error || pollError || message) : null,
    h('div.mm-btnrow', null,
      !completed && phase !== 'writing' ? uiButton({ disabled: busy, onClick: () => act('cancel') }, '取消申请') : null,
      h('span.mm-spacer'),
      ready && phase !== 'failed' && note.trim() ? uiButton({ disabled: busy, onClick: () => act('revise') },
        busy ? '正在整理方案…' : '根据补充意见更新方案') : null,
      ready && phase !== 'failed' ? uiButton({ variant: 'primary', disabled: busy, onClick: () => act('confirm') },
        '确认生成补充课程') : null,
      ready && phase === 'failed' && recoverable ? uiButton({ disabled: busy, onClick: () => act('republish') },
        busy ? '正在验收…' : '重新验收现有稿件') : null,
      ready && phase === 'failed' && canRepair ? uiButton({ disabled: busy, onClick: () => act('repair') },
        busy ? '正在修复…' : '让原作者修复稿件') : null,
      ready && phase === 'failed' ? uiButton({ variant: 'primary', disabled: busy, onClick: () => act('confirm') },
        '重新制作') : null,
      completed ? uiButton({ variant: 'primary', type: 'button',
        onClick: () => subject.supplements?.some(n => n.id === id) ? onRead(id) : onRefresh?.() },
        subject.supplements?.some(n => n.id === id) ? '开始阅读' : '刷新目录') : null));
}

export function SupplementPanel({
  subject, workspace, surface, onRefresh, onRead, submitted,
  planning = false, initialSessionId = '', onSessionBound = null,
}) {
  const [application, setApplication] = useState(null);
  const [held, setHeld] = useState(null);
  const [error, setError] = useState('');
  const recovery = useRef(null);
  const initialRef = useRef(initialSessionId);
  const coachIdRef = useRef('');
  const [retry, setRetry] = useState(0);
  const providedSurface = useChatSurface();
  const embed = surface ?? providedSurface;
  const servicesVersion = useReaderServices();
  const sessions = readerHost().sessions;
  const available = !!(sessions?.open && (readerHost().messages || typeof embed === 'function'));
  const slug = subject.slug;
  // 大纲变更时保持会话及输入草稿，仅在重新打开或重试时核对版本；若首帧来自乐观占位，只更新引用不触发重连。
  const versionRef = useRef(subject.settings?.version);
  if (subject.settings?.version) versionRef.current = subject.settings.version;
  const [version, setVersion] = useState(subject.settings?.version);
  useEffect(() => {
    if (!available) {
      setHeld(null);
      setApplication(submitted?.application || null);
      return undefined;
    }
    let active = true;
    let reference;
    const release = () => {
      void optionalHostCall(() => reference?.release?.());
      reference = null;
    };
    async function connect() {
      const presetSessionId = !retry ? initialRef.current : '';
      let sessionId = presetSessionId;
      if (presetSessionId) {
        initialRef.current = '';
        setApplication(null);
      } else {
        const expectedVersion = version || versionRef.current;
        const body = submitted && !retry ? submitted : await courseSupplement(workspace, { slug, settings: { version: expectedVersion } }, recovery.current || {});
        recovery.current = null;
        sessionId = body.sessionId;
        if (!active) return;
        setApplication(body.application || null);
      }
      if (!sessionId) throw new Error('无法打开学习总控。');
      try { await sessions.refresh?.(); } catch { /* 仍可按 id 绑定 */ }
      if (!active) return;
      reference = sessions.open(sessionId, 'marmuse-supplement');
      if (!reference) throw new Error('宿主未返回学习会话。');
      await reference.ready;
      if (active) {
        coachIdRef.current = sessionId;
        setHeld(reference);
        onSessionBound?.();
      }
    }
    setError('');
    setHeld(null);
    connect().catch(reason => {
      release();
      if (active) { recovery.current = null; setError(reason); onRefresh?.(); }
    });
    return () => { active = false; release(); };
  }, [workspace, slug, sessions, available, version, retry, onRefresh]);

  useSessionUsageSync({
    servicesVersion,
    workspace,
    subjectSlug: slug,
    kind: 'coach',
    sessionId: held ? coachIdRef.current : '',
    reference: held,
    title: (planning ? '建纲对话 · ' : '学习总控 · ') + subject.name,
  });

  return h('section', {
    className: planning ? 'mm-supplement mm-supplement--planning' : 'mm-supplement',
    id: 'mm-supplement',
    'aria-label': planning ? '建纲对话' : '学习总控',
  },
    h('strong', null, (planning ? '建纲对话 · ' : '学习总控 · ') + subject.name),
    h('p.mm-meta', null, planning
      ? '与学习总控确认范围、基础与节奏；大纲写好后目录会自动出现，随时可先切去「参考资料」添加笔记。'
      : '可以聊聊学习中的难点、调整后续课程，或一起复盘；需要单独补一课时，可在目录里提交申请。'),
    !available || error ? h('div', { role: 'alert' },
      h('p', null, error?.message || '当前宿主无法嵌入对话，请检查会话服务。'),
      h(CoachRecovery, { error, connect: action => {
        recovery.current = action; setVersion(subject.settings?.version); setRetry(value => value + 1);
      } }),
      available ? uiButton({ onClick: () => {
        setVersion(subject.settings?.version); setRetry(value => value + 1);
      } }, '重新连接') : null)
      : held ? h('div.mm-asksession', null,
        h(CoachPanel, {
          key: coachIdRef.current, id: coachIdRef.current, workspace, embed, reference: held, onRefresh,
          empty: () => uiButton({ onClick: () => setRetry(value => value + 1) }, '总控未连接，点击重新连接'),
          fallback: h('p', null, '宿主未加载对话组件，请从侧边栏继续。'),
        }))
        : h('p.mm-meta', { role: 'status' }, planning ? '正在连接建纲对话…' : '正在连接学习总控…'),
    application ? h(SupplementReview, { key: application.id, application, subject, workspace, onUpdate: setApplication, onRefresh, onRead }) : null);
}
