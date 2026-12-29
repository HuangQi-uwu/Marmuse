/** 宿主无关的教学任务。角色表达教学意图，不携带模块名、模型配置或挂载回调。 */
export type TeachingRole = 'tutor' | 'coach' | 'lesson' | 'supplement' | 'revision' | 'repair';
export interface SessionRequest {
  role: TeachingRole;
  workspace: string;
  id: string;
  resume?: boolean;
  signal?: AbortSignal;
}

export type SessionMode = 'tutor' | 'learning';
export interface SessionIdentity { workspace: string; mode: SessionMode }
export interface HostSession {
  id: string;
  identity?: SessionIdentity;
}
export interface TeachingMessage {
  id: string;
  role: 'user';
  content: { type: 'text'; text: string }[];
  source: { kind: 'user' };
}
export interface HistoryEvent {
  type: string;
  time: number;
  data?: { id?: string; source?: { kind?: string }; content?: { type: string; text?: string }[] };
}
export interface HistorySnapshot {
  header: HostSession & { parentSession?: string };
  events: readonly HistoryEvent[];
  [Symbol.dispose](): void;
}
export interface HostAgent {
  session?: HostSession;
  inject?: (message: TeachingMessage) => unknown;
  followup?: (message: TeachingMessage) => unknown;
  whenIdle?: () => Promise<void>;
}
/** 分别提供在线列表、只读历史和归档管理。缺项时不能回退到其他宿主的数据。 */
export interface SessionDirectory {
  agents?: { list?(): HostAgent[] };
  query?: { observeSession(id: string, options?: { signal: AbortSignal }): Promise<HistorySnapshot> };
  registry?: {
    archivedSessionIds?: string[];
    archiveSession?(id: string): Promise<void>;
    unarchiveSession?(id: string): Promise<void>;
    deleteSession?(id: string): Promise<void>;
  };
}
export interface TeachingHost {
  directory?: SessionDirectory;
  open(request: SessionRequest): Promise<HostAgent | undefined>;
  rename?(session: HostSession, title: string): Promise<boolean>;
}
export interface ToolHost {
  register(name: string, definition: unknown): void;
}

export class HostError extends Error {
  readonly code: 'model-unavailable' | 'preset-unavailable' | 'session-create-failed';
  constructor(code: HostError['code'], message: string) {
    super(message);
    this.code = code;
  }
}
