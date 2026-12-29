import { workspaceConfig } from './configuration.ts';

// 答疑读取按会话和书库绑定，不按时间过期。跨科授权只存在于当前宿主进程。
const QA_SESSION_PREFIX = 'marmuse-qa-';

export interface QaCapability {
  readonly sessionId: string;
  readonly workspace: string;
  readonly subject: string;
  readonly extraSubjects: ReadonlySet<string>;
}

type RestoreOrigin = (sessionId: string) => Promise<{ workspace: string; subject: string } | null>;
interface SessionAccess {
  bindings: Map<string, QaCapability>;
  restoring: Map<string, Promise<QaCapability | null>>;
  resolve?: RestoreOrigin;
}

const registries = new WeakMap<object, SessionAccess>();

function registry(): SessionAccess {
  const config = workspaceConfig();
  let access = registries.get(config);
  if (!access) {
    access = { bindings: new Map(), restoring: new Map() };
    registries.set(config, access);
  }
  return access;
}

export function resetQaCapabilities(): void {
  const access = registries.get(workspaceConfig());
  access?.bindings.clear();
  access?.restoring.clear();
}

export function setQaOriginResolver(resolve: RestoreOrigin): () => void {
  const access = registry();
  access.resolve = resolve;
  return () => {
    if (access.resolve !== resolve) return;
    access.resolve = undefined;
    access.restoring.clear();
    access.bindings.clear();
  };
}

export function registerQaCapability(sessionId: string, workspace: string, subject: string): QaCapability {
  if (!sessionId.startsWith(QA_SESSION_PREFIX)) throw new Error('答疑 capability 只接受栖白答疑会话。');
  const value = { sessionId, workspace, subject, extraSubjects: new Set<string>() };
  registry().bindings.set(sessionId, value);
  return value;
}

export function getQaCapability(sessionId: string): QaCapability | null {
  return registry().bindings.get(sessionId) ?? null;
}

export async function resolveQaCapability(sessionId: string): Promise<QaCapability | null> {
  const access = registry();
  const current = access.bindings.get(sessionId);
  if (current || !access.resolve || !/^marmuse-qa-[0-9a-f-]{36}$/i.test(sessionId)) return current ?? null;
  const existing = access.restoring.get(sessionId);
  if (existing) return existing;

  // 删除会话或切库会移除这次恢复任务，迟到的历史查询不能重新发放权限。
  const task = access.resolve(sessionId).then(origin => {
    if (access.restoring.get(sessionId) !== task) return null;
    return access.bindings.get(sessionId) ?? (origin && registerQaCapability(sessionId, origin.workspace, origin.subject));
  }).finally(() => {
    if (access.restoring.get(sessionId) === task) access.restoring.delete(sessionId);
  });
  access.restoring.set(sessionId, task);
  return task;
}

export function grantQaSubject(sessionId: string, workspace: string, subject: string): QaCapability | null {
  const value = registry().bindings.get(sessionId);
  if (!value || value.workspace !== workspace) return null;
  if (subject === value.subject || value.extraSubjects.has(subject)) return value;
  const updated = { ...value, extraSubjects: new Set([...value.extraSubjects, subject]) };
  registry().bindings.set(sessionId, updated);
  return updated;
}

export function clearQaCapability(sessionId: string): void {
  const access = registry();
  access.restoring.delete(sessionId);
  access.bindings.delete(sessionId);
}
