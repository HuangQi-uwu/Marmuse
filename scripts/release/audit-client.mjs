// 生产包沿用零依赖构建。只在显式运行体积对照时加载 esbuild。
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildClientSource, collectModules } from '../build-client.mjs';

const list = text => text.split(',').map(name => name.trim()).filter(Boolean);

// 和打包器一样，阅读端只支持相对路径的具名静态导入，工厂直接调用 createPlugin。
export function unusedExports(modules) {
  const used = new Set(['hosts/dsh/client/entry.js:createPlugin', 'entry.js:createPlugin']);
  const declared = [];
  for (const { name, source } of modules) {
    for (const [, names, from] of source.matchAll(/^import\s*\{([^}]+)\}\s*from\s*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      for (const item of list(names)) used.add(path.posix.join(path.posix.dirname(name), from) + ':' + item);
    }
    for (const [, symbol, destructured] of source.matchAll(/^export\s+(?:async\s+)?(?:function|class|const|let|var)\s+(?:(\w+)|\{([^}]+)\})/gm)) {
      for (const item of list(symbol || destructured)) declared.push(name + ':' + item);
    }
  }
  return declared.filter(item => !used.has(item));
}

export function moduleReport(modules) {
  const incoming = new Map();
  for (const { name, deps } of modules) {
    for (const dep of new Set(deps)) {
      if (!incoming.has(dep)) incoming.set(dep, []);
      incoming.get(dep).push(name);
    }
  }
  return modules.map(({ name, source, deps }) => {
    const text = source.replaceAll('\r\n', '\n').trimEnd();
    return { name, lines: text.split('\n').length, bytes: Buffer.byteLength(text),
      imports: deps, consumers: incoming.get(name) || [] };
  }).sort((a, b) => b.bytes - a.bytes);
}

async function compare() {
  const { build } = await import('esbuild');
  const resolveDir = fileURLToPath(new URL('../../hosts/dsh/client/', import.meta.url));
  const sizes = [];
  for (const treeShaking of [false, true]) {
    const result = await build({
      stdin: { contents: "import {createPlugin} from './entry.js'; window.__marmuseExperiment = createPlugin();", resolveDir },
      bundle: true, treeShaking, write: false, format: 'iife',
    });
    sizes.push(result.outputFiles[0].contents.length);
  }
  return { off: sizes[0], on: sizes[1], saved: sizes[0] - sizes[1] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const modules = collectModules();
  const unused = unusedExports(modules);
  const report = moduleReport(modules);
  const bytes = Buffer.byteLength(buildClientSource());
  const shaking = await compare();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ bytes, shaking, unused, modules: report }, null, 2));
  } else {
    console.log('正式脚本字节数', bytes, '模块数', report.length, '内存构建对照', shaking);
    console.table(report.map(({ name, lines, bytes, imports, consumers }) =>
      ({ name, lines, bytes, imports: imports.length, consumers: consumers.length })));
    if (unused.length) console.error('未使用的导出', unused);
  }
  if (unused.length) process.exitCode = 1;
}
