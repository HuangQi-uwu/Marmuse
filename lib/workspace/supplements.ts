import { trustPublished } from './interactive-trust.ts';
import { contentVersion, packInteractive } from './interactive.ts';
import { ownSession } from './configuration.ts';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseLesson } from '../core/lesson.ts';
import { RevisionError } from './revision-error.ts';
import { writeAtomicFile } from './atomic-file.ts';
import { renderMathError } from './math.ts';
import { orderNewQuiz } from './quiz-order.ts';
import { revisionFile, revisionHash } from './revisions.ts';
import type { GenerationUsage } from './course-generation.ts';

const extraId = /^extra-[a-f0-9]{32}$/;
export const supplementRuntime = randomUUID();
export function lessonDirectory(root: string | null, node: unknown) {
  if (!root || typeof node !== 'string' || !extraId.test(node)) return root;
  const dir = path.join(root, 'supplements', node);
  if (!fs.lstatSync(path.dirname(dir), { throwIfNoEntry: false })?.isDirectory()
      || !fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return root;
  return fs.lstatSync(path.join(dir, 'lesson.json'), { throwIfNoEntry: false })?.isFile() ? dir : root;
}

export function supplementalLessons(root: string) {
  const dir = path.join(root, 'supplements');
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return fs.readdirSync(dir).filter(id => extraId.test(id) && lessonDirectory(root, id) !== root);
}

export type SupplementRequest = {
  id: string; stage: string; request: string; recent: boolean; writerSession?: string;
  host?: string; runtime?: string; signer?: 'practice-evaluator';
  phase: 'planning' | 'writing' | 'failed' | 'complete';
  message?: string; plan?: SupplementPlan; usage?: string; tokenUsage?: GenerationUsage; note?: string;
};

export function checkSupplementStage(stage: string) {
  if (fs.lstatSync(path.join(stage, 'delivery'), { throwIfNoEntry: false })) {
    throw new RevisionError(409, 'record-corrupt', '补课交付文件应在批次根目录，不支持嵌套 delivery，已保留现场。');
  }
}

function requestError(detail: string): never {
  throw new RevisionError(409, 'record-corrupt', '补课 request.json ' + detail + '，已保留原件。');
}

export function readSupplementRequest(stage: string) {
  if (!fs.lstatSync(stage).isDirectory()) requestError('所在目录无效');
  const file = path.join(stage, 'request.json');
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1) requestError('必须是独立普通文件');
  let job: SupplementRequest;
  try { job = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { requestError('无法读取'); }
  if (!job || typeof job.id !== 'string' || !extraId.test(job.id)
      || typeof job.stage !== 'string' || path.win32.basename(job.stage) !== path.basename(stage)
      || !['planning', 'writing', 'failed', 'complete'].includes(job.phase)) requestError('与批次或阶段不符');
  if (job.recent === undefined) job.recent = false;
  if (typeof job.recent !== 'boolean') requestError('近期学习记录授权格式无效');
  if ((job.phase !== 'planning' || job.signer !== undefined) && job.signer !== 'practice-evaluator') {
    requestError('签署者 signer 必须是 practice-evaluator');
  }
  checkSupplementStage(stage);
  // 旧记录保存绝对路径。只核对批次名，始终以当前书库推导实际路径。
  job.stage = stage;
  return { job, created: stat.mtimeMs };
}

export function saveSupplementRequest(job: SupplementRequest) {
  const file = path.join(job.stage, 'request.json');
  writeAtomicFile(file, JSON.stringify({ ...job, stage: path.basename(job.stage) }), 0o600);
}

export function supplementRequests(root: string, persistRecovery = true) {
  const stage = path.join(root, '.stage');
  if (!fs.lstatSync(stage, { throwIfNoEntry: false })?.isDirectory()) return [];
  // 先校验所有批次，再处理宿主重启。不能把旧格式改写成可恢复的现行任务。
  const rows = fs.readdirSync(stage).flatMap(name => {
    if (!/^supplement-[a-f0-9-]{36}$/.test(name)) return [];
    const row = readSupplementRequest(path.join(stage, name));
    return row && ownSession(row.job) ? [row] : [];
  }).sort((a, b) => a.created - b.created);
  const interrupted = rows.filter(({ job }) => job.phase === 'writing' && job.runtime !== supplementRuntime);
  for (const { job } of interrupted) {
    if (fs.existsSync(path.join(job.stage, 'review.json'))) checkSupplementSignature(root, job.stage);
  }
  for (const { job } of interrupted) {
    job.phase = 'failed'; job.message = '宿主重启时制作中断，可复验已交付原稿、让原作者修复或重新制作。';
    if (persistRecovery) saveSupplementRequest(job);
  }
  return rows;
}

export function supplementJobs(root: string, persistRecovery = true) {
  return supplementRequests(root, persistRecovery).slice(-1).flatMap(({ job, created }) => job.phase === 'complete' ? [] :
    [{ id: job.id, title: typeof job.plan?.title === 'string' ? job.plan.title : '补充课程',
      phase: job.phase, message: typeof job.message === 'string' ? job.message : '',
      recoverable: job.phase === 'failed', created }]);
}

function readChecked(root: string, name: string, limit: number) {
  const file = revisionFile(root, name);
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw new Error('补课文件无效或过大。');
  return fs.readFileSync(file, 'utf8');
}

function validText(value: unknown, max: number): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= max && !value.includes('\0');
}
export function supplementMeta(dir: string) {
  const { id, title, objective, created } = JSON.parse(readChecked(dir, 'lesson.json', 32000));
  if (id !== path.basename(dir) || !extraId.test(id) || !validText(title, 120)
    || !validText(objective, 600) || !Number.isSafeInteger(created)) throw new Error('补课信息不完整。');
  revisionFile(dir, 'lessons/0001-' + id + '.md');
  revisionFile(dir, 'lessons/0001-' + id + '.quiz.json');
  revisionFile(dir, 'lessons/0001-' + id + '.interactive.json');
  revisionFile(dir, 'progress.yaml');
  return { id: String(id), title, objective, created: Number(created) };
}

