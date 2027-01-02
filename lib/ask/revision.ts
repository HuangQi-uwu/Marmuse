import { READER_ROUTES } from '../core/contracts.ts';
import { RevisionError } from '../workspace/revision-error.ts';
import { lessonDirectory } from '../workspace/supplements.ts';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { courseDirectory } from '../workspace/course-settings.ts';
import { addGenerationUsage, usageSampleOf } from '../workspace/course-generation.ts';
import { recordTaskUsage } from '../workspace/usage.ts';
import { trackWorkspaceTask } from '../workspace/configuration.ts';
import { readLessonAuthors, saveLessonAuthor } from '../workspace/lesson-authors.ts';
import { safeSubjectAuthoringMemory } from '../workspace/personalization.ts';
import { revisionRead, revisionSave, revisionWork, revisionFile, revisionRoot, type Revision } from '../workspace/revisions.ts';
import { requestRevision, reviewDraft, revisionView } from '../workspace/revision-requests.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { registerExactRoute, routeError, readJsonObject } from '../routes/http.ts';
import type { RouteContext } from '../routes/http.ts';
import { sessionDirectory, dispatchTeaching, matchesTeachingSession, sessionHost, type TeachingDispatch } from './host-session.ts';
import type { TeachingHost, StudySession } from './host-session.ts';

interface Live extends TeachingDispatch {
  session: StudySession;
  whenIdle(): Promise<void>;
  followup(message: unknown): unknown;
  usage?: unknown;
}
interface Services extends RouteContext { teachingHost?: TeachingHost; get?: (key: string) => unknown; agentPresets?: unknown }
interface Agents {
  list?(): Live[];
  create(options: unknown): Promise<{ agent: Live }>;
}

async function revisionAuthor(ctx: Services, workspace: string, job: Revision) {
  const agents = sessionDirectory(ctx).agents as Agents | undefined;
  const previous = agents?.list?.().find(({ session }) =>
    session.id === job.authorSession && /^marmuse-(lesson|revision)-[a-f0-9-]{36}$/.test(session.id)
    && matchesTeachingSession(session, workspace, 'learning'));
  if (previous && typeof previous.followup === 'function') {
    try { await previous.whenIdle(); return previous; } catch { /* 原会话已释放，交给新会话 */ }
  }
  const live = await sessionHost(ctx, agents).open({ role: 'revision', workspace, id: job.session });
  if (!live?.followup || !live.whenIdle) throw new Error('宿主不支持课程修订。');
  return live as Live;
}
async function writeRevision(ctx: Services, workspace: string, dir: string, subject: string, job: Revision, previousError = '') {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('修订等待超时。迟到的稿件可刷新检查，暂不覆盖正式稿。')), 30 * 60_000);
  const abort = new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true }));
  let activeLive: Live | undefined;
  let baselineSample = '';
  const ledgerDir = courseDirectory(workspace, subject) || dir;
  const captureUsage = (save = true) => {
    if (!activeLive) return;
    const nextUsage = addGenerationUsage(job.tokenUsage, activeLive.usage, baselineSample);
    if (nextUsage && nextUsage !== job.tokenUsage) {
      job = { ...job, tokenUsage: nextUsage };
      if (save) {
        try { revisionSave(dir, job); } catch { /* 不阻断修订主流程 */ }
      }
      recordTaskUsage(ledgerDir, {
        key: 'revision:' + job.id,
        id: job.id,
        kind: 'revision',
        node: job.node,
        mode: job.mode || 'repair',
        title: job.node,
        usage: nextUsage,
      });
    }
  };
  try {
    await Promise.race([(async () => {
      const live = await revisionAuthor(ctx, workspace, job);
      controller.signal.throwIfAborted();
      activeLive = live;
      baselineSample = usageSampleOf(live.usage);
      job = { ...job, session: live.session.id };
      revisionSave(dir, job);
      try { await sessionHost(ctx).rename?.(live.session, '修复课件 · ' + subject + ' · ' + job.node); } catch { /* 可选 */ }
      controller.signal.throwIfAborted();
      const root = revisionRoot(dir, job.node, job.id);
      const authors = job.session === job.authorSession ? readLessonAuthors(dir)[job.node]?.authors || {} : {};
      const independent = path.basename(dir) === job.node && path.basename(path.dirname(dir)) === 'supplements';
      const isRewrite = job.mode === 'rewrite';
      const authoringProfile = isRewrite
        ? safeSubjectAuthoringMemory(workspace, subject, job.node).trim()
        : '';
      const prompt = {
        mode: job.mode, followup: !!job.parent, subject, subject_path: dir, independent, node: job.node, stem: job.stem, revision: root,
        note: job.note, items: job.items, authors,
        ...(authoringProfile ? { learner_profile: authoringProfile } : {}),
        ...(previousError ? { previous_error: previousError } : {}),
      };
      await dispatchTeaching(live, { kind: 'revision', input: prompt, signal: controller.signal }, '【Marmuse 课程修复】按 learning-system 的课程修复协议处理本次用户请求。'
        + JSON.stringify(prompt)
        + (independent
          ? '。本课为独立补课，只读本目录 lesson.json 与正式稿，不沿用主线预设。'
          : isRewrite ? '。先读当前正式稿和最新预设，以本次基线为准。' : '。先读当前正式稿，以本次基线为准。')
        + (isRewrite
          ? '按本课目标整体重新编写讲解与练习，保留标题和节点。'
          : '【局部定点修复】本次 note 与 items 的明确修订意图优先于全课默认开关；严守最小改动原则：只修改 note 与 items 直接指出的具体位置，未提及的段落、标题、公式、配图、锚点与题库必须逐字保持原样，严禁顺手润色、重构或全面自检；若不涉及题目且锚点未变，跳过 practice-evaluator，不要改动 .quiz.json。例外：仅当同文件其他行存在既有纯格式语法错误导致整课校验阻断（如 previous_error 指出的行号）时，可做最小限度的纯语法修正以通过验收，不得借机改动语义或润色内容，并在 review.json 的 summary 中如实写明。')
        + (previousError ? '【重试提示】上一次修订提交未能通过验收，失败原因见 previous_error，请先针对该阻断原因一并解决后再交稿。' : '')
        + (job.parent ? '基于 deliver 中上轮草稿按补充意见继续修改。' : '')
        + '课件正文是自洽的独立讲义，严禁在正文中写入学习者称呼或“你挑出来 / 按你要求”等对话式回应。'
        + '只改指定 deliver 中的正文、相关 interactive/<id>.html 与题库，'
        + '没有题库的说明页只改正文及相关组件，空题库副本保持空白。保留题目顺序，不随机选项，不改正式文件、请求记录、进度、标注或作答。'
        + '完成后在本次目录写 review.json，形状为 {"ready":true,"summary":"具体改动说明"}，随后所有作者停笔。插件验证并等用户确认，不自动发布。');
      await live.whenIdle();
      controller.signal.throwIfAborted();
      captureUsage();
      while (true) {
        const marker = revisionFile(dir, path.relative(dir, path.join(root, 'review.json')));
        if (fs.existsSync(marker)) {
          const signed = JSON.parse(fs.readFileSync(marker, 'utf8'));
          if (signed?.ready === false) throw new Error(String(signed.summary || '作者无法完成修订。').slice(0, 2000));
          if (signed?.ready === true && typeof signed.summary === 'string' && signed.summary.trim()) {
            await live.whenIdle();
            controller.signal.throwIfAborted();
            captureUsage();
            reviewDraft(dir, subject, workspace, job);
            try { saveLessonAuthor(dir, job.node, live.session.id, authors); } catch { /* 作者索引可重建 */ }
            return;
          }
        }
        await delay(1000, undefined, { signal: controller.signal });
      }
    })(), abort]);
  } catch (error) {
    captureUsage(false);
    revisionSave(dir, { ...job, phase: 'failed', message: error instanceof Error ? error.message.replaceAll(dir, '本科目').slice(0, 500) : '修订未完成。' });
  } finally { clearTimeout(timeout); revisionWork.delete(dir, job.node); }
}

