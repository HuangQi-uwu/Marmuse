import { AsyncLocalStorage } from 'node:async_hooks';
import os from 'node:os';
import path from 'node:path';

type WorkspaceConfig = {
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
export function createWorkspaceScope(directory: string) {
  if (!path.isAbsolute(directory)) throw new Error('配置目录必须是绝对路径');
  const state: WorkspaceConfig = { directory: path.resolve(directory), runtimeWorkspace: '' };
  return function run<T>(operation: () => T): T {
    return scopes.run(state, operation);
  };
}

export function configFile(): string {
  return path.join(workspaceConfig().directory ?? dshHome(), 'marmuse-config.yaml');
}
export function librariesRegistryFile(): string {
  return path.join(workspaceConfig().directory ?? dshHome(), 'marmuse-libraries.json');
}
