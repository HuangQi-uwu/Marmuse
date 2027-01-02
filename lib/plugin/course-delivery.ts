import { lessonArtifacts } from '../workspace/lesson-artifacts.ts';
import { trustPublished } from '../workspace/interactive-trust.ts';
import { contentVersion, packInteractive } from '../workspace/interactive.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { LessonBatch } from '../ask/course.ts';
import { createHash } from 'node:crypto';
import { reviewLessonDelivery } from '../tools/validate-handoff.ts';
import { writeAtomicFile } from '../workspace/atomic-file.ts';
import { saveLessonAuthor } from '../workspace/lesson-authors.ts';
import { readGeneration, saveGeneration } from '../workspace/course-generation.ts';
import { mergeSubjectGlossary } from '../workspace/glossary.ts';
import { orderNewQuiz } from '../workspace/quiz-order.ts';
import { isWithin } from '../workspace/paths.ts';

// 父目录逐级核实，避免误用其他目录的文件。只允许追加新文件。
function targetFile(root: string, relative: string) {
  const file = path.resolve(root, relative);
  if (!isWithin(root, file)) throw new Error('交付路径不属于当前科目');
  for (let dir = path.dirname(file); dir !== root; dir = path.dirname(dir)) {
    const entry = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (entry && !entry.isDirectory()) throw new Error('请核对目录 ' + dir);
  }
  return file;
}

export async function acceptLesson(batch: LessonBatch) {
  const { dir, stage, role, subject, node, stem } = batch;
  const report = await reviewLessonDelivery({ stage, role, subject, node, task: 'bundle' });
  const ticketPath = path.join(stage, 'task.json');
  const ticket = JSON.parse(report.ticket);
  if (!batch.current() || fs.readFileSync(ticketPath, 'utf8') !== report.ticket ||
      fs.readFileSync(path.join(stage, 'handoff.json'), 'utf8') !== report.manifest) {
    throw new Error('大纲、预设或交接阶段已改变。');
  }
  const { body: lesson, glossary: glossaryDeltaRel, quiz } = lessonArtifacts('lesson', stem);
  let glossaryDeltaRaw: Buffer | null = null;
  const shuffle = readGeneration(dir, node)?.shuffleVersion ?? ticket.shuffleVersion;
  const html = new Map<string, string>();
  let markdown = '', publishedQuiz = '';
  const pending = new Map<string, Buffer>();
  for (const rel of report.files) {
    // 暂存目录仍可被作者修改，只发布与验收快照一致的字节。
    const source = targetFile(stage, path.join('deliver', rel));
    if (!fs.lstatSync(source).isFile()) throw new Error('交付文件类型已改变 ' + rel);
    const raw = fs.readFileSync(source);
    if (createHash('sha256').update(raw).digest('hex') !== report.digest(rel)) {
      throw new Error('验收后交付文件已改变，请重新交稿 ' + rel);
    }
    if (rel === lesson) markdown = raw.toString('utf8');
    if (rel.startsWith('interactive/')) {
      html.set(path.basename(rel, '.html'), raw.toString('utf8'));
      continue;
    }
    if (rel === glossaryDeltaRel) {
      // 单课术语增量不落盘进 lessons/，在正式校验通过后合并入科目 GLOSSARY.md。
      glossaryDeltaRaw = raw;
      continue;
    }
    const to = targetFile(dir, rel);
    const data = rel === quiz && shuffle === 1
      ? orderNewQuiz(raw, path.basename(stage)) : raw;
    if (rel === quiz) publishedQuiz = data.toString('utf8');
    const present = fs.lstatSync(to, { throwIfNoEntry: false });
    if (present) {
      if (ticket.phase === 'copying'
          && present.isFile() && data.equals(fs.readFileSync(to))) continue;
      throw new Error('保留已有或不同内容的文件，请核对 ' + rel);
    }
    pending.set(to, data);
  }
  const bundle = packInteractive(markdown, id => html.get(id));
  if (bundle) {
    const file = targetFile(dir, 'lessons/' + stem + '.interactive.json');
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat) pending.set(file, Buffer.from(bundle));
    else if (ticket.phase !== 'copying' || !stat.isFile() || fs.readFileSync(file, 'utf8') !== bundle) {
      throw new Error('交互资源已存在，请核对交付版本');
    }
  }
  const body = path.join(dir, lesson);
  if (!report.files.includes(lesson)) throw new Error('交付范围与当前课程不一致。');
  const created: string[] = [];
  const savePhase = (phase: string) => writeAtomicFile(ticketPath, JSON.stringify({ ...ticket, phase }, null, 2));
  savePhase('copying');
  try {
    // 最后写正文。阅读端以正文是否存在判断这课是否可以打开。
    for (const file of [...pending.keys()].sort((a,b) => Number(a === body) - Number(b === body))) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, pending.get(file)!, { flag: 'wx' });
      created.push(file);
    }
    report.verify(body, dir);
    if (glossaryDeltaRaw) {
      try { mergeSubjectGlossary(dir, subject, node, glossaryDeltaRaw); }
      catch { /* 术语增量合盘失败不阻断已过验课件发布 */ }
    }
    const generation = readGeneration(dir, node);
    const session = generation?.session;
    if (session) saveLessonAuthor(dir, node, session, ticket.authors);
    savePhase('complete');
    if (generation && generation.session === ticket.session && generation.usage) {
      saveGeneration(dir, { ...generation, published: true, failure: undefined });
    }
  } catch (error) {
    for (const file of created.reverse()) {
      if (fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()
          && fs.readFileSync(file).equals(pending.get(file)!)) fs.unlinkSync(file);
    }
    savePhase(ticket.phase);
    throw error;
  }
  if (bundle) trustPublished(dir, node, contentVersion(markdown, publishedQuiz, bundle));
  // 交接已成功，清理失败时留下 complete 记录。
  try { fs.rmSync(stage, { recursive: true }); } catch { /* 下次按任务单收尾 */ }
}
