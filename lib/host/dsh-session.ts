// DSH 会话契约。调用方保留业务授权、提示词、故障降级和超时策略。
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { probeModel } from '../core/model.ts';
import { messageOf } from '../core/error-message.ts';
import { HostError } from './contracts.ts';
import type { TeachingHost, TeachingRole, HostAgent, HostSession, SessionIdentity, SessionMode, TeachingMessage, HistoryEvent } from './contracts.ts';

/** 答疑模式预设的 id（`preset/qa/preset.yml` 那条；安装器写进 profile 的也是它）。 */
export const QA_AGENT_PRESET = 'marmuse-qa';
export const LEARNING_AGENT_PRESET = 'marmuse-learning';

/** 预设注册表接口（插件服务端不直接依赖宿主包，按**用到的成员**描述形状，全部可选）。 */
export interface AskPresetRegistry {
  resolve?: (id?: string) => Promise<{ id?: string; broken?: string } | undefined>;
  acquireScope?: (id?: string) => Promise<unknown>;
  mount?: (ctx: unknown, id?: string) => Promise<unknown>;
}

/** `agents.create` 的回执与 `agents.get` 的面：只用到这几个成员。 */
export interface AskAgentHandle { agent?: HostAgent }

export interface AskAgents {
  create?: (options: unknown) => Promise<AskAgentHandle | undefined>;
  get?: (id: string) => AskAgentHandle['agent'];
}

/** 改名服务：`ctx.sessionTitle.rename(session, title)`（服务端没有 `ISession.rename`）。 */
export interface AskSessionTitle {
  rename?: (session: unknown, title: string) => unknown;
}

/**
 * 部署默认模型：`ctx.agentDefaultModel.currentSelection()`（`dsh-agent-default-model` 的服务，
 * 名字就是 `agentDefaultModel`）。返回 `{provider, model, reasoningEffort?}`；没配默认模型时
 * 两个字段可能是空串——那种情况当成「取不到」，见 `agentOptionsOf`。
 */
export interface AskDefaultModel {
  currentSelection?: () => unknown;
}

/**
 * 从部署默认里取 `agents.create` 的 `agentOptions`（`{provider, model}`，可选 `reasoningEffort`）。
 * 取不到一个能用的组合就返回 `null`——**不**退化成「不带这个字段再试一次」：那样建出来的会话
 * 看着是好的，学生一按发送就抛 `has no provider/model`，比当场说「没模型」更坑。
 */
export function agentOptionsOf(service?: AskDefaultModel | null): { provider: string; model: string; reasoningEffort?: string } | null {
  let selection: unknown;
  try {
    selection = service?.currentSelection?.();
  } catch {
    return null;
  }
  if (!selection || typeof selection !== 'object') return null;
  const record = selection as Record<string, unknown>;
  const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
  const provider = text(record.provider);
  const model = text(record.model);
  if (provider === '' || model === '') return null;
  const reasoningEffort = text(record.reasoningEffort);
  return { provider, model, ...(reasoningEffort === '' ? {} : { reasoningEffort }) };
}

/**
 * 造一条 UserMessage（`inject` 要的是完整消息，不是字符串）。
 *
 * 宿主那边 `createUserMessage({content, source})` 做的就是「补一个 `randomUUID` 身份 +
 * deepFreeze」；我们零依赖造不出那个函数，就照形状自己造。`source` 用 `{kind:'user'}`
 * （宿主自己的常客，最省事），不另造一个只有我们认识的 kind。
 */
export function memoryMessage(text: string): TeachingMessage {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  };
}

/** 还租来的预设 revision：`acquireScope` 的返回值是 `AsyncDisposable`（可能带 `dispose`）。 */
export async function releaseScope(scope: unknown): Promise<void> {
  if (!scope || typeof scope !== 'object') return;
  const disposable = scope as { [Symbol.asyncDispose]?: () => Promise<unknown>; dispose?: () => Promise<unknown> };
  const asyncDispose = disposable[Symbol.asyncDispose];
  const dispose = disposable.dispose;
  try {
    if (typeof asyncDispose === 'function') await asyncDispose.call(disposable);
    else if (typeof dispose === 'function') await dispose.call(disposable);
  } catch {
    // 还不上就算了：租约由宿主回收，不该因为它把已经建好的会话结果吞掉
  }
}

type SessionMetadata = { cwd?: string; agentPreset?: string; identity?: SessionIdentity };
export interface StudySession extends HostSession {
  header?: SessionMetadata;
  meta?: SessionMetadata;
}
export function sessionMatches(session: StudySession, workspace: string, preset: string) {
  const meta = session.header ?? session.meta;
  return meta?.agentPreset === preset && !!meta.cwd && path.resolve(meta.cwd) === path.resolve(workspace);
}

