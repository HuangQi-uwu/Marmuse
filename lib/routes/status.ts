import { READER_ROUTES } from '../core/contracts.ts';
// 插件管理页只读状态路由：GET /api/marmuse/status（恒返回 200，事实与计数由前端按 locale 渲染）。
import { buildStatus, failedStatus } from '../workspace/status.ts';
import type { StatusRegistration } from '../workspace/status.ts';
import { registerExactRoute, routeStates } from './http.ts';
import type { RouteContext, RouteState } from './http.ts';

export const STATUS_PATH = READER_ROUTES.status.path;

export function registerStatusRoute(
  ctx: RouteContext | null | undefined,
  options: {
    profile?: string;
    modules?: Record<string, RouteState>;
    registration?: StatusRegistration;
    watch?: () => { watching: boolean; backend: string } | Promise<{ watching: boolean; backend: string }>;
  } = {},
): void {
  registerExactRoute(ctx, {
    path: STATUS_PATH,
    methods: [...READER_ROUTES.status.methods],
    label: 'marmuse: 插件页状态路由',
    warnName: '插件页状态路由',
    fetch: async () => {
      let watch;
      try {
        watch = typeof options.watch === 'function' ? await options.watch() : options.watch;
      } catch {
        watch = undefined;
      }
      try {
        const status = buildStatus({ profile: options.profile, watch, registration: options.registration });
        return Response.json({ ...status, modules: { ...options.modules, ...(ctx ? routeStates(ctx) : {}) } });
      } catch (error) {
        console.warn(`Marmuse：插件页状态读取失败。${error instanceof Error ? error.message : String(error)}`);
        return Response.json(failedStatus('internal', new Date(), options.registration));
      }
    },
  });
}
