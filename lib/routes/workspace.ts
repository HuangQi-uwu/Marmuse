import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

import { workspaceConfig } from '../workspace/configuration.ts';
import { READER_ROUTES } from '../core/contracts.ts';
import {
  configFile,
  forgetWorkspace,
  persistWorkspace,
  readConfigObject,
  readKnownWorkspaces,
  rememberWorkspace,
  resolveWorkspace,
  setRuntimeWorkspace,
} from '../workspace/workspace.ts';
import { readJsonObject, registerExactRoute, routeError, routeFailure, NO_WORKSPACE } from './http.ts';
import type { RouteContext } from './http.ts';

export const WORKSPACE_PATH = READER_ROUTES.workspace.path;
export const DEFAULT_LIBRARY_NAME = '栖白书库';

function cleanName(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/gu, '').trim() : '';
}

function absolutePath(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const resolved = path.resolve(value.trim());
  return resolved === path.parse(resolved).root ? null : resolved;
}

function samePath(a: string, b: string): boolean {
  if (!a || !b) return false;
  const left = path.resolve(a);
  const right = path.resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function metadataPath(workspace: string): string {
  return path.join(workspace, '.learning', 'library.json');
}

function readMetadata(workspace: string): { name: string; createdAt?: string; starterSeeded?: boolean } {
  try {
    const value = JSON.parse(fs.readFileSync(metadataPath(workspace), 'utf8')) as Record<string, unknown>;
    const name = cleanName(value.name);
    return {
      name: name || DEFAULT_LIBRARY_NAME,
      ...(typeof value.createdAt === 'string' ? { createdAt: value.createdAt } : {}),
      ...(value.starterSeeded === true ? { starterSeeded: true } : {}),
    };
  } catch {
    return { name: DEFAULT_LIBRARY_NAME };
  }
}

function writeMetadata(workspace: string, name: string, createdAt = new Date().toISOString(), starterSeeded = false): void {
  const file = metadataPath(workspace);
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    const payload = { version: 1, name, createdAt, ...(starterSeeded ? { starterSeeded: true } : {}) };
    fs.writeFileSync(temp, JSON.stringify(payload, null, 2) + '\n', { flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function initialized(workspace: string): boolean {
  try {
    return fs.existsSync(path.join(workspace, '.learning', 'subjects'))
      && fs.statSync(path.join(workspace, '.learning', 'subjects')).isDirectory();
  } catch {
    return false;
  }
}

function countSubdirs(dir: string): number {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .length;
  } catch {
    return 0;
  }
}

function inspect(workspace: string, currentWorkspace = '') {
  let exists = false;
  let empty = false;
  try {
    exists = fs.existsSync(workspace);
    if (exists && fs.statSync(workspace).isDirectory()) {
      empty = fs.readdirSync(workspace).length === 0;
    }
  } catch {
    exists = false;
  }
  const ready = exists && initialized(workspace);
  const meta = ready ? readMetadata(workspace) : null;
  return {
    path: workspace,
    exists,
    empty,
    initialized: ready,
    current: samePath(workspace, currentWorkspace),
    name: meta?.name || DEFAULT_LIBRARY_NAME,
    createdAt: meta?.createdAt || '',
    courseCount: ready ? countSubdirs(path.join(workspace, '.learning', 'subjects')) : 0,
    archivedCount: ready ? countSubdirs(path.join(workspace, '.learning', 'archive')) : 0,
  };
}

function collectKnownLibraries(currentWorkspace: string) {
  const raw: string[] = [];
  const push = (candidate: string) => {
    if (!candidate || !candidate.trim()) return;
    const resolved = path.resolve(candidate.trim());
    if (!raw.some((item) => samePath(item, resolved))) raw.push(resolved);
  };
  if (currentWorkspace) push(currentWorkspace);
  for (const item of readKnownWorkspaces()) push(item);
  const installerCfg = readConfigObject(configFile());
  if (typeof installerCfg?.workspace === 'string' && installerCfg.workspace.trim()) {
    push(installerCfg.workspace);
  }
  return raw.map((entry) => inspect(entry, currentWorkspace));
}

function defaultParentOf(workspace: string): string {
  if (workspace) {
    const parent = path.dirname(path.resolve(workspace));
    if (parent && parent !== path.resolve(workspace)) {
      try {
        if (fs.existsSync(parent) && fs.statSync(parent).isDirectory()) return parent;
      } catch { /* fallback below */ }
    }
  }
  return os.homedir();
}

function initialize(workspace: string, name: string): void {
  let created = false;
  if (fs.existsSync(workspace)) {
    const stat = fs.lstatSync(workspace);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('书库目录必须是普通目录。');
    if (fs.readdirSync(workspace).length > 0) throw new Error('目标目录不是空目录，请选择新目录。');
    created = true;
  } else {
    const parent = path.dirname(workspace);
    if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) throw new Error('书库上级目录不存在。');
    fs.mkdirSync(workspace, { recursive: false });
    created = true;
  }
  try {
    const learning = path.join(workspace, '.learning');
    fs.mkdirSync(path.join(learning, 'subjects'), { recursive: true });
    fs.writeFileSync(path.join(learning, 'MEMORY.yaml'), '积累: {}\n', { flag: 'wx' });
    writeMetadata(workspace, name);
  } catch (error) {
    if (created) fs.rmSync(workspace, { recursive: true, force: true });
    throw error;
  }
}

function workspacePayload(workspace: string) {
  const ready = !!(workspace && initialized(workspace));
  const current = ready ? readMetadata(workspace) : null;
  return {
    ok: true,
    workspace: workspace || '',
    connected: workspaceConfig().login?.owns(ready ? workspace : ''),
    configured: !!workspace,
    initialized: ready,
    name: current?.name || DEFAULT_LIBRARY_NAME,
    createdAt: current?.createdAt || '',
    courseCount: ready ? countSubdirs(path.join(workspace, '.learning', 'subjects')) : 0,
    archivedCount: ready ? countSubdirs(path.join(workspace, '.learning', 'archive')) : 0,
    defaultParent: defaultParentOf(workspace),
    libraries: collectKnownLibraries(workspace),
  };
}

export function registerWorkspaceRoutes(
  ctx: RouteContext | null | undefined,
  options: { onChanged?: () => void } = {},
): void {
  registerExactRoute(ctx, {
    path: WORKSPACE_PATH,
    methods: [...READER_ROUTES.workspace.methods],
    label: 'marmuse: 书库管理路由',
    warnName: '书库管理路由',
    fetch: async (request: Request) => {
      try {
        if (request.method === 'GET') return Response.json(workspacePayload(resolveWorkspace()));
        const body = await readJsonObject(request);
        if (!body) return routeError(400, 'body-invalid', '请求体需为 JSON 对象。');
        const action = typeof body.action === 'string' ? body.action : '';
        const current = resolveWorkspace();
        const login = workspaceConfig().login;
        if (body.workspace !== undefined && body.workspace !== current) {
          return routeError(409, 'version-conflict', '书库已切换，请刷新后重试。');
        }
        if (login && (action === 'leave' || action === 'enter')) {
          if (!body.workspace || !current) return routeError(409, 'version-conflict', '书库已切换，请刷新。');
          if (action === 'leave') login.leave();
          else await login.enter(current, true);
          setRuntimeWorkspace(current);
          options.onChanged?.();
          return Response.json(workspacePayload(current));
        }
        async function select(target: string) {
          const save = async () => {
            if (current && initialized(current)) rememberWorkspace(current);
            await persistWorkspace(target);
            setRuntimeWorkspace(target);
          };
          if (login) await login.switchTo(target, save);
          else await save();
          rememberWorkspace(target);
          options.onChanged?.();
        }
        if (action === 'inspect') {
          const target = absolutePath(body.path);
          if (!target) return routeError(400, 'path-invalid', '请提供书库目录的绝对路径。');
          return Response.json({ ok: true, probe: inspect(target, current) });
        }
        if (action === 'create') {
          const target = absolutePath(body.path);
          const name = cleanName(body.name) || DEFAULT_LIBRARY_NAME;
          if (!target) return routeError(400, 'path-invalid', '请提供书库目录的绝对路径。');
          if (name.length > 80) return routeError(400, 'title-invalid', '书库名称不能超过 80 个字符。');
          login?.checkIdle();
          try { initialize(target, name); }
          catch (error) { return error instanceof Error && !('code' in error) ? routeError(409, 'name-conflict', error.message) : routeFailure(error); }
          await select(target);
          return Response.json(workspacePayload(target), { status: 201 });
        }
        if (action === 'rename') {
          if (!current || !initialized(current)) return routeError(409, 'workspace-missing', NO_WORKSPACE);
          const name = cleanName(body.name);
          if (!name || name.length > 80) return routeError(400, 'title-invalid', '书库名称需为 1 到 80 个字符。');
          if (login && !login.owns(current)) return routeError(409, 'workspace-locked', '请先进入此书库。');
          const existing = readMetadata(current);
          writeMetadata(current, name, existing.createdAt || new Date().toISOString(), !!existing.starterSeeded);
          options.onChanged?.();
          return Response.json(workspacePayload(current));
        }
        if (action === 'switch') {
          const target = absolutePath(body.path);
          if (!target || !fs.existsSync(target) || !initialized(target)) {
            return routeError(409, 'workspace-missing', '找不到可用书库。请选择包含 .learning/subjects 的目录。');
          }
          await select(target);
          return Response.json(workspacePayload(target));
        }
        if (action === 'forget') {
          const target = absolutePath(body.path);
          if (!target) return routeError(400, 'path-invalid', '请提供书库目录的绝对路径。');
          if (samePath(target, current)) return routeError(409, 'name-conflict', '当前正在使用的书库不能从列表移除。');
          forgetWorkspace(target);
          return Response.json(workspacePayload(current));
        }
        return routeError(400, 'body-invalid', '不支持的书库操作。');
      } catch (error) {
        return routeFailure(error);
      }
    },
  });
}
