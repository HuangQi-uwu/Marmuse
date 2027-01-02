import { checkedComponents, contentVersion } from './interactive.ts';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { LIMITS } from '../core/contracts.ts';
import { RevisionError } from './revision-error.ts';
import { lessonDirectory } from './supplements.ts';
import { buildSubject } from './library.ts';
import { courseDirectory } from './course-settings.ts';
import { running, readGeneration } from './course-generation.ts';
import { workspaceConfig, ownSession } from './configuration.ts';
import { readLessonAuthors } from './lesson-authors.ts';
import { pendingPublication, revisionRead, revisionSave, revisionWork, revisionFile, revisionRoot, readBundle, draftBundle, lessonBaseline,
  validateRevision, publishRevision, rollbackRevision, versionList, historySource, revisionPreview } from './revisions.ts';
import type { Revision } from './revisions.ts';

function locate(workspace: string, subject: unknown, id: unknown) {
  const dir = courseDirectory(workspace, subject);
  if (!dir || typeof subject !== 'string') throw new RevisionError(400, 'subject-invalid', '科目不正确或不存在。');
  if (typeof id !== 'string' || !/^[a-z0-9]+([.-][a-z0-9]+)*$/.test(id)) throw new RevisionError(400, 'node-invalid', '节点不正确。');
  const course = buildSubject(dir, subject, workspace);
  if (course.slug !== subject) throw new RevisionError(409, 'record-corrupt', '科目目录与档案不一致。');
  const node = [...course.nodes, ...course.supplements ?? []].find(n => n.id === id);
  const filename = node?.lesson?.split('/').pop();
  if (!node || !filename || !/^\d{4}-[a-z0-9.-]+\.md$/.test(filename)) throw new RevisionError(404, 'lesson-missing', '本课没有可修复的正式课件。');
  const target = lessonDirectory(dir, id);
  if (!target) throw new RevisionError(404, 'lesson-missing', '找不到课件目录。');
  return { dir: target, course, node, stem: filename.slice(0, -3) };
}
export function revisionView(workspace: string, subject: unknown, id: unknown) {
  const { dir, course, node, stem } = locate(workspace, subject, id);
  const job = revisionRead(dir, node.id);
  const baseline = lessonBaseline(dir, stem);
  const root = job ? path.relative(dir, revisionRoot(dir, node.id, job.id)) : '';
  let preview = null;
  let previewError = '';
  if (job?.phase === 'review') {
    try {
      const original = {
        markdown: fs.readFileSync(revisionFile(dir, root + '/before.md'), 'utf8'),
        quiz: fs.readFileSync(revisionFile(dir, root + '/before.quiz.json'), 'utf8'),
      };
      const proposed = {
        markdown: fs.readFileSync(revisionFile(dir, root + '/deliver/' + job.stem + '.md'), 'utf8'),
        quiz: fs.readFileSync(revisionFile(dir, root + '/deliver/' + job.stem + '.quiz.json'), 'utf8'),
      };
      const previous = readBundle(dir, root + '/before');
      const current = draftBundle(dir, root, proposed.markdown);
      if (contentVersion(original.markdown, original.quiz, previous) !== job.version
          || contentVersion(proposed.markdown, proposed.quiz, current) !== job.proposal) throw new RevisionError(409, 'version-conflict', '快照已变更。');
      const { old: _old, next: _next, ...impact } = revisionPreview(dir, job, { ...original, interactive: previous }, { ...proposed, interactive: current });
      preview = { impact, interactiveChanged: current !== previous, before: original, after: proposed, version: job.proposal, quizChanged: original.quiz !== proposed.quiz };
    } catch { previewError = '无法核对修订快照或学习记录，请检查文件后刷新。'; }
  }
  let archived: unknown = null;
  if (job?.phase === 'complete') {
    try {
      const plan = historySource(dir, node.id, job.id);
      archived = plan.old.attempts !== plan.next.attempts ? plan.old.attempts : null;
    } catch { previewError = '无法读取现行格式的修订归档，原件已保留。'; }
  }
  return { workspace, history: versionList(dir, node.id), baseline: baseline.version, settings: course.settings.version, job, preview, previewError, archived,
    active: revisionWork.has(dir, node.id) || running.has(dir, node.id), archive: job ? path.join(root, 'publish.json').split(path.sep).join('/') : '' };
}

