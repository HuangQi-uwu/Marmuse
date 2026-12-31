import { messageOf } from '../core/error-message.ts';
import { READER_ROUTES, ASK_TITLE, normalizeAskTitle } from '../core/contracts.ts';
/**
 * POST /api/marmuse/qa/session 通过 TeachingHost 创建 tutor 会话。
 * 宿主适配器负责选择模型和加载预设。本模块负责生成标题、注入获准的
 * 学习上下文和本课指针，并返回会话 ID 及尝试注入的消息 ID。
 *
 * 标题更新失败不影响会话使用。缺少可用模型时返回 available: false，
 * 其他创建错误通过错误码交给路由层处理。
 */

import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { sessionDirectory, HostError, teachingHostFor, connectionHost } from './host-session.ts';
import type { HostAgent, TeachingHost } from './host-session.ts';
import { QA_HINT_INSTRUCTIONS, QA_WEB_INSTRUCTIONS, lessonPointer, matchesLessonPointer, qaPreferenceLines, usableNodeId } from '../core/qa-protocol.ts';
import type { AskSessionInput } from '../core/qa-protocol.ts';
export { lessonPointer, matchesLessonPointer } from '../core/qa-protocol.ts';
export type { AskSessionInput } from '../core/qa-protocol.ts';
import { DEFAULT_QA_ASSISTANT_NAME } from '../core/qa-settings.ts';
import type { QaSettings } from '../core/qa-settings.ts';
import { errorBody, routeError, withLibraryLogin } from '../routes/http.ts';
import { courseDirectory, readSettings } from '../workspace/course-settings.ts';
import { pick, readYaml } from '../workspace/library-files.ts';
import { parseMission } from '../workspace/library-materials.ts';
import { safePersonalizationContext, safeQaSubjectContext } from '../workspace/personalization.ts';
import { readCourseQaSettings, readGlobalQaDefaults } from '../workspace/qa-settings.ts';
import { readTextIfPresent } from '../workspace/read-files.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { grantQaSubject, registerQaCapability, resolveQaCapability, setQaOriginResolver } from '../workspace/qa-capability.ts';
import { isSubjectSlug } from '../workspace/paths.ts';
import type { AskAgentHandle, AskAgents, AskDefaultModel, AskPresetRegistry, AskSessionTitle, StudySession, SessionQuery } from './host-session.ts';
import { agentOptionsOf, memoryMessage, QA_AGENT_PRESET, releaseScope, withQaHistory } from './host-session.ts';

// 保留现有调用方使用的入口。
export type { AskAgentHandle, AskAgents, AskDefaultModel, AskPresetRegistry, AskSessionTitle, StudySession } from './host-session.ts';
export { agentOptionsOf, memoryMessage, QA_AGENT_PRESET, releaseScope, sessionMatches } from './host-session.ts';

/** 新会话读取受用户控制的个性化资料，旧档案不自动采用。 */
export function readMemoryFromWorkspace(workspace: string): string {
  return safePersonalizationContext(path.resolve(workspace));
}

/** 与 `lib/plugin/dsh-plugin.ts` 那几条路由同一个命名空间（`/api/marmuse/…`）。 */
export const QA_SESSION_PATH = READER_ROUTES.qa.path;
export const QA_AUTHORIZE_SUBJECT_PATH = READER_ROUTES.qaAuthorize.path;

/** 标题的固定前缀与分隔符：「栖白答疑 · 科目 · 节点」。 */
export const ASK_SESSION_PREFIX = ASK_TITLE.prefix;
export const ASK_SESSION_SEP = ASK_TITLE.separator;

// 历史列表按标题查找答疑会话。客户端的匹配规则见 client/src/ask-session.js。

/** 按「栖白答疑 · 科目 · 节点」拼接标题，跳过空字段。 */
export function titleForAskSession(subject?: unknown, node?: unknown): string {
  return [ASK_SESSION_PREFIX, normalizeAskTitle(subject), normalizeAskTitle(node)].filter(Boolean).join(ASK_SESSION_SEP);
}

