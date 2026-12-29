import path from 'node:path';

import { COVER_IMAGE_MAX_BYTES } from '../core/cover.ts';
import { READER_ROUTES } from '../core/contracts.ts';
import { resetCoverPreference, saveCoverImage, saveCoverPreset } from '../workspace/cover.ts';
import { courseDirectory } from '../workspace/course-settings.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { NO_WORKSPACE, readJsonObject, registerExactRoute, routeError, routeFailure } from './http.ts';
import type { RouteContext } from './http.ts';

export const COURSE_COVER_PATH = READER_ROUTES.courseCover.path;

export async function handleCourseCoverRequest(
  request: Request,
  workspaceOverride?: string,
): Promise<Response> {
  try {
    if (request.method !== 'POST') {
      return routeError(405, 'method-not-allowed', '封面接口只支持 POST。');
    }
    const workspace = workspaceOverride ?? resolveWorkspace();
    if (!workspace) return routeError(500, 'no-workspace', NO_WORKSPACE);
    const resolved = path.resolve(workspace);
    const contentType = (request.headers.get('content-type') || '').toLowerCase();

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const reqWorkspace = String(form.get('workspace') || '');
      if (!reqWorkspace || path.resolve(reqWorkspace) !== resolved || (!workspaceOverride && resolveWorkspace() !== workspace)) {
        return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
      }
      const subject = String(form.get('subject') || '').trim();
      const dir = courseDirectory(resolved, subject);
      if (!dir) return routeError(404, 'not-found', '找不到目标课程。');
      const file = form.get('file');
      if (!file || typeof file !== 'object' || typeof (file as File).arrayBuffer !== 'function') {
        return routeError(400, 'body-invalid', '请选择一张封面图片。');
      }
      const uploaded = file as File;
      if (uploaded.size <= 0) return routeError(400, 'body-invalid', '封面图片为空。');
      if (uploaded.size > COVER_IMAGE_MAX_BYTES) {
        return routeError(413, 'body-invalid', '封面图片超过 2 MB 上限，请重新裁切后再上传。');
      }
      const bytes = new Uint8Array(await uploaded.arrayBuffer());
      const cover = saveCoverImage(dir, bytes, {
        template: form.get('template') ?? undefined,
        palette: form.get('palette') ?? undefined,
      });
      return Response.json({ ok: true, cover }, { headers: { 'cache-control': 'no-store' } });
    }

    const body = await readJsonObject(request);
    if (!body) return routeError(400, 'body-invalid', '请提交封面设置。');
    const reqWorkspace = String(body.workspace || '');
    if (!reqWorkspace || path.resolve(reqWorkspace) !== resolved || (!workspaceOverride && resolveWorkspace() !== workspace)) {
      return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
    }
    const dir = courseDirectory(resolved, body.subject);
    if (!dir) return routeError(404, 'not-found', '找不到目标课程。');

    if (body.action === 'reset') {
      resetCoverPreference(dir);
      return Response.json({ ok: true, reset: true }, { headers: { 'cache-control': 'no-store' } });
    }
    if (body.action === 'preset') {
      const cover = saveCoverPreset(dir, {
        template: body.template,
        palette: body.palette,
        motifMode: body.motifMode,
      });
      return Response.json({ ok: true, cover }, { headers: { 'cache-control': 'no-store' } });
    }

    return routeError(400, 'body-invalid', '不支持的封面操作。');
  } catch (error) {
    return routeFailure(error);
  }
}

export function registerCoverRoutes(ctx: RouteContext | null | undefined): void {
  registerExactRoute(ctx, {
    path: COURSE_COVER_PATH,
    methods: [...READER_ROUTES.courseCover.methods],
    label: 'marmuse: 课程封面自定义路由',
    warnName: '课程封面自定义路由',
    fetch: (request: Request) => handleCourseCoverRequest(request),
  });
}
