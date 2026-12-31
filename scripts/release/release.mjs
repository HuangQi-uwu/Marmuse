import { checksumFile, desktopArchives, readRelease, sha256, sumsName, zipName } from './artifacts.mjs';
import { privatePath } from './privacy.mjs';
import { verifyProvenance } from './provenance.mjs';
import { requiredNotices, verifyNotices } from '../../lib/workspace/notices.mjs';
import { removeTreeSync } from '../../lib/workspace/fs-remove.mjs';
// No runtime dependencies; mutations are restricted to the upstream manual CI run.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const REPOSITORY = process.env.MARMUSE_RELEASE_REPOSITORY || 'HuangQi-uwu/Marmuse';
const LOCAL_PACKAGE = 'marmuse-local';
const PACKAGE = 'marmuse';
const REGISTRY = 'https://registry.npmjs.org/';
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const RELEASE_TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/;
const TAG_MARKER = 'Marmuse release metadata\n';
const INSTALLATION_START = '<!-- marmuse-installation -->';
const INSTALLATION_END = '<!-- /marmuse-installation -->';
const GITHUB_RELEASE_BODY_LIMIT = 125_000;
const STATE = () => join(process.env.RUNNER_TEMP || tmpdir(), 'marmuse-release-state.json');

function command(name, args, { cwd = process.cwd(), input, allowFailure = false } = {}) {
  // npm run 提供实际 CLI 路径，在 Windows 上无需通过 cmd.exe 启动 npm.cmd。
  if (name === 'npm' && process.env.npm_execpath) {
    args = [process.env.npm_execpath, ...args];
    name = process.execPath;
  }
  const result = spawnSync(name, args, { cwd, input, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (!allowFailure && (result.error || result.status !== 0)) {
    throw new Error(`${name} ${args[0]} failed: ${result.error?.message || result.stderr || result.stdout}`);
  }
  return result;
}
function git(args, cwd) { return command('git', args, { cwd }).stdout.trimEnd(); }
function optionalGit(args, cwd) {
  const result = command('git', args, { cwd, allowFailure: true });
  return result.status === 0 ? result.stdout.trimEnd() : null;
}
function jsonFile(file) { return JSON.parse(readFileSync(file, 'utf8')); }
function writeJson(file, data) { writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`); }
function summary(text) {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
}

export function bumpVersion(version, bump) {
  if (!VERSION.test(version) || !['patch', 'minor', 'major'].includes(bump)) throw new Error('Expected a stable x.y.z version and patch/minor/major.');
  const parts = version.split('.').map(BigInt);
  const index = { major: 0, minor: 1, patch: 2 }[bump];
  parts[index] += 1n;
  for (let i = index + 1; i < 3; i++) parts[i] = 0n;
  return parts.join('.');
}

function markdown(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\`*_[\]#]/g, '\\$&');
}

export function releaseNotes({ version, baseTag, commits, pulls, date, repository = REPOSITORY }) {
  const url = `https://github.com/${repository}`;
  const lines = [`## [${version}](${url}/releases/tag/v${version}) - ${date}`, ''];
  if (pulls.length) {
    lines.push('### 已合并的 Pull Request', '');
    for (const pr of [...pulls].sort((a, b) => a.number - b.number)) {
      lines.push(`- ${markdown(pr.title)} ([#${pr.number}](${url}/pull/${pr.number}))`);
    }
    lines.push('');
  }
  lines.push('### 所有提交', '');
  for (const commit of commits) {
    lines.push(`- ${markdown(commit.subject)} ([${commit.sha.slice(0, 7)}](${url}/commit/${commit.sha}))`);
    if (commit.body.trim()) lines.push('', ...commit.body.trim().split(/\r?\n/).map(line => `  > ${markdown(line)}`), '');
  }
  lines.push('', baseTag ? `[完整比较](${url}/compare/${baseTag}...v${version})` : '首次生成更新记录，包含当前版本之前的全部仓库提交。');
  return `${lines.join('\n').trim()}\n`;
}

export function addChangelog(previous, version, notes) {
  const marker = `<!-- marmuse-release:v${version} -->`;
  if (previous.includes(marker) || new RegExp(`^## \\[?${version.replaceAll('.', '\\.')}[\\] \\(]`, 'm').test(previous)) {
    throw new Error(`CHANGELOG already contains ${version}.`);
  }
  const block = `${marker}\n${notes.trim()}\n<!-- /marmuse-release:v${version} -->\n\n`;
  if (!previous.trim()) return `# 更新记录\n\n${block}`;
  const heading = previous.match(/^# [^\r\n]+\r?\n(?:\r?\n)?/);
  return heading ? `${heading[0]}${block}${previous.slice(heading[0].length)}` : `${block}${previous}`;
}

export function notesFromChangelog(changelog, version) {
  const start = `<!-- marmuse-release:v${version} -->\n`;
  const end = `<!-- /marmuse-release:v${version} -->`;
  const offset = changelog.indexOf(start);
  const finish = changelog.indexOf(end, offset + start.length);
  if (offset < 0 || finish < 0) throw new Error(`Missing release notes for ${version}.`);
  return changelog.slice(offset + start.length, finish).trim();
}

export function releasePlan(cwd, source, bump) {
  if (!/^[0-9a-f]{40}$/.test(source)) throw new Error('Expected an exact source commit SHA.');
  const pkg = JSON.parse(git(['show', `${source}:package.json`], cwd));
  if (pkg.name !== LOCAL_PACKAGE || !VERSION.test(pkg.version)) throw new Error('Unexpected source package.');
  const version = bump === 'initial' ? pkg.version : bumpVersion(pkg.version, bump);
  const tag = `v${version}`;
  const existing = optionalGit(['rev-parse', '--verify', `refs/tags/${tag}^{commit}`], cwd);
  if (existing) {
    const annotation = git(['for-each-ref', '--format=%(contents)', `refs/tags/${tag}`], cwd);
    if (!annotation.startsWith(TAG_MARKER)) throw new Error(`${tag} already exists and was not created by this workflow.`);
    const metadata = JSON.parse(annotation.slice(TAG_MARKER.length));
    if (metadata.repository !== REPOSITORY || metadata.source !== source || metadata.bump !== bump || metadata.version !== version) {
      throw new Error(`${tag} belongs to a different release. Refusing to overwrite it.`);
    }
    if (git(['rev-parse', `${existing}^`], cwd) !== source) throw new Error(`${tag} is not based on the tested source commit.`);
    const changed = git(['diff-tree', '--no-commit-id', '--name-only', '-r', existing], cwd).split('\n');
    if (changed.some(file => !['package.json', 'CHANGELOG.md', 'package-lock.json', 'npm-shrinkwrap.json'].includes(file))) {
      throw new Error(`${tag} changes files outside release metadata.`);
    }
    const taggedPackage = JSON.parse(git(['show', `${existing}:package.json`], cwd));
    if (taggedPackage.name !== LOCAL_PACKAGE || taggedPackage.version !== version) throw new Error(`${tag} has an unexpected package version.`);
    return { ...metadata, tag, commit: existing, retry: true };
  }
  const baseTag = git(['tag', '--merged', source, '--list', 'v*', '--sort=-version:refname'], cwd)
    .split('\n').find(value => RELEASE_TAG.test(value)) || null;
  if (baseTag && bump === 'initial') throw new Error('Initial release requires a repository without a previous release.');
  if (!baseTag && bump !== 'initial') throw new Error('Select initial for the first release.');
  if (baseTag && git(['rev-parse', `${baseTag}^{commit}`], cwd) === source) throw new Error('No commits since the latest release.');
  if (baseTag && VERSION.test(baseTag.slice(1)) && baseTag !== `v${pkg.version}`) {
    throw new Error(`package.json (${pkg.version}) and latest release (${baseTag}) disagree.`);
  }
  if (baseTag) {
    const previous = baseTag.slice(1).split('.').map(BigInt);
    if (previous.length === 2) previous.push(0n); // Historical tag v0.1 predates npm 0.1.1.
    const current = pkg.version.split('.').map(BigInt);
    const difference = current.map((value, i) => value - previous[i]).find(value => value !== 0n);
    if (difference < 0n) throw new Error(`package.json (${pkg.version}) is behind the latest release (${baseTag}).`);
  }
  const range = baseTag ? `${baseTag}..${source}` : source;
  const commits = git(['rev-list', '--reverse', range], cwd).split('\n').filter(Boolean).map(sha => {
    const [subject, ...body] = git(['show', '-s', '--format=%s%n%b', sha], cwd).split('\n');
    return { sha, subject, body: body.join('\n') };
  });
  if (!commits.length) throw new Error('No commits to release.');
  return { repository: REPOSITORY, source, bump, version, tag, baseTag, commits, retry: false };
}

async function github(path, { method = 'GET', body, missing = false } = {}) {
  const response = await fetch(`https://api.github.com/repos/${REPOSITORY}${path}`, {
    method, headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000),
  });
  if (missing && response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub ${method} ${path}: HTTP ${response.status} ${await response.text()}`);
  return response.json();
}

export async function mergedPullRequests(commits, request = github) {
  const found = new Map();
  // GitHub's commit association endpoint also handles squash and rebase merges.
  for (let offset = 0; offset < commits.length; offset += 4) {
    await Promise.all(commits.slice(offset, offset + 4).map(async ({ sha }) => {
      for (let page = 1; ; page++) {
        const rows = await request(`/commits/${sha}/pulls?per_page=100&page=${page}`);
        for (const pr of rows) {
          if (pr.merged_at && pr.base?.ref === 'main' && pr.base?.repo?.full_name === REPOSITORY) found.set(pr.number, pr);
        }
        if (rows.length < 100) break;
      }
    }));
  }
  return [...found.values()];
}

function requireWorkflow() {
  if (REPOSITORY !== 'HuangQi-uwu/Marmuse' || process.env.RELEASE_PUBLISH !== 'true' ||
      process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      process.env.GITHUB_REPOSITORY !== REPOSITORY || process.env.GITHUB_REF !== 'refs/heads/main') {
    throw new Error('Publishing is only allowed from the upstream main workflow_dispatch run.');
  }
  if (!process.env.GH_TOKEN) throw new Error('Missing the workflow GitHub token.');
}

// 正式客户端入口由 build:client 从阅读端源码生成。
export const CLIENT_ENTRY = '.build/dsh/client.js';

/**
 * `npm pack --json` 的载荷。npm 11 及以前打出来是**数组**，npm 12 起改成**以包名为键的对象**：
 * 两处按数组取下标的地方（`test_bundle.mjs` 与 `packPackage()`）都会拿到 `undefined`，
 * 于是本地在 npm 12 上门禁必红、发布脚本抛 `Cannot read properties of undefined`。
 *
 * 我们一次只打一个包，所以两种形状取到的都是那唯一一项；认不出来的形状直接报错——
 * 打包校验宁可红，也不能拿 `undefined` 当成「校验过了」。
 */
export function packEntry(stdout) {
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch (error) {
    throw new Error(`npm pack --json 的输出不是 JSON：${error.message || error}`);
  }
  const entries = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' ? Object.values(parsed) : null;
  if (!entries || entries.length !== 1 || !entries[0] || typeof entries[0] !== 'object') {
    throw new Error(`npm pack --json 的形状认不出来（npm 11 是数组，npm 12 起是以包名为键的对象）：${String(stdout).slice(0, 200)}`);
  }
  return entries[0];
}

export function validateDistribution(pack, root = process.cwd(), name = LOCAL_PACKAGE) {
  validatePack(pack, name);
  verifyNotices(root);
  verifyProvenance(root, pack.files.map(file => file.path));
  const pkg = jsonFile(join(root, 'package.json'));
  if (pkg.name !== pack.name || pkg.version !== pack.version || pkg.license !== 'MIT') {
    throw new Error('插件名称、版本或许可与分发配置不一致');
  }
  if (pkg.exports?.['./client'] !== './' + CLIENT_ENTRY ||
      pkg.imports?.['#marmuse/sessions'] !== './hosts/dsh/server/session-access.ts' ||
      pkg.imports?.['#marmuse/tools'] !== './hosts/dsh/server/dsh-tools.ts') {
    throw new Error('DSH 阅读器或会话适配器入口不匹配');
  }
  if (pkg.bin?.marmuse || pkg.dsh?.bundle?.patch !== './cordis.patch.yml' || pkg.exports?.['.'] !== './bin/dsh-plugin.mjs'
      || pkg.exports?.['./learning-preset'] !== './bin/learning-preset.mjs' || pkg.exports?.['./qa-preset'] !== './bin/qa-preset.mjs') {
    throw new Error('栖白仅支持 DSH 原生插件入口');
  }
  for (const { path } of pack.files) {
    if (!/^(\.build|hosts|lib|locale|preset|templates|bin)\//.test(path)) continue;
    const text = readFileSync(join(root, path), 'utf8');
    if (/bin\/marmuse\.mjs install|--mode standalone|StudyMate 工作台|企鹅三段|牛津金框|普林斯顿几何|岩波腰封|剑桥双线|斯普林格侧柱/.test(text)) {
      throw new Error('存在过期的安装或展示文案：' + path);
    }
  }
}


// README 同时用于源码仓和安装后的插件详情，使用指南必须随包提供。
const userGuides = [
  'docs/使用/安装.md', 'docs/使用/使用说明.md', 'docs/使用/课程包.md', 'docs/使用/releasing.md',
];

export function validatePack(pack, name = LOCAL_PACKAGE) {
  if (pack.name !== name || !VERSION.test(pack.version)) throw new Error('Unexpected npm package identity.');
  const files = pack.files.map(file => file.path);
  // npm 可能自动包含根目录的 README、LICENSE 和 COPYING 文件，校验时允许这些文件。
  const allowed = /^(?:package\.json|cordis\.patch\.yml|CHANGELOG\.md|PROVENANCE\.md|README(?:\.[^/]*)?|LICEN[CS]E(?:\.[^/]*)?|COPYING(?:\.[^/]*)?|locale\/[^/]+\.json|\.build\/dsh\/client\.js|client\/vendor\/katex\/.+|bin\/[^/]+\.mjs|hosts\/dsh\/server\/[\w-]+\.ts|lib\/.+|preset\/(?:learning|qa|skills)\/.+|schemas\/[^/]+\.json|templates\/.+|docs\/README\.md|docs\/规范\/(?:文件归属|Agent交接协议|课件内容格式)\.md|docs\/images\/[^/]+\.(?:png|webp))$/u;
  for (const file of files) {
    if (/^lib\/(?:[^/]+\/)*(?:antigravity(?:[-./]|$)|agy(?:[-./]|$)|mcp_config\.json$)/i.test(file)
        || file === 'lib/workspace/skill-compat.mjs' || file.split('/').includes('..') || privatePath(file)
        || (!allowed.test(file) && !requiredNotices.includes(file) && !userGuides.includes(file)) || /^(?:lib\/notes\/|bin\/(?:openai-|antigravity-|zip\.mjs$))/.test(file) || /(^|\/)(?:\.env(?:\..*)?|\.npmrc|\.git|node_modules|__pycache__|\.DS_Store|[^/]+\.pyc)(\/|$)/.test(file)) {
      throw new Error(`Unexpected or private file in npm tarball: ${file}.`);
    }
  }
  for (const required of [...requiredNotices, ...userGuides, 'README.md', 'PROVENANCE.md', 'cordis.patch.yml', CLIENT_ENTRY, 'hosts/dsh/server/dsh-plugin.ts',
    'hosts/dsh/server/dsh-session.ts', 'hosts/dsh/server/session-access.ts', 'hosts/dsh/server/dsh-tools.ts', 'bin/marmuse.mjs',
    'bin/dsh-plugin.mjs', 'bin/typescript-runtime.mjs', 'bin/learning-preset.mjs', 'bin/qa-preset.mjs',
    'lib/workspace/install.mjs', 'lib/workspace/notices.mjs', 'lib/workspace/preset.ts', 'locale/en.json', 'locale/zh.json', 'docs/images/icon.png', 'docs/images/architecture.png', 'preset/learning/agent.cordis.yml', 'preset/qa/agent.cordis.yml', 'preset/skills/learning-system/SKILL.md']) {
    if (!files.includes(required)) throw new Error(`npm tarball is missing ${required}.`);
  }
  for (const prefix of ['schemas/', 'templates/', 'docs/', 'locale/']) if (!files.some(file => file.startsWith(prefix))) throw new Error(`npm tarball is missing ${prefix}.`);
  // 手动实验需要完整的示例目录，单查 templates/ 前缀发现不了任务单或参考解缺失。
  for (const required of ['templates/lab/README.md', 'templates/lab/0000-示例/任务单.md',
    'templates/lab/0000-示例/作答/任务1.txt', 'templates/lab/0000-示例/探针/样本.txt',
    'templates/lab/solutions/0000-示例/参考解说明.md', 'templates/lab/solutions/0000-示例/作答/任务1.txt']) {
    if (!files.includes(required)) throw new Error(`npm tarball is missing ${required}.`);
  }
}

/** 生成 npm 包的客户端入口。 */
export function buildClient(execute = command) {
  execute('npm', ['run', '--silent', 'build:client']);
}

// 只在分发副本中切换 DSH 包名。插件行、预设 ID、用户配置与书库路径不变。
const bundleFiles = [
  'cordis.patch.yml', CLIENT_ENTRY, 'lib/workspace/preset.ts',
  'preset/learning/agent.cordis.yml', 'preset/qa/agent.cordis.yml',
];

function runtimeManifest(source) {
  const { scripts, devDependencies, ...manifest } = source;
  return manifest;
}

export function publicManifest(source, version) {
  if (source.name !== LOCAL_PACKAGE || source.private !== true || !VERSION.test(version)) {
    throw new Error('Expected a private marmuse-local source and a stable release version.');
  }
  const pkg = { ...runtimeManifest(source), name: PACKAGE, version };
  delete pkg.private;
  pkg.repository = { ...pkg.repository, url: pkg.repository.url.replace(/^https:/, 'git+https:') };
  assertPublishable(pkg);
  return pkg;
}

export function packPackage({ version, local = false, build = buildClient, execute = command } = {}) {
  // --ignore-scripts 跳过了 prepack，因此先构建，避免打入旧的客户端。
  build(execute);
  const directory = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'marmuse-pack-'));
  const stage = join(directory, 'package');
  const list = packEntry(execute('npm', ['pack', '--json', '--ignore-scripts', '--dry-run', '--offline']).stdout);
  validateDistribution(list);
  const source = jsonFile('package.json');
  const manifest = local ? runtimeManifest(source) : publicManifest(source, version ?? list.version);
  for (const { path } of list.files) {
    const target = join(stage, path);
    mkdirSync(dirname(target), { recursive: true });
    if (path === 'package.json') {
      writeJson(target, manifest);
    } else if (!local && bundleFiles.includes(path)) {
      const text = readFileSync(path, 'utf8');
      if (!text.includes(LOCAL_PACKAGE)) throw new Error('Missing local bundle reference in ' + path);
      writeFileSync(target, text.replaceAll(LOCAL_PACKAGE, PACKAGE));
    } else {
      copyFileSync(path, target);
    }
  }
  const pack = packEntry(execute('npm', ['pack', '--json', '--ignore-scripts', '--offline',
    '--pack-destination', directory], { cwd: stage }).stdout);
  validateDistribution(pack, stage, manifest.name);
  const packed = new Set(pack.files.map(entry => entry.path));
  if (list.files.some(entry => !packed.has(entry.path))) throw new Error('Package lost files during staging.');
  if (pack.filename !== `${manifest.name}-${manifest.version}.tgz`) throw new Error('Unexpected tarball filename.');
  const file = join(directory, pack.filename);
  const integrity = `sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}`;
  if (integrity !== pack.integrity) throw new Error('Packed tarball does not match npm integrity.');
  return { ...pack, file, directory };
}

function preview(bump, local = false) {
  const current = jsonFile('package.json').version;
  // 离线试算不用同步标签。云端按完整的标签历史检查版本和重试归属。
  const version = !bump ? current : process.env.GITHUB_ACTIONS === 'true'
    ? releasePlan(process.cwd(), git(['rev-parse', 'HEAD']), bump).version
    : bump === 'initial' ? current : bumpVersion(current, bump);
  const pack = packPackage({ version, local });
  const out = resolve(local ? 'dist' : '.preview');
  try {
    mkdirSync(out, { recursive: true });
    if (local) {
      copyFileSync(pack.file, join(out, pack.filename));
      console.log('已生成 DSH 本地包', pack.filename);
      return;
    }
    // 两个宿主只构建一次。先验证暂存目录中的实际归档，再将它们交给 Actions。
    command(process.execPath, ['scripts/build-antigravity.mjs', '--desktop', version, pack.directory]);
    command(process.execPath, ['scripts/verify-desktop.mjs', pack.directory, version]);
    const archives = desktopArchives(pack.directory, version);
    const sums = checksumFile(archives);
    for (const { file, name } of archives) copyFileSync(file, join(out, name));
    writeFileSync(join(out, sumsName), sums);
    const digest = sha256(sums);
    const { pack: verified } = readRelease(out, version, digest);
    if (verified.integrity !== pack.integrity) throw new Error('DSH tarball changed after packing.');
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nsums=${digest}\n`);
    }
    summary(`已核验 **v${version}** 的两个安装包。\n\n\`\`\`text\n${sums}\`\`\``);
  } finally {
    removeTreeSync(pack.directory);
  }
}

