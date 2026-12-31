import { workspaceConfig } from '../workspace/configuration.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';
import { toolHostFor } from '../host/dsh-tools.ts';
import type { ToolContext } from '../host/dsh-tools.ts';
import { createAccess, assertDeclaration } from '../guard/access.ts';
import type { Declaration, DomainAccess } from '../guard/access.ts';
import { unmetRequirement } from '../core/model.ts';
import type { Requirement, ServiceReader } from '../core/model.ts';
import { createWorkspaceVault } from '../guard/vault.ts';
import type { Vault } from '../guard/vault.ts';
import type { Domain } from '../guard/domains.ts';
import { validateAgainstSchema } from '../core/schema.ts';

export const DESCRIPTION_LIMIT = 120;

export type JsonSchema = Record<string, unknown>;

export interface ContentBlock {
  type: 'text';
  text: string;
}

export interface StudyDeclaration {
  reads: readonly Domain[];
  writes: Readonly<Partial<Record<Domain, readonly string[]>>>;
  requires: readonly Requirement[];
}

export interface ToolDefinitionLike {
  name: string;
  description: string;
  parameters: JsonSchema;
  output: {
    schema: JsonSchema;
    render(args: unknown, value: unknown): ContentBlock[];
  };
  execute(args: unknown, exec: ToolRunLike): Promise<unknown>;
  declaration: StudyDeclaration;
}

export interface ToolRunLike {
  signal?: AbortSignal;
  agent?: { id?: string };
}

export interface StudyRun {
  access: DomainAccess;
  vault: Vault;
  signal: AbortSignal | undefined;
  agent?: string;
}

export interface StudyToolSpec {
  name: string;
  description: string;
  parameters: JsonSchema;
  output: {
    schema: JsonSchema;
    render: (args: any, value: any) => ContentBlock[];
  };
  reads?: readonly Domain[];
  writes?: Readonly<Partial<Record<Domain, readonly string[]>>>;
  requires?: readonly Requirement[];
  execute: (args: any, run: StudyRun) => Promise<unknown>;
}

export const UNAVAILABLE_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    available: { type: 'boolean', const: false },
    reason: { type: 'string' },
  },
  required: ['available', 'reason'],
};

function unavailableBlock(value: unknown): ContentBlock[] | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  if (record.available !== false || typeof record.reason !== 'string') {
    return undefined;
  }
  // 降级回执只匹配显式标记的不可用结果
  return [
    {
      type: 'text',
      text: `这个工具这次没跑：${record.reason}。这不是失败——别的工具照常可用，阅读端仍能读。`,
    },
  ];
}

export function defineStudyTool(ctx: ServiceReader, spec: StudyToolSpec): ToolDefinitionLike {
  const { name, description, parameters } = spec;
  if (typeof description !== 'string' || description.trim().length === 0) {
    throw new Error(`工具「${name}」没有一句话说明——description 是模型唯一常驻看到的东西`);
  }
  if (description.includes('\n')) {
    throw new Error(`工具「${name}」的 description 里有换行：参数契约不进 system prompt，详细契约交给技能按需加载的参考文档`);
  }
  const codepoints = [...description].length;
  if (codepoints > DESCRIPTION_LIMIT) {
    throw new Error(`工具「${name}」的 description 有 ${codepoints} 个码点（上限 ${DESCRIPTION_LIMIT}）：常驻上下文里只有一句话，参数表请写进参考文档`);
  }

  const reads = spec.reads ?? [];
  const writes = spec.writes ?? {};
  const declaration: Declaration = { reads, writes };
  assertDeclaration(name, declaration);
  const requires = spec.requires ?? [];

  const originalOutput = spec.output;
  let output: ToolDefinitionLike['output'] = originalOutput;
  if (requires.length > 0) {
    output = {
      schema: { oneOf: [UNAVAILABLE_SCHEMA, originalOutput.schema] },
      render(args: unknown, value: unknown): ContentBlock[] {
        const block = unavailableBlock(value);
        if (block !== undefined) {
          return block;
        }
        return originalOutput.render(args, value);
      },
    };
  }

  const execute = async (rawArgs: unknown, exec: ToolRunLike): Promise<unknown> => {
    const args = rawArgs ?? {};
    const issues = validateAgainstSchema(args, parameters);
    if (issues.length > 0) {
      const detail = issues.slice(0, 5).map((issue) => issue.message).join('；');
      const total = issues.length > 5 ? `（共 ${issues.length} 条）` : '';
      throw new Error(`工具「${name}」的参数不合法：${detail}${total}`);
    }
    if (exec?.signal?.aborted) {
      throw new Error(`工具「${name}」已取消`);
    }
    const missing = unmetRequirement(ctx, requires);
    if (missing) {
      return missing;
    }

    // 工作区与访问控制每次调用重建
    const vault = createWorkspaceVault();
    const access = createAccess({ tool: name, declaration }, vault.load);
    const rawAgent = exec?.agent?.id;
    const agent = typeof rawAgent === 'string' && rawAgent.trim().length > 0 ? rawAgent : undefined;
    const run: StudyRun = {
      access,
      vault,
      signal: exec?.signal,
      ...(agent === undefined ? {} : { agent }),
    };
    const login = workspaceConfig().login;
    const workspace = login && resolveWorkspace();
    return workspace && login ? login.use(workspace, () => spec.execute(args, run)) : spec.execute(args, run);
  };

  return {
    name,
    description,
    parameters,
    output,
    execute,
    declaration: {
      reads: declaration.reads ?? [],
      writes: declaration.writes ?? {},
      requires,
    },
  };
}

export function registerStudyTool(ctx: ServiceReader & ToolContext, spec: StudyToolSpec): void {
  const host = toolHostFor(ctx);
  const definition = defineStudyTool(ctx, spec);
  host.register(spec.name, definition);
}