export async function revisionAction(ctx: Services, workspace: string, body: Record<string, unknown>) {
  try {
    const task = requestRevision(workspace, body);
    if (task) {
      const { dir, subject, next, previousError } = task;
      revisionWork.set(dir, next.node, next.session);
      void trackWorkspaceTask(writeRevision(ctx, workspace, dir, subject, next, previousError)).catch(error => {
        console.warn('Marmuse：无法记录修订结果', error);
      });
    }
    return Response.json(revisionView(workspace, body.subject, body.node), { status: task ? 202 : 200 });
  } catch (error) {
    if (error instanceof RevisionError) return routeError(error.status, error.code, error.message);
    throw error;
  }
}

export function registerRevisionRoutes(ctx: Services) {
  registerExactRoute(ctx, { path: READER_ROUTES.revision.path, methods: [...READER_ROUTES.revision.methods],
    label: 'marmuse: 课程修复', warnName: '课程修复',
    fetch: async request => {
      try {
        const workspace = resolveWorkspace();
        if (!workspace) return routeError(500, 'no-workspace', '请先配置学习工作区。');
        if (request.method === 'GET') {
          const params = new URL(request.url).searchParams;
          const dir = lessonDirectory(courseDirectory(workspace, params.get('subject')), params.get('node'));
          const node = params.get('node') || '';
          if (dir && params.has('poll') && revisionWork.has(dir, node) && /^[a-z0-9]+([.-][a-z0-9]+)*$/.test(node)) {
            const job = revisionRead(dir, node);
            if (job?.phase === 'writing' && job.id === params.get('poll')) return Response.json({ workspace, pending: true }, { headers: { 'cache-control': 'no-store' } });
          }
          return Response.json(revisionView(workspace, params.get('subject'), params.get('node')), { headers: { 'cache-control': 'no-store' } });
        }
        const body = await readJsonObject(request);
        if (!body) return routeError(400, 'body-invalid', '请提交修订信息。');
        return await revisionAction(ctx, workspace, body);
      } catch (error) {
        if (error instanceof RevisionError) return routeError(error.status, error.code, error.message);
        if (error instanceof SyntaxError) return routeError(409, 'record-corrupt', '记录格式异常，请先核对工作区文件。');
        const reason = error as NodeJS.ErrnoException | null;
        if (reason?.code === 'ENOENT') return routeError(404, 'lesson-missing', '修订目标不存在，请刷新课程后重试。');
        if (reason?.code && request.method === 'POST'
            && ['mkdir', 'rename', 'unlink', 'write', 'open', 'copyfile'].includes(reason.syscall || '')) {
          return routeError(500, 'write-failed', '无法保存修订，请检查工作区权限和剩余空间后重试。');
        }
        return routeError(500, 'internal', '修订失败，请检查工作区文件后重试。');
      }
    } });
}
