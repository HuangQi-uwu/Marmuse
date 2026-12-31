/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 会话治理与清理路由（lib/ask/sessions-manage.ts）

   职责边界：
     · 汇总工作区内栖白产生的学习总控、后台制课/补课/修订与在线答疑会话；
     · 如实探测并暴露宿主 `workspaceRegistry` 的归档/删除能力，不伪装未实现的宿主能力；
     · 仅接受栖白前缀的 sessionId（绝不触碰用户其他普通 DSH 会话）；
     · 正在制作或修订中的活跃会话自动锁定跳过；
     · 支持按科目「重置学习总控」（解绑 `.stage/marmuse-coach-*-session.json` 并按需归档旧会话）。
   ───────────────────────────────────────────────────────────────────────── */

import { hostFile, ownSession } from '../workspace/configuration.ts';
import { clearQaCapability } from '../workspace/qa-capability.ts';
import { messageOf } from '../core/error-message.ts';
import fs from 'node:fs';
import path from 'node:path';

import { READER_ROUTES } from '../core/contracts.ts';
import { NO_WORKSPACE, readJsonObject, registerExactRoute, routeError } from '../routes/http.ts';
import type { RouteContext } from '../routes/http.ts';
import { readGenerations, running } from '../workspace/course-generation.ts';
import { isSubjectSlug } from '../workspace/paths.ts';
import { isDirectory } from '../workspace/read-files.ts';
import { RevisionError } from '../workspace/revision-error.ts';
import { revisionWork } from '../workspace/revisions.ts';
import { inspectWorkspaceStorage, isSubjectBusy, resolveCourseDir } from '../workspace/storage.ts';
import { supplementRequests } from '../workspace/supplements.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { isRepairRunning } from './repair.ts';
import { sessionDirectory, matchesTeachingSession } from './host-session.ts';
import type { StudySession } from './host-session.ts';

export const SESSIONS_PATH = READER_ROUTES.sessions.path;

export type ManagedSessionKind = 'build' | 'qa' | 'coach' | 'repair' | 'orphan';

export interface ManagedSessionRecord {
  id: string;
  kind: ManagedSessionKind;
  title: string;
  courseSlug: string;
  courseName: string;
  archivedCourse: boolean;
  running: boolean;
  online: boolean;
  hostArchived: boolean;
  updatedAt: string;
}

interface HostSessionRegistry {
  archivedSessionIds?: string[];
  archiveSession?: (id: string) => Promise<void>;
  deleteSession?: (id: string) => Promise<void>;
  removeSession?: (id: string) => Promise<void>;
}

interface HostAgents {
  list?: () => { session: StudySession }[];
}

interface Services extends RouteContext {
  get?: (name: string) => unknown;
}

const MAX_BATCH = 100;

/** 仅允许操作栖白自有前缀的会话，绝不触碰用户个人普通会话。 */
export function isMarmuseSessionId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return /^(?:marmuse-(?:qa|lesson|supplement|revision|repair)-[a-f0-9-]{8,64}|marmuse-coach-[a-f0-9]{16,32}-[a-f0-9-]{8,64}|studymate-lesson-[a-f0-9-]{8,64})$/i.test(value);
}

export function classifySessionId(id: string): ManagedSessionKind {
  if (/^marmuse-repair-/i.test(id)) return 'repair';
  if (id.startsWith('marmuse-coach-')) return 'coach';
  if (id.startsWith('marmuse-qa-')) return 'qa';
  return 'build';
}

function hostCapabilities(registry: HostSessionRegistry | undefined) {
  return {
    canArchive: typeof registry?.archiveSession === 'function',
    canDelete: typeof registry?.deleteSession === 'function' || typeof registry?.removeSession === 'function',
  };
}

function readJsonFile(file: string): Record<string, unknown> | null {
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile()) return null;
    const val = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    return val && typeof val === 'object' && !Array.isArray(val) ? val as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function collectRunningSessionIds(workspace: string): Set<string> {
  const active = new Set<string>();
  const overview = inspectWorkspaceStorage(workspace);
  for (const course of overview.active) {
    const dir = resolveCourseDir(workspace, course.slug, 'active');
    if (!dir) continue;
    try {
      for (const job of readGenerations(dir)) {
        if (running.get(dir, job.node) === job.session) active.add(job.session);
      }
    } catch { /* 忽略坏索引 */ }
    try {
      for (const { job } of supplementRequests(dir)) {
        if (job.phase === 'writing' && typeof job.writerSession === 'string') active.add(job.writerSession);
      }
    } catch { /* 忽略 */ }
    const revRoot = path.join(dir, '.revisions');
    if (isDirectory(revRoot)) {
      try {
        for (const node of fs.readdirSync(revRoot)) {
          const cur = readJsonFile(path.join(revRoot, node, 'current.json'));
          if (cur && (cur.phase === 'writing' || cur.phase === 'copying')) {
            if (typeof cur.session === 'string') active.add(cur.session);
            if (typeof cur.authorSession === 'string') active.add(cur.authorSession);
          }
        }
      } catch { /* 忽略 */ }
    }
  }
  return active;
}