export function withInstallationNotes(body, version) {
  const installation = `${INSTALLATION_START}\n### 安装与更新\n\n` +
    `在 DSH 插件管理器中按 npm 包名安装 \`${PACKAGE}\`，后续在插件管理器中升级。\n\n` +
    `命令行安装本版：\n\n\`\`\`sh\ndsh plugin --profile web add ${PACKAGE}@${version}\n\`\`\`\n\n` +
    `也可下载附件 \`${PACKAGE}-${version}.tgz\`，解压后从 DSH 本地安装入口选择 package 目录。\n\n` +
    `两种方式任选一种。切换来源前先移除原插件，保留书库，安装后完全退出并重启 DSH。\n\n` +
    `**Antigravity 桌面预览版（Windows）** 请下载 \`${zipName(version)}\`，完整解压后按 README.txt 安装。升级前先停用栖白，更新后重新启用，无需退出 Antigravity。\n\n` +
    `两个安装包的 SHA-256 摘要见附件 \`${sumsName}\`。\n${INSTALLATION_END}`;
  const start = body.indexOf(INSTALLATION_START);
  const end = body.indexOf(INSTALLATION_END);
  if (start < 0 && end < 0) return `${body.trim()}\n\n${installation}\n`;
  if (start < 0 || end < start) throw new Error('GitHub release installation notes have incomplete markers.');
  return body.slice(0, start) + installation + body.slice(end + INSTALLATION_END.length);
}

