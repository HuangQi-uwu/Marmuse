import { READER_ROUTES } from '../core/contracts.ts';
// 公式排版离线资源路由：GET /api/marmuse/math/*（随包 KaTeX dist，一文件一精确路由）。
import { readFile } from 'node:fs/promises';

import { mathAssetFile, mathAssetPath, mathAssets } from '../workspace/math.ts';
import { routeStates } from './http.ts';
import type { ConnectionContext, RouteContext } from './http.ts';

function handleMathAsset(rel: string, contentType: string): () => Promise<Response> {
  return async () => {
    const file = mathAssetFile(rel);
    if (!file) return new Response('not found', { status: 404 });
    return new Response(await readFile(file), {
      headers: { 'content-type': contentType, 'cache-control': 'no-store' },
    });
  };
}

export function registerMathRoute(ctx: RouteContext | null | undefined): void {
  if (!ctx || typeof ctx.inject !== 'function') return;
  const states = routeStates(ctx);
  states['公式资源路由'] = 'loading';
  ctx.inject(['connection'], (connectionCtx: ConnectionContext) => {
    const connection = connectionCtx?.connection;
    if (!connection?.fetch?.register || typeof connectionCtx.effect !== 'function') { states['公式资源路由'] = 'degraded'; return; }
    const assets = mathAssets();
    if (assets.length === 0) {
      states['公式资源路由'] = 'degraded';
      console.warn('Marmuse：包里的 KaTeX dist 不在（client/vendor/katex/），公式只能显示 TeX 原文。');
      return;
    }
    states['公式资源路由'] = 'ready';
    for (const asset of assets) {
      try {
        connectionCtx.effect(() => connection.fetch!.register({
          path: mathAssetPath(asset.rel),
          methods: [...READER_ROUTES.math.methods],
          requestBody: 'buffered',
          fetch: handleMathAsset(asset.rel, asset.contentType),
        }), `marmuse: 公式资源 ${asset.rel}`);
      } catch (error) {
        states['公式资源路由'] = 'degraded';
        console.warn(`Marmuse：公式资源路由没挂上（${asset.rel}）。${error instanceof Error ? error.message : String(error)}`);
      }
    }
  });
}
