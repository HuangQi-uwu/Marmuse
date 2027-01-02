import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { checkLessonStage } from './lesson-repair.ts';
import { revisionFile } from '../workspace/revisions.ts';
import { lessonContext, lessonInstruction } from './authoring.ts';
import { productionControl } from './production-controls.ts';
import { trackWorkspaceTask } from '../workspace/configuration.ts';
import { dispatchTeaching, matchesTeachingSession, sessionHost } from './host-session.ts';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import type { LessonBatch } from '../workspace/lesson-batch.ts';
import { addGenerationUsage, beginGeneration, readGeneration, saveGeneration, ticketPhase, collectHandoff } from '../workspace/course-generation.ts';
import type { Generation } from '../workspace/course-generation.ts';
import type { buildSubject } from '../workspace/library.ts';
import { recordTaskUsage } from '../workspace/usage.ts';
import { safeSubjectAuthoringMemory } from '../workspace/personalization.ts';
import { createLearningSession } from './course-session.ts';
import type { Agents, Services } from './course-session.ts';

export type AcceptLesson = (batch: LessonBatch) => Promise<void>;

const publishing = new Map<string, Promise<void>>();

function captureUsage(dir: string, job: Generation, raw: unknown, title: string) {
  if (readGeneration(dir, job.node)?.session !== job.session) throw new Error('制作批次已变化，请刷新。');
  const usage = addGenerationUsage(job.usage, raw);
  if (usage === job.usage) return;
  job.usage = usage;
  saveGeneration(dir, job);
  const id = job.node + ':' + job.session;
  recordTaskUsage(dir, { key: 'main:' + id, id, kind: 'main', node: job.node, title, usage });
}

async function produce(ctx: Services, agents: Agents | undefined, workspace: string,
  subject: ReturnType<typeof buildSubject>, batch: LessonBatch, job: Generation, signal: AbortSignal) {
  const { dir, stage, node, stem } = batch;
  const resume = batch.resumeDraft || batch.repair;
  const online = resume && agents?.list?.().find(entry => entry.session.id === job.session);
  if (online && !matchesTeachingSession(online.session, workspace, 'learning')) throw new Error('制作会话与当前书库不匹配。');
  const live = online || await createLearningSession(ctx, agents, workspace, job.session, signal, resume);
  if (online && !live.dispatchTeachingTask) await live.whenIdle();
  signal.throwIfAborted();
  const title = sessionHost(ctx, agents);
  try { await title?.rename?.(live.session, '制作课件 · ' + subject.name + ' · ' + node); } catch { /* 标题可选 */ }
  signal.throwIfAborted();
  if (!live?.followup || !live.whenIdle) throw new Error('宿主不支持单课执行。');
  if (!batch.current()) throw new Error('大纲或预设发生变化，请刷新。');
  // 单课制作仅注入本课作用域观察；教学规格统一以已转录的本课预设 / MISSION 为唯一真相源，不直通全局个人档案。
  const targetNode = subject.nodes.find(n => n.id === node);
  const focusText = [subject.name, targetNode?.title || node].filter(Boolean).join(' ');
  const rawProfile = safeSubjectAuthoringMemory(workspace, subject.slug, focusText).trim();
  const profileChars = [...rawProfile];
  const learnerProfile = profileChars.length > 6000
    ? profileChars.slice(0, 6000).join('') + '…'
    : rawProfile;
  const hasSettingsContent = subject.settings.saved
    || Object.values(subject.settings.values).some(v => typeof v === 'string' && v.trim() !== '');
  const payload = {
    subject: subject.slug,
    node,
    stem,
    batch: path.basename(stage),
    stage,
    subject_path: dir,
    ...lessonContext(dir, node),
    ...(hasSettingsContent ? { settings: subject.settings.values } : {}),
    ...(learnerProfile ? { learner_profile: learnerProfile } : {}),
  };
  using control = productionControl(live, workspace, subject.slug, node, job.session, signal);
  const task = { kind: 'lesson' as const, input: payload, signal, onProgress: control.onProgress };
  function check() {
    signal.throwIfAborted();
    control.check();
  }
  async function idle() {
    try { await live.whenIdle(); }
    finally {
      if (!signal.aborted) captureUsage(dir, job, live.usage, targetNode?.title || job.node);
    }
    check();
  }
  async function ask(actor: string, session: string, prompt: string, component = false) {
    const name = 'repair-' + randomUUID() + '.json';
    const output = path.join(stage, name);
    let value: unknown;
    const repair = { actor, session, prompt, component, submit(answer: unknown) { value = answer; } };
    saveGeneration(dir, job);
    await dispatchTeaching(live, { ...task, repair },
      '【单课局部返修】只通过 send_message 交本批次原作者。等作者返回，将建议写入指定文件后停笔。'
      + '不得修改交稿文件、任务单或自行重试。组件源码包装为 {"html":"源码"}。其余直接写返回的 JSON。\n'
      + JSON.stringify({ actor, session, output, prompt }));
    await idle();
    if (!live.dispatchTeachingTask) {
      const result = revisionFile(dir, path.relative(dir, output));
      if (!fs.existsSync(result)) throw new Error('原作者未返回局部修改。');
      value = JSON.parse(fs.readFileSync(result, 'utf8'));
    }
    return value;
  }
  const attempts = { body: 0, quiz: 0 };
  const validate = (signed: boolean) => checkLessonStage(batch, job, payload.lesson.title, signed, check, control.onProgress, ask, attempts);
  async function evaluate() {
    await validate(false);
    check();
    control.onProgress('出题 Agent 正在审阅讲解并出题…');
    await dispatchTeaching(live, task, '【单课继续出题】本批次正文已通过程序校验。仅派 practice-evaluator 独立出题并签署，登记作者，交稿后停笔，插件负责复验和返修。\n'
      + JSON.stringify({ stage, node, stem, batch: payload.batch, subject: subject.slug }));
  }
  if (batch.repair && ticketPhase(dir, subject.slug, job) === 'review') {
    await validate(true);
    return;
  }
  let evaluated = !!(batch.resumeDraft || batch.repair);
  if (evaluated) await evaluate();
  else await dispatchTeaching(live, task, lessonInstruction(payload));
  // DSH 首轮可能仅完成派工。等原作者停笔后再进下一阶段。
  while (true) {
    await idle();
    if (!batch.current()) throw new Error('大纲或预设发生变化，请刷新。');
    let phase = collectHandoff(dir, subject.slug, job);
    if (phase === 'blocked') throw new Error('本课制作已阻断，请查看制作会话并补齐材料。');
    if (phase === 'review') {
      await validate(true);
      control.onProgress('正在验收课件…');
      return;
    }
    if (phase === 'draft-ready') {
      if (evaluated) throw new Error('出题后任务阶段异常，已保留讲解稿。');
      evaluated = true;
      await evaluate();
      continue;
    }
    while (phase !== 'review' && phase !== 'blocked' && phase !== 'draft-ready') {
      await delay(1000, undefined, { signal });
      check();
      phase = collectHandoff(dir, subject.slug, job);
    }
  }
}

