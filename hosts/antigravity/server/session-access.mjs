// MCP 已经提供完整的 TeachingHost，所有路由共享本次服务实例。
export function sessionHost(ctx) { return ctx.teachingHost; }
export function sessionDirectory(ctx) { return sessionHost(ctx).directory; }
export { sessionHost as connectionHost, sessionHost as teachingHostFor };
