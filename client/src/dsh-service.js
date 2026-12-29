/**
 * 从 `apply(ctx)` 上取宿主服务：`ctx.get(name)` 优先，`ctx[name]` 兜底；取不到返回 null。
 */
export function hostService(ctx, name) {
  try {
    if (ctx && typeof ctx.get === 'function') {
      const got = ctx.get(name);
      if (got) return got;
    }
  } catch (error) { /* 服务不在或取值抛错：走兜底 */ }
  try { return (ctx && ctx[name]) || null; } catch (error) { return null; }
}
