// 统一的 DSH 精确 HTTP 路由注册器与共享上下文类型（收外层 ctx、自行 inject(['connection'])）。
import { READER_ROUTES } from '../core/contracts.ts';
import { workspaceConfig } from '../workspace/configuration.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { routeError } from '../core/envelope.ts';
import { RevisionError } from '../workspace/revision-error.ts';
export { ROUTE_ERROR_CODES, errorBody, routeError } from '../core/envelope.ts';
export type { RouteErrorEnvelope } from '../core/envelope.ts';

/** 只给用户返回业务层定义的提示。底层异常留在宿主日志。 */
export function routeFailure(error: unknown): Response {
  if (error instanceof RevisionError) return routeError(error.status, error.code, error.message);
  console.warn('Marmuse：路由处理失败', error);
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code && ['EBUSY','EACCES','EPERM','ENOSPC','EIO'].includes(code)) {
    return routeError(500, 'internal', '文件操作失败，请检查磁盘空间、文件占用和权限后重试。');
  }
  return routeError(500, 'internal', '请求处理失败，请稍后重试或查看宿主日志。');
}

// 只有明确指定 archive 的请求才访问归档区。
export function parseCourseScope(raw: unknown): 'archive' | 'active' {
  return raw === 'archive' ? 'archive' : 'active';
}

export type RouteState = 'loading' | 'ready' | 'degraded';
const states = new WeakMap<RouteContext, Record<string, RouteState>>();

export function routeStates(ctx: RouteContext): Record<string, RouteState> {
  const current = states.get(ctx);
  if (current) return current;
  const next: Record<string, RouteState> = {};
  states.set(ctx, next);
  return next;
}

export interface FetchRegistry {
  register(route: {
    path: string;
    methods: string[];
    requestBody: 'buffered';
    fetch: (request: Request) => Promise<Response> | Response;
  }): unknown;
}

export interface ConnectionContext {
  connection?: { fetch?: FetchRegistry };
  effect?: (fn: () => unknown, description?: string) => unknown;
}

export interface RouteContext {
  inject?: (names: string[], handler: (ctx: ConnectionContext) => unknown) => unknown;
}

export const NO_WORKSPACE =
  '没找到学习工作区：~/.dsh/marmuse-config.yaml 里没有 workspace。请在栖白插件设置中选择学习工作区。';

export function noWorkspaceMessage(startupFailure = ''): string {
  if (startupFailure === '') return NO_WORKSPACE;
  return `没找到学习工作区：~/.dsh/marmuse-config.yaml 里没有 workspace。原生加载失败（${startupFailure}）。`
    + '先修好这条错误，再重启 DSH。';
}

export interface ExactRouteOptions {
  path: string;
  methods: string[];
  label: string;
  warnName: string;
  fetch: (request: Request) => Promise<Response> | Response;
}

export function withLibraryLogin(fetch: ExactRouteOptions['fetch']): ExactRouteOptions['fetch'] {
  return async request => {
    const login = workspaceConfig().login;
    const workspace = login && resolveWorkspace();
    if (!login || !workspace) return fetch(request);
    try { return await login.use(workspace, () => fetch(request)); }
    catch (error) {
      if (error instanceof RevisionError && error.code === 'workspace-locked') {
        return routeError(409, error.code, error.message, { workspace });
      }
      return routeFailure(error);
    }
  };
}

/** 统一路由注册：收外层 ctx、自行 inject(['connection'])、挂载有主 effect，失败只记警告。 */
export function registerExactRoute(
  ctx: RouteContext | null | undefined,
  options: ExactRouteOptions,
): void {
  if (!ctx) return;
  const status = routeStates(ctx);
  const name = options.warnName;
  const failed = (error: unknown) => {
    status[name] = 'degraded';
    console.warn('Marmuse：' + name + '未挂载。', error);
  };
  if (typeof ctx.inject !== 'function') return failed('缺少 inject');
  status[name] = 'loading';
  try {
    ctx.inject(['connection'], (connectionCtx: ConnectionContext) => {
      const connection = connectionCtx?.connection;
      if (!connection?.fetch?.register || typeof connectionCtx.effect !== 'function') return failed('缺少 fetch 或 effect');
      try {
        const registration = connectionCtx.effect(() => connection.fetch!.register({
          path: options.path,
          methods: options.methods,
          requestBody: 'buffered',
          fetch: options.path === READER_ROUTES.workspace.path || options.path === READER_ROUTES.status.path
            ? options.fetch : withLibraryLogin(options.fetch),
        }), options.label);
        void Promise.resolve(registration).then(() => { status[name] = 'ready'; }, failed);
      } catch (error) { failed(error); }
    });
  } catch (error) { failed(error); }
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  const body = await request.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body)
    ? body as Record<string, unknown>
    : null;
}
