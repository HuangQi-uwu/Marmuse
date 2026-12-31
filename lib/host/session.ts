// 两端共用的消息格式、会话归属与历史查询。旧预设标识仍用于识别已有记录。
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { HostSession, SessionIdentity, SessionMode, TeachingMessage, HistoryEvent } from './contracts.ts';

/** 答疑模式预设的 id（`preset/qa/preset.yml` 那条；安装器写进 profile 的也是它）。 */
export const QA_AGENT_PRESET = 'marmuse-qa';
export const LEARNING_AGENT_PRESET = 'marmuse-learning';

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
