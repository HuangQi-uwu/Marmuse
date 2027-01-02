import { trustPublished } from './interactive-trust.ts';
import { checkedComponents, contentVersion, packInteractive } from './interactive.ts';
import { RevisionError } from './revision-error.ts';
import { recordSnapshot, writeTier, checkRecords } from './revision-records.ts';
import { nextRecords, recordImpact, questionMapping, revisionScale, type Records } from '../core/revision-impact.ts';
import { writeAtomicFile } from './atomic-file.ts';
import { checkPoolKinds } from '../core/questions.ts';
import { lessonRecord } from './lesson-record.ts';
// 每次修订独立保存正文、题库、学习记录及发布日志。
// 所有写入在同一宿主同步完成，崩溃后的部分写入只能显式续办或撤回。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseLesson } from '../core/lesson.ts';
import { decodeImageSrc } from '../core/format.ts';
import { renderMathError } from './math.ts';
import { isWithinReal, realPathOf } from './paths.ts';

import { LessonLocks } from './course-generation.ts';
import type { GenerationUsage } from './course-generation.ts';
export const revisionWork = new LessonLocks();
export interface Revision {
  host?: string;
  format: 1; id: string; node: string; stem: string; version: string; settings: string;
  phase: 'writing' | 'review' | 'failed' | 'copying' | 'complete' | 'cancelled';
  session: string; authorSession: string; note: string; items: unknown[];
  mode?: 'repair' | 'rewrite' | 'restore'; restoreId?: string; epoch?: string; position?: string;
  completed?: string; summary?: string; parent?: string; initialTier?: string;
  created: string; message: string; proposal?: string; planVersion?: string;
  tokenUsage?: GenerationUsage;
}
export function revisionHash(value: string | Buffer) { return createHash('sha256').update(value).digest('hex'); }
export function revisionFile(dir: string, relative: string) {
  const file = path.resolve(dir, relative);
  if (!isWithinReal(realPathOf(dir), file)) throw new RevisionError(400, 'path-invalid', '修订路径越界。');
  for (let parent = path.dirname(file); parent !== dir; parent = path.dirname(parent)) {
    if (parent === path.dirname(parent)) throw new RevisionError(400, 'path-invalid', '修订路径越界。');
    const stat = fs.lstatSync(parent, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw new RevisionError(400, 'path-invalid', '修订目录不能使用链接或普通文件。');
  }
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw new RevisionError(400, 'path-invalid', '修订文件不能使用链接或目录。');
  return file;
}
export function revisionRoot(dir: string, node: string, id: string) {
  if (!/^[a-z0-9]+([.-][a-z0-9]+)*$/.test(node) || !/^[a-f0-9-]{36}$/.test(id)) throw new RevisionError(400, 'body-invalid', '修订编号不正确。');
  return path.join(dir, '.revisions', node, id);
}
export function revisionRead(dir: string, node: string): Revision | null {
  const file = revisionFile(dir, '.revisions/' + node + '/current.json');
  if (!fs.existsSync(file)) return null;
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!value || value.format !== 1 || value.node !== node || !/^[a-f0-9-]{36}$/.test(value.id)
      || !/^\d{4}-[a-z0-9.-]+$/.test(value.stem) || value.stem.slice(5) !== node || !/^[\w.-]{1,160}$/.test(value.session)
      || typeof value.note !== 'string' || typeof value.message !== 'string' || !Array.isArray(value.items)
      || !['writing', 'review', 'failed', 'copying', 'complete', 'cancelled'].includes(value.phase)) throw new RevisionError(409, 'record-corrupt', '修订记录格式不可读，已保留现场。');
  return value as Revision;
}
export function pendingPublication(dir: string) {
  const root = path.join(dir, '.revisions');
  const stat = fs.lstatSync(root, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!stat.isDirectory()) throw new RevisionError(400, 'path-invalid', '修订目录无效。');
  return fs.readdirSync(root).some(node => /^[a-z0-9]+([.-][a-z0-9]+)*$/.test(node) && revisionRead(dir, node)?.phase === 'copying');
}
function writeJson(dir: string, relative: string, value: unknown) {
  writeAtomicFile(revisionFile(dir, relative), JSON.stringify(value, null, 2) + '\n');
}
export function revisionSave(dir: string, job: Revision) {
  const root = '.revisions/' + job.node + '/';
  writeJson(dir, root + job.id + '/request.json', job);
  writeJson(dir, root + 'current.json', job);
}
export function readBundle(dir: string, name: string) {
  const file = revisionFile(dir, name + '.interactive.json');
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat) return '';
  if (!stat.size || stat.size > 2_097_152) throw new RevisionError(422, 'markdown-invalid', '交互文件大小无效。');
  return fs.readFileSync(file, 'utf8');
}

