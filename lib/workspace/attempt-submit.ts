import type {AttemptsData, AttemptDraft, AttemptEntry, AttemptsSuccess, AttemptsRefusal} from './attempt-types.ts';

const HISTORY_MAX = 50;

export interface Submission {
  node: string;
  lesson: string;
  operationId: string;
  expectedVersion: string;
  at: string;
  changes: readonly ({id: string; entry: AttemptEntry} | {id: string; draft: AttemptDraft})[];
}

export interface AttemptPort {
  inspect(): {corrupt: boolean; version: string; data: AttemptsData | null};
  replay(): {kind: 'fresh'} | {kind: 'replay'; response: AttemptsSuccess} | {kind: 'conflict'};
  reject(reason: 'operation' | 'version' | 'corrupt'): AttemptsRefusal;
  prune(drafts: Record<string, AttemptDraft>, written: string[]): Record<string, AttemptDraft>;
  save(next: AttemptsData): AttemptsSuccess | AttemptsRefusal;
  remember(result: AttemptsSuccess): void;
}

export function submitAttempt(cmd: Submission, port: AttemptPort): AttemptsSuccess | AttemptsRefusal {
  // 回放优先，冲突时不触碰存储
  const replay = port.replay();
  if (replay.kind === 'replay') return replay.response;
  if (replay.kind === 'conflict') return port.reject('operation');

  const state = port.inspect();
  // 损坏先于版本冲突，避免把坏数据当成旧版本
  if (state.corrupt) return port.reject('corrupt');
  if (state.version !== cmd.expectedVersion) return port.reject('version');

  const old = state.data;
  // 只在新对象上修改，保留旧数据及未知字段次序
  const next: AttemptsData = old ? { ...old } : { 节点: cmd.node, 课件: cmd.lesson, 最后写入: cmd.at, 题: {} };
  const questions: AttemptsData['题'] = {...(old?.题 ?? {})};
  const drafts: Record<string, AttemptDraft> = {...(old?.草稿 ?? {})};
  const written: string[] = [];

  for (const change of cmd.changes) {
    if ('draft' in change) {
      drafts[change.id] = change.draft;
      written.push(change.id);
      continue; // 草稿只改草稿，不碰题记录与已有正式作答
    }
    const prior = questions[change.id];
    const history = [...(prior?.作答历史 ?? []), change.entry].slice(-HISTORY_MAX);
    questions[change.id] = {...(prior ?? {}), id: change.id, 作答历史: history, 上次结果: change.entry};
  }

  next.节点 = cmd.node;
  next.课件 = cmd.lesson;
  next.最后写入 = cmd.at;
  next.题 = questions;
  if (written.length > 0) {
    const pruned = port.prune(drafts, written); // 仅草稿写入参与本轮清理
    next.草稿 = pruned;
  }
  next.幂等键 = cmd.operationId;

  const saved = port.save(next);
  if (!saved.ok) return saved;
  port.remember(saved);
  return saved;
}
