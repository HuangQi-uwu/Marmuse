import { interactiveGrant } from '../workspace/interactive-trust.ts';
import { checkedComponents } from '../workspace/interactive.ts';
import { lessonBaseline } from '../workspace/revisions.ts';
import { courseDirectory } from '../workspace/course-settings.ts';
import { lessonDirectory } from '../workspace/supplements.ts';
import { indexLessons } from '../workspace/library-files.ts';
import { READER_ROUTES } from '../core/contracts.ts';
// 阅读端核心数据路由：GET /library、GET /asset、GET/POST /reference。
import path from 'node:path';
import { readFile } from 'node:fs/promises';

import { assetFile, contentTypeOf } from '../workspace/assets.ts';
import { GlossaryError, mutateSubjectGlossary } from '../workspace/glossary.ts';
import { readLibrary } from '../workspace/library.ts';
import {
  deleteReferenceFile, readReference, readReferenceImage, updateReferenceNote, writeReference, writeReferenceFiles,
  REFERENCE_BATCH_MAX_BYTES, REFERENCE_BATCH_MAX_FILES, REFERENCE_FILE_MAX_BYTES,
} from '../workspace/reference.ts';
import type { UploadReferenceFile } from '../workspace/reference.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { noWorkspaceMessage, readJsonObject, registerExactRoute, routeError, routeFailure } from './http.ts';
import type { RouteContext } from './http.ts';

/** 保留可恢复的冲突清单，未预期的 I/O 消息仅留宿主日志。 */
function referenceResponse(result: { ok: true } | { ok: false; status: number; error: { code: string; message: string } }): Response {
  if (!result.ok && result.status >= 500) {
    console.warn('Marmuse：资料操作失败', result.error.message);
    return routeError(result.status, result.error.code, '资料操作未完成，请检查磁盘空间和文件占用后重试。');
  }
  return Response.json(result, { status: result.ok ? 200 : result.status });
}

export const LIBRARY_PATH = READER_ROUTES.library.path;
export const ASSET_PATH = READER_ROUTES.asset.path;
export const REFERENCE_PATH = READER_ROUTES.reference.path;
export const GLOSSARY_PATH = READER_ROUTES.glossary.path;

