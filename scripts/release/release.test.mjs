import test from 'node:test';
import { checksumFile, desktopArchives, readRelease, sha256, sumsName, zipName } from './artifacts.mjs';
import { checkHostInputs, checkPreviewFiles } from '../desktop-boundaries.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { assetDigests, verifyProvenance } from './provenance.mjs';
import { branchVersion } from './branch-version.mjs';
import { parseYaml } from '../../lib/core/yaml.ts';
const repository = 'example/marmuse';
process.env.MARMUSE_RELEASE_REPOSITORY = repository;
const { addChangelog, bumpVersion, mergedPullRequests, notesFromChangelog, registryVersion,
  releaseNotes, releasePlan, validatePack, verifyPublished, verifyPublishOrder, publishWaitSeconds,
  publicationPending, waitForPublished, CLIENT_ENTRY,
  ensureGithubRelease, withInstallationNotes, publicManifest, checkRegistry, ensureReleaseAsset } = await import('./release.mjs');

test('发布只接受手动触发，默认预览，无写入权限', () => {
  const workflow = parseYaml(readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8'), { blockScalars: true });
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
  assert.equal(workflow.on.workflow_dispatch.inputs.publish.default, false);
  assert.equal(workflow.permissions.contents, 'read');
  assert.equal(workflow.jobs.preview.permissions, undefined);
  assert.equal(workflow.jobs.release.if, 'inputs.publish');
  const { preview, release } = workflow.jobs;
  assert.equal(preview.needs, 'checks');
  assert.equal(preview.if, undefined);
  assert.equal(release.needs, 'preview');
  assert.equal(preview.outputs.sums, '${{ steps.build.outputs.sums }}');
  assert.equal(release.env.RELEASE_SUMS_SHA256, '${{ needs.preview.outputs.sums }}');
  const upload = preview.steps.find(step => step.uses?.startsWith('actions/upload-artifact@'));
  const download = release.steps.find(step => step.uses?.startsWith('actions/download-artifact@'));
  assert.equal(upload.with.name, download.with.name);
  assert.equal(download.with.path, '.preview');
  assert.deepEqual(upload.with.path.trim().split('\n'), [
    '.preview/marmuse-${{ steps.build.outputs.version }}.tgz',
    '.preview/Marmuse-Antigravity-${{ steps.build.outputs.version }}-preview.zip',
    '.preview/SHA256SUMS.txt',
  ]);
  assert.ok(preview.steps.some(step => step.run?.includes('npm ci')));
  assert.ok(preview.steps.some(step => step.id === 'build' && step.run.includes('release:preview')));
  assert.ok(preview.steps.some(step => step.run?.includes('test_antigravity.mjs')));
  assert.ok(release.steps.every(step => !/npm ci|run build|release:preview/.test(step.run ?? '')));
  assert.equal(workflow.jobs.release.permissions['id-token'], 'write');
});

test('local version follows a numeric branch without using release tags', () => {
  assert.equal(branchVersion('codex/0.995'), '0.995.0');
  assert.equal(branchVersion('release/0.0.15'), '0.0.15');
  assert.equal(branchVersion('beta/1.2.3'), '1.2.3');
  for (const invalid of ['main', 'codex/0.01', 'beta/1.2.x', 'codex/1.2.3.4', '']) {
    assert.throws(() => branchVersion(invalid));
  }
});
const name = 'marmuse-local';
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'marmuse-release-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => {
    const result = spawnSync('git', ['-c', 'user.name=Release test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('init', '-b', 'main');
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name, version: '0.1.1' }));
  git('add', 'package.json');
  git('commit', '-m', '最初版本');
  return { cwd, git, commit(file, message) {
    writeFileSync(join(cwd, file), message);
    git('add', file);
    git('commit', '-m', message);
    return git('rev-parse', 'HEAD');
  } };
}

test('stable patch/minor/major increments and rejects non-release inputs', () => {
  assert.equal(bumpVersion('0.1.1', 'patch'), '0.1.2');
  assert.equal(bumpVersion('0.1.9', 'minor'), '0.2.0');
  assert.equal(bumpVersion('0.9.9', 'major'), '1.0.0');
  for (const [version, bump] of [['1.2.3-beta', 'patch'], ['01.2.3', 'minor'], ['1.2.3', '$(echo danger)']]) {
    assert.throws(() => bumpVersion(version, bump));
  }
});

