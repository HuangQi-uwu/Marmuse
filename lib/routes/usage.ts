import { workspaceConfig } from '../workspace/configuration.ts';
import path from 'node:path';

import { READER_ROUTES } from '../core/contracts.ts';
import {
  ingestSessionUsage,
  inspectCourseUsage,
  inspectWorkspaceUsage,
} from '../workspace/usage.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { NO_WORKSPACE, parseCourseScope, readJsonObject, registerExactRoute, routeError, routeFailure } from './http.ts';
import type { RouteContext } from './http.ts';

export const USAGE_PATH = READER_ROUTES.usage.path;

export async function handleUsageRequest(
  request: Request,
  workspaceOverride?: string,
): Promise<Response> {
  try {
    const workspace = workspaceOverride ?? resolveWorkspace();
    if (!workspace) return routeError(500, 'no-workspace', NO_WORKSPACE);
    const resolved = path.resolve(workspace);

    if (request.method === 'GET') {
      const url = new URL(request.url);
      const reqWorkspace = url.searchParams.get('workspace');
      if (reqWorkspace && path.resolve(reqWorkspace) !== resolved) {
        return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
      }
      const detail = (url.searchParams.get('detail') || '').trim();
      if (detail) {
        const scope = parseCourseScope(url.searchParams.get('scope'));
        const course = inspectCourseUsage(resolved, detail, scope);
        const models = workspaceConfig().production?.read(resolved, detail);
        if (models) for (const entry of course.entries) {
          const names = models.get(entry.id);
          if (Array.isArray(names)) Object.assign(entry, { production: [{ model: names.join(' / '), tokens: entry.totalTokens }] });
        }
        return Response.json(course, { headers: { 'cache-control': 'no-store' } });
      }
      return Response.json(inspectWorkspaceUsage(resolved), { headers: { 'cache-control': 'no-store' } });
    }

    if (request.method !== 'POST') {
      return routeError(405, 'method-not-allowed', '用量统计接口只支持 GET 和 POST。');
    }

    const body = await readJsonObject(request);
    if (!body) return routeError(400, 'body-invalid', '请求体必须是 JSON 对象。');
    const reqWorkspace = typeof body.workspace === 'string' ? body.workspace : '';
    if (!reqWorkspace || path.resolve(reqWorkspace) !== resolved || (!workspaceOverride && resolveWorkspace() !== workspace)) {
      return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
    }

    const result = ingestSessionUsage(resolved, {
      subject: body.subject,
      kind: body.kind,
      sessionId: body.sessionId,
      node: body.node,
      title: body.title,
      turns: body.turns,
    });
    return Response.json(result, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return routeFailure(error);
  }
}

export function registerUsageRoutes(ctx: RouteContext | null | undefined): void {
  registerExactRoute(ctx, {
    path: USAGE_PATH,
    methods: [...READER_ROUTES.usage.methods],
    label: 'marmuse: 模型用量统计路由',
    warnName: '模型用量统计路由',
    fetch: (request: Request) => handleUsageRequest(request),
  });
}