export function reviewDraft(dir: string, subject: string, workspace: string, job: Revision) {
  const root = path.relative(dir, revisionRoot(dir, job.node, job.id));
  const file = revisionFile(dir, root + '/review.json');
  if (!fs.existsSync(file)) throw new RevisionError(409, 'operation-id-conflict', '尚未收到修订稿。原课件未变，可稍后再检查或重新尝试。');
  let signed;
  const raw = fs.readFileSync(file, 'utf8');
  try { signed = JSON.parse(raw); }
  catch { throw new RevisionError(409, 'operation-id-conflict', '交稿说明还不完整，请稍后再检查。'); }
  if (signed?.ready === false) throw new RevisionError(409, 'operation-id-conflict', String(signed.summary || '作者未完成修订。').slice(0, 2000));
  if (signed?.ready !== true || typeof signed.summary !== 'string' || !signed.summary.trim()) throw new RevisionError(409, 'operation-id-conflict', '尚未收到完整交稿说明。');
  const { course, node, stem } = locate(workspace, subject, job.node);
  if (job.stem !== stem || course.settings.version !== job.settings || lessonBaseline(dir, stem).version !== job.version) {
    throw new RevisionError(409, 'version-conflict', '大纲、预设或原文已变化，请重新修订。');
  }
  const { proposal } = validateRevision(dir, job, node.title);
  revisionSave(dir, { ...job, phase: 'review', message: signed.summary.slice(0, 2000), proposal });
}

