import { sessionDirectory, sessionHost } from './host-session.ts';
import { messageOf } from '../core/error-message.ts';
import { prepareLessonBatch } from '../workspace/lesson-batch.ts';
import path from 'node:path';
import fs from 'node:fs';
import { READER_ROUTES, COURSE_BASE, COURSE_ACTIONS } from '../core/contracts.ts';
import { RevisionError } from '../workspace/revision-error.ts';
import { supplementAction, supplementStatus } from './supplement.ts';
import { revisionWork, pendingPublication } from '../workspace/revisions.ts';
import { generationStatus, readGenerations, running, ticketPhase } from '../workspace/course-generation.ts';
import { buildSubject } from '../workspace/library.ts';
import { supplementJobs } from '../workspace/supplements.ts';
import { courseDirectory, validSettings, writeSettings } from '../workspace/course-settings.ts';
import { REFERENCE_BATCH_MAX_BYTES, REFERENCE_BATCH_MAX_FILES, REFERENCE_FILE_MAX_BYTES } from '../workspace/reference.ts';
import type { UploadReferenceFile } from '../workspace/reference.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { readJsonObject, registerExactRoute, routeError, NO_WORKSPACE } from '../routes/http.ts';
import type { SessionQuery } from './host-session.ts';
import { createCourse } from './course-create.ts';
import { CoachUnavailable, createLearningSession, notifyCoach, openCoach } from './course-session.ts';
import type { Agents, CoachRegistry, Live, Services } from './course-session.ts';
import { productionStages, stopProduction } from './production-controls.ts';
import { enqueueLesson } from './course-production.ts';
import type { AcceptLesson } from './course-production.ts';
export type { LessonBatch } from '../workspace/lesson-batch.ts';

export async function courseAction(ctx: Services, workspace: string, action: typeof COURSE_ACTIONS[number],
  body: Record<string, unknown>, accept: AcceptLesson, timeoutMs = 30 * 60_000,
  onGenerationChanged: () => void = () => {}) {
  if (action === 'create') return createCourse(ctx, workspace, body);
  const slug = body.subject;
  const dir = courseDirectory(workspace, slug);
  if (!dir || typeof slug !== 'string') return routeError(400, 'subject-invalid', '找不到科目。');
  if (action === 'stop') {
    return body.workspace === workspace && stopProduction(workspace, slug, body.id)
      ? Response.json({ ok: true })
      : routeError(409, 'version-conflict', '制作任务已结束或已切换，请刷新。');
  }
  if (action === 'supplement' && body.workspace !== path.resolve(workspace)) return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
  if (action === 'settings' && (running.has(dir) || revisionWork.has(dir) || pendingPublication(dir))) return routeError(409, 'operation-id-conflict', '本科目正在制作或修订，请完成后再试。');
  if (action === 'supplement' && body.action === 'status') {
    return Response.json({ ok: true, application: supplementStatus(dir) }, { headers: { 'cache-control': 'no-store' } });
  }
  const subject = buildSubject(dir, slug, workspace);
  if (subject.slug !== slug) return routeError(404, 'not-found', '科目与大纲不匹配。');
  if (!subject.nodes.length) {
    if (action === 'next') return routeError(404, 'not-found', '科目与大纲不匹配。');
    if (action === 'supplement' && body.action !== undefined) {
      return routeError(409, 'version-conflict', '大纲尚未完成，请先在建纲对话中生成课程大纲。');
    }
  }
  if (Object.hasOwn(body, 'mode') || Object.hasOwn(body, 'course_mode')) {
    return routeError(400, 'body-invalid', '课程操作不接受已退役的课程模式参数。');
  }
  if (body.expectedVersion !== subject.settings.version) {
    return routeError(409, 'version-conflict', '大纲或预设已改变，请刷新后核对。');
  }
  const agents = sessionDirectory(ctx).agents as Agents | undefined;
  if (action === 'supplement') {
    let coach: Live;
    try { coach = await openCoach(ctx, agents, workspace, slug, subject.name, dir, body); }
    catch (error) {
      if (error instanceof CoachUnavailable) return Response.json({ ok: false, coach: error.reason, coachId: error.id, message: error.message }, { status: 409 });
      throw error;
    }
    return supplementAction({ dir, workspace, course: subject, coach, body, timeoutMs,
      history: () => ({
        query: sessionDirectory(ctx).query as SessionQuery | undefined,
        archived: (sessionDirectory(ctx).registry as CoachRegistry | undefined)?.archivedSessionIds,
      }),
      changed: onGenerationChanged, online: () => agents?.list?.() ?? [],
      writer: async (id, resume = false) => {
        const author = await createLearningSession(ctx, agents, workspace, id, undefined, resume);
        const title = sessionHost(ctx, agents);
        try { await title?.rename?.(author.session, '制作补课 · ' + subject.name); } catch { /* 标题可选 */ }
        return author;
      },
    });
  }
  if (action === 'settings') {
    if (subject.generations.some(g => g.partial)) {
      return routeError(409, 'version-conflict', '请先完成中断的发布，再更新预设。');
    }
    if (!validSettings(body.values)) return routeError(400, 'body-invalid', '请检查预设，每项最多 2000 字。');
    writeSettings(dir, body.values);
    return Response.json({ ok: true, notified: await notifyCoach(agents, workspace, slug) });
  }
  let prepared;
  try { prepared = prepareLessonBatch(workspace, dir, subject, body); }
  catch (error) {
    if (error instanceof RevisionError) return routeError(error.status, error.code, error.message);
    throw error;
  }
  const { batch, job, recovery } = prepared;
  enqueueLesson(ctx, agents, workspace, subject, batch, job, recovery, accept, timeoutMs, onGenerationChanged);
  return Response.json({ ok: true, node: job.node, sessionId: job.session, recovering: recovery }, { status: 202 });
}

