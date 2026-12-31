// 兼容既有服务注入。其他宿主直接提供 teachingHost，无需模拟预设表与模型注册表。
import { createDshSessions } from './dsh-session.ts';
import type { SessionServices } from './dsh-session.ts';
import type { TeachingHost } from '../../../lib/host/contracts.ts';
export interface HostContext {
  teachingHost?: TeachingHost;
  get?: (name: string) => unknown;
  agentPresets?: unknown;
}
export function sessionHost(ctx: HostContext, agents?: SessionServices['agents']): TeachingHost {
  return providedHost(ctx) ?? createDshSessions(hostServicesFor(ctx, agents));
}
function hostServicesFor(ctx: HostContext, agents?: SessionServices['agents']): SessionServices {
  return {
    agentPresets: (ctx.agentPresets ?? ctx.get?.('agentPresets')) as SessionServices['agentPresets'],
    agents: agents ?? ctx.get?.('agents') as SessionServices['agents'],
    sessionTitle: ctx.get?.('sessionTitle') as SessionServices['sessionTitle'],
    agentDefaultModel: ctx.get?.('agentDefaultModel') as SessionServices['agentDefaultModel'],
    llm: ctx.get?.('llm'),
  };
}

function providedHost(ctx: HostContext) {
  // DSH 的服务代理会拒绝读取任何未声明的注入名。
  return Object.hasOwn(ctx, 'teachingHost') ? ctx.teachingHost : undefined;
}

export function sessionDirectory(ctx: HostContext) {
  const host = providedHost(ctx);
  if (host) return host.directory ?? {};
  return {
    get agents() { return ctx.get?.('agents'); },
    get query() { return ctx.get?.('sessionQuery'); },
    get registry() { return ctx.get?.('workspaceRegistry'); },
  };
}

export function connectionHost(root: HostContext, child: HostContext) {
  return providedHost(root) ?? sessionHost({
    agentPresets: root.agentPresets ?? root.get?.('agentPresets'),
    get: name => child.get?.(name),
  });
}

export function teachingHostFor(deps: SessionServices & { teachingHost?: TeachingHost }) {
  return providedHost(deps) ?? createDshSessions(deps);
}

export type { AskAgents, AskAgentHandle, AskDefaultModel, AskPresetRegistry, AskSessionTitle } from './dsh-session.ts';
