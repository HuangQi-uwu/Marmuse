import { READER_ROUTES } from './contract.js';
import { panelRequest } from './http.js';

const SESSIONS_ENDPOINT = READER_ROUTES.sessions.path;

export async function sessionsRequest(body = null, workspace = '', signal = undefined) {
  const url = SESSIONS_ENDPOINT + (!body && workspace ? '?workspace=' + encodeURIComponent(workspace) : '');
  return panelRequest(url, body, signal, '无法读取栖白会话信息。');
}