export function draftBundle(dir: string, root: string, markdown: string) {
  try {
    return packInteractive(markdown, id => {
      const file = revisionFile(dir, path.join(root, 'deliver/interactive', id + '.html'));
      if (!fs.existsSync(file)) return undefined;
      if (fs.statSync(file).size > 262144) throw new Error(id + ' 文件过大');
      return fs.readFileSync(file, 'utf8');
    });
  } catch (error) { throw new RevisionError(422, 'markdown-invalid', (error as Error).message); }
}

export function lessonBaseline(dir: string, stem: string) {
  const markdown = fs.readFileSync(revisionFile(dir, 'lessons/' + stem + '.md'), 'utf8');
  const file = revisionFile(dir, 'lessons/' + stem + '.quiz.json');
  const quiz = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const interactive = readBundle(dir, 'lessons/' + stem);
  return { markdown, quiz, interactive, version: contentVersion(markdown, quiz, interactive) };
}
export function validateRevision(dir: string, job: Revision, title: string) {
  const root = path.relative(dir, revisionRoot(dir, job.node, job.id));
  const md = revisionFile(dir, path.join(root, 'deliver', job.stem + '.md'));
  const quiz = revisionFile(dir, path.join(root, 'deliver', job.stem + '.quiz.json'));
  const markdown = fs.readFileSync(md, 'utf8'), raw = fs.readFileSync(quiz, 'utf8');
  if (Buffer.byteLength(markdown) + Buffer.byteLength(raw) > 4_000_000) throw new RevisionError(422, 'markdown-invalid', '修订稿过大。');
  const hadQuiz = fs.readFileSync(revisionFile(dir, root + '/before.quiz.json'), 'utf8') !== '';
  if (hadQuiz !== !!raw) throw new RevisionError(422, 'questions-invalid', '修订不能新建或移除整份题库。');
  let pool: Record<string, unknown> | undefined;
  if (hadQuiz) {
    try {
      pool = JSON.parse(raw);
      if (!pool || typeof pool !== 'object' || Array.isArray(pool)) throw new Error('题库格式不正确。');
      const [issue] = checkPoolKinds(pool, { poolRaw: raw });
      if (issue) throw new Error('第 ' + issue.line + ' 行 ' + issue.message);
    } catch (error) {
      throw new RevisionError(422, 'questions-invalid',
        error instanceof Error && !(error instanceof SyntaxError) ? error.message : '题库 JSON 格式不正确。');
    }
  }
  const result = parseLesson(markdown, md, { pool, poolPresent: hadQuiz, poolRaw: raw, poolFile: quiz,
    outlineTitle: title, nodeId: job.node, checkMath: renderMathError,
    checkFigureSrc: src => {
      const file = path.resolve(dir, 'lessons', decodeImageSrc(src));
      return isWithinReal(realPathOf(dir), file) && fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() ? null : '修订稿引用了不存在或越界的图片。';
    } });
  if (!hadQuiz && result.flags.needsQuiz) throw new RevisionError(422, 'questions-invalid', '原课缺少配套题库，请先补齐再修订。');
  const unavailable = result.errors.find(item => item.code === 'math-unavailable');
  if (unavailable) throw new RevisionError(503, 'math-unavailable', unavailable.message);
  if (result.errors.length) {
    const code = result.errors[0].file === quiz ? 'questions-invalid' : 'markdown-invalid';
    throw new RevisionError(422, code, result.errors.slice(0, 4).map(item => '第 ' + item.line + ' 行 ' + item.message).join('\n'));
  }
  const interactive = draftBundle(dir, root, markdown);
  const proposal = contentVersion(markdown, raw, interactive);
  if (proposal === job.version && !job.restoreId) throw new RevisionError(422, 'markdown-invalid', '稿件没有变化，请核对修订要求。');
  if (job.proposal && proposal !== job.proposal) throw new RevisionError(409, 'version-conflict', '已签署的修订稿发生变化。');
  return { markdown, quiz: raw, pool, interactive, proposal };
}

