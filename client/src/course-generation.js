import { icon } from './icons.js';
import { iconButton, uiButton } from './ui-controls.js';
import { jsonPost, requestJson } from './http.js';
import { COURSE_ENDPOINT, routeMessage } from './constants.js';
import { h, useState } from './runtime.js';

export async function postCourse(action, subject, data) {
  const { response, body } = await requestJson(COURSE_ENDPOINT + action, jsonPost({ subject: subject.slug, expectedVersion: subject.settings.version, ...data, workspace: subject.workspace }), { strict: true });
  if (!response.ok || !body.ok) throw new Error(routeMessage(body) || '操作失败，请刷新重试。');
  return body;
}

const generationLabels = { writing: '制作中', review: '待发布', publishing: '发布中', complete: '已完成', failed: '生成失败' };

export function hasLesson(node) {
  return !!(node.lesson || node.lesson_md);
}

export function courseJobs(subject) {
  return subject.generations || (subject.generation ? [subject.generation] : []);
}

export function courseState(subject, node) {
  if (hasLesson(node)) return '已生成';
  const job = courseJobs(subject).find(g => g.node === node.id);
  return job?.node === node.id ? generationLabels[job.phase] : '无课件';
}

export function GenerateNext({ subject, onRefresh, inline = false, target = null }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const jobs = courseJobs(subject);
  const next = target || subject.nodes.find(node => !hasLesson(node) && !jobs.some(g => g.active && g.node === node.id))
    || subject.nodes.find(node => !hasLesson(node));
  const job = jobs.find(g => g.node === next?.id);
  const locked = job?.partial && !job.recoverable;
  async function generate(restart = false, verifyOnly = false) {
    if (!next || busy || job?.active || locked) return;
    setBusy(true);
    setNotice('');
    try {
      const action = verifyOnly ? { recover: true } : restart ? { restart: true } : job?.repairable ? { repair: true } : job?.recoverable ? { recover: true } : job?.resumable ? { resumeDraft: true } : {};
      await postCourse('next', subject, { node: next.id, ...action });
    } catch (error) {
      setNotice(error.message);
    } finally {
      setBusy(false);
      onRefresh();
    }
  }
  const label = busy ? '提交中…' : job?.active ? generationLabels[job.phase]
    : !next ? '全部已生成' : locked ? '需核对文件' : job?.repairable ? '继续修复' : job?.recoverable ? '复验并发布'
    : job?.resumable ? '沿用讲解继续出题' : job ? '重试本课' : target ? '生成本课' : '生成下一课';
  return h('div.mm-next', null,
    uiButton({ variant: 'primary', 'data-proto': target ? 'generate-lesson' : inline ? 'retry-lesson' : 'generate-next',
      disabled: busy || job?.active || locked || !next || !subject.settings, onClick: () => generate(),
      title: next ? label + ' · ' + next.title : '所有课程都已有课件' }, label),
    inline && job?.repairable && job.recoverable && uiButton({ disabled: busy, onClick: () => generate(false, true),
      title: '仅复验现有文件，不调用模型' }, '复验并发布'),
    inline && (job?.recoverable || job?.resumable || job?.repairable) && !job.partial ? uiButton({ disabled: busy,
      title: '保留旧稿，重新调用模型制作本课', onClick: () => generate(true) }, '重新制作') : null,
    notice ? h('button.mm-next__notice', { type: 'button', role: 'status', onClick: () => setNotice('') }, notice, ' ', icon('close', 14)) : null);
}

export function GenerationSummary({ subject, stages = [], onRefresh }) {
  const [issue, setIssue] = useState('');
  function progress(node) {
    const stage = stages.find(item => item.subject === subject.slug && item.node === node);
    if (!stage) return null;
    return h('p', null, stage.message, uiButton({ onClick: async () => {
      setIssue('');
      try { await postCourse('stop', subject, { id: stage.id }); onRefresh(); }
      catch (error) { setIssue(error.message); }
    } }, '停止制作'));
  }
  const pendingJobs = courseJobs(subject).filter(job => job.phase !== 'complete');
  const extras = subject.supplementJobs || [];
  const count = subject.nodes.filter(hasLesson).length;
  return h('div.mm-generation', null,
    h('div', { role: 'status' },
      h('strong', null, '课件已生成 ' + count + ' / ' + subject.nodes.length),
      issue && h('p', { role: 'alert' }, issue),
      pendingJobs.map(job => h('div', { key: job.node },
        '《' + (subject.nodes.find(n => n.id === job.node)?.title || job.node) + '》' + generationLabels[job.phase],
        job.active ? progress(job.node) : null,
        job.message ? h('details', null, h('summary', null, '查看错误详情'), h('p', null, job.message)) : null,
        job.repairable ? h('p', null, '继续修复将沿用本课原稿，可能消耗模型额度。') : job.recoverable ? h('p', null, '复验会沿用原稿，不消耗模型额度。请到对应课程卡片操作。') : null)),
      extras.map(job => h('div', { key: job.id }, '《' + job.title + '》' + (job.phase === 'writing' ? '制作中' : job.phase === 'planning' ? '方案确认中' : job.phase === 'failed' ? '生成失败' : '已生成'),
        job.phase === 'writing' ? progress(job.id) : null,
        job.message ? h('p', null, job.message) : null))),
    pendingJobs.length || extras.length ? iconButton('refresh', { variant: 'ghost', className: 'mm-refresh-btn', title: '刷新状态', onClick: onRefresh }) : null);
}