function githubReleaseBody(notes, version) {
  const body = withInstallationNotes(notes, version);
  if (body.length <= GITHUB_RELEASE_BODY_LIMIT) return body;
  // Keep full commit bodies in CHANGELOG; GitHub limits the complete API body,
  // including installation instructions. Summarize at section boundaries only.
  const notice = `本页因 GitHub 正文长度限制省略部分详情，请查看[完整更新记录](https://github.com/${REPOSITORY}/blob/v${version}/CHANGELOG.md)。`;
  const compact = notes.split('\n').filter(line => !line.startsWith('  > ')).join('\n');
  const commits = compact.indexOf('\n### 所有提交\n');
  const overview = commits < 0 ? `## ${version}` : compact.slice(0, commits).trim();
  for (const summary of [compact, overview, `## ${version}`]) {
    const candidate = withInstallationNotes(`${summary.trim()}\n\n${notice}`, version);
    if (candidate.length <= GITHUB_RELEASE_BODY_LIMIT) return candidate;
  }
  throw new Error('GitHub release installation information exceeds the body limit.');
}

export async function ensureGithubRelease(state, notes, request = github) {
  let release = await request(`/releases/tags/${state.tag}`, { missing: true });
  if (!release) {
    return request('/releases', { method: 'POST', body: {
      tag_name: state.tag, target_commitish: state.commit, name: state.tag, make_latest: 'legacy',
      body: githubReleaseBody(notes, state.version), draft: false, prerelease: false,
    } });
  }
  if (release.draft || release.prerelease || release.tag_name !== state.tag) {
    throw new Error(`GitHub ${state.tag} is not the expected stable release; inspect it before retrying.`);
  }
  const body = githubReleaseBody(release.body || notes, state.version);
  if (body !== release.body) {
    release = await request(`/releases/${release.id}`, { method: 'PATCH', body: { body } });
  }
  return release;
}

