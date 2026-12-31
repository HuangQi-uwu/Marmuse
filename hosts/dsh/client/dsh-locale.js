import { hostService } from './dsh-service.js';

export function bindDshLocale(ctx, register) {
  const start = lctx => {
    const locale = hostService(lctx, 'locale') || hostService(ctx, 'locale');
    const owner = lctx && typeof lctx.effect === 'function' ? lctx : ctx;
    if (!locale?.register || !locale.bind || !owner?.effect) return;
    owner.effect(() => register(locale), 'marmuse: 阅读端字典');
  };
  // 不给 main 声明硬 locale 依赖：服务稍后到达时只重绘，不重挂。
  const optionalStart = (lctx) => {
    try { start(lctx); }
    catch (error) { console.warn('[marmuse] Reader locale unavailable: ' + String(error && error.message || error)); }
  };
  try {
    if (typeof ctx.inject === 'function') ctx.inject(['locale'], optionalStart);
    else optionalStart(ctx);
  } catch (error) { optionalStart(ctx); }
}