export function newSupplementStage(root: string) {
  const stage = path.dirname(revisionFile(root, '.stage/supplement-' + randomUUID() + '/plan.json'));
  fs.mkdirSync(stage, { recursive: true });
  return stage;
}

export function readSupplementPlan(root: string, stage: string) {
  const relative = path.relative(root, path.join(stage, 'plan.json'));
  if (!fs.existsSync(revisionFile(root, relative))) return null;
  const { title, objective, outline, practice } = JSON.parse(readChecked(root, relative, 40000));
  if (!validText(title, 120) || /[\r\n]/.test(title) || !validText(objective, 600)
      || !validText(outline, 4000) || !validText(practice, 1000)) throw new Error('请让总控补齐标题、目标、内容和练习安排。');
  const plan = { title, objective, outline, practice };
  return { ...plan, version: revisionHash(JSON.stringify(plan)) };
}

export type SupplementPlan = NonNullable<ReturnType<typeof readSupplementPlan>>;

export function checkSupplementSignature(root: string, stage: string) {
  checkSupplementStage(stage);
  const relative = path.relative(root, path.join(stage, 'review.json'));
  if (!fs.existsSync(revisionFile(root, relative))) {
    throw new RevisionError(409, 'operation-id-conflict', '未收到交稿确认，请核对「制作补课」会话中的提示。');
  }
  const review = JSON.parse(readChecked(root, relative, 4_000_000));
  if (review?.role !== 'practice-evaluator') throw new RevisionError(409, 'record-corrupt', '补课须由独立出题角色 practice-evaluator 签署。');
  return review;
}