interface Content { markdown: string; quiz: string; interactive?: string }
type Plan = { format: 2; before: Content; after: Content; old: Records; next: Records };
// 续办、撤回和历史恢复直接使用快照，不能依赖交付目录仍在或签署时已检查题型。
function checkSnapshotQuiz(raw: string, file: string) {
  if (!raw) return;
  try {
    const pool = JSON.parse(raw);
    if (!pool || typeof pool !== 'object' || Array.isArray(pool)
      || Object.values(pool).some(group => !Array.isArray(group) || !group.length)) {
      throw new Error('题库结构无效。');
    }
    const [issue] = checkPoolKinds(pool, { poolRaw: raw });
    if (issue) throw new Error('第 ' + issue.line + ' 行 ' + issue.message);
  } catch (error) {
    throw new RevisionError(409, 'record-corrupt', file + ' 快照无效，已保留原件。' + String(error));
  }
}
function readPlan(dir: string, job: Revision): Plan {
  const file = revisionFile(dir, path.join(revisionRoot(dir, job.node, job.id), 'publish.json'));
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (revisionHash(JSON.stringify(raw)) !== job.planVersion) throw new RevisionError(409, 'version-conflict', '发布计划已变更，请核对。');
  if (!raw || raw.format !== 2 || Object.hasOwn(raw, 'legacy') || !raw.before || !raw.after
      || !['markdown', 'quiz'].every(key => typeof raw.before[key] === 'string' && typeof raw.after[key] === 'string')) {
    throw new RevisionError(409, 'record-corrupt', '发布计划仅接受 format:2 的完整快照，已保留原件。');
  }
  const plan: Plan = raw;
  if (contentVersion(plan.before.markdown, plan.before.quiz, plan.before.interactive) !== job.version
    || contentVersion(plan.after.markdown, plan.after.quiz, plan.after.interactive) !== job.proposal) throw new RevisionError(409, 'version-conflict', '发布记录与确认稿不符。');
  checkedComponents(plan.before.markdown, plan.before.interactive || '');
  checkedComponents(plan.after.markdown, plan.after.interactive || '');
  checkSnapshotQuiz(plan.before.quiz, 'publish.json before.quiz');
  checkSnapshotQuiz(plan.after.quiz, 'publish.json after.quiz');
  checkRecords(plan.old, job.node);
  checkRecords(plan.next, job.node);
  return plan;
}
function storedJob(dir: string, node: string, id: string): Revision {
  const file = revisionFile(dir, path.join(revisionRoot(dir, node, id), 'request.json'));
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (data.format !== 1 || data.id !== id || data.node !== node || data.stem?.slice(5) !== node || !/^\d{4}-/.test(data.stem)) throw new RevisionError(409, 'record-corrupt', '批次不匹配。');
  return data;
}
export function versionList(dir: string, node: string) {
  const folder = path.dirname(revisionFile(dir, '.revisions/' + node + '/current.json'));
  if (!fs.existsSync(folder)) return [];
  return fs.readdirSync(folder).flatMap(id => {
    if (!/^[a-f0-9-]{36}$/.test(id)) return [];
    try {
      const job = storedJob(dir, node, id);
      if (job.phase !== 'complete') return [];
      return [{ id, date: job.completed ?? job.created, description: job.summary || job.note || '修订课件', restored: job.restoreId }];
    } catch { return []; }
  }).sort((a, b) => a.date.localeCompare(b.date));
}
export function historySource(dir: string, node: string, id: string) {
  const job = storedJob(dir, node, id);
  if (job.phase !== 'complete') throw new RevisionError(409, 'operation-id-conflict', '只能恢复已发布版本。');
  return readPlan(dir, job);
}
export function revisionPreview(dir: string, job: Revision, before: Content, after: Content) {
  const scale = revisionScale(before.markdown, after.markdown);
  const reset = !job.restoreId && (job.mode === 'rewrite' || scale.large);
  const old = recordSnapshot(dir, job);
  const mapping = questionMapping(before.quiz, after.quiz);
  const source = job.restoreId ? historySource(dir, job.node, job.restoreId) : undefined;
  if (source && (source.before.markdown !== after.markdown || source.before.quiz !== after.quiz || (source.before.interactive || '') !== (after.interactive || ''))) {
    throw new RevisionError(409, 'version-conflict', '恢复稿与所选历史课件不一致，请重新选择。');
  }
  const restore = source?.old;
  const next = nextRecords(old, mapping, reset, job.id, restore);
  const token = revisionHash(JSON.stringify([job.id, job.proposal, job.mode, old, next]));
  return { scale, reset, mapping, token, from: recordImpact(old), to: recordImpact(next), old, next };
}

