/* 在答疑预设内注册只读课件工具，不注册学习预设中的写入工具。技能和联网工具由 preset/qa/agent.cordis.yml 声明。 */

import { registerStudyTool } from './register.ts';
import { lessonReadTool } from './lesson-read.ts';
import type { ServiceReader } from '../core/model.ts';

/** 预设行插件在 agent 作用域里跑（`agentPresets.mount(agentCtx, id)`），所以 tools 服务在。 */
export const inject = ['tools'];

/** `ctx.inject(['tools'], …)` 给的那层上下文：这条行只用得到这两个成员。 */
export interface QaPresetContext extends ServiceReader {
  tools?: { register?: (definition: unknown) => unknown };
  effect?: (fn: () => unknown, description?: string) => unknown;
}

export function apply(ctx: QaPresetContext): void {
  registerStudyTool(ctx, lessonReadTool());
}