/** 匹配完整的答疑前缀或带分隔符的非空标题段，避免与同名开头的普通会话混淆。 */
export function isAskSessionTitle(title?: unknown): boolean {
  if (typeof title !== 'string') return false;
  const text = normalizeAskTitle(title);
  if (text === ASK_SESSION_PREFIX) return true;
  const head = ASK_SESSION_PREFIX + ASK_SESSION_SEP;
  return text.startsWith(head) && text.length > head.length;
}

/* ── 形状 ──────────────────────────────────────────────────────────────── */

/** 可替换的会话依赖，测试可使用模拟工作区和宿主服务。 */
export interface AskSessionDeps {
  teachingHost?: TeachingHost;
  /** 工作区目录（会话的 `meta.cwd`） */
  workspace: string;
  /** `ctx.agentPresets`（插件根 ctx 上的服务） */
  agentPresets?: AskPresetRegistry | null;
  /** `ctx.agents` */
  agents?: AskAgents | null;
  /** `ctx.sessionTitle`（可能没挂——缺了就如实降级） */
  sessionTitle?: AskSessionTitle | null;
  /** `ctx.agentDefaultModel`（会话的 provider/model 从这儿来；缺了就不建会话） */
  agentDefaultModel?: AskDefaultModel | null;
  /** `ctx.llm` 拿到的模型服务（可能没有） */
  llm?: unknown;
  /** 获取新会话允许使用的个人资料与学习观察。 */
  readMemory?: (workspace: string) => string;
  /** 可选的会话 ID 生成器，默认使用 marmuse-qa- 前缀和随机 UUID。 */
  createId?: () => string;
}

/** 回执。`available:false` = 确定没有可用模型；`ok:false` = 有模型但这次没建起来。 */
export interface AskSessionView {
  /** 模型能力探测的结论（与工具域同一个形状） */
  available: boolean;
  /** 这条会话建起来没有（`available:false` 时恒 false） */
  ok: boolean;
  /** 供客户端绑定的会话 ID。 */
  sessionId?: string;
  /** 请求写入的会话标题。 */
  title?: string;
  /** 宿主确认已写入标题时为 true，缺少改名服务不影响会话创建。 */
  renamed?: boolean;
  /** 个性化上下文是否成功注入。 */
  memoryInjected?: boolean;
  /** 在调用宿主注入接口前记录，用于识别上下文消息。可选消息失败时仍保留 ID。 */
  injectedIds?: string[];
  /** 失败原因与错误码。 */
  error?: { code: string; message: string };
  /** 不可用时的原因（与工具域同一份文案） */
  reason?: string;
}

/** 请求体：`{ subject, node }` 只用来拼标题（缺就少写一节）；`subjectSlug` / `nodeId` / `lesson` 用来给 agent 一条课件指针。 */
function readCourseSpecForQa(subjectDir: string): { goal?: string; constraints?: string; style?: string } | undefined {
  try {
    const subject = readYaml(path.join(subjectDir, 'subject.yaml'));
    const mission = parseMission(readTextIfPresent(path.join(subjectDir, 'MISSION.md')) ?? '');
    const curriculum = fsExistsFile(path.join(subjectDir, 'curriculum.yaml'))
      ? readYaml(path.join(subjectDir, 'curriculum.yaml'))
      : {};
    const settings = readSettings(subjectDir, String(pick(subject, 'goal', '') || ''), mission.sections, curriculum);
    const { goal, constraints, style } = settings.values;
    if (!goal.trim() && !constraints.trim() && !style.trim()) return undefined;
    return { goal, constraints, style };
  } catch {
    return undefined;
  }
}

function fsExistsFile(filePath: string): boolean {
  return readTextIfPresent(filePath) !== null;
}