export function assertPublishable(pkg) {
  if (pkg.private) throw new Error('Private package: public release is disabled.');
  if (!REPOSITORY || pkg.name !== PACKAGE || pkg.repository?.url !== 'git+https://github.com/' + REPOSITORY + '.git') {
    throw new Error('Check package name and repository.url before publishing with provenance.');
  }
}

// 首次发布由维护者用 2FA 上传云端预览包。只有内容一致才生成首个标签。
export async function checkRegistry(pack, initial, lookup = registryVersion) {
  const remote = await lookup(pack.version);
  if (remote) verifyPublished(remote, pack);
  else if (initial) throw new Error('First publish the exact preview tarball to npm with 2FA, then run initial again.');
  if (!remote) verifyPublishOrder(pack.version, await lookup('latest'));
  return remote;
}

async function prepare() {
  requireWorkflow();
  if (git(['status', '--porcelain'])) throw new Error('Release checkout must be clean.');
  git(['fetch', 'origin', 'main', '--tags']);
  const plan = releasePlan(process.cwd(), process.env.GITHUB_SHA, process.env.RELEASE_BUMP);
  const digest = process.env.RELEASE_SUMS_SHA256;
  const { pack } = readRelease(resolve('.preview'), plan.version, digest);
  if (plan.retry) {
    if (optionalGit(['merge-base', '--is-ancestor', plan.commit, 'origin/main']) === null) throw new Error('Existing release commit is not on origin/main.');
    git(['checkout', '--detach', plan.commit]);
  } else {
    if (git(['rev-parse', 'origin/main']) !== plan.source) throw new Error('main advanced during checks. Start a new release from the latest main.');
    git(['checkout', '--detach', plan.source]);
    const pulls = await mergedPullRequests(plan.commits);
    const notes = releaseNotes({ ...plan, pulls, date: new Date().toISOString().slice(0, 10) });
    const previous = existsSync('CHANGELOG.md') ? readFileSync('CHANGELOG.md', 'utf8') : '';
    writeFileSync('CHANGELOG.md', addChangelog(previous, plan.version, notes));
    const files = ['package.json', 'CHANGELOG.md'];
    const pkg = jsonFile('package.json');
    pkg.version = plan.version;
    writeJson('package.json', pkg);
    for (const file of ['package-lock.json', 'npm-shrinkwrap.json']) {
      if (!existsSync(file)) continue;
      const lock = jsonFile(file);
      lock.version = plan.version;
      if (lock.packages?.['']) lock.packages[''].version = plan.version;
      writeJson(file, lock);
      files.push(file);
    }
    await checkRegistry(pack, plan.bump === 'initial');
    git(['add', '--', ...files]);
    const identity = ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com'];
    git([...identity, 'commit', '-m', `chore(release): ${plan.tag}`]);
    const { commits, retry, ...metadata } = plan;
    const messageFile = join(process.env.RUNNER_TEMP || tmpdir(), 'marmuse-tag-message.txt');
    writeFileSync(messageFile, `${TAG_MARKER}${JSON.stringify(metadata)}\n`);
    git([...identity, 'tag', '-a', plan.tag, '-F', messageFile]);
    // A concurrent main update or branch protection rejects both refs; never force.
    git(['push', '--atomic', 'origin', 'HEAD:refs/heads/main', `refs/tags/${plan.tag}`]);
    plan.commit = git(['rev-parse', 'HEAD']);
  }
  writeJson(STATE(), { version: plan.version, tag: plan.tag, commit: plan.commit, source: plan.source,
    digest, initial: plan.bump === 'initial' });
  summary(`Prepared **${plan.tag}** at \`${plan.commit}\`${plan.retry ? ' (resuming an existing release)' : ''}.`);
}

