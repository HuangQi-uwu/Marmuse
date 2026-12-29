import { LIMITS, READER_ROUTES } from './contract.js';
import { textField } from './ui-fields.js';
import { iconButton, uiButton, segmentedControl } from './ui-controls.js';
import { jsonPost, requestJson } from './http.js';
import { h, memo, useEffect, useRef, useState } from './runtime.js';
import { RevisionPreview } from './revision-preview.js';
import { mathParagraphs } from './math.js';
import { routeMessage } from './constants.js';

const REVISION_ENDPOINT = READER_ROUTES.revision.path;
const revisionLabels = { writing: '正在修订', review: '等待你核对', failed: '修订未完成',
  copying: '发布中断', complete: '本课已修订', cancelled: '已放弃上次修订' };

const RevisionQuestions = memo(function RevisionQuestions({ groups, items, setItems, busy }) {
  const remove = item => setItems(prev => prev.filter(other => other !== item));
  let offset = 0;
  return groups.flatMap(group => {
    const startIndex = typeof group.startIndex === 'number' ? group.startIndex : offset;
    offset = startIndex + group.questions.length;
    return group.questions.map((question, index) => {
      const anchor = group.anchor.keys[0];
      const selected = items.find(item => item.kind === 'question' && item.anchor === anchor && item.index === index);
      return h('label', { key: group.index + '/' + index },
        h('input', { type: 'checkbox', disabled: busy, checked: !!selected, onChange: () => selected ? remove(selected)
          : setItems(prev => [...prev, { kind: 'question', anchor, index }]) }),
        'Q' + (startIndex + index + 1) + '（第 ' + (group.index + 1) + ' 组）　', mathParagraphs(question.q || '', 'pick-' + group.index + '-' + index));
    });
  });
});

function RevisionInput({ draft, rewrite, busy, active, hasItems, blocked, previous, submit }) {
  const [note, update] = useState(() => draft.text);
  function setNote(text) {
    draft.text = text;
    update(text);
  }
  return h('div', null,
    !rewrite && previous && !note ? uiButton({ disabled: busy, onClick: () => setNote(previous),
    }, '沿用上次说明') : null,
    h('label.mm-revision__note', null, rewrite ? '新版要求（选填）' : '哪里需要修正？', textField({ rows: 4, maxLength: LIMITS.revisionTextUnits, value: note, disabled: busy,
      placeholder: rewrite ? '例如，改用几何直观重新讲解。' : '例如，第二个选项和解析相互矛盾，请一起核对。', onChange: event => setNote(event.target.value) })),
    active ? h('p', null, '本课正在制作或修订，请稍后刷新。') : null,
    uiButton({ variant: 'primary', className: 'mm-revision__submit',
      type: 'button', onClick: () => submit(note),
      busy, disabled: blocked || (!rewrite && !hasItems && !note.trim()),
    }, rewrite ? '生成新版草稿' : '提交修复请求'));
}

