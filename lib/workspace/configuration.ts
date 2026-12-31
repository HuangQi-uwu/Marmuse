import { AsyncLocalStorage } from 'node:async_hooks';
import os from 'node:os';
import path from 'node:path';

import { LibraryLogin } from './login.ts';

type WorkspaceConfig = {
  login?: LibraryLogin;
  production?: {
    record(dir: string, id: string, models: string[]): void;
    read(workspace: string, subject: string): Map<string, string[]>;
  };
  host?: string;
  resumeDraft?: boolean;
  directory?: string;
  runtimeWorkspace: string;
  workspaceOverride?: (() => string) | null;
  workspaceWriter?: ((workspace: string) => Promise<boolean> | boolean) | null;
};

// 未提供独立配置域的旧插件和 CLI 继续使用原目录，每次动态读取环境。
export function dshHome(): string {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

const fallback: WorkspaceConfig = { runtimeWorkspace: '' };
const scopes = new AsyncLocalStorage<WorkspaceConfig>();
export function workspaceConfig(): WorkspaceConfig {
  return scopes.getStore() ?? fallback;
}

/** 一个实例创建一次，路由、工具与后台任务都由返回的 run 函数进入同一配置域。 */
export function createWorkspaceScope(directory: string, host?: string, capabilities: { resumeDraft?: boolean } = {}) {
  if (!path.isAbsolute(directory)) throw new Error('配置目录必须是绝对路径');
  if (host !== undefined && !/^[a-z][a-z0-9-]*$/.test(host)) throw new Error('宿主标识无效');
  const state: WorkspaceConfig = { host, resumeDraft: capabilities.resumeDraft, directory: path.resolve(directory), runtimeWorkspace: '' };
  return function run<T>(operation: () => T): T {
    return scopes.run(state, operation);
  };
}

// 旧书库的未标记索引归 DSH。宿主前缀只用于私有会话关联。
export function hostFile(name: string) {
  const { host } = workspaceConfig();
  return host ? host + '-' + name : name;
}

export function ownSession(record: { host?: unknown }) {
  return record.host === workspaceConfig().host;
}

export function configFile(): string {
  return path.join(workspaceConfig().directory ?? dshHome(), 'marmuse-config.yaml');
}
export function librariesRegistryFile(): string {
  return path.join(workspaceConfig().directory ?? dshHome(), 'marmuse-libraries.json');
}

export function enableLibraryLogin() {
  const config = workspaceConfig();
  const login = config.login = new LibraryLogin();
  return () => {
    login.dispose();
    if (config.login === login) delete config.login;
  };
}

export function trackWorkspaceTask<T>(task: Promise<T>) {
  return workspaceConfig().login?.track(() => task) ?? task;
}
