import { READER_ROUTES } from '../core/contracts.ts';
import { changeMemoryControl, personalizationView, PersonalizationError, saveLearnerProfile } from '../workspace/personalization.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { readJsonObject, registerExactRoute, routeError, routeFailure } from './http.ts';
import type { RouteContext } from './http.ts';

export function registerPersonalizationRoutes(ctx: RouteContext) {
  registerExactRoute(ctx, {
    path: READER_ROUTES.profile.path, methods: [...READER_ROUTES.profile.methods],
    label: 'marmuse: 个人档案与记忆', warnName: '个人档案与记忆路由',
    fetch: async request => {
      try {
        const workspace = resolveWorkspace();
        if (!workspace) return routeError(500, 'no-workspace', '请先配置学习工作区。');
        if (request.method === 'GET') {
          const subject = new URL(request.url).searchParams.get('subject') || '';
          return Response.json(personalizationView(workspace, subject), { headers: { 'cache-control': 'no-store' } });
        }
        const body = await readJsonObject(request);
        if (!body) return routeError(400, 'body-invalid', '请求体需为 JSON 对象。');
        if (body.workspace !== workspace) return routeError(409, 'version-conflict', '学习工作区已切换，请重新打开个人档案。');
        if (body.action === 'profile') {
          saveLearnerProfile(workspace, body.values, body.expectedVersion);
          return Response.json(personalizationView(workspace));
        }
        if (body.subject !== undefined && typeof body.subject !== 'string') return routeError(400, 'subject-invalid', '科目格式不正确。');
        return Response.json(changeMemoryControl(workspace, String(body.subject || ''), body));
      } catch (error) {
        if (error instanceof PersonalizationError) return routeError(error.status, error.code, error.message);
        return routeFailure(error);
      }
    },
  });
}