// 旧会话以宿主记录的预设和工作目录为准，不能被另一套身份字段覆盖。
export function matchesTeachingSession(session: StudySession, workspace: string, mode: SessionMode) {
  const metadata = session.header ?? session.meta;
  if (metadata && ('agentPreset' in metadata || 'cwd' in metadata)) {
    return sessionMatches(session, workspace, mode === 'tutor' ? QA_AGENT_PRESET : LEARNING_AGENT_PRESET);
  }
  const identity = metadata ? metadata.identity : session.identity;
  return identity?.mode === mode && !!identity.workspace && path.resolve(identity.workspace) === path.resolve(workspace);
}

export type ChatEvent = HistoryEvent;

export interface SessionQuery {
  observeSession(id: string, options: { signal: AbortSignal }): Promise<{
    header: NonNullable<StudySession['header']> & { id: string; parentSession?: string };
    events: readonly ChatEvent[]; [Symbol.dispose](): void;
  }>;
}

/** 只有原工作区的顶层答疑会话可提供历史事件。在释放快照前处理完毕。 */
export async function withQaHistory<T>(
  query: SessionQuery, id: string, workspace: string, signal: AbortSignal,
  read: (events: readonly ChatEvent[]) => T,
): Promise<T | null> {
  const snapshot = await query.observeSession(id, { signal });
  try {
    const { header, events } = snapshot;
    if (header.id !== id || header.parentSession || !matchesTeachingSession({ id, header }, workspace, 'tutor')) return null;
    return read(events);
  } finally {
    snapshot[Symbol.dispose]();
  }
}


export interface SessionServices {
  agentPresets?: AskPresetRegistry | null;
  agents?: (AskAgents & { resume?: (options: unknown) => Promise<AskAgentHandle | undefined> }) | null;
  agentDefaultModel?: AskDefaultModel | null;
  sessionTitle?: AskSessionTitle | null;
  llm?: unknown;
}

// 教学职责与原生预设是多对一关系。只有答疑允许挂载课件只读工具面。
const presetFor: Record<TeachingRole, string> = {
  tutor: QA_AGENT_PRESET, coach: LEARNING_AGENT_PRESET, lesson: LEARNING_AGENT_PRESET,
  supplement: LEARNING_AGENT_PRESET, revision: LEARNING_AGENT_PRESET, repair: LEARNING_AGENT_PRESET,
};

export function createDshSessions(services: SessionServices): TeachingHost {
  return {
    async rename(session, title) {
      if (!session || !services.sessionTitle?.rename) return false;
      try { await services.sessionTitle.rename(session, title); return true; }
      catch { return false; }
    },
    async open({ role, id, workspace, signal, resume }) {
      signal?.throwIfAborted();
      const qa = role === 'tutor';
      const label = qa ? '答疑模式' : '学习模式';
      if (qa || role === 'repair') {
        const model = probeModel({ get: key => key === 'llm' ? services.llm : undefined });
        if (!model.available) throw new HostError('model-unavailable', model.reason ?? '模型能力不可用');
      }
      const agentOptions = agentOptionsOf(services.agentDefaultModel);
      if (!agentOptions) throw new HostError('model-unavailable', '请先在宿主设置中选择默认模型。');
      const presets = services.agentPresets;
      if (!presets?.mount || !presets.resolve) throw new HostError('preset-unavailable', label + '预设服务不可用。');
      let presetId: string;
      try {
        const preset = await presets.resolve(presetFor[role]);
        if (preset?.broken) throw new Error(preset.broken);
        if (!preset?.id?.trim() && role !== 'repair') throw new Error('请确认栖白原生插件已启用。');
        presetId = preset?.id?.trim() || presetFor[role];
      } catch (error) {
        throw new HostError('preset-unavailable', label + '预设不可用：' + messageOf(error));
      }
      const agents = services.agents;
      if (!agents?.create) throw new HostError('session-create-failed', '宿主未提供会话服务。');
      if (resume && !agents.resume) throw new HostError('session-create-failed', '宿主暂不支持恢复会话，请稍后重试。');
      let scope;
      try {
        try { scope = await presets.acquireScope?.(presetId); }
        catch (error) { if (!qa) throw error; }
        signal?.throwIfAborted();
        const options = {
          agentOptions, ...(signal ? { signal } : {}),
          setup: async (agentCtx: unknown) => { await presets.mount!(agentCtx, presetId); },
        };
        const handle = resume
          ? await agents.resume!({ ...options, resumeSessionId: id })
          : await agents.create({ ...options, sessionId: id, meta: { cwd: workspace, agentPreset: presetId } });
        return handle?.agent ?? agents.get?.(id);
      } finally {
        // 只归还此次挂载租约，不能释放宿主仍在展示的会话。
        await releaseScope(scope);
      }
    },
  };
}