async function finish(release: () => void, batch: LessonBatch, job: Generation, accept: AcceptLesson,
  timeoutMs: number, waitForHandoff: (signal: AbortSignal) => Promise<void>) {
  const { dir } = batch;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('等待交稿超时，请核对制作会话。迟到的原稿可在交接后复验。')), timeoutMs);
    try {
      await Promise.race([waitForHandoff(controller.signal), new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
      })]);
    } finally {
      clearTimeout(timeout);
    }
    if (!batch.current()) throw new Error('大纲、预设或当前课程已改变，请刷新核对。');
    // 多课可同时写稿，最终校验与复制按科目排队。
    const prior = publishing.get(dir) ?? Promise.resolve();
    const turn = prior.catch(() => {}).then(async () => {
      if (!batch.current()) throw new Error('发布前课程已发生变化，请重新检查。');
      await accept(batch);
    });
    publishing.set(dir, turn);
    try { await turn; } finally { if (publishing.get(dir) === turn) publishing.delete(dir); }
  } catch (error) {
    const reason = error instanceof Error ? error.message : '制作失败，请查看制作会话。';
    try {
      if (readGeneration(dir, job.node)?.session === job.session) {
        saveGeneration(dir, { ...job, failure: reason.replaceAll(dir, '本科目').slice(0, 240) });
      }
    } catch { /* 写盘失败仍释放锁，重读时按中断处理。 */ }
  } finally {
    release();
  }
}

/** 主课和续办共用任务锁、超时与按科目串行发布流程。 */
export function enqueueLesson(ctx: Services, agents: Agents | undefined, workspace: string,
  subject: ReturnType<typeof buildSubject>, batch: LessonBatch, job: Generation, recovery: boolean,
  accept: AcceptLesson, timeoutMs: number, onGenerationChanged: () => void) {
  const { dir } = batch;
  const release = beginGeneration(dir, job.node, job.session);
  try { saveGeneration(dir, job); }
  catch (error) { release(); throw error; }
  const changed = () => { try { onGenerationChanged(); } catch { /* 通知失败不影响制作。 */ } };
  changed();
  void trackWorkspaceTask(finish(release, batch, job, accept, timeoutMs, recovery && !batch.repair ? async signal => {
    const live = agents?.list?.().find(agent => agent.session.id === job.session);
    if (live) {
      await live.whenIdle();
      signal.throwIfAborted();
      const node = subject.nodes.find(n => n.id === job.node);
      captureUsage(dir, job, live.usage, node?.title || job.node);
    }
    signal.throwIfAborted();
    if (ticketPhase(dir, subject.slug, job) === 'review') {
      const title = subject.nodes.find(n => n.id === job.node)!.title;
      await checkLessonStage(batch, job, title, true, () => signal.throwIfAborted(), () => {});
      saveGeneration(dir, job);
    }
  } : signal => produce(ctx, agents, workspace, subject, batch, job, signal))).then(changed, changed);
}