/** 汇总工作区内全部栖白关联会话及宿主能力。 */
export function collectManagedSessions(
  workspace: string,
  deps: { registry?: HostSessionRegistry; agents?: HostAgents } = {},
) {
  const resolved = path.resolve(workspace);
  const overview = inspectWorkspaceStorage(resolved);
  const allCourses = [...overview.active, ...overview.archived];
  const archivedSet = new Set(Array.isArray(deps.registry?.archivedSessionIds) ? deps.registry!.archivedSessionIds : []);
  const onlineIds = new Set<string>();
  const onlineMarmuse: StudySession[] = [];
  for (const item of deps.agents?.list?.() ?? []) {
    const s = item?.session;
    if (!s?.id) continue;
    onlineIds.add(s.id);
    if (isMarmuseSessionId(s.id) && (matchesTeachingSession(s, resolved, 'learning') || matchesTeachingSession(s, resolved, 'tutor'))) {
      onlineMarmuse.push(s);
    }
  }

  const runningIds = collectRunningSessionIds(resolved);
  const byId = new Map<string, ManagedSessionRecord>();

  const put = (rec: ManagedSessionRecord) => {
    if (classifySessionId(rec.id) === 'repair') {
      rec = { ...rec, kind: 'repair', title: '栖白问题修复', running: isRepairRunning(rec.id) };
    }
    const prev = byId.get(rec.id);
    if (!prev || (!prev.running && rec.running)) byId.set(rec.id, rec);
  };

  for (const course of allCourses) {
    const dir = resolveCourseDir(resolved, course.slug, course.archived ? 'archive' : 'active');
    if (!dir) continue;
    const stageDir = path.join(dir, '.stage');

    // 1. 学习总控绑定文件
    if (isDirectory(stageDir)) {
      try {
        for (const name of fs.readdirSync(stageDir)) {
          if (!name.startsWith(hostFile('marmuse-coach-')) || !name.endsWith('session.json')) continue;
          const file = path.join(stageDir, name);
          const obj = readJsonFile(file);
          const id = obj?.id;
          if (!isMarmuseSessionId(id)) continue;
          const mtime = (() => {
            try { return new Date(fs.lstatSync(file).mtimeMs).toISOString().slice(0, 10); } catch { return course.updatedAt; }
          })();
          put({
            id,
            kind: 'coach',
            title: `学习总控 · ${course.name}`,
            courseSlug: course.slug,
            courseName: course.name,
            archivedCourse: course.archived,
            running: false,
            online: onlineIds.has(id),
            hostArchived: archivedSet.has(id),
            updatedAt: mtime,
          });
        }
      } catch { /* 忽略 */ }
    }

    // 2. 单课制作记录
    try {
      for (const job of readGenerations(dir)) {
        if (!ownSession(job) || !isMarmuseSessionId(job.session)) continue;
        put({
          id: job.session,
          kind: 'build',
          title: `制作课件 · ${course.name} · ${job.node}`,
          courseSlug: course.slug,
          courseName: course.name,
          archivedCourse: course.archived,
          running: runningIds.has(job.session) || running.get(dir, job.node) === job.session,
          online: onlineIds.has(job.session),
          hostArchived: archivedSet.has(job.session),
          updatedAt: job.usage?.updatedAt?.slice(0, 10) || course.updatedAt,
        });
      }
    } catch { /* 忽略坏索引 */ }

    // 3. 补课制作记录
    try {
      for (const { job } of supplementRequests(dir)) {
        const writerId = job.writerSession;
        if (!isMarmuseSessionId(writerId)) continue;
        put({
          id: writerId,
          kind: 'build',
          title: `制作补课 · ${course.name}${job.plan?.title ? ' · ' + job.plan.title : ''}`,
          courseSlug: course.slug,
          courseName: course.name,
          archivedCourse: course.archived,
          running: job.phase === 'writing' || runningIds.has(writerId),
          online: onlineIds.has(writerId),
          hostArchived: archivedSet.has(writerId),
          updatedAt: course.updatedAt,
        });
      }
    } catch { /* 忽略 */ }

    // 4. 修订记录
    const revRoot = path.join(dir, '.revisions');
    if (isDirectory(revRoot)) {
      try {
        for (const node of fs.readdirSync(revRoot)) {
          const cur = readJsonFile(path.join(revRoot, node, 'current.json'));
          if (!cur || !ownSession(cur)) continue;
          const revBusy = revisionWork.has(dir, node) || cur.phase === 'writing' || cur.phase === 'copying';
          for (const field of ['session', 'authorSession'] as const) {
            const sid = cur[field];
            if (!isMarmuseSessionId(sid)) continue;
            put({
              id: sid,
              kind: 'build',
              title: `修订课件 · ${course.name} · ${node}`,
              courseSlug: course.slug,
              courseName: course.name,
              archivedCourse: course.archived,
              running: revBusy || runningIds.has(sid),
              online: onlineIds.has(sid),
              hostArchived: archivedSet.has(sid),
              updatedAt: typeof cur.created === 'string' ? cur.created.slice(0, 10) : course.updatedAt,
            });
          }
        }
      } catch { /* 忽略 */ }
    }
  }

  // 5. 在线但未在磁盘登记的栖白会话（例如活跃答疑或孤立会话）
  for (const s of onlineMarmuse) {
    if (byId.has(s.id)) continue;
    const kind = classifySessionId(s.id);
    put({
      id: s.id,
      kind,
      title: kind === 'qa' ? '栖白答疑会话' : kind === 'coach' ? '学习总控会话' : '后台制课会话',
      courseSlug: '',
      courseName: '',
      archivedCourse: false,
      running: runningIds.has(s.id),
      online: true,
      hostArchived: archivedSet.has(s.id),
      updatedAt: '',
    });
  }

  return {
    workspace: resolved,
    capabilities: hostCapabilities(deps.registry),
    archivedIds: [...archivedSet],
    sessions: [...byId.values()],
    courses: allCourses.map((c) => ({ slug: c.slug, name: c.name, archived: c.archived, busy: c.busy })),
  };
}

