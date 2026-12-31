// Marmuse 的 DSH 插件主入口（服务端，挂在 profile 根）。
// 职责：声明原生 Config、注册学习/答疑两条预设、挂载宿主层工作区文件监听与全部阅读端 HTTP/SSE 路由。
// 注意：对 lib/ 下其余子系统的加载保持动态 import，以便边界单测可单独拷贝本文件模拟缺少 lib/ 的启动失败。
import { readFileSync } from 'node:fs';
import z from '@deepseek-ai/schemastery';

import type { RouteContext, RouteState } from '../../../lib/routes/http.ts';
import { installPayload } from '../../../lib/workspace/install.mjs';

export const Config = z.object({
  workspace: z.string()
    .description('学习工作区目录（绝对路径）；留空则沿用本地 marmuse-config.yaml')
    .volatile(),
});

interface ProfileContext {
  name: string;
  home: string;
}

interface PresetRegistry {
  register: (config: unknown) => unknown;
  list?: () => Promise<Array<{ id: string }>>;
}

// DSH 0.3 的 remoteExportList() 调用实例的 list()，没有逐项可见性选项。
// 只收窄候选列表，内部 resolve、mount、历史恢复及宿主诊断仍可使用原定义。
function filterPresetChoices(registry: PresetRegistry, owned: Set<string>) {
  const list = registry.list;
  if (!list) return () => {};
  const previous = Object.getOwnPropertyDescriptor(registry, 'list');
  async function choices(this: PresetRegistry) {
    const rows = await list!.call(this);
    return rows.filter(row => !owned.has(row.id));
  }
  Object.defineProperty(registry, 'list', { configurable: true, writable: true, value: choices });
  return () => {
    owned.clear();
    // Cordis 的服务代理会包装方法，取属性描述符才能比较原函数。
    if (Object.getOwnPropertyDescriptor(registry, 'list')?.value !== choices) return;
    if (previous) Object.defineProperty(registry, 'list', previous);
    else delete registry.list;
  };
}

interface PluginContext extends RouteContext {
  get?: (name: string) => ProfileContext | undefined;
  agentPresets?: PresetRegistry;
  effect?: (fn: () => unknown, description?: string) => unknown;
  on?: (event: string, handler: (...args: unknown[]) => void) => unknown;
}

export const inject = ['agentPresets'];

