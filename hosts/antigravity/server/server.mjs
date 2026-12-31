import { pickDirectory } from './directory-picker.mjs';
import { randomUUID } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CLIENT_CAPABILITIES_META_KEY, McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { getUiCapability, registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { registerRepairSessionRoute } from '../../../lib/ask/repair.ts';
import { registerAskSessionRoute } from '../../../lib/ask/session.ts';
import { registerCourseRoutes } from '../../../lib/ask/course.ts';
import { registerRevisionRoutes } from '../../../lib/ask/revision.ts';
import { registerSessionManageRoutes } from '../../../lib/ask/sessions-manage.ts';
import { acceptLesson } from '../../../lib/plugin/course-delivery.ts';
import { libraryChanges } from './changes.mjs';
import { teachingHost } from './teaching.mjs';
import { findCli } from './acp.mjs';
import { COURSE_BASE, READER_ROUTES } from '../../../lib/core/contracts.ts';
import { registerWorkspaceRoutes } from '../../../lib/routes/workspace.ts';
import { registerStorageRoutes } from '../../../lib/routes/storage.ts';
import { registerCoursePackageRoutes, handleCoursePackageRequest } from '../../../lib/routes/course-package.ts';
import { registerCoverRoutes } from '../../../lib/routes/cover.ts';
import { withLibraryLogin, routeError } from '../../../lib/routes/http.ts';
import { registerLibraryRoutes } from '../../../lib/routes/library.ts';
import { registerAttemptRoutes, registerAnnotationRoutes, registerProgressRoutes } from '../../../lib/routes/records.ts';
import { registerPersonalizationRoutes } from '../../../lib/routes/personalization.ts';
import { registerUsageRoutes } from '../../../lib/routes/usage.ts';
import { registerQaSettingsRoutes } from '../../../lib/routes/qa-settings.ts';
import { createWorkspaceScope, enableLibraryLogin } from '../../../lib/workspace/configuration.ts';
import { writeAtomicFile } from '../../../lib/workspace/atomic-file.ts';
import { configFile, readConfigObject, setWorkspaceOverride, setWorkspaceWriter, resolveWorkspace } from '../../../lib/workspace/workspace.ts';

// 只在内存中分派阅读器请求，保留原路由的版本冲突、幂等和工作区检查。
function readerRoutes(host, changes) {
  const routes = new Map();
  const fetch = { register(route) {
    for (const method of route.methods) routes.set(method + ' ' + route.path, route.fetch);
  } };
  const ctx = { teachingHost: host, inject: (_, mount) => mount({ connection: { fetch }, effect: start => start() }) };
  registerWorkspaceRoutes(ctx, { onChanged: changes.close, pluginVersion: MARMUSE_VERSION });
  registerLibraryRoutes(ctx, { beforeRead: changes.bind });
  registerStorageRoutes(ctx, changes);
  registerCoursePackageRoutes(ctx, changes);
  for (const register of [registerCoverRoutes,
    registerAttemptRoutes, registerAnnotationRoutes,
    registerProgressRoutes, registerPersonalizationRoutes, registerUsageRoutes, registerQaSettingsRoutes]) register(ctx);
  if (host) {
    registerAskSessionRoute(ctx);
    registerRepairSessionRoute(ctx);
    registerSessionManageRoutes(ctx);
    registerCourseRoutes(ctx, acceptLesson, changes.changed);
    registerRevisionRoutes(ctx);
    routes.set('POST /agent', host.handle);
  }
  // 沙箱不一定允许浏览器下载。将用户主动导出的包直接保存到当前书库根目录。
  routes.set('POST /export', withLibraryLogin(async request => {
    const workspace = resolveWorkspace();
    const url = new URL(request.url);
    if (url.searchParams.get('workspace') !== workspace) return routeError(409, 'version-conflict', '请刷新书库。');
    const result = await handleCoursePackageRequest(new Request(url));
    if (!result.ok) return result;
    const filename = path.basename(result.headers.get('content-disposition').split('"')[1]);
    const data = Buffer.from(await result.arrayBuffer());
    let target = path.join(workspace, filename);
    try { writeFileSync(target, data, { flag: 'wx', mode: 0o600 }); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      target = path.join(workspace, Date.now() + '-' + filename);
      writeFileSync(target, data, { flag: 'wx', mode: 0o600 });
    }
    return Response.json({ filename: path.basename(target), savedTo: target });
  }));
  const file = path.join(process.env.PLUGIN_DATA, 'reader-preferences.json');
  const preferences = new Map();
  try {
    for (const [key, value] of JSON.parse(readFileSync(file, 'utf8'))) preferences.set(key, value);
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('阅读偏好加载失败，使用默认设置。');
  }
  routes.set('GET /preferences', () => Response.json([...preferences]));
  routes.set('POST /preferences', async request => {
    const { key, value } = await request.json();
    if (value === null) preferences.delete(key);
    else preferences.set(key, value);
    writeAtomicFile(file, JSON.stringify([...preferences]));
    return Response.json({ ok: true });
  });
  return routes;
}

const resourceUri = 'ui://marmuse/reader.html';
const message = text => ({ content: [{ type: 'text', text }] });
const failure = text => ({ ...message(text), isError: true });

serveStdio(() => {
  const server = new McpServer({ name: 'marmuse', version: MARMUSE_VERSION });
  const configured = process.env.MARMUSE_WORKSPACE?.trim() || '';
  const run = createWorkspaceScope(process.env.PLUGIN_DATA, 'antigravity', { resumeDraft: true });
  const changes = libraryChanges();
  let cli, host, routes;
  run(() => {
    // 保留阅读器上次的选择。插件设置中的路径变动时，以新的设置为准。
    const saved = readConfigObject(configFile());
    const selected = saved?.configured === configured && typeof saved.workspace === 'string'
      ? saved.workspace : configured;
    setWorkspaceOverride(() => selected);
    setWorkspaceWriter(workspace => {
      writeAtomicFile(configFile(), JSON.stringify({ configured, workspace }));
      return true;
    });
    const dispose = enableLibraryLogin();
    server.server.onclose = () => { changes.close(); host?.close(); dispose(); };
  });
  // 新版 MCP 按请求声明能力，旧版连接在 initialize 时协商一次。
  const hasUI = ctx => Boolean(getUiCapability(
    ctx.mcpReq.envelope?.[CLIENT_CAPABILITIES_META_KEY] ?? server.server.getClientCapabilities(),
  ));
  // 可见性提示不会被所有客户端执行。只向本次连接的阅读器资源发放调用凭据。
  const token = randomUUID();
  registerAppResource(server, '栖白', resourceUri, {}, async (_, ctx) => {
    if (!hasUI(ctx)) throw new Error('请使用支持 MCP Apps 的 Antigravity 桌面端。');
    // 补装 CLI 后重新打开阅读器即可，无需退出桌面端。
    if (!routes || !host) {
      const available = findCli();
      if (!routes || available) run(() => {
        cli = available;
        host = cli && teachingHost(process.env.PLUGIN_DATA, cli);
        routes = readerRoutes(host, changes);
      });
    }
    const html = readFileSync(new URL('../../reader.html', import.meta.url), 'utf8');
    return { contents: [{ uri: resourceUri, mimeType: RESOURCE_MIME_TYPE,
      text: html.replace('MARMUSE_VIEW_TOKEN', token).replace('MARMUSE_ACP_ENABLED', cli ? 'yes' : 'no') }] };
  });
  registerAppTool(server, 'marmuse_open', {
    title: '栖白', description: '打开栖白书库，在阅读器中查看课程和练习。',
    inputSchema: z.object({}),
    _meta: { ui: { resourceUri }, 'com.google.antigravity/ui': {
      entrypoints: [{ type: 'global', title: '栖白' }, { type: 'aux_pane', title: '栖白' }],
    } },
  }, async (_, ctx) => message(hasUI(ctx) ? '栖白阅读器已就绪。' : '请在 Antigravity 桌面端的插件中打开栖白。'));

  registerAppTool(server, 'marmuse_reader', {
    description: '供栖白阅读器访问当前书库。',
    inputSchema: z.object({ token: z.string(), path: z.string(), method: z.enum(['GET', 'POST']), body: z.string().optional(), multipart: z.string().optional() }),
    _meta: { ui: { visibility: ['app'] } },
  }, async (input, ctx) => run(async () => {
    if (!routes || !hasUI(ctx) || input.token !== token) return failure('请重新打开栖白阅读器。');
    const url = new URL(input.path, 'https://marmuse.invalid');
    if (url.pathname === READER_ROUTES.events.path && input.method === 'GET') {
      const body = JSON.stringify(await changes.next(url, ctx.mcpReq.signal));
      return { ...message('书库变更通知'), structuredContent: { status: 200, body } };
    }
    if (url.pathname === '/directory' && input.method === 'POST') {
      try {
        const selected = await pickDirectory(ctx.mcpReq.signal);
        return { ...message('选择目录'), structuredContent: { status: 200, body: JSON.stringify(selected) } };
      } catch (error) { return failure(error.message); }
    }
    const version = changes.version;
    const workspace = resolveWorkspace();
    if (url.pathname !== '/preferences' && url.pathname !== READER_ROUTES.workspace.path && (!workspace || !path.isAbsolute(workspace) ||
        !statSync(path.join(workspace, '.learning'), { throwIfNoEntry: false })?.isDirectory())) {
      return failure('请在栖白插件设置中填写包含 .learning 的书库绝对路径。');
    }
    const handler = routes.get(input.method + ' ' + url.pathname);
    if (!handler) return failure('Antigravity 预览版暂不支持此操作。');
    const multipart = input.multipart && [COURSE_BASE + 'create', READER_ROUTES.courseCover.path,
      READER_ROUTES.coursePackage.path, READER_ROUTES.reference.path].includes(url.pathname) &&
      input.multipart.startsWith('multipart/form-data; boundary=') && input.multipart;
    const response = await handler(new Request(url, {
      method: input.method, body: multipart ? Buffer.from(input.body, 'base64') : input.body,
      headers: { 'content-type': multipart || 'application/json' },
    }));
    const type = response.headers.get('content-type') || '';
    const body = type === 'application/gzip' ? Buffer.from(await response.arrayBuffer()).toString('base64')
      : type.startsWith('image/') ? 'data:' + type + ';base64,' + Buffer.from(await response.arrayBuffer()).toString('base64')
      : type.includes('json') ? await response.text() : '';
    return { ...message('栖白阅读器请求已处理。'), structuredContent: { status: response.status, body, type, version } };
  }));
  return server;
});