/** 解除指定科目的学习总控绑定文件（并尝试归档旧总控会话）。 */
export async function resetCourseCoach(
  workspace: string,
  slug: string,
  registry?: HostSessionRegistry,
) {
  const failed: { id: string; stage: 'unbind' | 'archive'; message: string }[] = [];
  const resolved = path.resolve(workspace);
  if (!isSubjectSlug(slug)) throw new RevisionError(400, 'subject-invalid', '无效的科目标识。');
  const dir = resolveCourseDir(resolved, slug, 'active');
  if (!dir) throw new RevisionError(404, 'not-found', '找不到该在架课程。');
  if (isSubjectBusy(dir)) {
    throw new RevisionError(409, 'operation-id-conflict', '本课程正在制作或修订，请完成后再重置学习总控。');
  }
  const stageDir = path.join(dir, '.stage');
  const oldSessionIds: string[] = [];
  const hostArchived: string[] = [];
  if (fs.lstatSync(stageDir, { throwIfNoEntry: false })?.isDirectory()) {
    for (const name of fs.readdirSync(stageDir)) {
      if (!name.startsWith(hostFile('marmuse-coach-')) || !name.endsWith('session.json')) continue;
      const file = path.join(stageDir, name);
      const obj = readJsonFile(file);
      if (!isMarmuseSessionId(obj?.id) || classifySessionId(obj.id) !== 'coach') {
        failed.push({ id: name, stage: 'unbind', message: '总控绑定异常，请核对原件。' });
        continue;
      }
      try {
        fs.unlinkSync(file);
        oldSessionIds.push(obj.id);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          failed.push({ id: obj.id, stage: 'unbind', message: '解绑失败，请检查文件占用后重试。' });
        }
      }
    }
  }
  if (typeof registry?.archiveSession === 'function') {
    for (const id of oldSessionIds) {
      try {
        await registry.archiveSession(id);
        hostArchived.push(id);
      } catch {
        failed.push({ id, stage: 'archive', message: '已解绑，宿主归档失败，请在宿主中核对。' });
      }
    }
  }
  return { ok: !failed.length, subject: slug, oldSessionIds, hostArchived, failed };
}

function unlinkCoachBindingById(workspace: string, targetIds: Set<string>) {
  const failed = new Set<string>();
  const overview = inspectWorkspaceStorage(workspace);
  for (const course of [...overview.active, ...overview.archived]) {
    const dir = resolveCourseDir(workspace, course.slug, course.archived ? 'archive' : 'active');
    if (!dir) continue;
    const stageDir = path.join(dir, '.stage');
    if (!isDirectory(stageDir)) continue;
    try {
      for (const name of fs.readdirSync(stageDir)) {
        if (!name.startsWith(hostFile('marmuse-coach-')) || !name.endsWith('session.json')) continue;
        const file = path.join(stageDir, name);
        const obj = readJsonFile(file);
        if (typeof obj?.id === 'string' && targetIds.has(obj.id)) {
          try { fs.unlinkSync(file); }
          catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') failed.add(obj.id);
          }
        }
      }
    } catch {
      for (const id of targetIds) failed.add(id);
    }
  }
  return failed;
}

