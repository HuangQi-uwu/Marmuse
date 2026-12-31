// 阅读端 HTTP 路由的唯一错误信封（零 node:* 依赖，供 workspace 与 routes 共用）。
// 失败恒为 `{ ok: false, error: { code, message }, ...extra }`，extra 不得覆盖 ok / error。

export const ROUTE_ERROR_CODES = [
  'annotations-invalid', 'body-invalid', 'expected-version-required',
  'file-shape-unknown', 'http-error', 'internal', 'lesson-missing', 'markdown-invalid',
  'math-unavailable', 'method-not-allowed', 'model-unavailable', 'name-conflict',
  'network', 'no-workspace', 'node-invalid', 'not-found', 'operation-id-conflict', 'operation-id-invalid',
  'path-invalid', 'preset-unavailable', 'questions-invalid', 'record-corrupt',
  'session-create-failed', 'subject-invalid', 'title-invalid',
  'topic-invalid', 'version-conflict', 'workspace-locked', 'workspace-missing', 'workspace-protocol', 'write-failed', 'write-verification-failed',
] as const;

export interface RouteErrorEnvelope {
  ok: false;
  error: { code: string; message: string };
}

export function errorBody(
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): RouteErrorEnvelope & Record<string, unknown> {
  return { ...extra, ok: false, error: { code, message } };
}

export function routeError(
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): Response {
  return Response.json(errorBody(code, message, extra), { status });
}
