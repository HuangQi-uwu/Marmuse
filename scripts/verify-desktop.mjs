// 核对最终归档中的入口、包标识与版本。构建目录可能含有未打进包的本地文件。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
const tar = process.platform === 'win32' ? 'tar.exe' : 'bsdtar';

function verify(archive, expectedName, manifest, required) {
  const run = (...args) => execFileSync(tar, args, { encoding: 'utf8' });
  const files = new Set(run('-tf', archive).trim().split(/\r?\n/));
  for (const file of [manifest, ...required]) assert.ok(files.has(file), archive + ' 缺少 ' + file);
  const info = JSON.parse(run('-xOf', archive, manifest));
  assert.equal(info.name, expectedName, archive + ' 插件名称不符');
  assert.equal(info.version, version, archive + ' 版本不符');
  for (const file of files) {
    assert.doesNotMatch(file, /(?:^|\/)(?:\.learning|node_modules|\.git|agy\.exe|reader-preferences\.json)(?:\/|$)/i);
  }
  console.log('已核验', archive, version);
}

verify('dist/' + name + '-' + version + '.tgz', name, 'package/package.json',
  ['package/bin/dsh-plugin.mjs', 'package/dist/client.js']);
verify('dist/Marmuse-Antigravity-' + version + '-preview.zip', 'marmuse', 'marmuse/plugin.json',
  ['marmuse/reader.html', 'marmuse/lib/host/reader.mjs', 'marmuse/mcp_config.json', 'README.txt']);