function resolveEffectiveQaSettings(workspace: string, subjectSlug: string, input: AskSessionInput): QaSettings {
  const dir = subjectSlug ? courseDirectory(workspace, subjectSlug) : null;
  const base = dir ? readCourseQaSettings(workspace, dir).values : readGlobalQaDefaults(workspace).values;
  const hintMode = typeof input.hintMode === 'string' && Object.hasOwn(QA_HINT_INSTRUCTIONS, input.hintMode)
    ? (input.hintMode as QaSettings['hintMode']) : base.hintMode;
  const webMode = typeof input.webMode === 'string' && Object.hasOwn(QA_WEB_INSTRUCTIONS, input.webMode)
    ? (input.webMode as QaSettings['webMode']) : base.webMode;
  return { ...base, hintMode, webMode };
}

/* ── 零件 ──────────────────────────────────────────────────────────────── */

/** 返回标准路由错误结构，并在顶层附加 available 字段。 */
function errorView(code: string, message: string): AskSessionView {
  return { available: true, ...errorBody(code, message) } as AskSessionView;
}

/** 没有可用模型：`available:false` 是协商结果（与工具域同一口径）。 */
function unavailableView(reason: string): AskSessionView {
  return { available: false, reason, ...errorBody('model-unavailable', reason) } as AskSessionView;
}

// 重启后只从原书库、原预设的开场课件指针恢复本科目，不采信本轮工具参数。
async function restoreQaOrigin(ctx: AskSessionRouteContext, id: string) {
  const workspace = resolveWorkspace();
  if (!workspace) return null;
  try {
    const query = sessionDirectory(ctx).query as SessionQuery | undefined;
    if (!query) return null;
    return await withQaHistory(query, id, workspace, AbortSignal.timeout(1200), events => {
      let messages = 0;
      for (const { type, data } of events) {
        if (type === 'turn/start' || messages >= 2) break;
        if (type !== 'user/message' || data?.source?.kind !== 'user') continue;
        messages++;
        const text = data.content?.[0]?.text;
        if (!text || data.content?.length !== 1) continue;
        const match = /^这一课的节点 id 是 ([^，\s]+)，所属科目 slug 是 ([^（。\s]+)(?:（这一课的课件：([^）\s]+)）)?。/u.exec(text);
        if (!match) continue;
        const [, nodeId, subject, lesson] = match;
        if (isSubjectSlug(subject) && matchesLessonPointer(text, { nodeId, subjectSlug: subject, lesson })) {
          return { workspace: path.resolve(workspace), subject };
        }
        break;
      }
      return null;
    });
  } catch { /* 无法确认来源时保持未授权。 */ }
  return null;
}

// 仅关联本次宿主运行期间由本插件创建的答疑。只记身份，不复制聊天内容。
type QaOrigin = { subject: string; node: string; injected: Set<string> };
const qaOrigins = new WeakMap<object, QaOrigin>();
// 宿主可能为同一在线会话返回新的包装对象。仅保留少量本次运行的标识，不持有会话或正文。
const recentQaOrigins = new Map<string, QaOrigin>();
export function qaOrigin(session: StudySession, workspace: string) {
  return qaOrigins.get(session) ?? recentQaOrigins.get(JSON.stringify([path.resolve(workspace), session.id]));
}

/* ── 主流程 ────────────────────────────────────────────────────────────── */

/**
 * 返回答疑会话信息或结构化错误，HTTP 状态由路由层决定。
 */