export async function handleSessionsRequest(
  request: Request,
  deps: { workspace?: string; registry?: HostSessionRegistry; agents?: HostAgents } = {},
): Promise<Response> {
  try {
    const workspace = deps.workspace ?? resolveWorkspace();
    if (!workspace) return routeError(500, 'no-workspace', NO_WORKSPACE);
    const resolved = path.resolve(workspace);

    if (request.method === 'GET') {
      const url = new URL(request.url);
      const reqWorkspace = url.searchParams.get('workspace');
      if (reqWorkspace && path.resolve(reqWorkspace) !== resolved) {
        return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
      }
      return Response.json(
        collectManagedSessions(resolved, { registry: deps.registry, agents: deps.agents }),
        { headers: { 'cache-control': 'no-store' } },
      );
    }

    if (request.method !== 'POST') {
      return routeError(405, 'method-not-allowed', '会话治理接口只支持 GET 和 POST。');
    }

    const body = await readJsonObject(request);
    if (!body) return routeError(400, 'body-invalid', '请求体必须是 JSON 对象。');
    const reqWorkspace = typeof body.workspace === 'string' ? body.workspace : '';
    if (!reqWorkspace || path.resolve(reqWorkspace) !== resolved || (!deps.workspace && resolveWorkspace() !== workspace)) {
      return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
    }

    const action = typeof body.action === 'string' ? body.action : '';
    if (action === 'reset-coach') {
      const subject = typeof body.subject === 'string' ? body.subject : '';
      return Response.json(await resetCourseCoach(resolved, subject, deps.registry), { headers: { 'cache-control': 'no-store' } });
    }

    if (action !== 'archive' && action !== 'delete') {
      return routeError(400, 'body-invalid', '不支持的会话清理操作。');
    }

    const rawIds = Array.isArray(body.sessionIds) ? body.sessionIds : [];
    const uniqueIds = [...new Set(rawIds.filter(isMarmuseSessionId))];
    if (uniqueIds.length === 0) {
      return routeError(400, 'body-invalid', '请提供至少一条有效的栖白会话编号。');
    }
    if (uniqueIds.length > MAX_BATCH) {
      return routeError(400, 'body-invalid', `单次最多处理 ${MAX_BATCH} 条会话，请分批清理。`);
    }

    const runningIds = collectRunningSessionIds(resolved);
    const caps = hostCapabilities(deps.registry);
    const processed: string[] = [];
    const hostApplied: string[] = [];
    const skippedRunning: string[] = [];
    const skippedProtected: string[] = [];
    const failed: { id: string; message: string }[] = [];

    const deleteFn = deps.registry?.deleteSession?.bind(deps.registry)
      ?? deps.registry?.removeSession?.bind(deps.registry);
    const archiveFn = deps.registry?.archiveSession?.bind(deps.registry);

    for (const id of uniqueIds) {
      if (classifySessionId(id) === 'repair') {
        skippedProtected.push(id);
        continue;
      }
      if (runningIds.has(id)) {
        skippedRunning.push(id);
        continue;
      }
      try {
        if (action === 'delete' && deleteFn) {
          await deleteFn(id);
          hostApplied.push(id);
        } else if (archiveFn) {
          await archiveFn(id);
          hostApplied.push(id);
        }
        if (classifySessionId(id) === 'qa') clearQaCapability(id);
        processed.push(id);
      } catch {
        failed.push({ id, message: '宿主操作失败，请重试。' });
      }
    }

    const coaches = new Set(processed.filter(id => classifySessionId(id) === 'coach'));
    if (coaches.size) {
      for (const id of unlinkCoachBindingById(resolved, coaches)) {
        processed.splice(processed.indexOf(id), 1);
        failed.push({ id, message: '总控绑定未解除，请检查文件占用后重试。' });
      }
    }

    return Response.json({
      ok: !failed.length,
      skippedProtected,
      mode: action,
      processed,
      hostApplied,
      skippedRunning,
      failed,
      capabilities: caps,
    }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof RevisionError) return routeError(error.status, error.code, error.message);
    return routeError(500, 'internal', messageOf(error));
  }
}

export function registerSessionManageRoutes(ctx: Services | null | undefined): void {
  if (!ctx) return;
  registerExactRoute(ctx, {
    path: SESSIONS_PATH,
    methods: [...READER_ROUTES.sessions.methods],
    label: 'marmuse: 会话治理与清理路由',
    warnName: '会话治理与清理路由',
    fetch: (request: Request) => handleSessionsRequest(request, {
      registry: sessionDirectory(ctx).registry as HostSessionRegistry | undefined,
      agents: sessionDirectory(ctx).agents as HostAgents | undefined,
    }),
  });
}
