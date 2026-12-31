// 共享会话接口。Node 通过清单选择原生实现，嵌入构建由宿主入口绑定 TeachingHost。
export * from '../host/session.ts';
export type { AskAgents, AskAgentHandle, AskDefaultModel, AskPresetRegistry, AskSessionTitle } from '#marmuse/sessions';
export { sessionHost, connectionHost, sessionDirectory, teachingHostFor } from '#marmuse/sessions';
export { HostError } from '../host/contracts.ts';
export type { HostAgent, TeachingHost, TeachingDispatch, TeachingTask } from '../host/contracts.ts';
import type { TeachingDispatch, TeachingTask } from '../host/contracts.ts';
import { memoryMessage } from '../host/session.ts';

export function dispatchTeaching(agent: TeachingDispatch & { followup(message: unknown): unknown },
  task: TeachingTask, instruction: string) {
  return agent.dispatchTeachingTask ? agent.dispatchTeachingTask(task) : agent.followup(memoryMessage(instruction));
}
