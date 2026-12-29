/* 在学习预设的 agent 作用域内注册学习工具，避免其他预设继承写入权限。
   答疑预设单独注册只读工具。工作区监听及阅读端路由由插件入口统一装配，
   生命周期独立于每次预设挂载。 */

import { registerMarmuseTools } from './index.ts';
import type { StudyPluginContext } from './index.ts';

/** 预设行插件在 agent 作用域里跑（`agentPresets.mount(agentCtx, id)`），所以 tools 服务在。 */
export const inject = ['tools'];

export function apply(ctx: StudyPluginContext): void {
  registerMarmuseTools(ctx);
}
