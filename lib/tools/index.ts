/* 插件入口在宿主层注册工作区监听，学习预设在自己的作用域内注册学习工具。
   registerMarmuse 保留同时注册两者的兼容行为。答疑工具由独立预设注册。 */

import { registerStudyTool } from './define.ts';

// 转出去给「往注册点加一行」的子系统与测试用：造工具、域词表、越权错误。
// （`registerStudyTool` 自己也在下面被用到，所以这里是 import + export 两件事。）
export { createAccess, DomainViolationError, matchesPattern } from '../guard/access.ts';
export { defineStudyTool, registerStudyTool, UNAVAILABLE_SCHEMA } from './define.ts';
export { DOMAINS } from '../guard/domains.ts';
export { probeModel } from '../core/model.ts';
export type { Domain } from '../guard/domains.ts';
export type { DomainAccess, Declaration } from '../guard/access.ts';
export type { StudyToolSpec, StudyRun, StudyDeclaration } from './define.ts';
export type { ModelCapability, Requirement, ServiceReader } from '../core/model.ts';
import type { ServiceReader } from '../core/model.ts';
import { workspaceContextTool } from './context.ts';
import {
  validateCurriculumTool, validateHandoffTool, validateLessonTool, validatePoolTool,
} from './validate.ts';
import { applyEmptyReasonsTool, renumberLessonsTool } from './rewrite.ts';
import { registerWatch } from '../watch/index.ts';
import { LESSON_READ_TOOL_NAME } from './lesson-read.ts';
import { learningMemoryTool } from './learning-memory.ts';

/** `ctx.inject(['tools'], …)` 给的那层上下文：只用得到这几个成员。 */
import type { ToolContext } from '../host/dsh-tools.ts';
export interface StudyPluginContext extends ServiceReader, ToolContext {}

/* ── 各子系统的注册函数 ────────────────────────────────────────────────── */

/** 工作区摘要（总控开场那一次调用）。 */
export function registerContextTools(ctx: StudyPluginContext): void {
  registerStudyTool(ctx, workspaceContextTool(ctx));
}

/** 四个校验器：数据层、内容层、图片库、交接门禁。 */
export function registerValidatorTools(ctx: StudyPluginContext): void {
  registerStudyTool(ctx, validateCurriculumTool());
  registerStudyTool(ctx, validateLessonTool());
  registerStudyTool(ctx, validatePoolTool());
  registerStudyTool(ctx, validateHandoffTool());
}

/** 两个改写工具：位次重排、无题理由。 */
export function registerRewriteTools(ctx: StudyPluginContext): void {
  registerStudyTool(ctx, renumberLessonsTool());
  registerStudyTool(ctx, applyEmptyReasonsTool());
}

// 工具名称直接传给模型 API。统一使用 marmuse_ 前缀，避免点号等不兼容字符。

export const STUDY_TOOL_NAMES = [
  'marmuse_workspace_context',
  'marmuse_validate_curriculum',
  'marmuse_validate_lesson',
  'marmuse_validate_pool',
  'marmuse_validate_handoff',
  'marmuse_renumber_lessons',
  'marmuse_apply_empty_reasons',
  'marmuse_learning_memory',
] as const;

// 答疑与学习工具分开注册。技能契约检查使用两份名称表的并集。
export const QA_TOOL_NAMES = [LESSON_READ_TOOL_NAME] as const;

/** 仅在当前学习预设的作用域注册工具。 */
export function registerMarmuseTools(ctx: StudyPluginContext): void {
  registerContextTools(ctx);
  registerValidatorTools(ctx);
  registerRewriteTools(ctx);
  registerStudyTool(ctx, learningMemoryTool());
}

/**
 * **宿主层**：注册进插件所在的 **profile 根**——进程级工作区文件监听
 * （工作区一变就往通知总线上发一条；推给打开的页面由 `lib/plugin/dsh-plugin.ts` 那条 SSE 路由负责）。
 */
export function registerMarmuseHost(ctx: StudyPluginContext): void {
  registerWatch(ctx);
}

/**
 * 兼容入口：宿主层 + agent 层一次挂完（既有测试与旧调用点用）。
 * 注册顺序按 `STUDY_TOOL_NAMES` 八个学习工具逐位对齐。
 */
export function registerMarmuse(ctx: StudyPluginContext): void {
  registerMarmuseHost(ctx);
  registerMarmuseTools(ctx);
}