export function registerLibraryRoutes(
  ctx: RouteContext | null | undefined,
  options: { startupFailure?: string; beforeRead?: (workspace: string) => Promise<unknown> } = {},
): void {
  const missingMsg = noWorkspaceMessage(options.startupFailure ?? '');

  registerExactRoute(ctx, {
    path: LIBRARY_PATH,
    methods: [...READER_ROUTES.library.methods],
    label: 'marmuse: 阅读端数据路由',
    warnName: '阅读端数据路由',
    fetch: async () => {
      try {
        const workspace = resolveWorkspace();
        if (!workspace) return routeError(500, 'no-workspace', missingMsg);
        if (options.beforeRead) await options.beforeRead(workspace);
        return Response.json(
          readLibrary({ workspace, isolateBrokenSubjects: true, includePlanning: true, includeArchived: true }),
          { headers: { 'cache-control': 'no-store' } },
        );
      } catch (error) {
        return routeFailure(error);
      }
    },
  });

  registerExactRoute(ctx, {
    path: READER_ROUTES.interactive.path,
    methods: [...READER_ROUTES.interactive.methods],
    label: 'marmuse: 交互课件', warnName: '交互课件',
    fetch: async (request: Request) => {
      const q = new URL(request.url).searchParams;
      try {
        const grantRequest = request.method === 'POST';
        const body = grantRequest && request.headers.get('content-type')?.split(';')[0] === 'application/json'
          ? await readJsonObject(request) : null;
        const workspace = resolveWorkspace();
        if (grantRequest && (!workspace || body?.workspace !== workspace))
          return routeError(409, 'version-conflict', '请在当前书库重新授权。');
        const node = q.get('node') || '', id = q.get('id') || '';
        const dir = workspace && lessonDirectory(courseDirectory(workspace, q.get('subject')), node);
        const file = dir && indexLessons(path.join(dir, 'lessons')).files.get(node);
        if (dir && file && /^\d{4}-[a-z0-9.-]+\.md$/.test(file)) {
          const lesson = lessonBaseline(dir, file.slice(0, -3));
          if (lesson.version !== q.get('version')) return new Response(null, { status: 409 });
          const items = checkedComponents(lesson.markdown, lesson.interactive);
          const grant = interactiveGrant(dir, node, lesson.version);
          const headers = { 'cache-control': 'no-store' };
          if (!id && Object.keys(items).length) {
            if (grantRequest) {
              if (body?.allow !== grant.key) return routeError(409, 'version-conflict', '课件已变化，请重新确认。');
              grant.allow();
            }
            return Response.json({ allowed: grant.allowed(), key: grant.key }, { headers });
          }
          if (!grantRequest && Object.hasOwn(items, id)) {
            if (!grant.allowed()) return new Response(null, { status: 403 });
            return Response.json({ html: items[id] }, { headers });
          }
        }
        return new Response(null, { status: 404 });
      } catch (error) { return routeFailure(error); }
    },
  });

  registerExactRoute(ctx, {
    path: ASSET_PATH,
    methods: [...READER_ROUTES.asset.methods],
    label: 'marmuse: 课件配图路由',
    warnName: '课件配图路由',
    fetch: async (request: Request) => {
      const url = new URL(request.url);
      const subject = url.searchParams.get('subject') || '';
      const rel = url.searchParams.get('path') || '';
      try {
        const workspace = resolveWorkspace();
        const file = workspace ? assetFile({ workspace, subject, rel }) : null;
        if (!file) return new Response('not found', { status: 404 });
        return new Response(await readFile(file), {
          headers: { 'content-type': contentTypeOf(file), 'cache-control': 'no-store' },
        });
      } catch (error) {
        return routeFailure(error);
      }
    },
  });

  registerExactRoute(ctx, {
    path: REFERENCE_PATH,
    methods: [...READER_ROUTES.reference.methods],
    label: 'marmuse: 参考资料路由',
    warnName: '参考资料路由',
    fetch: async (request: Request) => {
      try {
        const workspace = resolveWorkspace();
        if (!workspace) return routeError(500, 'no-workspace', missingMsg);
        if (request.method === 'GET') {
          const url = new URL(request.url);
          const scope = url.searchParams.get('workspace');
          if (scope && scope !== path.resolve(workspace)) return routeError(409, 'version-conflict', '工作区已切换，请刷新。');
          const subjectParam = url.searchParams.get('subject') || '';
          const pathParam = url.searchParams.get('path') || '';
          if (url.searchParams.get('raw') === '1') {
            const img = readReferenceImage({ workspace, subject: subjectParam, relPath: pathParam });
            if (!img) return new Response('not found', { status: 404 });
            return new Response(await readFile(img.file), {
              headers: {
                'content-type': contentTypeOf(img.file),
                'x-content-type-options': 'nosniff',
                'content-security-policy': "default-src 'none'; sandbox",
                'cache-control': 'no-store',
              },
            });
          }
          const found = readReference({
            workspace,
            subject: subjectParam,
            relPath: pathParam,
          });
          if (!found) {
            return routeError(404, 'not-found',
              '读不到这份资料：不存在、越界，或者它不是文本（二进制只能在界面上按文件看）');
          }
          return Response.json(found, { headers: { 'cache-control': 'no-store' } });
        }
        if ((request.headers.get('content-type') || '').toLowerCase().includes('multipart/form-data')) {
          const form = await request.formData();
          const reqWorkspace = String(form.get('workspace') || '');
          if (reqWorkspace !== workspace || resolveWorkspace() !== workspace) {
            return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
          }
          const rawFiles = [...form.getAll('files'), ...form.getAll('file')]
            .filter((item): item is File => typeof item === 'object' && item !== null && typeof (item as File).arrayBuffer === 'function');
          if (rawFiles.length === 0) return routeError(400, 'body-invalid', '请选择至少一个要导入的资料文件。');
          if (rawFiles.length > REFERENCE_BATCH_MAX_FILES) {
            return routeError(400, 'body-invalid', `单次最多导入 ${REFERENCE_BATCH_MAX_FILES} 个文件，请分批添加。`);
          }
          let parsedNotes: unknown[] = [];
          const rawNotes = form.get('notes');
          if (typeof rawNotes === 'string' && rawNotes.trim()) {
            try {
              const maybe = JSON.parse(rawNotes) as unknown;
              if (Array.isArray(maybe)) parsedNotes = maybe;
            } catch { /* 非法备注数组忽略 */ }
          }
          let totalBytes = 0;
          const files: UploadReferenceFile[] = [];
          for (const [idx, file] of rawFiles.entries()) {
            if (file.size > REFERENCE_FILE_MAX_BYTES) {
              return routeError(413, 'body-invalid', `文件「${file.name}」超过单文件 50 MB 上限。`);
            }
            totalBytes += file.size;
            if (totalBytes > REFERENCE_BATCH_MAX_BYTES) {
              return routeError(413, 'body-invalid', '本次导入文件总大小超过 100 MB 上限，请分批导入。');
            }
            const note = typeof parsedNotes[idx] === 'string' ? parsedNotes[idx] : '';
            files.push({ name: file.name, data: new Uint8Array(await file.arrayBuffer()), ...(note ? { note } : {}) });
          }
          const result = writeReferenceFiles({
            workspace,
            subject: String(form.get('subject') || ''),
            files,
            expectedVersion: String(form.get('expectedVersion') || ''),
            operationId: String(form.get('operationId') || ''),
          });
          return referenceResponse(result);
        }
        const body = await readJsonObject(request);
        if (!body) {
          return routeError(400, 'body-invalid',
            '请求体要是 JSON 对象：{ subject, title, markdown, operationId, expectedVersion }');
        }
        if (body.workspace !== workspace || resolveWorkspace() !== workspace) {
          return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
        }
        if (body.action === 'delete') {
          const result = deleteReferenceFile({
            workspace,
            subject: body.subject,
            relPath: body.path,
            expectedVersion: body.expectedVersion,
          });
          return referenceResponse(result);
        }
        if (body.action === 'note') {
          const result = updateReferenceNote({
            workspace,
            subject: body.subject,
            relPath: body.path,
            note: body.note,
            expectedVersion: body.expectedVersion,
          });
          return referenceResponse(result);
        }
        const result = writeReference({
          workspace,
          subject: body.subject,
          title: body.title,
          markdown: body.markdown,
          expectedVersion: body.expectedVersion,
          operationId: body.operationId,
        });
        return referenceResponse(result);
      } catch (error) {
        return routeFailure(error);
      }
    },
  });

  registerExactRoute(ctx, {
    path: GLOSSARY_PATH,
    methods: [...READER_ROUTES.glossary.methods],
    label: 'marmuse: 术语表路由',
    warnName: '术语表路由',
    fetch: async (request: Request) => {
      try {
        const workspace = resolveWorkspace();
        if (!workspace) return routeError(500, 'no-workspace', missingMsg);
        const body = await readJsonObject(request);
        if (!body) {
          return routeError(400, 'body-invalid', '请求体需为 JSON 对象。');
        }
        if (body.workspace !== workspace || resolveWorkspace() !== workspace) {
          return routeError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
        }
        const result = mutateSubjectGlossary(workspace, body.subject, body);
        return Response.json(result, { headers: { 'cache-control': 'no-store' } });
      } catch (error) {
        if (error instanceof GlossaryError) return routeError(error.status, error.code, error.message);
        return routeFailure(error);
      }
    },
  });
}