test('ordinary Chinese commits, full bodies and merged PRs survive changelog generation', () => {
  const notes = releaseNotes({ version: '0.1.2', baseTag: 'v0.1', date: '2026-09-23',
    commits: [{ sha: 'a'.repeat(40), subject: '修复学习模式 <script>', body: '保留详细说明\n第二行\n\n## 嵌入标题' }],
    pulls: [{ number: 4, title: '适配新版本 [DSH]' }] });
  assert.match(notes, /修复学习模式 &lt;script&gt;/);
  assert.match(notes, /第二行/);
  assert.match(notes, /compare\/v0\.1\.\.\.v0\.1\.2/);
  assert.match(notes, /pull\/4/);
  const previous = '# 更新记录\n\n## 手写记录\n\n原有文字\n';
  const changelog = addChangelog(previous, '0.1.2', notes);
  assert.ok(changelog.endsWith(previous.slice('# 更新记录\n\n'.length)));
  assert.equal(notesFromChangelog(changelog, '0.1.2'), notes.trim());
  assert.throws(() => addChangelog(changelog, '0.1.2', notes), /already contains/);
  assert.throws(() => addChangelog('## [0.1.2](url)\n', '0.1.2', notes), /already contains/);
});

test('first release includes history; v0.1 legacy tag bounds later release history', t => {
  const repo = fixture(t);
  const initial = repo.git('rev-parse', 'HEAD');
  const first = releasePlan(repo.cwd, initial, 'initial');
  assert.equal(first.commits.length, 1);
  assert.equal(first.version, '0.1.1');
  assert.throws(() => releasePlan(repo.cwd, initial, 'patch'), /Select initial/);
  repo.git('tag', 'v0.1');
  const source = repo.commit('feature.txt', '完善中文功能\n\n保留普通提交的多行说明');
  assert.throws(() => releasePlan(repo.cwd, source, 'initial'), /previous release/);
  repo.git('tag', 'not-a-release');
  const plan = releasePlan(repo.cwd, source, 'patch');
  assert.equal(plan.version, '0.1.2');
  assert.equal(plan.baseTag, 'v0.1');
  assert.equal(plan.commits.length, 1);
  assert.match(plan.commits[0].body, /多行说明/);
  assert.throws(() => releasePlan(repo.cwd, initial, 'patch'), /No commits/);
});

test('re-running the same source resumes only a matching annotated release tag', t => {
  const repo = fixture(t);
  repo.git('tag', 'v0.1');
  const source = repo.commit('change.txt', '兼容新版');
  const plan = releasePlan(repo.cwd, source, 'patch');
  writeFileSync(join(repo.cwd, 'package.json'), JSON.stringify({ name, version: plan.version }));
  repo.git('add', 'package.json');
  repo.git('commit', '-m', 'chore(release): v0.1.2');
  const { commits, retry, ...metadata } = plan;
  repo.git('tag', '-a', plan.tag, '-m', `Marmuse release metadata\n${JSON.stringify(metadata)}`);
  const resumed = releasePlan(repo.cwd, source, 'patch');
  assert.equal(resumed.retry, true);
  assert.equal(resumed.commit, repo.git('rev-parse', 'HEAD'));
  repo.git('tag', '-d', plan.tag);
  repo.git('tag', plan.tag);
  assert.throws(() => releasePlan(repo.cwd, source, 'patch'), /not created by this workflow/);
});

test('a tagged release cannot smuggle untested source changes into a retry', t => {
  const repo = fixture(t);
  const source = repo.git('rev-parse', 'HEAD');
  const plan = releasePlan(repo.cwd, source, 'initial');
  repo.commit('unexpected.mjs', 'untested source');
  repo.git('tag', '-a', plan.tag, '-m', `Marmuse release metadata\n${JSON.stringify(plan)}`);
  assert.throws(() => releasePlan(repo.cwd, source, 'initial'), /outside release metadata/);
});

test('merged PR lookup paginates and deduplicates, excluding unmerged or other-base PRs', async () => {
  const pr = (number, more = {}) => ({ number, merged_at: '2026-09-23', base: { ref: 'main', repo: { full_name: repository } }, ...more });
  const called = [];
  const pulls = await mergedPullRequests([{ sha: 'a' }, { sha: 'b' }], async path => {
    called.push(path);
    if (path.includes('/a/') && path.endsWith('page=1')) return Array.from({ length: 100 }, () => pr(4));
    return [pr(5), pr(6, { merged_at: null }), pr(7, { base: { ref: 'develop', repo: { full_name: repository } } })];
  });
  assert.deepEqual(pulls.map(pr => pr.number).sort(), [4, 5]);
  assert.ok(called.some(path => path.includes('/a/') && path.endsWith('page=2')));
});

