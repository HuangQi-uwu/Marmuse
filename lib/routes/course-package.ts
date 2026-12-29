import path from 'node:path';

import { READER_ROUTES } from '../core/contracts.ts';
import { exportCourseBuffer, inspectCourseBuffer, prepareCourseImport } from '../workspace/course-package.mjs';
import { isNewCourseSlug, isSubjectSlug } from '../workspace/paths.ts';
import { runMaintenance } from '../workspace/directory-transfer.ts';
import { resolveCourseDir } from '../workspace/storage.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { NO_WORKSPACE, parseCourseScope, registerExactRoute, routeError, routeFailure } from './http.ts';
import type { RouteContext } from './http.ts';
import type { StorageRouteHooks } from './storage.ts';

export const COURSE_PACKAGE_PATH = READER_ROUTES.coursePackage.path;
const PACKAGE_UPLOAD_MAX_BYTES = 128 * 1024 * 1024;

export async function handleCoursePackageRequest(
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
      const subject = (url.searchParams.get('subject') || '').trim();
      if (!isSubjectSlug(subject)) return routeError(400, 'subject-invalid', '无效的科目标识。');
      const scope = parseCourseScope(url.searchParams.get('scope'));
      const dir = resolveCourseDir(resolved, subject, scope);
      if (!dir) return routeError(404, 'not-found', '找不到要导出的课程。');
      const mode = url.searchParams.get('mode') === 'backup' ? 'backup' : 'share';
      const includeReferences = mode === 'backup' ? url.searchParams.get('includeReferences') !== '0' : url.searchParams.get('includeReferences') === '1';
      const exported = exportCourseBuffer({ subjectDir: dir, mode, includeReferences });
      const filename = `${exported.slug}${mode === 'backup' ? '-backup' : ''}.marmuse.tgz`;
      return new Response(new Uint8Array(exported.archive), {
        status: 200,
        headers: {
          'content-type': 'application/gzip',
          'content-disposition': `attachment; filename="${filename}"`,
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
        },
      });
    }

    if (request.method !== 'POST') {
      return routeError(405, 'method-not-allowed', '课程包接口只支持 GET 和 POST。');
    }

    const contentType = (request.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('multipart/form-data')) {
      return routeError(400, 'body-invalid', '请通过 multipart/form-data 上传课程包文件。');
    }
    const form = await request.formData();
    const reqWorkspace = String(form.get('workspace') || '');
    if (!reqWorkspace || path.resolve(reqWorkspace) !== resolved || (!workspaceOverride && resolveWorkspace() !== workspace)) {
      return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
    }
    const action = String(form.get('action') || 'inspect');
    const file = form.get('file');
    if (!file || typeof file !== 'object' || typeof (file as File).arrayBuffer !== 'function') {
      return routeError(400, 'body-invalid', '请选择一个 .marmuse.tgz 课程包文件。');
    }
    const uploaded = file as File;
    if (uploaded.size <= 0) return routeError(400, 'body-invalid', '课程包文件为空。');
    if (uploaded.size > PACKAGE_UPLOAD_MAX_BYTES) {
      return routeError(413, 'body-invalid', '课程包超过 128 MB 上传上限，请使用命令行工具导入超大课程包。');
    }
    const buffer = Buffer.from(await uploaded.arrayBuffer());

    const current = () => !!workspaceOverride || resolveWorkspace() === workspace;
    if (!current()) return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
    if (action === 'inspect') {
      const info = inspectCourseBuffer(buffer, resolved);
      return Response.json({ ok: true, ...info }, { headers: { 'cache-control': 'no-store' } });
    }

    if (action === 'install') {
      const mode = String(form.get('mode') || 'new') === 'replace' ? 'replace' : 'new';
      const rawSlug = String(form.get('slug') || '').trim();
      if (rawSlug && !isNewCourseSlug(rawSlug)) return routeError(400, 'subject-invalid', '自定义目录标识不合法，仅支持小写字母、数字和连字符。');
      const plan = prepareCourseImport({ buffer, workspace: resolved, slug: rawSlug, mode });
      const installed = await runMaintenance(resolved, mode === 'replace' ? plan.target : null, hooks, current, plan.install);
      return Response.json({ ok: true, ...installed }, { headers: { 'cache-control': 'no-store' } });
    }

    return routeError(400, 'body-invalid', '不支持的课程包操作。');
  } catch (error) {
    return routeFailure(error);
  }
}

export function registerCoursePackageRoutes(ctx: RouteContext | null | undefined, hooks?: StorageRouteHooks): void {
  registerExactRoute(ctx, {
    path: COURSE_PACKAGE_PATH,
    methods: [...READER_ROUTES.coursePackage.methods],
    label: 'marmuse: 课程包导出与导入路由',
    warnName: '课程包导出与导入路由',
    fetch: (request: Request) => handleCoursePackageRequest(request, undefined, hooks),
  });
}
