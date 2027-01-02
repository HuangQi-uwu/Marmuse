import { checkHostInputs, checkPreviewFiles, previewSkills, previewReferences } from './desktop-boundaries.mjs';
import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { zipName } from './release/artifacts.mjs';
import { readdirSync, cpSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const desktop = process.argv[2] === '--desktop';
// 从空目录构建桌面包，避免混入本地调试目录中的其他文件。
using stage = desktop ? mkdtempDisposableSync(path.join(tmpdir(), 'marmuse-desktop-')) : null;
const out = desktop ? path.join(stage.path, 'marmuse') : '.build/antigravity';
const source = 'hosts/antigravity';
const katex = 'client/vendor/katex';
const read = file => readFileSync(file, 'utf8');
const version = process.argv[3] ?? JSON.parse(read('package.json')).version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Invalid Antigravity version.');
const shared = {
  bundle: true, minify: true, metafile: true, write: false,
  define: { MARMUSE_VERSION: JSON.stringify(version), 'process.env.NODE_ENV': '"production"' },
};
const [reader, server] = await Promise.all([
  build({ ...shared, entryPoints: [source + '/client/reader.js'], platform: 'browser',
    inject: [source + '/client/storage.js'] }),
  build({ ...shared, entryPoints: [source + '/server/server.mjs'], platform: 'node', format: 'esm',
    alias: { '#marmuse/sessions': './' + source + '/server/session-access.mjs' },
    banner: { js: 'import { createRequire } from "node:module";const require=createRequire(import.meta.url);' } }),
]);

for (const result of [reader, server]) checkHostInputs('antigravity', Object.keys(result.metafile.inputs));

const css = read(katex + '/katex.min.css').replace(/url\((fonts\/[\w-]+\.woff2)\)/g,
  (_, file) => 'url(data:font/woff2;base64,' + readFileSync(katex + '/' + file).toString('base64') + ')');
const script = (text, attr = '') => '<script' + attr + '>' + text.replace(/<\/script/gi, '<\\/script') + '</script>';
const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
  '<meta name="marmuse-acp" content="MARMUSE_ACP_ENABLED"><meta name="marmuse-view" content="MARMUSE_VIEW_TOKEN"><title>栖白</title><style>' + css +
  '</style></head><body><div id="root">正在打开栖白…</div>' + script(read(katex + '/katex.min.js'), ' data-mm-katex') +
  script(reader.outputFiles[0].text) + '</body></html>';
if (Buffer.byteLength(html) > 10 * 1024 * 1024) throw new Error('阅读器超出 MCP Apps 的 10 MiB 上限');

mkdirSync(out + '/lib/host', { recursive: true });
writeFileSync(out + '/reader.html', html);
writeFileSync(out + '/lib/host/reader.mjs', server.outputFiles[0].contents);
const plugin = JSON.parse(read(source + '/plugin.json'));
writeFileSync(out + '/plugin.json', JSON.stringify({ ...plugin, version, logo: 'icon.png' }, null, 2));
cpSync(source + '/mcp_config.json', out + '/mcp_config.json');
cpSync(source + '/NOTICE.md', out + '/NOTICE.md');
cpSync('docs/images/icon.png', out + '/icon.png');
for (const file of ['schemas', 'LICENSE', 'LICENSES', 'THIRD_PARTY_NOTICES.md', 'PROVENANCE.md']) {
  cpSync(file, out + '/' + file, { recursive: true });
}
for (const name of previewSkills) {
  const file = 'preset/skills/' + name + '/SKILL.md';
  cpSync(file, out + '/' + file);
}
for (const file of [...previewReferences, 'docs/规范/课件内容格式.md', katex + '/katex.min.js']) cpSync(file, out + '/' + file);
cpSync(katex + '/LICENSE', out + '/LICENSES/KaTeX.txt');
cpSync('lib/core/vendor/yaml-LICENSE.txt', out + '/LICENSES/yaml.txt');
for (const name of ['acorn', 'parse5', 'entities']) {
  cpSync('lib/workspace/vendor/' + name + '-LICENSE.txt', out + '/LICENSES/' + name + '.txt');
}
cpSync(katex + '/fonts/LICENSE', out + '/LICENSES/KaTeX-fonts.txt');

// 根据两个实际产物的依赖图携带运行时代码的许可。
const packages = new Set();
for (const result of [reader, server]) {
  for (const input of Object.keys(result.metafile.inputs)) {
    const name = input.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1];
    if (name) packages.add(name);
  }
}
for (const name of packages) {
  const dir = path.join('node_modules', name);
  const license = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE'].find(file => existsSync(path.join(dir, file)));
  if (!license) throw new Error('未找到依赖许可 ' + name);
  cpSync(path.join(dir, license), out + '/LICENSES/' + name.replace('/', '-') + '.txt');
}
if (desktop) {
  const archive = path.resolve(process.argv[4] ?? 'dist', zipName(version));
  mkdirSync(path.dirname(archive), { recursive: true });
  for (const file of ['Install.cmd', 'README.txt']) {
    writeFileSync(path.join(stage.path, file), read(source + '/' + file).replace(/\r?\n/g, '\r\n'));
  }
  const files = readdirSync(stage.path, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => path.relative(stage.path, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
  checkPreviewFiles(new Set(files));
  // 重试发布时，同一份源码应得到同一份 ZIP，避免打包时间和目录枚举顺序影响摘要。
  const entries = Object.fromEntries(files.sort().map(file => [file, readFileSync(path.join(stage.path, file))]));
  writeFileSync(archive, zipSync(entries, { mtime: new Date(2000, 0, 1), level: 6 }));
  console.log('已生成 Antigravity 桌面包', archive);
} else {
  console.log('栖白 Antigravity 插件已构建', out, Math.ceil(Buffer.byteLength(html) / 1024), 'KiB HTML');
}
