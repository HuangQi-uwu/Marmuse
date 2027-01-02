/** 宿主无关的教学任务。角色表达教学意图，不携带模块名、模型配置或挂载回调。 */
export type TeachingRole = 'tutor' | 'coach' | 'lesson' | 'supplement' | 'revision' | 'repair';
export interface SessionRequest {
  role: TeachingRole;
  subject?: string;
  node?: string;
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
// 仅由引擎构造，宿主无需从聊天正文解析目录、授权范围或交稿路径。
type Plan = { title: string; objective: string; outline: string; practice: string };
type AuthorInputs = {
  outline: { instruction: string; referenceItems: { path: string; note: string }[] };
  plan: { stage: string; request: string; style?: string; plan?: Plan; feedback?: string };
  lesson: { node: string; stem: string; batch: string; stage: string; subject_path: string;
    lesson: { id: string; title: string; objective: string }; prerequisites: { title: string; objective: string }[];
    settings?: object; learner_profile?: string };
  supplement: { stem: string; plan: Plan; delivery: string; style: string; recent?: unknown;
    lessonFile: string; quizFile: string; reviewFile: string; repair: boolean; error?: string };
  revision: { node: string; stem: string; revision: string; subject_path: string; independent: boolean;
    mode?: 'repair' | 'rewrite' | 'restore'; note: string; items: unknown[]; authors: object;
    followup: boolean; previous_error?: string; learner_profile?: string };
};
export type TeachingTask = {
  [K in keyof AuthorInputs]: {
    kind: K;
    input: { subject: string } & AuthorInputs[K];
    signal?: AbortSignal;
    onProgress?(message: string): void;
    repair?: { actor: string; session: string; prompt: string; component: boolean; submit(value: unknown): void };
  }
}[keyof AuthorInputs];
export interface TeachingDispatch {
  cancel?(reason: { kind: 'user' }): void;
  dispatchTeachingTask?(task: TeachingTask): unknown;
}
export interface HostAgent extends TeachingDispatch {
  diagnose?(report: string, attachments: { name: string; bytes: Uint8Array }[], target?: unknown): Promise<void> | void;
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