export async function registryVersion(version, request = fetch) {
  const url = `${REGISTRY}${encodeURIComponent(PACKAGE)}/${encodeURIComponent(version)}`;
  const response = await request(url, {
    headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`npm registry returned HTTP ${response.status} for ${url}; publication status is unknown.`);
  return response.json();
}

export function verifyPublished(remote, pack) {
  if (remote.name !== PACKAGE || remote.version !== pack.version || remote.dist?.integrity !== pack.integrity) {
    throw new Error(`${PACKAGE}@${pack.version} already exists with different contents. It cannot be overwritten.`);
  }
}

/** npm 发布成功后，注册表可能延迟显示新版本。默认等待 30 分钟，
 *  可通过 RELEASE_NPM_WAIT_SECONDS 调整等待时间。 */
export function publishWaitSeconds() {
  const seconds = Number(process.env.RELEASE_NPM_WAIT_SECONDS ?? 1800);
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('RELEASE_NPM_WAIT_SECONDS must be a non-negative number of seconds.');
  return seconds;
}

/** 等 npm registry 出现某个版本；窗口内没出现返回 remote: null，由调用方决定怎么报。
 * 节奏从密到疏：多数发布一分钟内可见，少数慢的走 15/30 秒轮询，把请求数压下来。
 */
export async function waitForPublished(version, { request = fetch, totalMs = publishWaitSeconds() * 1000, sleep, now = Date.now } = {}) {
  const wait = sleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const started = now();
  let attempts = 0;
  for (;;) {
    attempts++;
    const remote = await registryVersion(version, request);
    const elapsed = now() - started;
    if (remote) return { remote, attempts, elapsed };
    const pause = attempts <= 30 ? 5000 : attempts <= 60 ? 10_000 : attempts <= 180 ? 15_000 : 30_000;
    if (elapsed + pause > totalMs) return { remote: null, attempts, elapsed };
    await wait(pause);
  }
}

/** 发布已发出、registry 里却还没出现时的现场说明：包可能仍在 npm 队列里。 */
export function publicationPending(version, { status, attempts, elapsed }) {
  return `${PACKAGE}@${version} 在 ${Math.round(elapsed / 1000)} 秒（${attempts} 次查询）内没有出现在 registry 上（npm publish 退出码 ${status}）。`
    + `npm 对大包是异步入库，这个版本可能仍在 npm 队列里：先看 ${REGISTRY}${PACKAGE}/${version}，出现了就重跑本任务补齐 GitHub Release；`
    + '确实没有再用 `RELEASE_NPM_WAIT_SECONDS` 加长等待窗口重跑。';
}

export function verifyPublishOrder(version, latest) {
  if (!latest) return;
  if (!VERSION.test(latest.version)) throw new Error('npm latest is not a stable version; inspect dist-tags before publishing.');
  const current = version.split('.').map(BigInt);
  const previous = latest.version.split('.').map(BigInt);
  const difference = current.map((value, i) => value - previous[i]).find(value => value !== 0n);
  if (difference < 0n) throw new Error(`npm latest is already ${latest.version}; refusing to replace it with older ${version}.`);
}

export async function ensureReleaseAsset(release, { name: filename, type, bytes }, request = fetch) {
  const digest = 'sha256:' + sha256(bytes);
  const existing = release.assets.find(asset => asset.name === filename);
  if (existing) {
    if (existing.state !== 'uploaded' || existing.digest !== digest) throw new Error('Conflicting GitHub asset: ' + filename);
    return existing;
  }
  const url = `https://uploads.github.com/repos/${REPOSITORY}/releases/${release.id}/assets?name=${encodeURIComponent(filename)}`;
  const response = await request(url, {
    method: 'POST', body: bytes, signal: AbortSignal.timeout(90_000),
    headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, 'Content-Type': type,
      Accept: 'application/vnd.github+json' },
  });
  if (!response.ok) throw new Error('GitHub asset upload failed: HTTP ' + response.status);
  const asset = await response.json();
  if (asset.name !== filename || asset.state !== 'uploaded' || asset.digest !== digest) throw new Error('GitHub asset verification failed.');
  return asset;
}

