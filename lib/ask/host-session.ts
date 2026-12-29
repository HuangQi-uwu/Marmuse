// 旧调用方的兼容出口。新宿主通过 TeachingHost 提供会话与目录。
export * from '../host/dsh-session.ts';
export { sessionHost, connectionHost, sessionDirectory, teachingHostFor } from '../host/session-access.ts';
export { HostError } from '../host/contracts.ts';
export type { HostAgent, TeachingHost } from '../host/contracts.ts';
