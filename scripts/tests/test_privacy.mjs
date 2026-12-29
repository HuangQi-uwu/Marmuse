import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkIndex, privatePath } from '../release/privacy.mjs';

test('私有路径与 Git 忽略规则覆盖嵌套书库、配置和课程备份', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'marmuse-private-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  git('init', '-q');
  copyFileSync(new URL('../../.gitignore', import.meta.url), join(cwd, '.gitignore'));
  const privateFiles = ['.learning/profile.json', 'books/.learning/subjects/demo/qa-settings.json',
    'books/demo.marmuse.tgz', 'docs/Feedback_private/a.md', 'marmuse-config.yaml',
    'nested/marmuse-config.yml', 'keys/test.p12', 'nested/.env.local', 'workspace/book.md'];
  for (const path of privateFiles) {
    assert.ok(privatePath(path), path);
    git('check-ignore', '-q', '--', path);
  }
  for (const path of ['lib/workspace/install.mjs', '.env.example', 'templates/subject.yaml']) {
    assert.equal(privatePath(path), false, path);
  }
  writeFileSync(join(cwd, 'marmuse-config.yaml'), 'demo');
  git('add', '-f', 'marmuse-config.yaml');
  assert.throws(() => checkIndex(cwd), /marmuse-config\.yaml/);
  git('rm', '--cached', '-q', 'marmuse-config.yaml');
  const token = 'ghp_' + 'X'.repeat(36);
  writeFileSync(join(cwd, 'demo.md'), token);
  git('add', 'demo.md');
  writeFileSync(join(cwd, 'demo.md'), 'clean');
  assert.throws(() => checkIndex(cwd), err => err.message.includes('demo.md') && !err.message.includes(token));
  git('add', 'demo.md');
  assert.equal(checkIndex(cwd), 1);
});

test('公开反馈表单提示脱敏，私密联系请求不收集报告详情', () => {
  const form = name => readFileSync(new URL('../../.github/ISSUE_TEMPLATE/' + name + '.yml', import.meta.url), 'utf8');
  for (const name of ['bug', 'feature', 'question']) {
    assert.match(form(name), /脱敏/);
    assert.match(form(name), /SECURITY\.md/);
  }
  assert.match(form('security-contact'), /type: checkboxes/);
  assert.doesNotMatch(form('security-contact'), /type: (input|textarea)/);
  assert.match(form('config'), /blank_issues_enabled: false/);
});