function checkDelivery(root: string, delivery: string, id: string, plan: SupplementPlan) {
  if (!extraId.test(id)) throw new Error('补课编号无效。');
  const relative = path.relative(root, delivery);
  if (path.dirname(relative) !== '.stage' || !/^supplement-[a-f0-9-]{36}$/.test(path.basename(relative))) {
    throw new RevisionError(409, 'record-corrupt', '补课交付位置必须是指定批次根目录。');
  }
  const request = readSupplementRequest(delivery)?.job;
  if (!request || request.id !== id || request.phase !== 'writing') requestError('与制作申请不符');
  const read = (file: string) => readChecked(root, path.join(relative, file), 4_000_000);
  const review = checkSupplementSignature(root, delivery);
  if (review.ready !== true) throw new Error(String(review.summary || '作者未确认交稿。').slice(0, 300));
  const stem = '0001-' + id;
  const markdown = read(stem + '.md');
  const hasQuiz = fs.existsSync(path.join(delivery, stem + '.quiz.json'));
  const raw = hasQuiz ? orderNewQuiz(Buffer.from(read(stem + '.quiz.json')), id).toString('utf8') : '';
  const result = parseLesson(markdown, stem + '.md', { outlineTitle: plan.title, nodeId: id,
    pool: hasQuiz ? JSON.parse(raw) : undefined, poolPresent: hasQuiz, poolRaw: raw,
    poolFile: stem + '.quiz.json', checkMath: renderMathError,
    checkFigureSrc: () => '补课请用正文、公式或内嵌图示，不能引用本地图片。' });
  if (!hasQuiz && result.flags.needsQuiz) throw new Error('有练习位置但未收到题库。');
  if (result.errors.length) throw new Error(result.errors.slice(0, 4).map(e => '第 ' + e.line + ' 行 ' + e.message).join('\n'));
  if (!result.reconciliation?.anchors.some(a => a.resolution === 'resolved')) {
    throw new Error('每课至少需要一个有题的锚点。');
  }
  if (!markdown.trim() || !result.blocks.length) throw new Error('补课正文为空。');
  return { stem, markdown, hasQuiz, raw, bundle: packInteractive(markdown, key => read('interactive/' + key + '.html')) };
}

// 发布和复验都只安装刚校验过的快照。先在隐藏目录写完，再一次改名。
export function publishSupplement(root: string, delivery: string, id: string, plan: SupplementPlan) {
  const { stem, markdown, hasQuiz, raw, bundle } = checkDelivery(root, delivery, id, plan);
  const dir = path.dirname(revisionFile(root, 'supplements/' + id + '/lesson.json'));
  if (fs.existsSync(dir)) {
    const metadata = supplementMeta(dir);
    const existingLesson = path.join(dir, 'lessons', stem + '.md');
    const existingQuiz = path.join(dir, 'lessons', stem + '.quiz.json');
    const sameQuiz = hasQuiz
      ? fs.existsSync(existingQuiz) && fs.readFileSync(existingQuiz, 'utf8') === raw
      : !fs.existsSync(existingQuiz);
    if (metadata.title === plan.title && metadata.objective === plan.objective
        && fs.readFileSync(existingLesson, 'utf8') === markdown && sameQuiz
        && (fs.existsSync(path.join(dir, 'lessons', stem + '.interactive.json'))
          ? readChecked(dir, 'lessons/' + stem + '.interactive.json', 2_097_152) : '') === bundle) return;
    throw new Error('这节补课编号已发布，但内容与当前稿件不同。');
  }
  const temp = path.join(path.dirname(dir), '.publish-' + randomUUID());
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.mkdirSync(temp);
  fs.mkdirSync(path.join(temp, 'lessons'));
  const file = path.join(temp, 'lessons', stem);
  fs.writeFileSync(file + '.md', markdown, { flag: 'wx' });
  if (bundle) fs.writeFileSync(file + '.interactive.json', bundle, { flag: 'wx' });
  if (hasQuiz) fs.writeFileSync(file + '.quiz.json', raw, { flag: 'wx' });
  fs.writeFileSync(path.join(temp, 'lesson.json'), JSON.stringify({
    id, title: plan.title, objective: plan.objective, created: Date.now(),
  }), { flag: 'wx' });
  fs.renameSync(temp, dir);
  if (bundle) trustPublished(dir, id, contentVersion(markdown, raw, bundle));
}
