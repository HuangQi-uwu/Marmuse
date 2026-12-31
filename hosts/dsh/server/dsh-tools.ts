import type { ToolHost } from '../../../lib/host/contracts.ts';

export interface ToolContext {
  toolHost?: ToolHost;
  tools?: { register?: (definition: unknown) => unknown };
  effect?: (fn: () => unknown, description?: string) => unknown;
}

// DSH 通过 effect 接管卸载时的清理。其他宿主自行管理注册生命周期。
export function toolHostFor(ctx: ToolContext): ToolHost {
  if (Object.hasOwn(ctx, 'toolHost') && ctx.toolHost) return ctx.toolHost;
  return { register(name, definition) {
    const register = ctx.tools?.register;
    if (typeof register !== 'function') {
      throw new Error('当前宿主没有 ctx.tools：Marmuse 的原生工具注册不了（需要带 tools 服务的 0.1.7-alpha.1+ 组合）');
    }
    const mount = (): unknown => register.call(ctx.tools, definition);
    if (typeof ctx.effect === 'function') ctx.effect(mount, `marmuse: ${name}`);
    else mount();
  } };
}