test('npm status distinguishes unpublished from registry failure and immutable content conflicts', async () => {
  assert.equal(await registryVersion('0.1.2', async () => ({ status: 404 })), null);
  await assert.rejects(registryVersion('0.1.2', async () => ({ status: 503, ok: false })), /unknown/);
  const remote = { name: 'marmuse', version: '0.1.2', dist: { integrity: 'sha512-matching' } };
  const pack = { version: '0.1.2', integrity: 'sha512-matching' };
  verifyPublished(remote, pack);
  assert.throws(() => verifyPublished(remote, { ...pack, integrity: 'sha512-other' }), /different contents/);
  verifyPublishOrder('0.1.2', { version: '0.1.1' });
  assert.throws(() => verifyPublishOrder('0.1.2', { version: '0.1.3' }), /refusing to replace/);
  assert.throws(() => verifyPublishOrder('0.1.2', { version: '1.0.0-beta' }), /not a stable version/);
});

// 模拟发布成功后注册表延迟显示新版本的情况。
test('npm publication waiting tolerates delayed registry visibility and reports the waiting window', async t => {
  t.after(() => { delete process.env.RELEASE_NPM_WAIT_SECONDS; });
  const remote = { name: 'marmuse', version: '2.0.2', dist: { integrity: 'sha512-matching' } };
  let clock = 0;
  const sleep = async ms => { clock += ms; };
  const now = () => clock;

  // 迟到 55 分钟的包：窗口够长就能等到，且前几分钟是密轮询。
  const slow = [];
  const found = await waitForPublished('2.0.2', {
    totalMs: 3600_000, sleep, now,
    request: async () => {
      slow.push(clock);
      return clock >= 3300_000 ? { status: 200, ok: true, json: async () => remote } : { status: 404 };
    },
  });
  assert.equal(found.remote, remote);
  assert.equal(found.attempts, slow.length);
  assert.ok(found.elapsed >= 3300_000 && found.elapsed <= 3600_000);
  assert.ok(slow.filter(at => at <= 60_000).length > 10, '前 60 秒应多次查询');

  // 窗口内始终没出现：返回 null 而不是抛错，调用方据此给出可诊断的现场。
  const missing = await waitForPublished('2.0.2', { totalMs: 60_000, sleep, now, request: async () => ({ status: 404 }) });
  assert.equal(missing.remote, null);
  assert.ok(missing.elapsed <= 60_000);
  const message = publicationPending('2.0.2', { ...missing, status: 0 });
  assert.match(message, /registry\.npmjs\.org\/marmuse\/2\.0\.2/);
  assert.match(message, /队列/);
  assert.match(message, /RELEASE_NPM_WAIT_SECONDS/);

  process.env.RELEASE_NPM_WAIT_SECONDS = '120';
  assert.equal(publishWaitSeconds(), 120);
  process.env.RELEASE_NPM_WAIT_SECONDS = 'soon';
  assert.throws(() => publishWaitSeconds(), /RELEASE_NPM_WAIT_SECONDS/);
});

// 正式包里的客户端产物：exports["./client"] → .build/dsh/client.js。
const labFiles = ['templates/lab/README.md', 'templates/lab/0000-示例/任务单.md',
  'templates/lab/0000-示例/作答/任务1.txt', 'templates/lab/0000-示例/探针/样本.txt',
  'templates/lab/solutions/0000-示例/参考解说明.md', 'templates/lab/solutions/0000-示例/作答/任务1.txt'];
