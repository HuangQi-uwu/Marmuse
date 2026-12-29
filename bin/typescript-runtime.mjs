// Node 原生类型擦除拒绝 node_modules 中的 .ts；仅为本包 lib/ 下的 TS 源码接入显式擦除。
// 必须先加载本模块，再用动态 import 加载 TS，静态模块图会在钩子注册之前解析。
import { registerHooks, stripTypeScriptTypes } from 'node:module';

const library = new URL('../lib/', import.meta.url).href;

registerHooks({
  load(url, context, nextLoad) {
    if (!url.startsWith('file:')) return nextLoad(url, context);
    const file = new URL(url);
    file.search = '';
    file.hash = '';
    const ownLibrary = file.href.startsWith(library)
      && !file.href.slice(library.length).split('/').includes('node_modules');
    if (!file.pathname.endsWith('.ts') || !ownLibrary) {
      return nextLoad(url, context);
    }
    const loaded = nextLoad(url, { ...context, format: 'module' });
    return {
      ...loaded,
      format: 'module',
      source: stripTypeScriptTypes(Buffer.from(loaded.source).toString('utf8'), { sourceUrl: url }),
    };
  },
});
