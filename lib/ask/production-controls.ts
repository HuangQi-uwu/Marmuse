import type { TeachingDispatch } from '../host/contracts.ts';

type Stage = { id: string; subject: string; node: string; message: string };
const tasks = new Map<string, { workspace: string; stage: Stage; stop(): void }>();

// 只暴露本次派发的作者。停止后仍等待宿主停笔，才能放开书库锁。
export function productionControl(agent: TeachingDispatch, workspace: string, subject: string, node: string, id: string, signal: AbortSignal) {
  const stage = { id, subject, node, message: '正在制作课件…' };
  let stopped = false;
  const release = () => { if (tasks.get(id)?.stage === stage) tasks.delete(id); };
  const cancel = agent.cancel?.bind(agent);
  if (cancel && !signal.aborted) {
    tasks.set(id, { workspace, stage, stop() {
      if (stopped) return;
      cancel({ kind: 'user' });
      stopped = true;
      stage.message = '正在停止制作…';
    } });
  }
  signal.addEventListener('abort', release, { once: true });
  return {
    onProgress(message: string) { if (!stopped) stage.message = message; },
    check() { if (stopped) throw new Error('已停止制作，未发布本次原稿。'); },
    [Symbol.dispose]() { signal.removeEventListener('abort', release); release(); },
  };
}

export function productionStages(workspace: string) {
  return [...tasks.values()].filter(task => task.workspace === workspace).map(task => task.stage);
}

export function stopProduction(workspace: string, subject: string, id: unknown) {
  const task = typeof id === 'string' && tasks.get(id);
  if (!task || task.workspace !== workspace || task.stage.subject !== subject) return false;
  task.stop();
  return true;
}