test('来源摘要忽略文件顺序及文本换行，拒绝遗漏字体和未经复核的资源替换', t => {
  const root = mkdtempSync(join(tmpdir(), 'marmuse-provenance-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'docs/images'), { recursive: true });
  mkdirSync(join(root, 'client/vendor/katex/fonts'), { recursive: true });
  const icon = 'docs/images/icon.png';
  const css = 'client/vendor/katex/katex.min.css';
  const font = 'client/vendor/katex/fonts/sample.woff2';
  const paths = [icon, css, font];
  writeFileSync(join(root, icon), Buffer.from([0, 127, 255]));
  writeFileSync(join(root, css), 'a\nb');
  writeFileSync(join(root, font), Buffer.from([255, 13, 10]));
  const hashes = assetDigests(root, paths);
  const record = 'icon sha256 ' + hashes.icon + '\nkatex sha256 ' + hashes.katex;
  writeFileSync(join(root, 'PROVENANCE.md'), record);
  writeFileSync(join(root, css), 'a\r\nb');
  verifyProvenance(root, [...paths].reverse());
  assert.throws(() => verifyProvenance(root, [icon, css]), /katex/);
  writeFileSync(join(root, font), Buffer.from([255, 10]));
  assert.throws(() => verifyProvenance(root, paths), /katex/);
  writeFileSync(join(root, icon), Buffer.from([0, 127, 254]));
  assert.throws(() => verifyProvenance(root, paths), /icon/);
});

const notices = [
  'LICENSE', 'THIRD_PARTY_NOTICES.md', 'PROVENANCE.md',
  'LICENSES/DeepSeek-Harness.txt', 'LICENSES/StudyMate.txt',
  'lib/core/vendor/yaml-LICENSE.txt', 'lib/core/vendor/yaml.mjs',
  'client/vendor/katex/LICENSE', 'client/vendor/katex/fonts/LICENSE',
];
const guides = ['README.md', 'docs/images/architecture.png', 'docs/使用/安装.md', 'docs/使用/使用说明.md', 'docs/使用/课程包.md', 'docs/使用/releasing.md'];
const tarballFiles = [...notices, ...guides, 'package.json', 'cordis.patch.yml', CLIENT_ENTRY,
  'hosts/dsh/server/dsh-plugin.ts', 'hosts/dsh/server/dsh-session.ts', 'hosts/dsh/server/session-access.ts',
  'hosts/dsh/server/dsh-tools.ts', 'bin/marmuse.mjs',
  'bin/dsh-plugin.mjs', 'bin/typescript-runtime.mjs', 'bin/learning-preset.mjs', 'bin/qa-preset.mjs',
  'lib/workspace/install.mjs', 'lib/workspace/notices.mjs',
  'locale/en.json', 'locale/zh.json', 'docs/images/icon.png',
  'preset/learning/agent.cordis.yml', 'preset/qa/agent.cordis.yml', 'lib/workspace/preset.ts', 'preset/skills/learning-system/SKILL.md',
  'schemas/subject.json', 'templates/MEMORY.yaml', ...labFiles, 'docs/规范/文件归属.md'];
const tarballPack = () => ({ name, version: '0.1.2', files: tarballFiles.map(path => ({ path })) });

// package.json 的 files 是「打包清单」，validatePack 的白名单是「发放清单」——两张表分开维护，
test('every package.json files pattern passes the tarball allowlist', () => {
  const patterns = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).files;
  assert.ok(patterns.length > 0);
  const sample = pattern => {
    if (pattern.endsWith('/**')) return `${pattern.slice(0, -3)}/probe/probe.md`;
    if (pattern.includes('*')) return pattern.replace('*', 'probe');
    return pattern;
  };
  // 基线 = 已知的必需项，加上每个模式的一份样本（同一路径去重）。
  // 不再往夹具上**再拼一份**样本：那样「files 加了白名单没认的目录」不会红，
  // 「必需项真缺了」也会被糊过去。
  const paths = new Set(tarballPack().files.map(file => file.path));
  for (const pattern of patterns) paths.add(sample(pattern));
  validatePack({ ...tarballPack(), files: [...paths].map(path => ({ path })) });
  // 客户端入口必须登记进 files。
  for (const file of [CLIENT_ENTRY]) {
    assert.ok(patterns.includes(file), `package.json files 漏了 ${file}`);
  }
});

test('tarball inspection rejects personal workspace, credentials and incomplete payloads', () => {
  const pack = tarballPack();
  validatePack(pack);
  for (const path of ['lib/workspace/skill-compat.mjs', 'lib/../workspace/private', 'docs/Feedback_private/internal.md', 'templates/.learning/profile.json', 'lib/marmuse-config.yaml', 'templates/x.marmuse.tgz', 'lib/a.pem', 'docs/adr/old.md', 'docs/使用/草稿.md', 'workspace/我的科目/private.md', '.npmrc', 'templates/.env', 'scripts/release/release.mjs', '迁移前的 Python 渲染脚本']) {
    assert.throws(() => validatePack({ ...pack, files: [...pack.files, { path }] }), /Unexpected or private/);
  }
  assert.throws(() => validatePack({ ...pack, files: pack.files.filter(file => !file.path.startsWith('schemas/')) }), /missing schemas/);
  // 插件页的标题/简介/详情来自 locale/：整层丢了是**静默**退回包名与 README，所以前缀与基线 en 都要认。
  assert.throws(() => validatePack({ ...pack, files: pack.files.filter(file => !file.path.startsWith('locale/')) }), /missing locale/);
  for (const required of ['locale/en.json', 'locale/zh.json', 'docs/images/icon.png']) {
    assert.throws(() => validatePack({ ...pack, files: pack.files.filter(file => file.path !== required) }),
      error => error.message === `npm tarball is missing ${required}.`);
  }
  for (const required of [...notices, ...guides, ...labFiles, 'cordis.patch.yml', 'hosts/dsh/server/dsh-plugin.ts']) {
    assert.throws(() => validatePack({ ...pack, files: pack.files.filter(file => file.path !== required) }),
      error => error.message === `npm tarball is missing ${required}.`);
  }
});

test('the DSH client ships and retired artifacts are rejected', () => {
  const pack = tarballPack();
  assert.throws(() => validatePack({ ...pack, files: pack.files.filter(entry => entry.path !== CLIENT_ENTRY) }), /missing \.build\/dsh\/client\.js/);
  for (const path of ['.build/dsh/client.js.map', 'dist/client.notes.js', 'dist/client-notices.txt',
    'lib/host/antigravity.ts', 'lib/host/agy/session.ts', 'lib/notes/store.ts', 'bin/openai-plugin.mjs', 'bin/antigravity-plugin.mjs',
    'hosts/antigravity/server/server.mjs', '.build/antigravity/reader.html', 'hosts/dsh/client/entry.js',
    'openai/marmuse/.codex-plugin/plugin.json', 'antigravity/marmuse/plugin.json']) {
    assert.throws(() => validatePack({ ...pack, files: [...pack.files, { path }] }), /Unexpected or private/, path);
  }
});

test('release CLI refuses local runs before touching repository, building or contacting registries', () => {
  const before = readFileSync(new URL('../../package.json', import.meta.url));
  // 换上会留下痕迹的 npm 垫片：发布路径一旦在拒绝之前就构建客户端，这里就看得到。
  const shims = mkdtempSync(join(tmpdir(), 'marmuse-release-shim-'));
  const calls = join(shims, 'calls.txt');
  writeFileSync(join(shims, 'npm'), `#!/bin/sh\necho "$@" >> '${calls}'\nexit 0\n`, { mode: 0o755 });
  writeFileSync(join(shims, 'npm.cmd'), `@echo off\r\necho %*>> "${calls}"\r\nexit /b 0\r\n`);
  const key = Object.keys(process.env).find(name => name.toLowerCase() === 'path') || 'PATH';
  const env = { ...process.env, GITHUB_ACTIONS: 'false', [key]: `${shims}${process.platform === 'win32' ? ';' : ':'}${process.env[key]}` };
  try {
    const result = spawnSync(process.execPath, ['scripts/release/release.mjs', 'prepare'], { encoding: 'utf8', env });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /only allowed/);
    assert.equal(existsSync(calls), false, '本地运行不许触发任何 npm 调用（包括 build:client）');
  } finally {
    rmSync(shims, { recursive: true, force: true });
  }
  assert.deepEqual(readFileSync(new URL('../../package.json', import.meta.url)), before);
});

