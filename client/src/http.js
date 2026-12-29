import { readerHost } from './reader-host.js';
import { routeMessage } from './constants.js';
import { RECORD_ERRORS } from './contract.js';
// 请求层只处理传输和 JSON。业务错误、版本冲突和重试由调用方决定。
export function jsonPost(payload) {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  };
}

export async function requestJson(url, options, { strict = false, requireOk = false } = {}) {
  const response = await readerHost().request(url, options);
  if (requireOk && !response.ok) throw new Error('HTTP ' + response.status);
  const body = strict ? await response.json() : await response.json().catch(() => null);
  return { response, body };
}

// 写队列需要区分网络异常、HTTP 冲突和不可解析的响应。
export function sendRecord(url, payload) {
  return requestJson(url, jsonPost(payload))
    .then(({ response, body }) => ({ status: response.status, body }))
    .catch((error) => ({
      status: 0,
      body: { ok: false, error: { code: RECORD_ERRORS.network, message: String((error && error.message) || error) } },
    }));
}

// 普通设置面板的 GET/POST。版本冲突与写队列仍直接处理原始响应。
export async function panelRequest(url, body, signal, fallback, requireSuccess = false) {
  const { response, body: data } = await requestJson(url, {
    ...(body ? jsonPost(body) : { method: 'GET', headers: { accept: 'application/json' } }),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok || !data || (requireSuccess && !data.ok)) {
    const message = typeof fallback === 'function' ? fallback(response.status) : fallback;
    throw new Error(routeMessage(data) || message);
  }
  return data;
}