export function requestRevision(workspace: string, body: Record<string, unknown>) {
  const { dir, course, node, stem } = locate(workspace, body.subject, body.node);
  if (body.workspace !== workspace) throw new RevisionError(409, 'version-conflict', '学习工作区已切换，请刷新。');
  const job = revisionRead(dir, node.id);
  if (revisionWork.has(dir, node.id) || running.has(dir, node.id)) throw new RevisionError(409, 'operation-id-conflict', '本课已有制作或修订任务，请等交稿。');
  const restore = body.action === 'restore';
  const again = body.action === 'retry' || body.action === 'refine';
  if (body.action === 'start' || restore || again) {
    const baseline = lessonBaseline(dir, stem);
    if (again && (!job || job.id !== body.id || (body.action === 'retry' ? job.phase !== 'failed' : job.phase !== 'review')
        || job.settings !== course.settings.version || job.version !== baseline.version || job.restoreId)) {
      throw new RevisionError(409, 'version-conflict', '请求已过期，请刷新后重新选择。');
    }
    const source = restore ? historySource(dir, node.id, String(body.source)) : null;
    let draft = source?.before;
    if (body.action === 'refine' && job) {
      const preview = revisionView(workspace, body.subject, body.node).preview;
      if (!preview || preview.version !== body.proposal) throw new RevisionError(409, 'version-conflict', '修订稿已变化，请刷新。');
      draft = { ...preview.after, interactive: draftBundle(dir, path.relative(dir, revisionRoot(dir, node.id, job.id)), preview.after.markdown) };
    }
    if (again && job) body = { ...body, items: job.items, mode: job.mode,
      note: body.action === 'refine' ? body.note : job.note };
    if (restore) body = { ...body, note: '恢复历史课件和可用的学习记录', items: [] };
    if (body.mode === 'rewrite' && !body.note) body = { ...body, note: '按本课目标重新生成整课。' };
    if (course.generations.some(g => g.node === node.id && g.partial)) throw new RevisionError(409, 'operation-id-conflict', '请先处理中断的制作。');
    if (pendingPublication(dir)) throw new RevisionError(409, 'operation-id-conflict', '请先处理本科目中断的发布。');
    if (!again && job && !['complete', 'cancelled'].includes(job.phase)) throw new RevisionError(409, 'operation-id-conflict', '请先处理或放弃上次修订。');
    if (body.expectedVersion !== baseline.version || body.settings !== course.settings.version) throw new RevisionError(409, 'version-conflict', '课程已有新版，请刷新后重新选取。');
    if (!Array.isArray(body.items) || body.items.length > LIMITS.revisionItems || (!body.items.length && !String(body.note || '').trim())
        || typeof body.note !== 'string' || body.note.length > LIMITS.revisionTextUnits) throw new RevisionError(400, 'body-invalid', '请选取原文或题目，并简要说明问题。');
    const items = body.items.map((raw: unknown) => {
      if (!raw || typeof raw !== 'object') throw new RevisionError(400, 'body-invalid', '修订引用不正确。');
      const item = raw as Record<string, unknown>;
      if (item.kind === 'question' && typeof item.anchor === 'string' && Object.hasOwn(node.pool, item.anchor) && Number.isInteger(item.index)) {
        const question = (node.pool[item.anchor] as unknown[])?.[Number(item.index)];
        if (!question) throw new RevisionError(409, 'version-conflict', '所选题目已变化，请刷新。');
        return { kind: 'question', anchor: item.anchor, index: item.index, question };
      }
      if (item.kind === 'text' && typeof item.text === 'string' && item.text.trim() && item.text.length <= LIMITS.revisionTextUnits) return { kind: 'text', text: item.text };
      throw new RevisionError(400, 'body-invalid', '修订引用不正确。');
    });
    const old = readLessonAuthors(dir)[node.id];
    const generation = readGeneration(dir, node.id);
    const authorSession = old?.session || (generation && ownSession(generation) ? generation.session : '');
    const id = randomUUID(), root = path.relative(dir, revisionRoot(dir, node.id, id));
    const next: Revision = { host: workspaceConfig().host, format: 1, id, node: node.id, stem, version: baseline.version, settings: course.settings.version,
      initialTier: node.tier, epoch: job?.epoch, position: job?.position,
      mode: restore ? 'restore' : body.mode === 'rewrite' ? 'rewrite' : 'repair',
      restoreId: restore ? String(body.source) : undefined, parent: body.action === 'refine' ? job?.id : undefined,
      phase: 'writing', session: 'marmuse-revision-' + randomUUID(), authorSession,
      note: body.note, items, created: new Date().toISOString(), message: '' };
    fs.mkdirSync(path.dirname(revisionFile(dir, root + '/deliver/' + stem + '.md')), { recursive: true });
    if (baseline.interactive) fs.writeFileSync(revisionFile(dir, root + '/before.interactive.json'), baseline.interactive, { flag: 'wx' });
    const seed = draft ?? baseline;
    for (const [key, html] of Object.entries(checkedComponents(seed.markdown, seed.interactive || ''))) {
      const file = revisionFile(dir, root + '/deliver/interactive/' + key + '.html');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, html, { flag: 'wx' });
    }
    for (const [file, content] of [['before.md', baseline.markdown], ['before.quiz.json', baseline.quiz],
      ['deliver/' + stem + '.md', draft?.markdown ?? baseline.markdown], ['deliver/' + stem + '.quiz.json', draft?.quiz ?? baseline.quiz]]) {
      fs.writeFileSync(revisionFile(dir, root + '/' + file), content, { flag: 'wx' });
    }
    if (restore) {
      const { proposal } = validateRevision(dir, next, node.title);
      revisionSave(dir, { ...next, phase: 'review', proposal, message: '请核对历史版本。确认后将同时恢复当时的学习记录。' });
      return null;
    }
    const previousError = body.action === 'retry' && job?.message ? job.message.trim() : '';
    revisionSave(dir, next);
    return { dir, subject: course.slug, next, previousError };
  }
  if (!job || body.id !== job.id) throw new RevisionError(409, 'version-conflict', '修订批次已变更，请刷新。');
  if (body.action !== 'discard' && job.stem !== stem) throw new RevisionError(409, 'version-conflict', '节点位次已变化，请重新修订。');
  if (body.action === 'recover' && ['writing', 'failed'].includes(job.phase)) {
    reviewDraft(dir, course.slug, workspace, job);
  } else if (body.action === 'publish') {
    if (job.phase !== 'copying') {
      if (pendingPublication(dir)) throw new RevisionError(409, 'operation-id-conflict', '请先处理另一课中断的发布。');
      if (body.proposal !== job.proposal || body.expectedVersion !== job.version) {
        throw new RevisionError(409, 'version-conflict', '正式内容或修订稿已变化，请重新预览确认。');
      }
    }
    publishRevision(dir, job, node.title, course.settings.version, body);
  } else if (body.action === 'rollback') rollbackRevision(dir, job);
  else if (body.action === 'discard') {
    if (!['writing', 'review', 'failed'].includes(job.phase)) throw new RevisionError(409, 'operation-id-conflict', '当前修订不能放弃，请先等作者结束或处理发布中断。');
    revisionSave(dir, { ...job, phase: 'cancelled', message: '草稿已保留，未修改正式内容。' });
  } else throw new RevisionError(400, 'body-invalid', '不支持这项修订操作。');
  return null;
}