export function registerCourseRoutes(ctx: Services, accept: AcceptLesson, onGenerationChanged?: () => void) {
  // 保底检查只读在制批次的任务单，无需反复扫描整座课件库。
  registerExactRoute(ctx, {
    path: READER_ROUTES.courseStatus.path, methods: [...READER_ROUTES.courseStatus.methods],
    label: 'marmuse: course/status', warnName: '制作状态',
    fetch: () => {
      try {
        const workspace = resolveWorkspace();
        if (!workspace) return routeError(500, 'no-workspace', NO_WORKSPACE);
        const active = [];
        const dirs = new Set(running.keys());
        const subjectsRoot = path.join(workspace, '.learning', 'subjects');
        try { for (const slug of fs.readdirSync(subjectsRoot)) {
          const dir = courseDirectory(workspace, slug);
          if (dir) dirs.add(dir);
        } } catch {}
        for (const dir of dirs) {
          const slug = path.basename(dir);
          if (courseDirectory(workspace, slug) !== dir) continue;
          for (const job of readGenerations(dir)) {
            if (!running.has(dir, job.node)) continue;
            const state = generationStatus(dir, job, ticketPhase(dir, slug, job), job.version);
            if (state?.active) active.push([slug, state.node, state.phase]);
          }
          for (const job of supplementJobs(dir)) if (job.phase === 'writing') active.push([slug, job.id, job.phase]);
        }
        return Response.json({ active, stages: productionStages(workspace) }, { headers: { 'cache-control': 'no-store' } });
      } catch (error) {
        if (error instanceof RevisionError) return routeError(error.status, error.code, error.message);
        return routeError(500, 'internal', messageOf(error));
      }
    },
  });
  for (const action of COURSE_ACTIONS) {
    registerExactRoute(ctx, {
      path: COURSE_BASE + action, methods: ['POST'],
      label: 'marmuse: course/' + action, warnName: '课程操作',
      fetch: async request => {
        try {
          const workspace = resolveWorkspace();
          if (!workspace) return routeError(500, 'no-workspace', NO_WORKSPACE);
          let body: Record<string, unknown> | null = null;
          if (action === 'create' && (request.headers.get('content-type') || '').toLowerCase().includes('multipart/form-data')) {
            const form = await request.formData();
            const rawFiles = [...form.getAll('files'), ...form.getAll('file')]
              .filter((item): item is File => typeof item === 'object' && item !== null && typeof (item as File).arrayBuffer === 'function');
            if (rawFiles.length > REFERENCE_BATCH_MAX_FILES) {
              return routeError(400, 'body-invalid', `单次最多附带 ${REFERENCE_BATCH_MAX_FILES} 个资料文件。`);
            }
            let parsedNotes: unknown[] = [];
            const rawNotes = form.get('notes');
            if (typeof rawNotes === 'string' && rawNotes.trim()) {
              try {
                const maybe = JSON.parse(rawNotes) as unknown;
                if (Array.isArray(maybe)) parsedNotes = maybe;
              } catch { /* 忽略非法备注数组 */ }
            }
            let totalBytes = 0;
            const files: UploadReferenceFile[] = [];
            for (const [idx, file] of rawFiles.entries()) {
              if (file.size > REFERENCE_FILE_MAX_BYTES) {
                return routeError(413, 'body-invalid', `文件「${file.name}」超过单文件 50 MB 上限。`);
              }
              totalBytes += file.size;
              if (totalBytes > REFERENCE_BATCH_MAX_BYTES) {
                return routeError(413, 'body-invalid', '附带资料总大小超过 100 MB 上限，请先精简后再试。');
              }
              const note = typeof parsedNotes[idx] === 'string' ? parsedNotes[idx] : '';
              files.push({ name: file.name, data: new Uint8Array(await file.arrayBuffer()), ...(note ? { note } : {}) });
            }
            body = {
              workspace: String(form.get('workspace') || ''),
              name: String(form.get('name') || ''),
              slug: String(form.get('slug') || ''),
              goal: String(form.get('goal') || ''),
              planningMode: form.get('planningMode') == null ? undefined : String(form.get('planningMode')),
              files,
            };
          } else {
            body = await readJsonObject(request);
          }
          if (!body) return routeError(400, 'body-invalid', '请提交课程信息。');
          if (body.workspace !== workspace || resolveWorkspace() !== workspace) {
            return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
          }
          return await courseAction(ctx, workspace, action, body, accept, undefined, onGenerationChanged);
        } catch (error) {
          if (error instanceof RevisionError) return routeError(error.status, error.code, error.message);
          return routeError(500, 'internal', messageOf(error));
        }
      },
    });
  }
}
