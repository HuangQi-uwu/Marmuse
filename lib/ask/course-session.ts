import { hostFile, workspaceConfig } from '../workspace/configuration.ts';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { revisionFile } from '../workspace/revisions.ts';
import { lessonPrefix } from '../workspace/course-generation.ts';
import { writeAtomicFile } from '../workspace/atomic-file.ts';
import type { RouteContext } from '../routes/http.ts';
import { sessionDirectory, memoryMessage, matchesTeachingSession, sessionHost } from './host-session.ts';
import { dispatchTeaching, type TeachingTask, type TeachingDispatch } from './host-session.ts';
import type { TeachingHost, StudySession } from './host-session.ts';

export interface Live extends TeachingDispatch {
  session: StudySession;
  inject(message: unknown): void;
  followup(message: unknown): void;
  whenIdle(): Promise<void>;
  usage?: unknown;
}
export interface Services extends RouteContext {
  teachingHost?: TeachingHost;
  get?: (key: string) => unknown;
  agentPresets?: unknown;
}
export interface Agents {
  list?(): Live[];
  resume?(options: unknown): Promise<{ agent: Live }>;
  create(options: unknown): Promise<{ agent: Live }>;
}

const openingCoaches = new Map<string, Promise<Live>>();

function coachSessionPrefix(workspace: string, slug: string) {
  const key = createHash('sha256').update(JSON.stringify([path.resolve(workspace), slug])).digest('hex').slice(0, 24);
  return 'marmuse-coach-' + key + '-';
}

export async function notifyCoach(agents: Agents | undefined, workspace: string, slug: string) {
  let notified = false;
  try {
    for (const live of agents?.list?.() ?? []) {
      const { id } = live.session;
      if ((id.startsWith('marmuse-coach-') && !id.startsWith(coachSessionPrefix(workspace, slug)))
          || id.startsWith(lessonPrefix) || id.startsWith('marmuse-supplement-') || id.startsWith('marmuse-revision-')
          || !matchesTeachingSession(live.session, workspace, 'learning')) continue;
      await live.inject(memoryMessage('学习者已在大纲确认更新 ' + slug +
        ' 的 course-settings.json。下次沟通前读取该科目最新预设。调整大纲需先确认，不生成课件。'));
      notified = true;
    }
  } catch { /* 未在线的总控通过工作区摘要恢复。 */ }
  return notified;
}