export async function openAskSession(deps: AskSessionDeps, input: AskSessionInput = {}): Promise<AskSessionView> {
  const title = titleForAskSession(input.subject, input.node);

  const host = teachingHostFor(deps);
  const sessionId = deps.createId ? deps.createId() : `marmuse-qa-${randomUUID()}`;
  let live: HostAgent | undefined;
  try {
    live = await host.open({ role: 'tutor', id: sessionId, workspace: deps.workspace,
      subject: usableNodeId(input.subjectSlug), node: usableNodeId(input.nodeId) });
  } catch (error) {
    if (error instanceof HostError && error.code === 'model-unavailable') return unavailableView(error.message);
    if (error instanceof HostError) return errorView(error.code, error.message);
    return errorView('session-create-failed', '建答疑会话失败：' + messageOf(error));
  }
  const session = live?.session;
  const renamed = !!session && await host.rename?.(session, title).catch(() => false) === true;

  // 仅注入答疑所需的称呼、偏好、教学规格和本课观察，避免带入无关的档案信息。
  const subjectSlug = usableNodeId(input.subjectSlug);
  registerQaCapability(sessionId, path.resolve(deps.workspace), subjectSlug);
  const subjectDir = subjectSlug ? courseDirectory(deps.workspace, subjectSlug) : null;
  const effectiveQa = resolveEffectiveQaSettings(deps.workspace, subjectSlug, input);
  const explicitHintValid = typeof input.hintMode === 'string' && Object.hasOwn(QA_HINT_INSTRUCTIONS, input.hintMode);
  const explicitWebValid = typeof input.webMode === 'string' && Object.hasOwn(QA_WEB_INSTRUCTIONS, input.webMode);
  const effectiveInput: AskSessionInput = {
    ...input,
    hintMode: explicitHintValid
      ? input.hintMode
      : (input.hintMode === undefined && effectiveQa.hintMode !== 'guided' ? effectiveQa.hintMode : undefined),
    webMode: explicitWebValid
      ? input.webMode
      : (input.webMode === undefined && effectiveQa.webMode !== 'off' ? effectiveQa.webMode : undefined),
  };
  const focusText = [normalizeAskTitle(input.subject), normalizeAskTitle(input.node)].filter(Boolean).join(' ');
  const courseSpec = subjectDir ? readCourseSpecForQa(subjectDir) : undefined;
  const memory = (deps.readMemory
    ? deps.readMemory(deps.workspace)
    : safeQaSubjectContext(
      deps.workspace,
      subjectSlug,
      focusText,
      { assistantName: effectiveQa.name, defaultAssistantName: DEFAULT_QA_ASSISTANT_NAME, qaStyle: effectiveQa.style },
      courseSpec,
    )).trim();
  const injected = new Set<string>();
  const inject = async (text: string) => {
    const message = memoryMessage(text);
    injected.add(message.id);
    await live?.inject?.(message);
  };
  let memoryInjected = false;
  if (memory !== '' && live && typeof live.inject === 'function') {
    try {
      await inject(memory);
      memoryInjected = true;
    } catch { /* 个性化消息可选，仍须尝试注入本课指针。 */ }
  }

  // 有课件指针时必须成功注入，答疑助手才能定位本课。缺少指针时单独处理答疑偏好。
  const pointer = lessonPointer(effectiveInput);
  const standalonePrefs = pointer === '' ? qaPreferenceLines(effectiveInput) : '';
  if (pointer !== '') {
    if (typeof live?.inject !== 'function') return errorView('session-create-failed', '答疑会话无法接收本课信息，请重新打开。');
    try { await inject(pointer); }
    catch { return errorView('session-create-failed', '答疑会话未收到本课信息，请重新打开。'); }
    if (session && typeof session === 'object') {
      const origin = { node: usableNodeId(input.nodeId), subject: usableNodeId(input.subjectSlug), injected };
      qaOrigins.set(session, origin);
      recentQaOrigins.set(JSON.stringify([path.resolve(deps.workspace), sessionId]), origin);
      if (recentQaOrigins.size > 64) recentQaOrigins.delete(recentQaOrigins.keys().next().value!);
    }
  } else if (standalonePrefs !== '' && live && typeof live.inject === 'function') {
    try { await inject(standalonePrefs); } catch { /* 可选答疑偏好不影响建会话。 */ }
  }

  return { available: true, ok: true, sessionId, title, renamed, memoryInjected, injectedIds: Array.from(injected) };
}

/* ── 路由注册 ──────────────────────────────────────────────────────────── */