async function publish() {
  requireWorkflow();
  const state = jsonFile(STATE());
  if (state.source !== process.env.GITHUB_SHA || git(['rev-parse', 'HEAD']) !== state.commit || git(['rev-parse', `${state.tag}^{commit}`]) !== state.commit) {
    throw new Error('Release state, checkout and tag do not agree.');
  }
  if (state.digest !== process.env.RELEASE_SUMS_SHA256) throw new Error('Release build changed.');
  const { pack, assets } = readRelease(resolve('.preview'), state.version, state.digest);
  let remote = await checkRegistry(pack, state.initial);
  if (!remote) {
    const result = command('npm', ['publish', pack.file, '--access', 'public', '--provenance', '--ignore-scripts', '--registry', REGISTRY], { allowFailure: true });
    process.stdout.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
    if (result.status !== 0 && /\b(?:EPRIVATE|E401|E403|ENEEDAUTH|EOTP|EUSAGE)\b/.test(result.stderr || '')) {
      throw new Error('npm rejected publication. Check package visibility and registry authorization.');
    }
    // npm 异步处理已受理的发布，丢响应也可能发生在一次成功的不可变发布之后；两者都靠轮询收尾。
    const waited = await waitForPublished(pack.version);
    remote = waited.remote;
    if (!remote) throw new Error(publicationPending(pack.version, { ...waited, status: result.status }));
  }
  verifyPublished(remote, pack);
  const notes = notesFromChangelog(readFileSync('CHANGELOG.md', 'utf8'), state.version);
  const release = await ensureGithubRelease(state, notes);
  for (const asset of assets) await ensureReleaseAsset(release, asset);
  summary(`Published [${PACKAGE}@${state.version}](https://www.npmjs.com/package/${PACKAGE}/v/${state.version}) and [${state.tag}](https://github.com/${REPOSITORY}/releases/tag/${state.tag}).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv[2] === 'preview') preview(process.argv[3]);
    else if (process.argv[2] === 'local') preview(undefined, true);
    else if (process.argv[2] === 'prepare') await prepare();
    else if (process.argv[2] === 'publish') await publish();
    else throw new Error('Usage: npm run release:preview or prepare|publish (GitHub Actions only)');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