function readStageObject(file: string): Record<string, unknown> | null {
  try {
    if (!fs.lstatSync(file).isFile()) return null;
    const value = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

export async function createLearningSession(ctx: Services, agents: Agents | undefined, workspace: string,
  sessionId: string, signal?: AbortSignal, resume = false, subject?: string) {
  const live = await sessionHost(ctx, agents).open({
    role: sessionId.startsWith('marmuse-supplement-') ? 'supplement' : sessionId.startsWith(lessonPrefix) ? 'lesson' : 'coach',
    id: sessionId, workspace, signal, resume, ...(subject && { subject }),
  });
  if (!live) throw new Error('宿主未返回学习会话。');
  return live as Live;
}

export async function promptCoach(coach: Pick<Live, 'followup' | 'whenIdle' | 'dispatchTeachingTask'>,
  text: string, task?: TeachingTask) {
  if (task) await dispatchTeaching(coach, task, text);
  else await coach.followup(memoryMessage(text));
  // 总控收到任务时路由就可以返回，书库仍由该端持有到本轮停笔。
  const login = workspaceConfig().login;
  if (login && coach.whenIdle) void login.track(() => coach.whenIdle()).catch(() => {});
}

export interface CoachRegistry { archivedSessionIds?: string[]; unarchiveSession?(id: string): Promise<void> }
interface CoachQuery {
  observeSession(id: string): Promise<{ header: NonNullable<StudySession['header']> & { id: string }; [Symbol.dispose](): void }>;
}
export class CoachUnavailable extends Error {
  reason: string;
  id: string;
  constructor(reason: string, id: string, message: string) { super(message); this.reason = reason; this.id = id; }
}

// 只在请求总控时查询。会话释放与删除含义不同，查询失败时保留原关联。
export async function openCoach(ctx: Services, agents: Agents | undefined, workspace: string, slug: string, name: string,
  dir: string, body: Record<string, unknown>) {
  const key = coachSessionPrefix(workspace, slug);
  const binding = hostFile(key + 'session.json');
  const pending = openingCoaches.get(binding);
  if (pending) return pending;
  const opening = (async () => {
    const file = revisionFile(dir, '.stage/' + binding);
    const registry = sessionDirectory(ctx).registry as CoachRegistry | undefined;
    const query = sessionDirectory(ctx).query as CoachQuery | undefined;
    const matches = (s: StudySession) => s.id.startsWith(key) && matchesTeachingSession(s, workspace, 'learning');
    const online = agents?.list?.().filter(({ session }) => matches(session)) ?? [];
    const saved = fs.existsSync(file) ? readStageObject(file)?.id : online[0]?.session.id;
    const bind = (live: Live) => {
      if (!matches(live.session)) throw new Error('学习总控的科目、预设或工作区不匹配。');
      writeAtomicFile(file, JSON.stringify({ id: live.session.id }));
      return live;
    };
    if (saved || fs.existsSync(file)) {
      if (typeof saved !== 'string' || !saved.startsWith(key) || !/^[a-f0-9-]{36}$/.test(saved.slice(key.length))) {
        throw new Error('学习总控关联异常，请核对工作区。');
      }
      if (body.coachAction && body.coachId !== saved) throw new Error('总控已更换，请重新连接。');
      if (body.coachAction !== 'new') {
        const archived = registry?.archivedSessionIds?.includes(saved);
        if (archived && body.coachAction !== 'restore') throw new CoachUnavailable('archived', saved, '原学习总控已归档。');
        const current = online.find(item => item.session.id === saved);
        if (!current) {
          if (!query?.observeSession) throw new Error('宿主暂时无法查询原会话，请稍后重试。');
          try {
            const snapshot = await query.observeSession(saved);
            try {
              if (snapshot.header.id !== saved || !matches({ id: saved, header: snapshot.header })) throw new Error('原总控与当前工作区不匹配。');
            } finally { snapshot[Symbol.dispose]?.(); }
          } catch (error) {
            const code = (error as { code?: string }).code;
            if (code === 'SESSION_QUERY_SESSION_NOT_FOUND' || code === 'session/not-found') {
              throw new CoachUnavailable('missing', saved, '原学习总控已删除或找不到。新总控会读取现有科目资料。');
            }
            throw error;
          }
        }
        if (archived) {
          if (!registry?.unarchiveSession) throw new Error('请先在 DSH 取消归档。');
          await registry.unarchiveSession(saved);
        }
        if (current) return fs.existsSync(file) ? current : bind(current);
        const resumed = await createLearningSession(ctx, agents, workspace, saved, undefined, true, slug);
        if (!matches(resumed.session) || resumed.session.id !== saved) throw new Error('恢复的总控不匹配。');
        return resumed;
      }
    }
    const id = key + randomUUID();
    const live = await createLearningSession(ctx, agents, workspace, id, undefined, false, slug);
    await live.inject(memoryMessage('【Marmuse 学习总控】当前科目 ' + slug +
      '。按 learning-system 处理本科目反馈、学习复盘与后续安排。只有收到【Marmuse 补课申请】才写单课方案。'
      + '补充课程独立于主线，不改大纲、依赖、进度、预设与记忆。普通聊天不制作课件。'));
    const title = sessionHost(ctx, agents);
    try { await title?.rename?.(live.session, '学习总控 · ' + name); } catch { /* 标题可选 */ }
    return bind(live);
  })();
  openingCoaches.set(binding, opening);
  try { return await opening; } finally { openingCoaches.delete(binding); }
}
