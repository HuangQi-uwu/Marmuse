// 仅由 DSH 原生插件在启动时初始化书库和两套会话配置。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeTreeSync } from './fs-remove.mjs';
import { moveIntoPlace } from './fs-swap.mjs';
import { isWithin } from './paths.ts';
import { installPreset } from './preset.ts';
import { verifyNotices } from './notices.mjs';
import { seedStarterCourseIfFirst } from './starter-course.ts';
import { readConfigObject } from './workspace.ts';

export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function absolute(value) {
  if (value === '~') return os.homedir();
  if (/^~[/\\]/.test(value)) return path.resolve(os.homedir(), value.slice(2));
  return path.resolve(value);
}

export function realDestination(directory) {
  if (fs.existsSync(directory)) return fs.realpathSync(directory);
  const parent = path.dirname(directory);
  if (parent === directory) throw new Error(`目录所在的磁盘或共享位置不可用：${directory}`);
  return path.join(realDestination(parent), path.basename(directory));
}

export function readConfig(file) {
  const config = readConfigObject(file);
  if (config) {
    const workspace = config.workspace;
    if (workspace !== undefined && workspace !== null && typeof workspace !== 'string') {
      throw new Error('配置里的 workspace 必须是路径字符串，请修正后重试。');
    }
    return config;
  }
  if (fs.existsSync(file)) throw new Error(`无法读取 ${file}，请修正配置后重试。`);
  return {};
}

export function installPayload({
  workspaceArg, profile, dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh'),
  native, mode, packageRoot = PACKAGE_ROOT,
}) {
  if (native !== true || mode !== undefined || typeof profile !== 'string') throw new Error('仅支持 DSH 原生插件加载');
  verifyNotices(packageRoot);
  dshHome = absolute(dshHome);
  const configFile = path.join(dshHome, 'marmuse-config.yaml');
  const config = readConfig(configFile);
  const previousWorkspace = typeof config.workspace === 'string' && config.workspace.trim() ? config.workspace.trim() : '';
  const installModes = config.installModes ?? {};
  if (typeof installModes !== 'object' || Array.isArray(installModes)) {
    throw new Error('配置中的 installModes 必须是按 profile 记录安装方式的对象。');
  }
  if (profile.toLowerCase() === 'desktop') profile = 'desktop';
  if (!profile || /[/\\\0]/.test(profile) || ['.', '..', 'node_modules'].includes(profile)) {
    throw new Error('--profile 必须是单个 DSH 配置名称，不能使用路径或保留名称。');
  }
  if (profile === 'desktop' && !fs.existsSync(path.join(dshHome, 'profiles', 'desktop', 'package.json'))) {
    throw new Error('桌面端配置尚未初始化：请先启动一次 DeepSeek Harness 桌面端，再加载栖白插件。');
  }
  const workspace = absolute(workspaceArg || process.env.MARMUSE_WORKSPACE || config.workspace || path.join(os.homedir(), 'Marmuse'));
  const engine = path.join(dshHome, 'marmuse', 'engine');

  const payload = packageRoot;
  const preset = path.join(payload, 'preset', 'learning');
  if (isWithin(realDestination(engine), realDestination(workspace))) throw new Error('学习工作区不能放在旧版引擎目录内');
  fs.mkdirSync(dshHome, { recursive: true });
  const staging = fs.mkdtempSync(path.join(dshHome, '.marmuse-install-'));
  const backup = path.join(staging, 'previous-config');
  let configInstalled = false;
  let backedUp = false;
  let preserveStaging = false;
  let registration;
  try {
    registration = installPreset({
      presetDir: preset,
      extraPresets: [{ id: 'marmuse-qa', dir: path.join(packageRoot, 'preset', 'qa') }],
      skillsPath: path.join(packageRoot, 'preset', 'skills'),
      dshHome, profile,
    });
    fs.mkdirSync(path.join(workspace, '.learning', 'subjects'), { recursive: true });
    config.workspace = fs.realpathSync(workspace);
    config.root = packageRoot;
    config.installModes = { ...installModes, [profile]: 'native' };
    const stagedConfig = path.join(staging, 'config.yaml');
    fs.writeFileSync(stagedConfig, `# Marmuse 学习工作区与引擎项目定位\n${JSON.stringify(config, null, 2)}\n`);

    if (fs.existsSync(configFile)) {
      moveIntoPlace(configFile, backup);
      backedUp = true;
    }
    moveIntoPlace(stagedConfig, configFile);
    configInstalled = true;
    seedStarterCourseIfFirst({
      workspace: config.workspace,
      dshHome,
      packageRoot,
      isFirstLibrary: !previousWorkspace,
    });
  } catch (error) {
    try {
      if (configInstalled) removeTreeSync(configFile);
      if (backedUp) moveIntoPlace(backup, configFile);
    } catch (rollbackError) {
      preserveStaging = true;
      throw new Error(`${error.message}\n自动恢复失败：${rollbackError.message}；原文件保留在 ${staging}`);
    }
    throw error;
  } finally {
    if (!preserveStaging) removeTreeSync(staging);
  }
  return { registration, engine: payload, preset, configFile, workspace: config.workspace, profile };
}
