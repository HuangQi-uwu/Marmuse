/* Marmuse 阅读端确定性零依赖打包器：将共享源码与 DSH 适配器拓扑合并为单文件经典脚本 `.build/dsh/client.js`。
   不依赖 node_modules/esbuild，保证本地与 CI 产出逐字节一致，且不夹带构建机绝对路径。 */
import fs from 'node:fs';
import { checkHostInputs } from './desktop-boundaries.mjs';
import { checkReaderContract } from './reader-contract.mjs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = ['client/src', 'hosts/dsh/client'];
const OUT_FILE = path.join(ROOT, '.build', 'dsh', 'client.js');

const IMPORT_STMT = /^\s*import\s+[\s\S]*?\s+from\s+['"](\.{1,2}\/[^'"]+)['"];\s*$/gm;
const EXPORT_DECL = /^export\s+(?=(?:async\s+)?function\b|class\b|const\b|let\b|var\b)/gm;
const EXPORT_LIST = /^\s*export\s*\{[^}]*\};\s*$/gm;

/** 从入口文件出发做 DFS 后序拓扑排序，成环或缺失立即报错。 */
export function collectModules(entryName = 'hosts/dsh/client/entry.js') {
  const ordered = [];
  const state = new Map(); // 0 = visiting, 1 = visited

  const visit = (name) => {
    if (state.get(name) === 1) return;
    if (state.get(name) === 0) throw new Error(`阅读端模块循环依赖：${name}`);
    state.set(name, 0);
    if (!SOURCES.some(dir => name.startsWith(dir + '/'))) throw new Error('DSH 阅读器越界导入 ' + name);
    const full = path.join(ROOT, name);
    if (!fs.existsSync(full)) throw new Error(`找不到阅读端源码模块：${name}`);
    const source = fs.readFileSync(full, 'utf8');
    const deps = [];
    for (const match of source.matchAll(IMPORT_STMT)) deps.push(path.posix.join(path.posix.dirname(name), match[1]));
    for (const dep of deps) visit(dep);
    state.set(name, 1);
    ordered.push({ name, source, deps });
  };

  visit(entryName);
  checkHostInputs('dsh', state.keys());
  const unused = SOURCES.flatMap(dir => fs.readdirSync(path.join(ROOT, dir), { recursive: true })
    .map(name => dir + '/' + name.replaceAll('\\', '/')))
    .filter(name => name.endsWith('.js') && !state.has(name));
  if (unused.length) throw new Error('阅读端入口未引用模块 ' + unused.join('、'));
  return ordered;
}

/** 组装单文件 `.build/dsh/client.js` 内容（纯内存，不落盘，供构建与测试对账共用）。 */
export function buildClientSource() {
  checkReaderContract();
  const modules = collectModules();
  const bodies = modules.map(({ name, source }) => {
    const cleaned = source
      .replace(/\r\n/g, '\n')
      .replace(IMPORT_STMT, '')
      .replace(EXPORT_DECL, '')
      .replace(EXPORT_LIST, '')
      .trim();
    return `/* ── ${name} ── */\n${cleaned}`;
  });

  const bundle = [
    '// Marmuse 阅读端构建产物（由 scripts/build-client.mjs 从共享阅读器和 DSH 适配器 生成，请勿手改）。',
    'window.__ModuleLoader__.load({',
    "  id: 'marmuse-local',",
    '  factory(require) {',
    bodies.join('\n\n'),
    '',
    '    return createPlugin();',
    '  },',
    '});',
    '',
  ].join('\n');

  // 编译期语法校验：确认生成的经典脚本无语法错误、无残留 ESM 语句
  new vm.Script(bundle, { filename: '.build/dsh/client.js' });
  if (/^\s*(?:import|export)\s|\bimport\.meta\b/m.test(bundle)) {
    throw new Error('.build/dsh/client.js 中残留了 ESM 语法，请检查 client/src/*.js');
  }
  return bundle;
}

export function buildClient() {
  const bundle = buildClientSource();
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, bundle, 'utf8');
  return { outFile: OUT_FILE, bytes: Buffer.byteLength(bundle, 'utf8') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { bytes } = buildClient();
  console.log(`Built .build/dsh/client.js (${bytes} bytes)`);
}