function applyPlan(dir: string, job: Revision, rollback: boolean) {
  const plan = readPlan(dir, job);
  const current = recordSnapshot(dir, job);
  const destination = rollback ? plan.old : plan.next;
  const changes = [
    { name: lessonRecord(dir, 'attempts', job.stem), known: current.attempts, a: plan.old.attempts, b: plan.next.attempts },
    { name: lessonRecord(dir, 'annotations', job.stem), known: current.annotations, a: plan.old.annotations, b: plan.next.annotations },
    { name: 'lessons/' + job.stem + '.quiz.json', a: plan.before.quiz || null, b: plan.after.quiz || null },
    ...(plan.before.interactive || plan.after.interactive ? [
      { name: 'lessons/' + job.stem + '.interactive.json', a: plan.before.interactive || null, b: plan.after.interactive || null },
    ] : []),
    { name: 'lessons/' + job.stem + '.md', a: plan.before.markdown, b: plan.after.markdown },
  ].map(({ name, a, b, known }) => {
    const file = revisionFile(dir, name);
    const actual = known !== undefined ? known : fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (actual !== a && actual !== b) throw new RevisionError(409, 'version-conflict', '课件或学习记录已有后续改动，已保留现场。');
    return { file, actual, target: rollback ? a : b };
  });
  if (![plan.old.tier, plan.next.tier].includes(current.tier)) throw new RevisionError(409, 'version-conflict', '进度已变化，请先核对。');
  if (rollback) changes.reverse();
  for (const { file, actual, target } of changes) {
    if (actual === target) continue;
    if (target === null) { fs.unlinkSync(file); continue; }
    writeAtomicFile(file, target);
  }
  if (current.tier !== destination.tier) writeTier(dir, job.node, destination.tier);
  revisionSave(dir, rollback
    ? { ...job, phase: 'cancelled', message: '已撤回本次发布，正式内容和记录恢复原状。' }
    : { ...job, phase: 'complete', completed: new Date().toISOString(), position: destination.position,
      epoch: job.id, message: job.restoreId ? '已恢复所选版本，之前的版本仍可查看。' : '修订已发布，可在版本记录中切回。' });
  if (!rollback && !job.restoreId && plan.after.interactive) {
    trustPublished(dir, job.node, contentVersion(plan.after.markdown, plan.after.quiz, plan.after.interactive));
  }
}
export function publishRevision(dir: string, job: Revision, title: string, settings: string,
  confirmation: { token?: unknown; reset?: unknown } = {}) {
  if (!['review', 'copying'].includes(job.phase)) throw new RevisionError(409, 'operation-id-conflict', '修订还未进入确认阶段。');
  if (job.phase === 'review') {
    if (settings !== job.settings) throw new RevisionError(409, 'version-conflict', '大纲或课程预设已变更，不能发布旧修订。');
    const ready = validateRevision(dir, job, title);
    const { markdown, quiz, interactive, version } = lessonBaseline(dir, job.stem);
    if (version !== job.version || ready.proposal !== job.proposal) throw new RevisionError(409, 'version-conflict', '请重新核对修订稿。');
    const root = revisionRoot(dir, job.node, job.id);
    if (readBundle(dir, path.join(root, 'before')) !== interactive
      || fs.readFileSync(revisionFile(dir, path.join(root, 'before.md')), 'utf8') !== markdown
      || fs.readFileSync(revisionFile(dir, path.join(root, 'before.quiz.json')), 'utf8') !== quiz) throw new RevisionError(409, 'version-conflict', '原稿快照已变化。');
    const before = { markdown, quiz, interactive }, after = { markdown: ready.markdown, quiz: ready.quiz, interactive: ready.interactive };
    checkSnapshotQuiz(before.quiz, job.stem + '.quiz.json');
    const impact = revisionPreview(dir, job, before, after);
    if (confirmation.token !== impact.token) throw new RevisionError(409, 'version-conflict', '学习记录已更新，请刷新并重新确认。');
    if (impact.reset && confirmation.reset !== true) throw new RevisionError(409, 'operation-id-conflict', '请确认清空本课记录。');
    if (job.restoreId && confirmation.reset !== true) throw new RevisionError(409, 'operation-id-conflict', '请确认一并恢复原版本学习记录。');
    const plan: Plan = { format: 2, before, after, old: impact.old, next: impact.next };
    writeJson(dir, path.join(revisionRoot(dir, job.node, job.id), 'publish.json'), plan);
    job = { ...job, planVersion: revisionHash(JSON.stringify(plan)), phase: 'copying', summary: job.message,
      message: '发布中断时，请续办或撤回本次修订。' };
    revisionSave(dir, job);
  }
  applyPlan(dir, job, false);
}
export function rollbackRevision(dir: string, job: Revision) {
  if (job.phase !== 'copying') throw new RevisionError(409, 'operation-id-conflict', '只有中断的发布需要撤回。');
  applyPlan(dir, job, true);
}