/** `ctx.inject(['connection'], …)` 给的那层上下文：与 `/api/marmuse/*` 下其余路由同一形状。 */
export interface AskSessionRouteContext {
  teachingHost?: TeachingHost;
  agentPresets?: unknown;
  connection?: { fetch?: { register?: (route: unknown) => unknown } };
  effect?: (fn: () => unknown, description?: string) => unknown;
  get?: (name: string) => unknown;
  inject?: (names: string[], handler: (ctx: unknown) => void) => unknown;
}

/** 在 connection 服务就绪后注册答疑会话创建路由。 */
export function registerAskSessionRoute(ctx: AskSessionRouteContext): void {
  if (typeof ctx.inject !== 'function') return;
  const dispose = setQaOriginResolver(id => restoreQaOrigin(ctx, id));
  ctx.effect?.(() => dispose, 'marmuse: 答疑会话授权');
  ctx.inject(['connection'], (connectionCtx: unknown) => {
    const child = connectionCtx as {
      connection?: { fetch?: { register?: (route: unknown) => unknown } };
      effect?: (fn: () => unknown, description?: string) => unknown;
      get?: (name: string) => unknown;
    };
    const connection = child?.connection;
    if (!connection?.fetch?.register || typeof child.effect !== 'function') return;
    child.effect(() => connection.fetch!.register!({
      path: QA_SESSION_PATH,
      methods: [...READER_ROUTES.qa.methods],
      requestBody: 'buffered',
      fetch: withLibraryLogin(async (request: Request): Promise<Response> => {
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return routeError(400, 'body-invalid', '请求体要是 JSON 对象：{ subject, node } 拼标题，{ nodeId, lesson } 给课件指针（都可缺）', { available: true });
        }
        const workspace = resolveWorkspace();
        if (!workspace) {
          return routeError(500, 'workspace-missing', '没找到学习工作区：~/.dsh/marmuse-config.yaml 里没有 workspace。请在栖白插件设置中选择学习工作区。', { available: true });
        }
        if (body.workspace !== workspace) {
          return routeError(409, 'version-conflict', '学习工作区已切换，请刷新后再打开答疑。', { available: true });
        }
        try {
          const view = await openAskSession({
            workspace,
            teachingHost: connectionHost(ctx, child),
          }, body as AskSessionInput);
          // 面板按状态码区分「没模型」与「建不出来」
          const status = view.ok ? 200
            : view.available === false ? 503
              : 500;
          return Response.json(view, { status });
        } catch (error) {
          return routeError(500, 'session-create-failed', messageOf(error), { available: true });
        }
      }),
    }), 'marmuse: 建答疑会话路由');
    child.effect(() => connection.fetch!.register!({
      path: QA_AUTHORIZE_SUBJECT_PATH,
      methods: [...READER_ROUTES.qaAuthorize.methods],
      requestBody: 'buffered',
      fetch: withLibraryLogin(async (request: Request): Promise<Response> => {
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return routeError(400, 'body-invalid', '请求体要是 JSON 对象：{ workspace, sessionId, subject, confirm }', { available: true });
        }
        const workspace = resolveWorkspace();
        if (!workspace) return routeError(500, 'workspace-missing', '没找到学习工作区。', { available: true });
        if (body.workspace !== workspace) return routeError(409, 'version-conflict', '学习工作区已切换，请刷新后再授权。', { available: true });
        const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
        const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
        if (body.confirm !== true || !/^marmuse-qa-[a-f0-9-]{8,64}$/i.test(sessionId) || !isSubjectSlug(subject)) {
          return routeError(400, 'body-invalid', '跨科目授权需要 confirm=true、有效答疑会话 id 和科目 slug。', { available: true });
        }
        await resolveQaCapability(sessionId);
        if (workspace !== resolveWorkspace()) return routeError(409, 'version-conflict', '学习工作区已切换，请刷新后再授权。', { available: true });
        const capability = grantQaSubject(sessionId, path.resolve(workspace), subject);
        if (!capability) return routeError(404, 'not-found', '无法确认答疑会话所属的书库和科目。', { available: true });
        return Response.json({ ok: true, sessionId, subject });
      }),
    }), 'marmuse: 授权答疑跨科目读取');
  });
}
