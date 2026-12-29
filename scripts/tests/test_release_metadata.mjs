// 私有构建在打包时按分支同步版本。公开发布另需匹配可达的版本标签。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const RELEASE_TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/;

function git(...args) {
  return spawnSync('git', args, { cwd: REPO, encoding: 'utf8', windowsHide: true });
}

test('清单和锁文件版本一致，公开包还需匹配最新版本标签', (t) => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  const { version } = pkg;
  const lock = JSON.parse(fs.readFileSync(path.join(REPO, 'package-lock.json'), 'utf8'));
  assert.equal(lock.name, pkg.name);
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].name, pkg.name);
  assert.equal(lock.packages[''].version, version);
  assert.match(version, VERSION, `package.json 的版本不是稳定的 x.y.z：${version}`);

  if (pkg.private === true) return;
  if (git('rev-parse', '--git-dir').status !== 0) {
    t.skip('不是 git 仓库（npm 安装副本），跳过 tag 比对');
    return;
  }
  const listed = git('tag', '--merged', 'HEAD', '--list', 'v*', '--sort=-version:refname');
  assert.equal(listed.status, 0, `读不到 git tag：${listed.stderr}`);
  const tags = listed.stdout.split('\n').map(line => line.trim()).filter(tag => RELEASE_TAG.test(tag));

  if (tags.length === 0) {
    // 本地浅克隆常常没有 tag；CI 的 checkout 配了 fetch-depth: 0，那里没有就是配置坏了。
    if (process.env.GITHUB_ACTIONS === 'true') {
      assert.fail('CI 里一个 v* tag 都读不到：检查 checkout 的 fetch-depth 是不是 0');
    }
    t.skip('本地读不到版本 tag（浅克隆常见），跳过比对');
    return;
  }
  assert.equal(tags[0], `v${version}`,
    `package.json（${version}）与最新可达 tag（${tags[0]}）不一致：元数据被回退过？`
    + '修法见 docs/使用/releasing.md，或从该 tag 取回 package.json 与 CHANGELOG 的那一段');
});