export function RevisionPanel({ workspace, subject, node, docRef, groups, items, setItems, draft, onRefresh, onPick }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [rewrite, setRewrite] = useState(false);
  const current = useRef(null);
  const job = data?.job, phase = job?.phase, preview = data?.preview;
  const editing = !job || phase === 'complete' || phase === 'cancelled';
  const stale = data && node.revision_version !== data.baseline;
  const invalid = items.length > LIMITS.revisionItems || items.some(item => item.text?.length > LIMITS.revisionTextUnits);
  const query = '?subject=' + encodeURIComponent(subject.slug) + '&node=' + encodeURIComponent(node.id);
  async function request(action, poll = false, fields = {}) {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setBusy(true); setError('');
    try {
      const { response, body: result } = await requestJson(REVISION_ENDPOINT + query + (poll ? '&poll=' + job.id : ''), {
        signal: controller.signal, ...(action ? jsonPost({
          action, workspace, subject: subject.slug, node: node.id, id: job?.id,
          expectedVersion: data.baseline, settings: data.settings, proposal: preview?.version,
          ...(action === 'start' ? { items: rewrite ? [] : items, mode: rewrite ? 'rewrite' : 'repair' } : {}), ...fields,
        }) : { method: 'GET' }),
      });
      if (controller.signal.aborted) return;
      if (!response.ok || !result) throw new Error(routeMessage(result) || '无法读取修订。');
      if (result.workspace !== workspace) throw new Error('学习工作区已切换，请刷新。');
      if (result.pending) setData(previous => ({ ...previous }));
      else setData(result);
      if (action === 'start') { setItems([]); draft.text = ''; setExpanded(false); setRewrite(false); }
      if (action === 'publish' || action === 'rollback') onRefresh();
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason.message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    request();
    return () => current.current?.abort();
  }, []);
  useEffect(() => {
    if (phase !== 'writing' || !data.active || busy || error) return undefined;
    const timer = setTimeout(() => request(null, true), 4000);
    return () => clearTimeout(timer);
  }, [data, busy, error]);
  const button = (text, click, disabled = false) => uiButton({ disabled: busy || disabled, onClick: click }, text);
  const remove = item => setItems(prev => prev.filter(other => other !== item));
  const total = groups.reduce((sum, group) => sum + group.questions.length, 0);
  const canRecover = phase === 'writing' || (phase === 'failed' && /超时|刷新检查/.test(job?.message || ''));
  return h('div.mm-right__body.mm-profile.mm-revision', { 'data-view': '修复' },
    h('div.mm-revision__head', null, h('h2', null, '修复本课'),
      iconButton('refresh', { variant: 'ghost', className: 'mm-refresh-btn', title: '刷新状态', disabled: busy, onClick: () => request() })),
    stale || error ? button('重新加载课件', onRefresh) : null,
    error || data?.previewError ? h('p', { role: 'alert' }, error || data.previewError) : null,
    !data && !error ? h('p', null, '正在读取本课…') : null,
    stale ? h('p', { role: 'alert' }, '正文或题库已有新版，请重新加载后核对。') : null,
    job ? h('div.mm-revision__status', { role: 'status', 'data-phase': phase },
      h('strong', null, revisionLabels[phase]),
      job.message ? h('p', null, job.message) : null,
      phase === 'failed' ? h('p.mm-revision__safe', null, '原课件未被改动，可重新尝试或放弃本次请求。') : null,
      !editing ? h('details', null, h('summary', null, '本次请求'), h('p', null, job.note),
        job.items.map((item, i) => h('blockquote', { key: i }, mathParagraphs(item.text || item.question?.q || '', 'request-' + i)))) : null) : null,
    data?.archived ? h('details', null, h('summary', null, '查看修订前的作答与草稿'),
      h('pre', null, data.archived), h('small', null, data.archive)) : null,
    data && editing ? h('div', null,
      segmentedControl({ className: 'mm-revision__modes', label: '修订模式',
        choices: [['repair', '局部修订'], ['rewrite', '重新生成本课']],
        selected: rewrite ? 'rewrite' : 'repair', disabled: busy, onPick: mode => setRewrite(mode === 'rewrite'),
      }),
      rewrite ? h('p', null, '重新编写本课正文与练习，保留标题和实验附件。确认前不会清空记录。')
        : h('div', null, h('p', null, '可划选多处原文、勾选题目，或直接填写说明。'),
      onPick ? button('收起面板，划选一段原文', onPick) : null,
      total ? h('details', { open: expanded, onToggle: e => setExpanded(e.currentTarget.open) },
        h('summary', null, '选取题目 · ' + total + ' 题'),
        expanded ? h(RevisionQuestions, { groups, items, setItems, busy }) : null) : null,
      items.length ? h('div.mm-revision__count', null, '已选 ' + items.length + ' / ' + LIMITS.revisionItems) : null,
      items.map((item, index) => h('blockquote', { key: index },
        mathParagraphs(item.kind === 'text' ? item.text : '题目 · ' + (node.pool[item.anchor]?.[item.index]?.q || ''), 'chosen-' + index),
        h('div', null, button('移除', () => remove(item))))),
      invalid ? h('p', { role: 'alert' }, '最多选 ' + LIMITS.revisionItems + ' 项，每段最多 ' + LIMITS.revisionTextUnits + ' 字，请移除超限内容。') : null),
      h(RevisionInput, {
        draft, rewrite, busy, active: data.active, hasItems: !!items.length,
        blocked: stale || data.active || (!rewrite && invalid),
        previous: phase === 'cancelled' && job.note,
        submit: note => request('start', false, { note }),
      }),
      h('div.mm-revision__hint', null, '提交后先预览，确认后才替换本课。'),
      data.history?.length ? h('details', null, h('summary', null, '版本记录 · V' + (data.history.length + 1)),
        h('p', null, '当前 V' + (data.history.length + 1) + '　' + data.history.at(-1).description),
        data.history.map((entry, i) => h('div.mm-version', { key: entry.id },
          h('b', null, 'V' + (i + 1) + '　' + (i ? data.history[i - 1].description : '首次发布')),
          h('small', null, '存档于 ' + new Date(entry.date).toLocaleString()),
          button('与当前版比较', () => request('restore', false, { source: entry.id }), stale || data.active))).reverse()) : null) : null,
    phase === 'writing' && data.active ? h('p', null, '可以继续阅读，稍后回到本课查看修订稿。') : null,
    phase === 'review' && (job.settings !== data.settings || job.version !== data.baseline)
      ? h('p', { role: 'alert' }, '原稿、大纲或预设已更新，请放弃旧稿并重新提交。') : null,
    preview && phase === 'review' ? h(RevisionPreview, {
      key: job.id + preview.impact.token, preview, job, subject, node, docRef, request, busy, error,
      blocked: data.active || stale || job.version !== data.baseline || job.proposal !== preview.version || job.settings !== data.settings,
    }) : null,
    phase === 'copying' ? h('div.mm-btnrow', null,
      button('继续发布', () => request('publish'), data.active),
      button('撤回中断的发布', () => request('rollback'), data.active)) : null,
    !editing && !data.active && phase === 'writing' ? h('p', null, '上次修订已中断。可检查作者是否交稿，或放弃并重新提交。') : null,
    !editing && !data.active && phase !== 'copying' ? h('div.mm-btnrow', null,
      phase === 'failed' ? uiButton({ variant: 'primary', disabled: busy || stale, onClick: () => request('retry') }, '重新尝试') : null,
      canRecover ? button('检查已交稿件', () => request('recover')) : null,
      button(job.restoreId ? '取消版本比较' : '放弃本次修订', () => request('discard'))) : null);
}