export async function apply(
  ctx: PluginContext,
  config?: { workspace?: { get?: () => unknown; set?: (value: string) => unknown; unset?: () => unknown } },
): Promise<void> {
  // 1. 绑定 volatile 原生配置（优先级高于 marmuse-config.yaml）
  try {
    const { setWorkspaceOverride, setWorkspaceWriter } = await import('../../../lib/workspace/workspace.ts');
    const workspaceRef = config?.workspace;
    const dispose = setWorkspaceOverride(() => {
      try {
        const value = workspaceRef && typeof workspaceRef.get === 'function' ? workspaceRef.get() : undefined;
        return typeof value === 'string' ? value : '';
      } catch {
        return '';
      }
    });
    const disposeWriter = setWorkspaceWriter(async value => {
      if (!workspaceRef || typeof workspaceRef.set !== 'function') return false;
      const result = await workspaceRef.set(value);
      return result !== false;
    });
    if (typeof ctx.effect === 'function') {
      try {
        ctx.effect(() => () => { disposeWriter(); dispose(); }, 'marmuse: 原生配置 workspace');
      } catch {
        disposeWriter();
        dispose();
      }
    }
  } catch {
    // 独立边界夹具缺少 lib/ 时沿用安装器配置
  }

  // 2. 注册学习模式与答疑模式两条预设
  let startupFailure = '';
  const profile = ctx.get?.('profileContext');
  if (!profile || !ctx.agentPresets?.register) {
    startupFailure = '当前 DSH 不支持原生插件接口（需要 0.1.7-alpha.1+）';
    console.warn(`Marmuse：${startupFailure}；已跳过原生加载。请检查 DSH 版本和预设服务。`);
  } else {
    try {
      const { registration } = installPayload({
        native: true, profile: profile.name, dshHome: profile.home,
      } as Parameters<typeof installPayload>[0]);
      const registry = ctx.agentPresets;
      const owned = new Set<string>();
      await ctx.effect!(() => filterPresetChoices(registry, owned), 'marmuse: 内部预设');
      for (const definition of [registration.config, registration.qaConfig]) {
        if (!definition) continue;
        const id = (definition as { id: string }).id;
        // DSH 先入表再异步加载，启动过程中也不能短暂出现在候选项里。
        await ctx.effect!(async () => {
          owned.add(id);
          try {
            return await registry.register(definition);
          } catch (error) {
            owned.delete(id);
            throw error;
          }
        });
      }
    } catch (error) {
      if ((error as { code?: string } | null)?.code === 'MARMUSE_NOTICE_INVALID') throw error;
      startupFailure = error instanceof Error ? error.message : String(error);
      console.warn(`Marmuse：已跳过原生加载。${startupFailure}`);
    }
  }

  if (typeof ctx.inject !== 'function') return;

  const { enableLibraryLogin } = await import('../../../lib/workspace/configuration.ts');
  ctx.effect?.(enableLibraryLogin, 'marmuse: 书库单端登录');

  // 3. 挂载 profile 根宿主层（工作区文件监听）
  try {
    const { registerMarmuseHost } = await import('../../../lib/tools/index.ts');
    registerMarmuseHost(ctx as unknown as Parameters<typeof registerMarmuseHost>[0]);
  } catch (error) {
    console.warn(`Marmuse：宿主层注册失败（工作区文件监听）。${error instanceof Error ? error.message : String(error)}`);
  }

  // 4. 原生 workspace 变更时重挂文件监听
  if (typeof ctx.on === 'function') {
    try {
      ctx.on('loader/volatile-update', (paths: unknown) => {
        const changed = Array.isArray(paths)
          && paths.some((entry) => Array.isArray(entry) && entry[0] === 'workspace');
        if (!changed) return;
        void import('../../../lib/workspace/workspace.ts').then(({ clearRuntimeWorkspace }) => clearRuntimeWorkspace()).catch(() => {});
        void import('../../../lib/watch/index.ts')
          .then(({ restartWatching }) => restartWatching(ctx as unknown as Parameters<typeof restartWatching>[0]))
          .catch(() => { /* 监听重挂失败只影响推送，状态与阅读照常 */ });
      });
    } catch {
      // 无事件总线时跳过
    }
  }

  // 每个模块独立加载，导入失败只影响相应入口。真实路由挂载状态由 http.ts 补充。
  const modules: Record<string, RouteState> = {};
  function load(name: string, task: () => Promise<unknown>): void {
    modules[name] = 'loading';
    void task().then(() => { modules[name] = 'ready'; }, error => {
      modules[name] = 'degraded';
      console.warn('Marmuse：' + name + '加载失败。', error);
    });
  }

  load('插件状态', async () => {
    const { registerStatusRoute } = await import('../../../lib/routes/status.ts');
    registerStatusRoute(ctx, {
      profile: profile?.name,
      registration: { ok: startupFailure === '', error: startupFailure },
      modules,
      watch: async () => (await import('../../../lib/watch/index.ts')).watchState(),
    });
  });
  load('修订', async () => (await import('../../../lib/ask/revision.ts')).registerRevisionRoutes(ctx));
  load('问题修复', async () => (await import('../../../lib/ask/repair.ts')).registerRepairSessionRoute(ctx));
  load('个人档案', async () => (await import('../../../lib/routes/personalization.ts')).registerPersonalizationRoutes(ctx));
  load('阅读端', async () => (await import('../../../lib/routes/library.ts')).registerLibraryRoutes(ctx, { startupFailure }));
  load('书库', async () => {
    const { registerWorkspaceRoutes } = await import('../../../lib/routes/workspace.ts');
    registerWorkspaceRoutes(ctx, {
      pluginVersion: JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version,
      onChanged: () => load('文件监听', async () => {
        const { restartWatching } = await import('../../../lib/watch/index.ts');
        restartWatching(ctx as unknown as Parameters<typeof restartWatching>[0]);
      }),
    });
  });
  load('变更推送', async () => {
    const { registerWatchChannel } = await import('../../../lib/watch/index.ts');
    ctx.inject!(['connection'], connectionCtx => {
      registerWatchChannel(connectionCtx as unknown as Parameters<typeof registerWatchChannel>[0]);
    });
  });
  load('学习记录', async () => {
    const module = await import('../../../lib/routes/records.ts');
    module.registerAttemptRoutes(ctx);
    module.registerAnnotationRoutes(ctx);
    module.registerProgressRoutes(ctx);
  });
  load('课程操作', async () => {
    const [{ registerCourseRoutes }, { acceptLesson }, { publishChange }] = await Promise.all([
      import('../../../lib/ask/course.ts'), import('../../../lib/plugin/course-delivery.ts'), import('../../../lib/watch/notice.ts'),
    ]);
    registerCourseRoutes(ctx, acceptLesson, () => { publishChange(['lesson', 'pool', 'glossary']); });
  });
  load('答疑', async () => (await import('../../../lib/ask/index.ts')).registerAskSessionRoute(ctx));
  load('存储', async () => {
    const [{ registerStorageRoutes }, { releaseWatchedPrefix, withPausedWatchPrefix }] = await Promise.all([
      import('../../../lib/routes/storage.ts'), import('../../../lib/watch/index.ts'),
    ]);
    registerStorageRoutes(ctx, { beforeDirMutate: releaseWatchedPrefix, withDirLock: withPausedWatchPrefix });
  });
  load('课程包', async () => {
    const [{ registerCoursePackageRoutes }, { releaseWatchedPrefix, withPausedWatchPrefix }] = await Promise.all([
      import('../../../lib/routes/course-package.ts'), import('../../../lib/watch/index.ts'),
    ]);
    const hooks = { beforeDirMutate: releaseWatchedPrefix, withDirLock: withPausedWatchPrefix };
    registerCoursePackageRoutes(ctx, hooks);
  });
  load('用量', async () => {
    const { workspaceConfig, dshHome } = await import('../../../lib/workspace/configuration.ts');
    const { productionLog } = await import('../../../lib/workspace/production-log.ts');
    const state = workspaceConfig();
    ctx.effect?.(() => {
      state.production = productionLog(profile?.home || dshHome());
      return () => { delete state.production; };
    }, 'marmuse: 本端制作用量');
    (await import('../../../lib/routes/usage.ts')).registerUsageRoutes(ctx);
  });
  load('封面', async () => (await import('../../../lib/routes/cover.ts')).registerCoverRoutes(ctx));
  load('答疑偏好', async () => (await import('../../../lib/routes/qa-settings.ts')).registerQaSettingsRoutes(ctx));
  load('会话治理', async () => (await import('../../../lib/ask/sessions-manage.ts')).registerSessionManageRoutes(ctx));
  load('公式资源', async () => (await import('../../../lib/routes/math.ts')).registerMathRoute(ctx));
}
