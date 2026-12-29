import path from 'node:path';

import { READER_ROUTES } from '../core/contracts.ts';
import { courseDirectory } from '../workspace/course-settings.ts';
import {
  applyGlobalQaToAllCourses,
  applyGlobalQaToCourse,
  readCourseQaSettings,
  readGlobalQaDefaults,
  saveCourseQaSettings,
  saveGlobalQaDefaults,
} from '../workspace/qa-settings.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { NO_WORKSPACE, readJsonObject, registerExactRoute, routeError, routeFailure } from './http.ts';
import type { RouteContext } from './http.ts';

export const QA_SETTINGS_PATH = READER_ROUTES.qaSettings.path;

export async function handleQaSettingsRequest(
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
      const subject = (url.searchParams.get('subject') || '').trim();
      const global = readGlobalQaDefaults(resolved);
      if (!subject) {
        return Response.json({ ok: true, global }, { headers: { 'cache-control': 'no-store' } });
      }
      const dir = courseDirectory(resolved, subject);
      if (!dir) return routeError(404, 'not-found', '找不到目标课程。');
      const course = readCourseQaSettings(resolved, dir);
      return Response.json({ ok: true, global, course }, { headers: { 'cache-control': 'no-store' } });
    }

    if (request.method !== 'POST') {
      return routeError(405, 'method-not-allowed', '答疑偏好接口只支持 GET 和 POST。');
    }

    const body = await readJsonObject(request);
    if (!body) return routeError(400, 'body-invalid', '请提交答疑偏好设置。');
    const reqWorkspace = String(body.workspace || '');
    if (!reqWorkspace || path.resolve(reqWorkspace) !== resolved || (!workspaceOverride && resolveWorkspace() !== workspace)) {
      return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
    }

    const action = String(body.action || '');
    if (action === 'save-global' || action === 'migrate-global') {
      const global = saveGlobalQaDefaults(resolved, body.values, action === 'migrate-global');
      return Response.json({ ok: true, global }, { headers: { 'cache-control': 'no-store' } });
    }
    if (action === 'apply-all') {
      const result = applyGlobalQaToAllCourses(resolved, body.values);
      return Response.json({ ok: true, ...result }, { headers: { 'cache-control': 'no-store' } });
    }
    if (action === 'save-course') {
      const dir = courseDirectory(resolved, body.subject);
      if (!dir) return routeError(404, 'not-found', '找不到目标课程。');
      const course = saveCourseQaSettings(dir, body.values);
      return Response.json({ ok: true, course }, { headers: { 'cache-control': 'no-store' } });
    }
    if (action === 'apply-course-from-global') {
      const dir = courseDirectory(resolved, body.subject);
      if (!dir) return routeError(404, 'not-found', '找不到目标课程。');
      const result = applyGlobalQaToCourse(resolved, dir);
      return Response.json({ ok: true, ...result }, { headers: { 'cache-control': 'no-store' } });
    }

    return routeError(400, 'body-invalid', '不支持的答疑偏好操作。');
  } catch (error) {
    return routeFailure(error);
  }
}

export function registerQaSettingsRoutes(ctx: RouteContext | null | undefined): void {
  registerExactRoute(ctx, {
    path: QA_SETTINGS_PATH,
    methods: [...READER_ROUTES.qaSettings.methods],
    label: 'marmuse: 答疑偏好路由',
    warnName: '答疑偏好路由',
    fetch: (request: Request) => handleQaSettingsRequest(request),
  });
}
