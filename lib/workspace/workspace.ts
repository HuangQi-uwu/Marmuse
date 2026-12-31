import { resetQaCapabilities } from './qa-capability.ts';
import { invalidateRecordScope } from './record-scope.ts';
// 学习工作区与书库列表使用当前宿主的配置目录。
//
// 只读、无副作用，刻意不走 lib/workspace/install.mjs 的 installPayload：那个函数会建目录、
// 迁移配置、写回文件，适合安装时跑一次，不适合每次开面板都跑。
// 配置读不了或没有 workspace 时返回空串，由调用方给出「先跑安装」这类可操作的提示。
//
// 这个文件有两种真实形态，都得认：
//   1. 安装器写的：`# 注释` + 一个 JSON 对象（lib/workspace/install.mjs 的 JSON.stringify）。
//      这**是合法 YAML**（多行流式映射），PyYAML 读得了，但本仓库的 YAML 子集解析器
//      按设计不支持多行流式映射——所以它要单独兜一下。
//   2. 手改过的：普通块映射 `workspace: "/path"`。
// 配置损坏时拒绝写回，避免抹掉用户已有设置。
import fs from 'node:fs';
import crypto from 'node:crypto';
import { configFile, librariesRegistryFile, workspaceConfig } from './configuration.ts';
export { configFile, librariesRegistryFile, createWorkspaceScope, dshHome } from './configuration.ts';
import path from 'node:path';

import { readOptionalText } from './read-files.ts';
import { RevisionError } from './revision-error.ts';
import { parseYaml } from '../core/yaml.ts';

function invalidateWorkspaceAccess(): void {
  invalidateRecordScope();
  resetQaCapabilities();
}

