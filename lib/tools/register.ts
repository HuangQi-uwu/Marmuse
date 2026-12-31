import { defineStudyTool, type StudyToolSpec } from './define.ts';
import { toolHostFor, type ToolContext } from '#marmuse/tools';
import type { ServiceReader } from '../core/model.ts';

export function registerStudyTool(ctx: ServiceReader & ToolContext, spec: StudyToolSpec): void {
  const host = toolHostFor(ctx);
  const definition = defineStudyTool(ctx, spec);
  host.register(spec.name, definition);
}
