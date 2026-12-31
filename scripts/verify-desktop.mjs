// 核对最终归档中的入口、包标识与版本。构建目录可能包含未打进包的本地文件。
import { checkPreviewFiles } from './desktop-boundaries.mjs';
import { CLIENT_ENTRY } from './release/release.mjs';
import { zipName } from './release/artifacts.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';

const source = JSON.parse(readFileSync('package.json', 'utf8'));
const directory = process.argv[2] ?? 'dist';
const version = process.argv[3] ?? source.version;
const name = process.argv[3] ? 'marmuse' : source.name;
const tgz = join(directory, name + '-' + version + '.tgz');
const zip = join(directory, zipName(version));

function checkFiles(files) {
  for (const file of files) {
    assert.doesNotMatch(file, /(?:^|\/)(?:\.learning|node_modules|\.git|agy\.exe|reader-preferences\.json)(?:\/|$)/i);
  }
}

const tar = (...args) => execFileSync(process.platform === 'win32' ? 'tar.exe' : 'tar', args, { encoding: 'utf8' });
const files = new Set(tar('-tf', tgz).trim().split(/\r?\n/));
checkFiles(files);
for (const file of ['package/bin/dsh-plugin.mjs', 'package/' + CLIENT_ENTRY, 'package/hosts/dsh/server/session-access.ts']) {
  assert.ok(files.has(file), tgz + ' 缺少 ' + file);
}
const info = JSON.parse(tar('-xOf', tgz, 'package/package.json'));
assert.equal(info.name, name);
assert.equal(info.version, version);
assert.equal(info.exports['./client'], './' + CLIENT_ENTRY);
assert.equal(info.imports['#marmuse/sessions'], './hosts/dsh/server/session-access.ts');
assert.ok(!info.scripts && !info.devDependencies && !info.dependencies, 'DSH 运行包不应包含开发配置或运行依赖');
for (const file of files) {
  assert.doesNotMatch(file, /^package\/(?:hosts\/(?!dsh\/server\/)|\.build\/(?!dsh\/client\.js$)|.*\/(?:reader\.html|reader\.mjs|mcp_config\.json)$)/);
}
console.log('已核验', tgz, version);

const entries = unzipSync(readFileSync(zip));
const paths = new Set(Object.keys(entries));
checkFiles(paths);
checkPreviewFiles(paths);
const plugin = JSON.parse(Buffer.from(entries['marmuse/plugin.json']).toString('utf8'));
assert.equal(plugin.name, 'marmuse');
assert.equal(plugin.version, version);
assert.ok(entries['marmuse/docs/规范/课件内容格式.md']?.length, 'ZIP 缺少课件规范或路径编码错误');
console.log('已核验', zip, version);