function sameWorkspacePath(a: string, b: string): boolean {
  const left = path.resolve(a);
  const right = path.resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

export function readKnownWorkspaces(file: string = librariesRegistryFile()): string[] {
  const text = readOptionalText(file);
  if (text === null) return [];
  try {
    const parsed = JSON.parse(text) as { paths?: unknown };
    if (!Array.isArray(parsed?.paths)) throw new Error();
    const out: string[] = [];
    for (const entry of parsed.paths) {
      if (typeof entry !== 'string' || !entry.trim()) throw new Error();
      const resolved = path.resolve(entry.trim());
      if (!out.some((item) => sameWorkspacePath(item, resolved))) out.push(resolved);
    }
    return out.slice(0, 24);
  } catch {
    throw new RevisionError(409, 'record-corrupt', '书库列表无法读取，请检查 marmuse-libraries.json。');
  }
}

function writeKnownWorkspaces(paths: string[], file: string = librariesRegistryFile()): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, JSON.stringify({ version: 1, paths: paths.slice(0, 24) }, null, 2) + '\n', { flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

export function rememberWorkspace(workspace: string, file: string = librariesRegistryFile()): string[] {
  if (!workspace || !workspace.trim()) return readKnownWorkspaces(file);
  const normalized = path.resolve(workspace.trim());
  const next = [normalized, ...readKnownWorkspaces(file).filter((item) => !sameWorkspacePath(item, normalized))].slice(0, 24);
  writeKnownWorkspaces(next, file);
  return next;
}

export function forgetWorkspace(workspace: string, file: string = librariesRegistryFile()): string[] {
  const normalized = path.resolve(workspace.trim());
  const next = readKnownWorkspaces(file).filter((item) => !sameWorkspacePath(item, normalized));
  writeKnownWorkspaces(next, file);
  return next;
}

/** 切换书库前严格读取。只有确实不存在时才允许从空配置开始。 */
function existingConfig(file: string): Record<string, unknown> | null {
  const text = readOptionalText(file);
  if (text === null) return null;
  const stripped = text.split('\n').filter(line => !/^\s*#/.test(line)).join('\n').trim();
  try {
    const value: unknown = stripped.startsWith('{') ? JSON.parse(stripped) : parseYaml(text, { file });
    if (value && typeof value === 'object' && !Array.isArray(value)
      && (!('workspace' in value) || typeof value.workspace === 'string')) return value as Record<string, unknown>;
  } catch { /* 只在非写入路径兼容缺省配置 */ }
  throw new RevisionError(409, 'record-corrupt', '书库配置格式损坏，请修复 marmuse-config.yaml 后重试。');
}

/** 启动时允许尚未完成安装，写入时必须用 existingConfig。 */
export function readConfigObject(file: string): Record<string, unknown> | null {
  try { return existingConfig(file); } catch { return null; }
}

function stringField(file: string, key: string): string {
  const parsed = readConfigObject(file);
  const value = parsed && parsed[key];
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

/**
 * 原生 config（`Config.workspace`，volatile）优先于安装器写的 YAML。
 *
 * 为什么是模块级的「来源」而不是给每个调用点加参数：读工作区的调用点有几十处
 *（阅读端路由、原生工具、监听…），让它们各自认识「原生 config」等于把同一份
 * 优先级判断抄几十遍。这里只留一处，`hosts/dsh/server/dsh-plugin.ts` 在 apply 时接上 volatile 引用。
 * 引用为空 / 抛错时**静默退回** YAML——沿用本地书库配置。
 */
/**
 * 接上原生 config 的 workspace 来源；传 null 拆除。返回**拆除函数**：
 * 它只清自己接上的那一份——同一进程里两个实例先后接过这个引用时，先走的那次
 * 卸载不该把后接的那份抹掉（模块级单例，所以「谁接的谁拆」只能靠闭包比身份）。
 */
export function setWorkspaceOverride(source: (() => string) | null): () => void {
  const next = typeof source === 'function' ? source : null;
  const config = workspaceConfig();
  invalidateWorkspaceAccess();
  config.workspaceOverride = next;
  return () => {
    if (config.workspaceOverride === next) {
      invalidateWorkspaceAccess();
      config.workspaceOverride = null;
    }
  };
}

/**
 * 阅读端工作区切换的宿主写入适配器。原生插件优先把新路径交给 Config.workspace，
 * 未提供写入服务时回写 marmuse-config.yaml。适配器只负责配置来源，
 * 工作区骨架和路径校验由 workspace route 负责。
 */
export function setWorkspaceWriter(writer: ((workspace: string) => Promise<boolean> | boolean) | null): () => void {
  const next = typeof writer === 'function' ? writer : null;
  const config = workspaceConfig();
  config.workspaceWriter = next;
  return () => {
    if (config.workspaceWriter === next) config.workspaceWriter = null;
  };
}

export async function persistWorkspace(workspace: string): Promise<boolean> {
  const normalized = path.resolve(workspace);
  readKnownWorkspaces(); // 切换之前确认书库列表可读
  const { workspaceWriter } = workspaceConfig();
  if (workspaceWriter) {
    try {
      const accepted = await workspaceWriter(normalized);
      if (accepted) {
        invalidateWorkspaceAccess();
        workspaceConfig().runtimeWorkspace = normalized;
        return true;
      }
    } catch {
      // 原生 Config 写入失败时仍尝试安装器配置，兼容旧版书库。
    }
  }
  const file = configFile();
  const config = existingConfig(file) ?? {};
  const next = { ...config, workspace: normalized };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, '# Marmuse 学习工作区与引擎项目定位\n' + JSON.stringify(next, null, 2) + '\n', { flag: 'wx' });
    fs.renameSync(temp, file);
    invalidateWorkspaceAccess();
    workspaceConfig().runtimeWorkspace = normalized;
    return true;
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

export function setRuntimeWorkspace(workspace: string): void {
  invalidateWorkspaceAccess();
  workspaceConfig().runtimeWorkspace = workspace ? path.resolve(workspace) : '';
}

export function clearRuntimeWorkspace(): void {
  invalidateWorkspaceAccess();
  workspaceConfig().runtimeWorkspace = '';
}

export function resolveWorkspace(file: string = configFile()): string {
  const { runtimeWorkspace } = workspaceConfig();
  if (runtimeWorkspace) return runtimeWorkspace;
  try {
    const value = workspaceConfig().workspaceOverride?.();
    if (typeof value === 'string' && value.trim()) return path.resolve(value.trim());
  } catch {
    // 原生 config 读不到（服务未就绪 / 卸载中）→ 退回安装器配置
  }
  const configured = stringField(file, 'workspace');
  return configured ? path.resolve(configured) : '';
}

/** 当前生效的工作区来自哪里：插件配置 / 安装器配置 / 都没有。 */
export function resolveWorkspaceSource(file: string = configFile()): 'plugin-config' | 'installer-config' | '' {
  try {
    const value = workspaceConfig().workspaceOverride?.();
    if (typeof value === 'string' && value.trim()) return 'plugin-config';
  } catch {
    // 同 resolveWorkspace
  }
  return stringField(file, 'workspace') ? 'installer-config' : '';
}

/** 引擎项目根（.learning 之外的那些源码）也在配置里，暂时只有诊断用得上。 */
export function resolveRoot(file: string = configFile()): string {
  return stringField(file, 'root');
}
