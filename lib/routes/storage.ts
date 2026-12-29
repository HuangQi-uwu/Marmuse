import path from 'node:path';
import { listSaves, writeSave } from '../workspace/saves.ts';

import { READER_ROUTES } from '../core/contracts.ts';
import { runMaintenance, type DirectoryHooks } from '../workspace/directory-transfer.ts';
import {
  archiveCourse,
  CLEAN_TARGETS,
  cleanupStorage,
  deleteCourse,
  deleteSafeFile,
  inspectCourseFiles,
  inspectWorkspaceStorage,
  resolveCourseDir,
  restoreCourse,
} from '../workspace/storage.ts';
import type { CleanTarget } from '../workspace/storage.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { NO_WORKSPACE, parseCourseScope, readJsonObject, registerExactRoute, routeError, routeFailure } from './http.ts';
import type { RouteContext } from './http.ts';

export const STORAGE_PATH = READER_ROUTES.storage.path;

export type StorageRouteHooks = DirectoryHooks;

export async function handleStorageRequest(
  request: Request,
  workspaceOverride?: string,
  hooks?: StorageRouteHooks,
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
      if (url.searchParams.get('saves') === '1') {
        return Response.json(listSaves(resolved), { headers: { 'cache-control': 'no-store' } });
      }
      const detail = (url.searchParams.get('detail') || '').trim();
      if (detail) {
        const scope = parseCourseScope(url.searchParams.get('scope'));
        return Response.json(inspectCourseFiles(resolved, detail, scope), { headers: { 'cache-control': 'no-store' } });
      }
      return Response.json(inspectWorkspaceStorage(resolved), { headers: { 'cache-control': 'no-store' } });
    }

    if (request.method !== 'POST') {
      return routeError(405, 'method-not-allowed', '存储接口只支持 GET 和 POST。');
    }

    const body = await readJsonObject(request);
    if (!body) return routeError(400, 'body-invalid', '请求体必须是 JSON 对象。');
    const reqWorkspace = typeof body.workspace === 'string' ? body.workspace : '';
    if (!reqWorkspace || path.resolve(reqWorkspace) !== resolved || (!workspaceOverride && resolveWorkspace() !== workspace)) {
      return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
    }

    const run = <T>(dir: string | null, apply: () => T) => runMaintenance(resolved, dir, hooks,
      () => !!workspaceOverride || resolveWorkspace() === workspace, apply);
    const action = typeof body.action === 'string' ? body.action : '';
    if (action === 'saves-save' || action === 'saves-restore') {
      const dir = action === 'saves-restore' ? path.join(resolved, '.learning') : null;
      return Response.json(await run(dir, () => writeSave(resolved, body)));
    }
    if (action === 'archive') {
      const subject = typeof body.subject === 'string' ? body.subject : '';
      const dir = resolveCourseDir(resolved, subject, 'active');
      const res = await run(dir, () => archiveCourse(resolved, subject));
      return Response.json(res, { headers: { 'cache-control': 'no-store' } });
    }
    if (action === 'restore') {
      const subject = typeof body.subject === 'string' ? body.subject : '';
      const dir = resolveCourseDir(resolved, subject, 'archive');
      const res = await run(dir, () => restoreCourse(resolved, subject));
      return Response.json(res, { headers: { 'cache-control': 'no-store' } });
    }
    if (action === 'delete-course') {
      const subject = typeof body.subject === 'string' ? body.subject : '';
      const scope = parseCourseScope(body.scope);
      const dir = resolveCourseDir(resolved, subject, scope);
      const res = await run(dir, () => deleteCourse(resolved, subject, scope, body.confirmName));
      return Response.json(res, { headers: { 'cache-control': 'no-store' } });
    }
    if (action === 'cleanup') {
      const rawTargets = Array.isArray(body.targets) ? body.targets : [];
      const targets = rawTargets.filter((item): item is CleanTarget =>
        typeof item === 'string' && (CLEAN_TARGETS as readonly string[]).includes(item));
      const subject = typeof body.subject === 'string' && body.subject.trim() ? body.subject.trim() : undefined;
      const scope = parseCourseScope(body.scope);
      const dir = subject ? resolveCourseDir(resolved, subject, scope) : path.join(resolved, '.learning');
      const res = await run(dir, () => cleanupStorage(resolved, { subject, scope, targets }));
      return Response.json(res, { headers: { 'cache-control': 'no-store' } });
    }
    if (action === 'delete-file') {
      const subject = typeof body.subject === 'string' ? body.subject : '';
      const scope = parseCourseScope(body.scope);
      const relPath = typeof body.path === 'string' ? body.path : '';
      return Response.json(await run(null, () => deleteSafeFile(resolved, subject, scope, relPath)), { headers: { 'cache-control': 'no-store' } });
    }

    return routeError(400, 'body-invalid', '不支持的存储操作类型。');
  } catch (error) {
    return routeFailure(error);
  }
}

export function registerStorageRoutes(ctx: RouteContext | null | undefined, hooks?: StorageRouteHooks): void {
  registerExactRoute(ctx, {
    path: STORAGE_PATH,
    methods: [...READER_ROUTES.storage.methods],
    label: 'marmuse: 工作区存储与归档路由',
    warnName: '工作区存储与归档路由',
    fetch: (request: Request) => handleStorageRequest(request, undefined, hooks),
  });
}
