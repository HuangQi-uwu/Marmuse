// 答疑路由与会话入口。宿主服务契约由 host-session.ts 统一描述。
export {
  QA_SESSION_PATH, QA_AUTHORIZE_SUBJECT_PATH, QA_AGENT_PRESET, ASK_SESSION_PREFIX, ASK_SESSION_SEP,
  isAskSessionTitle, openAskSession, readMemoryFromWorkspace, registerAskSessionRoute, titleForAskSession,
} from './session.ts';
export type { AskSessionDeps, AskSessionInput, AskSessionView } from './session.ts';
export type { AskAgents, AskPresetRegistry, AskSessionTitle } from './host-session.ts';
