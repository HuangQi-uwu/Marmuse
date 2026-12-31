// 旧调用方的兼容出口。新宿主通过 TeachingHost 提供会话与目录。
export * from '../host/dsh-session.ts';
export { sessionHost, connectionHost, sessionDirectory, teachingHostFor } from '../host/session-access.ts';
export { HostError } from '../host/contracts.ts';
export type { HostAgent, TeachingHost, TeachingDispatch, TeachingTask } from '../host/contracts.ts';
import type { TeachingDispatch, TeachingTask } from '../host/contracts.ts';
import { memoryMessage } from '../host/dsh-session.ts';

export function dispatchTeaching(agent: TeachingDispatch & { followup(message: unknown): unknown },
  task: TeachingTask, instruction: string) {
  return agent.dispatchTeachingTask ? agent.dispatchTeachingTask(task) : agent.followup(memoryMessage(instruction));
}
