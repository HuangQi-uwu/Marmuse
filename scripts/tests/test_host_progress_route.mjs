import { RECORD_FIELDS } from '../../lib/core/contracts.ts';
import { removeTree } from './fixtures/fs-rm.mjs';
/* 阅读端手动调整节点三档学习状态（`lib/workspace/progress.ts` + `POST /api/marmuse/progress`）。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { parseYaml } from '../../lib/core/yaml.ts';
import { writeProgressStatus } from '../../lib/workspace/progress.ts';
import { readLibrary } from '../../lib/workspace/library.ts';
import { PROGRESS_PATH, handleProgress, registerProgressRoutes } from '../../lib/routes/records.ts';

function setupWorkspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-progress-'));
  const home = path.join(dir, 'home');
  const workspace = path.join(dir, 'ws');
  const subjectDir = path.join(workspace, '.learning', 'subjects', 'demo');
  fs.mkdirSync(path.join(home, '.dsh'), { recursive: true });
  fs.mkdirSync(path.join(subjectDir, 'lessons'), { recursive: true });
  fs.writeFileSync(path.join(home, '.dsh', 'marmuse-config.yaml'), `workspace: ${JSON.stringify(workspace)}\n`);
  fs.writeFileSync(path.join(subjectDir, 'subject.yaml'), 'name: 示例课\nstatus: 进行中\ngoal: 学懂核心机制\n');
  fs.writeFileSync(path.join(subjectDir, 'curriculum.yaml'), [
    'nodes:',
    '  - id: intro',
    '    title: 绪论',
    '    kind: 概念',
    '    chapter: 1',
    '    objective: 理解基本问题',
    '    prerequisites: []',
    '    status: 未开始',
    '  - id: core',
    '    title: 核心机制',
    '    kind: 实操',
    '    chapter: 1',
    '    objective: 掌握核心机制',
    '    prerequisites: [intro]',
    '    status: 未开始',
    'edges:',
    '  - from: intro',
    '    to: core',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(subjectDir, 'progress.yaml'), [
    'updated_at: "2026-10-01T00:00:00.000Z"',
    'nodes:',
    '  intro:',
    '    status: 学习中',
    '    notes: 保留原有备注',
    'project:',
    '  current: 迷你解释器',
    '',
  ].join('\n'));
  const prevHome = process.env.DSH_HOME;
  process.env.DSH_HOME = path.join(home, '.dsh');
  t.after(() => {
    if (prevHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevHome;
    removeTree(dir);
  });
  return { workspace, subjectDir };
}

test('writeProgressStatus：更新目标节点三档状态，完整保留 notes、其它节点与 project.current', (t) => {
  const { workspace, subjectDir } = setupWorkspace(t);
  const res = writeProgressStatus({ workspace, subject: 'demo', node: 'intro', status: '已学完' });
  assert.equal(res.ok, true);
  assert.equal(res.tier, '已学完');

  const second = writeProgressStatus({ workspace, subject: 'demo', node: 'core', status: '学习中' });
  assert.equal(second.ok, true);

  const disk = parseYaml(fs.readFileSync(path.join(subjectDir, 'progress.yaml'), 'utf8'));
  assert.equal(disk.nodes.intro.status, '已学完');
  assert.equal(disk.nodes.intro.notes, '保留原有备注');
  assert.equal(disk.nodes.core.status, '学习中');
  assert.equal(disk.project.current, '迷你解释器');

  const payload = readLibrary({ workspace });
  const demo = payload.subjects.find((s) => s.slug === 'demo');
  assert.equal(demo.nodes.find((n) => n.id === 'intro').tier, '已学完');
  assert.equal(demo.nodes.find((n) => n.id === 'core').tier, '学习中');
  assert.deepEqual(demo.stats, { 未开始: 0, 学习中: 1, 已学完: 1 });
});

test('writeProgressStatus：保留顶层、节点级与 project 下的未识别扩展字段（F9 风险修复）', (t) => {
  const { workspace, subjectDir } = setupWorkspace(t);
  fs.writeFileSync(path.join(subjectDir, 'progress.yaml'), [
    'updated_at: "2026-10-01T00:00:00.000Z"',
    'custom_version: 2',
    'extra_tags:',
    '  - "数学基础"',
    '  - "复习重点"',
    'nodes:',
    '  intro:',
    '    status: "学习中"',
    '    notes: "保留原有备注"',
    '    review_count: 3',
    '    custom_meta:',
    '      flagged: true',
    '      bookmarks:',
    '        - label: "第2节"',
    '          line: 42',
    '  core:',
    '    status: "未开始"',
    '    owner: "student"',
    'project:',
    '  current: "迷你解释器"',
    '  milestone_note: "准备收尾"',
    '',
  ].join('\n'));

  const res = writeProgressStatus({ workspace, subject: 'demo', node: 'intro', status: '已学完' });
  assert.equal(res.ok, true);

  const disk = parseYaml(fs.readFileSync(path.join(subjectDir, 'progress.yaml'), 'utf8'));
  assert.equal(disk.custom_version, 2);
  assert.deepEqual(disk.extra_tags, ['数学基础', '复习重点']);
  assert.equal(disk.nodes.intro.status, '已学完');
  assert.equal(disk.nodes.intro.notes, '保留原有备注');
  assert.equal(disk.nodes.intro.review_count, 3);
  assert.deepEqual(disk.nodes.intro.custom_meta, {
    flagged: true,
    bookmarks: [{ label: '第2节', line: 42 }],
  });
  assert.equal(disk.nodes.core.status, '未开始');
  assert.equal(disk.nodes.core.owner, 'student');
  assert.equal(disk.project.current, '迷你解释器');
  assert.equal(disk.project.milestone_note, '准备收尾');
});

test('旧大纲顶层 mode 阻止直接写进度，保留进度原件', t => {
  const { workspace, subjectDir } = setupWorkspace(t);
  const file = path.join(subjectDir, 'progress.yaml');
  const before = fs.readFileSync(file);
  fs.appendFileSync(path.join(subjectDir, 'curriculum.yaml'), 'mode: compact\n');
  const result = writeProgressStatus({ workspace, subject: 'demo', node: 'intro', status: '已学完' });
  assert.equal(result.status, 400);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('writeProgressStatus：拒绝非法科目、未知节点与词表外状态', (t) => {
  const { workspace } = setupWorkspace(t);
  assert.equal(writeProgressStatus({ workspace, subject: '../escape', node: 'intro', status: '已学完' }).ok, false);
  assert.equal(writeProgressStatus({ workspace, subject: 'demo', node: 'missing-node', status: '已学完' }).status, 404);
  assert.equal(writeProgressStatus({ workspace, subject: 'demo', node: 'intro', status: '精通' }).status, 400);
});

test('POST /api/marmuse/progress：路由注册与 HTTP 读写闭环', async (t) => {
  const { workspace } = setupWorkspace(t);
  const registered = [];
  registerProgressRoutes({
    inject: (_names, fn) => fn({
      connection: { fetch: { register: (route) => { registered.push(route); return () => {}; } } },
      effect: (fn2) => fn2(),
    }),
  });
  assert.equal(registered.length, 1);
  assert.equal(registered[0].path, PROGRESS_PATH);

  const getRes = await handleProgress(new Request('http://127.0.0.1' + PROGRESS_PATH, { method: 'GET' }));
  assert.equal(getRes.status, 405);

  for (const value of [undefined, workspace + '-old']) {
    const rejected = await handleProgress(new Request('http://127.0.0.1' + PROGRESS_PATH, {
      method: 'POST', body: JSON.stringify({ workspace: value, subject: 'demo', node: 'intro', status: '已学完' }),
    }));
    assert.equal(rejected.status, 409);
  }
  const okRes = await handleProgress(new Request('http://127.0.0.1' + PROGRESS_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ workspace, subject: 'demo', node: 'intro', status: '已学完' }),
  }));
  assert.equal(okRes.status, 200);
  const body = await okRes.json();
  assert.deepEqual(Object.keys(body).sort(), [...RECORD_FIELDS.progress.success].sort());
  assert.equal(body.ok, true);
  assert.equal(body.tier, '已学完');
  const legacy = await handleProgress(new Request('http://127.0.0.1' + PROGRESS_PATH, {
    method: 'POST', body: JSON.stringify({ workspace, subject: 'demo', node: 'intro', tier: '已学完' }),
  }));
  assert.equal((await legacy.json()).tier, '已学完');
  assert.equal(readLibrary({ workspace }).subjects[0].nodes.find((n) => n.id === 'intro').tier, '已学完');
});

test('旧分享包空进度只在用户保存时修复并保留原件', t => {
  const { workspace, subjectDir } = setupWorkspace(t);
  const file = path.join(subjectDir, 'progress.yaml');
  const original = 'updated_at: "2026-12-26"\nnodes: {}\n';
  fs.writeFileSync(file, original);
  assert.equal(readLibrary({ workspace }).subjects[0].legacyProgress, true);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.ok(writeProgressStatus({workspace, subject:'demo', node:'intro', status:'学习中'}).ok);
  assert.equal(fs.readFileSync(file + '.legacy.bak', 'utf8'), original);
  assert.equal(parseYaml(fs.readFileSync(file, 'utf8')).project.current, '');
});
