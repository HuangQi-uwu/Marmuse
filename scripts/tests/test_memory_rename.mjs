import { removeTree } from './fixtures/fs-rm.mjs';
/* 共享记忆改名：`.learning/MEMORY.md` → `.learning/MEMORY.yaml`
   ────────────────────────────────────────────────────────────────────────
   钉住两条静态门禁：
     1. 模板骨架：`templates/MEMORY.yaml` 在盘上且只有积累一节，旧模板名不在盘上；
     2. 已跟踪文件里没有一处手写的旧名（生成产物、决策记录与显式反证输入除外）。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { parseYaml } from '../../lib/core/yaml.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const OLD_NAME = 'MEMORY.md';
const NEW_NAME = 'MEMORY.yaml';

test('模板：templates/MEMORY.yaml 在盘上，旧模板名不在', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'templates', NEW_NAME)), true,
    `templates/${NEW_NAME} 不在盘上——首次初始化工作区就没有骨架可套`);
  assert.equal(fs.existsSync(path.join(ROOT, 'templates', OLD_NAME)), false,
    `templates/${OLD_NAME} 还留在盘上：改名之后它不该再有第二份`);
});

test('模板：带注释的空骨架，只含积累，`积累` 是空映射', () => {
  const text = fs.readFileSync(path.join(ROOT, 'templates', NEW_NAME), 'utf8');
  assert.match(text, /^#/m, '骨架要带注释：节是什么、往里写什么，注释是它唯一的说明书');
  assert.doesNotMatch(text, new RegExp(OLD_NAME.replace('.', '\\.')), '骨架里不许再写旧名');

  const parsed = parseYaml(text, { file: `templates/${NEW_NAME}` });
  assert.equal(typeof parsed, 'object', '骨架要解析得开（它是 YAML，不是随手写的文本）');
  assert.deepEqual(parsed, { 积累: {} }, '共享记忆只生成积累空映射');
});

const EXEMPT_FILES = new Map([
  ['CHANGELOG.md', '历史发布记录'],
  ['scripts/tests/test_memory_rename.mjs', '这条判据本身要把旧名当搜索针'],
  ['scripts/tests/test_watch_notice.mjs', '反证输入：旧名要落回普通文件（`workspace` 域）'],
  ['scripts/tests/test_host_ask_session.mjs', '反证输入：只有旧名那份文件时不注入共享记忆'],
  ['scripts/tests/test_host_library_payload.mjs', '反证输入：只有旧名那份文件时载荷返回空投影'],
  ['scripts/tests/test_tools_context.mjs', '反证输入：只有旧名那份文件时摘要视为无共享记忆'],
]);

const EXEMPT_DIRS = new Map([
  ['docs/adr', '决策记录必须能同时写出旧名与新名'],
]);

function isExempt(relative) {
  if (/^docs\/Feedback_/i.test(relative) || EXEMPT_FILES.has(relative)) return true;
  for (const dir of EXEMPT_DIRS.keys()) {
    if (relative === dir || relative.startsWith(`${dir}/`)) return true;
  }
  return false;
}

const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.woff', '.woff2', '.zip', '.pdf']);

function gitRun(root, args) {
  return spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
}

function gitAvailable() {
  const probe = gitRun(ROOT, ['--version']);
  return !probe.error && probe.status === 0;
}

function isGitRepo(root) {
  const probe = gitRun(root, ['rev-parse', '--git-dir']);
  return !probe.error && probe.status === 0;
}

function trackedFiles(root) {
  const listed = gitRun(root, ['ls-files', '-z']);
  if (listed.error || listed.status !== 0) {
    throw new Error(`读不到已跟踪文件清单（\`git ls-files\`）：${listed.error?.message ?? String(listed.stderr).trim()}`);
  }
  return String(listed.stdout).split('\0').filter((entry) => entry !== '');
}

function oldNameOffenders(files, root) {
  const offenders = [];
  for (const relative of files) {
    if (isExempt(relative)) continue;
    if (BINARY_EXT.has(path.extname(relative).toLowerCase())) continue;
    let text;
    try {
      text = fs.readFileSync(path.join(root, relative), 'utf8');
    } catch {
      continue;
    }
    if (text.includes('\0')) continue;
    for (const [index, line] of text.split('\n').entries()) {
      if (line.includes(OLD_NAME)) offenders.push({ file: relative, line: index + 1, text: line.trim() });
    }
  }
  return offenders;
}

function syntheticRepo(t) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'marmuse-rename-probe-'));
  t.after(() => removeTree(root));
  fs.writeFileSync(path.join(root, '.gitignore'), 'ignored/\n');
  fs.writeFileSync(path.join(root, 'clean.md'), '这一份是干净的，一个字都不提那个名字\n');
  fs.mkdirSync(path.join(root, 'tracked'), { recursive: true });
  fs.mkdirSync(path.join(root, 'untracked'), { recursive: true });
  fs.mkdirSync(path.join(root, 'ignored'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tracked', '旧名.md'), `第一行\n这里写着 ${OLD_NAME}\n`);
  fs.writeFileSync(path.join(root, 'untracked', '也好旧.md'), `${OLD_NAME}\n`);
  fs.writeFileSync(path.join(root, 'ignored', 'scratch.md'), `${OLD_NAME}\n`);

  assert.equal(gitRun(root, ['init', '-q']).status, 0, '合成样本要一个真 git 仓库：判据的输入就是索引');
  assert.equal(gitRun(root, ['add', '--', 'tracked', 'clean.md', '.gitignore']).status, 0, '加不进索引就证不了这条');
  return root;
}

const SAMPLES = ['tracked/旧名.md', 'untracked/也好旧.md', 'ignored/scratch.md'];

test('判据不空转：已跟踪文件里的旧名必须被列成 offender', (t) => {
  if (!gitAvailable()) { t.skip('这台机器上没有 git'); return; }
  const root = syntheticRepo(t);
  const files = trackedFiles(root);
  assert.ok(files.includes('tracked/旧名.md'), `已跟踪清单里没有那份样本：${JSON.stringify(files)}`);

  const offenders = oldNameOffenders(files, root);
  assert.deepEqual(offenders.map((one) => one.file), ['tracked/旧名.md'],
    '合成样本里那份已跟踪的旧名没被列出来——这条判据空转了');
  assert.equal(offenders[0].line, 2, '行号要指到写着旧名的那一行');
  assert.match(offenders[0].text, /这里写着/, '报出来的该是那一行的原文');
});

test('判据只认已跟踪文件：未跟踪与被 ignore 的路径一条都不进 offender', (t) => {
  if (!gitAvailable()) { t.skip('这台机器上没有 git'); return; }
  const root = syntheticRepo(t);
  for (const relative of SAMPLES) {
    assert.match(fs.readFileSync(path.join(root, relative), 'utf8'), /MEMORY\.md/, `${relative} 该是被造出来的`);
  }

  const files = trackedFiles(root);
  assert.deepEqual(files.filter((one) => one.startsWith('untracked/') || one.startsWith('ignored/')), [],
    '未跟踪与被 ignore 的路径不该进清单');
  assert.deepEqual(oldNameOffenders(files, root).map((one) => one.file), ['tracked/旧名.md'],
    '只有已跟踪的那一份算违规');
});

test('已跟踪文件里没有一处手写的旧名（生成产物、决策记录与反证输入除外）', (t) => {
  if (!isGitRepo(ROOT)) { t.skip('不是 git 仓库（npm 安装副本），跳过'); return; }
  const files = trackedFiles(ROOT);
  assert.ok(files.length > 100, `已跟踪文件清单只有 ${files.length} 份，不像这个仓库——判据会空转`);

  const offenders = oldNameOffenders(files, ROOT);
  assert.deepEqual(offenders.map((one) => `${one.file}:${one.line}: ${one.text}`), [],
    `这些地方还写着旧名 ${OLD_NAME}——改名波及的每一处都要跟着走：\n`
    + offenders.map((one) => `${one.file}:${one.line}: ${one.text}`).join('\n'));
});