test('the real npm pack call always builds the client first: build, then pack --ignore-scripts', () => {
  const source = readFileSync(new URL('./release.mjs', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('export function packPackage('));
  const build = body.indexOf('build(execute);');
  const pack = body.indexOf("execute('npm', ['pack', '--json', '--ignore-scripts'");
  assert.ok(build >= 0, 'packPackage 必须自己构建客户端产物');
  assert.ok(pack > build, '构建必须在 npm pack 之前，且同一段里紧挨着');
  const packageInfo = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(packageInfo.exports['./client'], './.build/dsh/client.js');
  assert.ok(packageInfo.files.includes(CLIENT_ENTRY));
  assert.equal(packageInfo.dependencies, undefined);
});

test('prepare verifies the downloaded archives before creating release refs', () => {
  const source = readFileSync(new URL('./release.mjs', import.meta.url), 'utf8');
  const prepare = source.slice(source.indexOf('async function prepare()'), source.indexOf('export async function registryVersion'));
  assert.ok(prepare.includes('readRelease('));
  assert.ok(!prepare.includes('packPackage('));
  assert.ok(prepare.indexOf('readRelease(') < prepare.indexOf("'commit'"));
  assert.ok(prepare.indexOf('readRelease(') < prepare.indexOf("'tag'"));
});

test('release installation instructions pin the DSH package version', () => {
  const body = withInstallationNotes('更新', '2.0.0');
  assert.match(body, /dsh plugin --profile web add marmuse@2\.0\.0/);
  assert.match(body, /marmuse-2\.0\.0\.tgz/);
  assert.ok(body.includes(zipName('2.0.0')));
  assert.ok(body.includes(sumsName));
  assert.equal(withInstallationNotes(body, '2.0.0'), body);
});

test('GitHub release creation and retry update only missing installation information', async () => {
  const release = { id: 12, tag_name: 'v0.2.0', draft: false, prerelease: false };
  const state = { tag: 'v0.2.0', version: '0.2.0', commit: 'a'.repeat(40) };
  const calls = [];
  const created = await ensureGithubRelease(state, '版本说明', async (path, options) => {
    calls.push([path, options]);
    if (path.includes('/tags/')) return null;
    assert.equal(options.body.target_commitish, state.commit);
    assert.equal(options.body.make_latest, 'legacy');
    return { ...release, body: options.body.body };
  });
  assert.deepEqual(calls.map(([path]) => path), ['/releases/tags/v0.2.0', '/releases']);
  calls.length = 0;
  await ensureGithubRelease(state, '版本说明', async (path, options) => {
    calls.push([path, options]);
    return created;
  });
  assert.equal(calls.length, 1);
  await ensureGithubRelease(state, '版本说明', async (path, options) => {
    if (path.includes('/tags/')) return { ...release, body: '已有的手工说明' };
    assert.equal(path, '/releases/12');
    assert.equal(options.method, 'PATCH');
    assert.deepEqual(Object.keys(options.body), ['body']);
    assert.match(options.body.body, /^已有的手工说明/);
    return { ...release, body: options.body.body };
  });
  await assert.rejects(ensureGithubRelease(state, '版本说明', async () => ({ ...release, draft: true })), /expected stable release/);
});

test('私有包及来源不符的包在发布前阻断', async () => {
  const { assertPublishable } = await import('./release.mjs');
  const pkg = { name: 'marmuse', repository: { url: 'git+https://github.com/example/marmuse.git' } };
  assert.throws(() => assertPublishable({ ...pkg, private: true }), /Private/);
  assert.throws(() => assertPublishable({ name: pkg.name }), /repository/);
  assert.doesNotThrow(() => assertPublishable(pkg));
});

test('构建分发清单保留本地私有包，且只允许配置的 GitHub 仓库', () => {
  const source = { name, private: true, version: '0.1.0', scripts: { prepack: 'local' },
    repository: { type: 'git', url: 'https://github.com/example/marmuse.git' } };
  const pkg = publicManifest(source, '0.1.1');
  assert.equal(pkg.name, 'marmuse');
  assert.equal(pkg.version, '0.1.1');
  assert.equal(pkg.private, undefined);
  assert.equal(pkg.scripts, undefined);
  assert.equal(source.name, 'marmuse-local');
  assert.equal(source.private, true);
  assert.equal(source.version, '0.1.0');
  assert.throws(() => publicManifest({ ...source, private: false }, '0.1.1'), /private/);
  assert.throws(() => publicManifest({ ...source, repository: { url: 'https://github.com/other/repo.git' } }, '0.1.1'), /repository/);
});

test('首版必须先用 2FA 发布同一份预览包，后续版本允许由工作流发布', async () => {
  const pack = { version: '0.1.0', integrity: 'sha512-same' };
  const remote = { name: 'marmuse', version: pack.version, dist: { integrity: pack.integrity } };
  await assert.rejects(checkRegistry(pack, true, async () => null), /2FA/);
  assert.equal(await checkRegistry(pack, true, async () => remote), remote);
  await assert.rejects(checkRegistry({ ...pack, integrity: 'different' }, true, async () => remote), /different contents/);
  assert.equal(await checkRegistry(pack, false, async () => null), null);
});

function previewFiles(t) {
  const directory = mkdtempSync(join(tmpdir(), 'marmuse-build-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const version = '0.2.0';
  writeFileSync(join(directory, 'marmuse-0.2.0.tgz'), 'tarball');
  writeFileSync(join(directory, zipName(version)), 'zip');
  const sums = checksumFile(desktopArchives(directory, version));
  writeFileSync(join(directory, sumsName), sums);
  return { directory, version, digest: sha256(sums) };
}

test('只接受同一版本的两个归档和构建任务给出的校验值', t => {
  const { directory, version, digest } = previewFiles(t);
  const load = () => readRelease(directory, version, digest);
  const { pack, assets } = load();
  assert.equal(pack.file, join(directory, 'marmuse-0.2.0.tgz'));
  assert.equal(pack.integrity, 'sha512-' + createHash('sha512').update('tarball').digest('base64'));
  assert.deepEqual(assets.map(a => a.name), ['marmuse-0.2.0.tgz', zipName(version), sumsName]);
  assert.equal(assets[2].bytes.toString(), sha256('tarball') + '  marmuse-0.2.0.tgz\n' +
    sha256('zip') + '  Marmuse-Antigravity-0.2.0-preview.zip\n');
  assert.throws(() => readRelease(directory, '0.2.1', digest), /ENOENT/);
  assert.throws(() => readRelease(directory, version, undefined), /checksum file/);
  for (const asset of assets) {
    const file = join(directory, asset.name);
    writeFileSync(file, 'changed');
    assert.throws(load, /archives differ|checksum file/);
    writeFileSync(file, asset.bytes);
  }
  rmSync(join(directory, zipName(version)));
  assert.throws(load, /ENOENT/);
});

test('GitHub 逐个核验三份附件，重试只补缺失文件，拒绝同名冲突', async t => {
  const { directory, version, digest } = previewFiles(t);
  const { assets } = readRelease(directory, version, digest);
  const release = { id: 12, assets: [] };
  const calls = [];
  const upload = async (url, options) => {
    const target = new URL(url);
    const name = target.searchParams.get('name');
    assert.equal(target.origin + target.pathname, 'https://uploads.github.com/repos/example/marmuse/releases/12/assets');
    assert.equal(options.method, 'POST');
    assert.equal(options.body, assets.find(item => item.name === name).bytes);
    calls.push([name, options.headers['Content-Type']]);
    return { ok: true, json: async () => ({ name, state: 'uploaded', digest: 'sha256:' + sha256(options.body) }) };
  };
  release.assets.push(await ensureReleaseAsset(release, assets[0], upload));
  for (const asset of assets) await ensureReleaseAsset(release, asset, upload);
  assert.deepEqual(calls, [['marmuse-0.2.0.tgz', 'application/gzip'], [zipName(version), 'application/zip'], [sumsName, 'text/plain']]);
  await assert.rejects(ensureReleaseAsset(release, { ...assets[0], bytes: Buffer.from('other') }, assert.fail), /Conflicting/);
  await assert.rejects(ensureReleaseAsset(release, assets[1], async () => ({
    ok: true, json: async () => ({ name: assets[1].name, state: 'uploaded', digest: 'wrong' }),
  })), /verification failed/);
});

test('双端打包拒绝跨宿主依赖和伪装在资源目录中的运行代码', () => {
  checkHostInputs('antigravity', ['client/src/app.js', 'lib/host/session.ts', 'hosts/antigravity/server/teaching.mjs']);
  checkHostInputs('dsh', ['hosts/dsh/client/entry.js', 'client/src/app.js']);
  for (const file of ['hosts/dsh/server/dsh-session.ts', 'hosts/dsh/client/entry.js', 'node_modules/@deepseek-ai/schemastery/index.js']) {
    assert.throws(() => checkHostInputs('antigravity', [file]), /其他宿主/);
  }
  for (const file of ['hosts/antigravity/client/reader.js', 'node_modules/@modelcontextprotocol/core/index.js']) {
    assert.throws(() => checkHostInputs('dsh', [file]), /其他宿主/);
  }
  for (const file of ['marmuse/hosts/dsh/server/dsh-plugin.ts', 'marmuse/cordis.patch.yml',
    'marmuse/schemas/dsh.js', 'marmuse/preset/qa/agent.cordis.yml', 'marmuse/bin/agy.exe', 'marmuse/.learning/config.json']) {
    assert.throws(() => checkPreviewFiles(new Set([file])), /额外文件/);
  }
});
