import { workspaceConfig, ownSession } from './configuration.ts';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { buildSubject } from './library.ts';
import { lessonPrefix, readGeneration, running, stageOf, type Generation } from './course-generation.ts';
import { RevisionError } from './revision-error.ts';
import { revisionWork } from './revisions.ts';

export interface LessonBatch {
  dir: string;
  subject: string;
  stage: string;
  role: string;
  node: string;
  stem: string;
  resumeDraft?: boolean;
  repair?: boolean;
  current: () => boolean;
}

export function prepareLessonBatch(workspace: string, dir: string, subject: ReturnType<typeof buildSubject>, body: Record<string, unknown>) {
  const slug = subject.slug;
  const next = subject.nodes.find(n => n.id === body.node && !n.lesson);
  if (!next || body.node !== next.id || !/^[a-z0-9]+([.-][a-z0-9]+)*$/.test(next.id)
      || subject.nodes.filter(n => n.id === next.id).length !== 1) {
    throw new RevisionError(409, 'node-invalid', '大纲或课件已更新，请刷新后查看下一课。');
  }
  if (running.has(dir, next.id) || revisionWork.has(dir, next.id)) {
    throw new RevisionError(409, 'operation-id-conflict', '本课正在制作或修订。');
  }
  const state = subject.generations.find(g => g.node === next.id);
  const previous = readGeneration(dir, next.id);
  const repair = body.repair === true;
  if (repair && (!state || !('repairable' in state) || !state.repairable || !previous || !ownSession(previous)
      || previous.version !== subject.settings.version || body.restart || body.recover || body.resumeDraft)) {
    throw new RevisionError(409, 'version-conflict', '待修原稿已变化，请刷新后重试。');
  }
  const resumeDraft = body.resumeDraft === true;
  if (resumeDraft && (!state || !('resumable' in state) || !state.resumable || !previous || !ownSession(previous)
      || previous.version !== subject.settings.version)) {
    throw new RevisionError(409, 'version-conflict', '原讲解稿已变化，请刷新后重试。');
  }
  const recovery = !!state?.recoverable && body.restart !== true;
  if (recovery && previous && !ownSession(previous)) {
    throw new RevisionError(409, 'version-conflict', '请回到原平台复验这次交稿，或重新制作。');
  }
  if (recovery && (!previous || previous.node !== next.id || previous.version !== subject.settings.version)) {
    throw new RevisionError(409, 'version-conflict', '原稿已改变，请刷新后核对。');
  }
  if (body.recover === true && !recovery) {
    throw new RevisionError(409, 'version-conflict', '原稿状态已改变，请刷新后核对。');
  }
  const role = 'practice-evaluator';
  const ordinal = subject.nodes.indexOf(next);
  const stem = String(ordinal + 1).padStart(4, '0') + '-' + next.id;
  if (!recovery && (state?.partial || fs.existsSync(path.join(dir, 'lessons', stem + '.quiz.json')))) {
    throw new RevisionError(409, 'name-conflict', '存在未完成的正式文件，请先核对原批次。');
  }
  const job: Generation = (recovery || resumeDraft || repair) && previous ? { ...previous, failure: undefined }
    : { host: workspaceConfig().host, shuffleVersion: 1, node: next.id, session: lessonPrefix + randomUUID(), role, version: subject.settings.version };
  const stage = stageOf(dir, job);
  const root = path.dirname(stage);
  fs.mkdirSync(root, { recursive: true });
  if (!fs.lstatSync(root).isDirectory()) throw new RevisionError(409, 'name-conflict', '暂存目录不允许使用链接。');
  if (!recovery && !resumeDraft && !repair) {
    fs.mkdirSync(stage);
    fs.mkdirSync(path.join(stage, 'deliver'));
    const ticket = { batch: path.basename(stage), subject: slug, role, task: 'bundle', shuffleVersion: 1,
      node: next.id, authorized: [next.id], author: 'learning-coach', session: job.session, phase: 'writing', repairs: 0 };
    fs.writeFileSync(path.join(stage, 'task.json'), JSON.stringify(ticket, null, 2), { flag: 'wx' });
  }
  const current = () => {
    const latest = buildSubject(dir, slug, workspace);
    return readGeneration(dir, job.node)?.session === job.session && latest.settings.version === job.version
      && latest.nodes[ordinal]?.id === job.node && !latest.nodes[ordinal].lesson && job.role === role;
  };
  const batch: LessonBatch = { dir, subject: slug, stage, role, node: next.id, stem, current, resumeDraft, repair };
  return { batch, job, recovery };
}
