import { removeTree } from './fixtures/fs-rm.mjs';
/* 旧数据拒写，现行数据与离线旧文件可并存。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

import { readLibrary } from '../../lib/workspace/library.ts';
import { readAttempts, writeAttempts } from '../../lib/workspace/attempts.ts';
import { writeProgressStatus } from '../../lib/workspace/progress.ts';
import { readTier, writeTier } from '../../lib/workspace/revision-records.ts';

const TEMPS = [];
after(() => {
  for (const dir of TEMPS) removeTree(dir);
});

/* ── 一份 v0.2 形状的工作区 ───────────────────────────────────────────── */

const LEGACY_NODES = [
  { id: 'net.layers', legacy: '能独立应用', tier: '已学完', mastery: 0.85 },
  { id: 'net.link', legacy: '初步理解', tier: '学习中', mastery: 0.5 },
  { id: 'net.ip', legacy: '需要复习', tier: '已学完', mastery: 0.35 },
  { id: 'net.tcp', legacy: '未开始', tier: '未开始', mastery: 0 },
  { id: 'net.experiment', legacy: '已通过项目验证', tier: '已学完', mastery: 0.95 },
];

const PROGRESS_YAML = [
  '# 学习进度：运行期状态只写在这里（curriculum.yaml 的 status/mastery 是建课时的初始快照）。',
  'updated_at: "2026-09-24"',
  'nodes:',
  ...LEGACY_NODES.flatMap(({ id, legacy, mastery }) => [
    `  ${id}:`,
    `    status: ${legacy}`,
    `    mastery: ${mastery}`,
    `    notes: 旧工作区留下的备注（${id}）`,
  ]),
  // 双落点的旧副本。
  'misconceptions:',
  '  - topic: 子网掩码的算法',
  '    question: /26 的掩码为什么网络地址是 .64？',
  '    misunderstanding: 把掩码当成按点切字符串',
  '    answer_summary: 掩码是按位与',
  '    importance: high',
  'project:',
  '  current: 用抓包解释一次自己的网页请求',
  '',
].join('\n');

const MISCONCEPTIONS_YAML = [
  '# 误解库：只追加。每条与 progress.yaml 的 misconceptions 对得上（topic 逐字一致）。',
  '- date: "2026-09-24"',
  '  node: net.ip',
  '  topic: 子网掩码的算法',
  '  question: /26 的掩码为什么网络地址是 .64？',
  '  misunderstanding: 把掩码当成按点切字符串',
  '  answer_summary: 掩码是按位与',
  '  follow_up: 在 lab 里用 network_of 各跑一遍',
  '  importance: high',
  '',
].join('\n');

function makeV02() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'marmuse-v02-'));
  TEMPS.push(root);
  const workspace = path.join(root, 'ws');
  const subjectDir = path.join(workspace, '.learning', 'subjects', 'computer-networks');
  const write = (rel, text) => {
    const file = path.join(subjectDir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, 'utf8');
  };

  write('subject.yaml', [
    'name: 计算机网络',
    'slug: computer-networks',
    'goal: 从零弄清一次网页请求在网线里经过了什么。',
    'created_at: "2026-09-20"',
    'status: 进行中',
    '',
  ].join('\n'));
  write('curriculum.yaml', [
    'nodes:',
    ...LEGACY_NODES.map(({ id, tier }) => [
      `  - id: ${id}`,
      `    title: ${id}`,
      '    kind: 概念',
      '    objective: 说清这一层在干什么',
      '    prerequisites: []',
      `    status: ${tier}`,
      '',
    ].join('\n')),
    'edges: []',
    '',
  ].join('\n'));
  write('progress.yaml', 'nodes: {}\nproject: {current: ""}\n');
  write('misconceptions.yaml', '[]\n');
  write('MISSION.md', '# 使命\n\n## Why\n\n因为要解释清楚。\n');
  write('GLOSSARY.md', '## 基础\n\n**封装**: 每层加自己的首部\n_Avoid_: 打包\n');
  write('learning-records/0001-net.layers.md', '# 分层\n\n- 日期：2026-09-21\n\n读了分层。\n');
  // 退役目录：旧文件保留可读，但新流程不再往里写
  write('assessments/0001-net.layers.md', '---\nnode: net.layers\ndate: "2026-09-23"\n---\n旧评估记录\n');
  write('sessions/2026-09-24.md', '- 日期：2026-09-24\n\n旧会话摘要\n');
  // 课件与显式题型。
  write('lessons/0001-net.layers.md', '# 分层\n\n::: quiz 理解 锚点：每层各管一段\n:::\n');
  write('lessons/0001-net.layers.quiz.json', JSON.stringify({
    '每层各管一段': [
      { kind: '客观题', q: '哪一层解析域名？', opts: ['应用层', '传输层', '网络层', '链路层'], ans: 0, why: 'DNS 在应用层。' },
      { kind: '开放题', q: '举一个跨层的例子。', answer: '隧道：内层 IP 包被塞进外层载荷。', criteria: '同时涉及两层以上。' },
    ],
  }, null, 2) + '\n');
  write('lessons/0003-net.ip.md', '# IP\n\n::: quiz 理解 锚点：掩码的位运算\n:::\n');
  write('lessons/0003-net.ip.quiz.json', JSON.stringify({
    掩码的位运算: [{ kind: '客观题', q: '192.168.1.100/26 的网络地址是？', opts: ['.0', '.64', '.100', '.192'], ans: 1, why: '按位与。' }],
  }, null, 2) + '\n');

  return { root, workspace, subjectDir };
}

/** 整棵科目目录的「相对路径 → 字节」快照：用来断言「旧文件不损坏」。 */
function snapshot(dir) {
  const out = new Map();
  const walk = (current, prefix = '') => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full, rel);
      else out.set(rel, fs.readFileSync(full));
    }
  };
  walk(dir);
  return out;
}

function diffSnapshot(before, after) {
  const changed = [];
  for (const [rel, bytes] of before) {
    const now = after.get(rel);
    if (now === undefined) changed.push(`少 ${rel}`);
    else if (!now.equals(bytes)) changed.push(`改了 ${rel}`);
  }
  for (const rel of after.keys()) if (!before.has(rel)) changed.push(`多 ${rel}`);
  return changed;
}

test('旧进度、缺状态和无效快照均拒写，阅读隔离坏科目，修订恢复保留原件', () => {
  const { workspace, subjectDir } = makeV02();
  const good = path.join(subjectDir, '..', 'good');
  fs.mkdirSync(good);
  fs.writeFileSync(path.join(good, 'curriculum.yaml'), 'nodes:\n  - id: a\n    status: 未开始\n');
  const progress = path.join(subjectDir, 'progress.yaml');
  const curriculum = path.join(subjectDir, 'curriculum.yaml');
  const valid = fs.readFileSync(curriculum, 'utf8');
  for (const [data, expected, outline] of [
    [PROGRESS_YAML, /misconceptions/],
    ['nodes:\n  net.ip:\n    status: 学习中\n    mastery: 0', /mastery/],
    ['nodes:\n  net.ip:\n    notes: 未填写', /net.ip.*status/],
    ['nodes:\n  net.ip:\n    status: 初步理解', /net.ip.*status/],
    ['nodes:\n  net.layers:\n    status: 学习中', /curriculum.*status/, valid.replace('status: 已学完', 'status: 需要复习')],
    ['nodes: {}', /curriculum.*status/, valid.replace('status: 已学完', '')],
  ]) {
    fs.writeFileSync(progress, data);
    fs.writeFileSync(curriculum, outline ?? valid);
    const before = snapshot(subjectDir);
    assert.throws(() => readLibrary({ workspace }), expected);
    const view = readLibrary({ workspace, isolateBrokenSubjects: true });
    assert.deepEqual(view.subjects.map(s => s.slug), ['good']);
    assert.match(view.unreadable[0].error, expected);
    const result = writeProgressStatus({ workspace, subject: 'computer-networks', node: 'net.layers', status: '学习中' });
    assert.equal(result.ok, false);
    assert.match(result.error.message, expected);
    if (!outline) {
      assert.throws(() => readTier(subjectDir, 'net.layers'), expected);
      assert.throws(() => writeTier(subjectDir, 'net.layers', '已学完'), expected);
    }
    assert.deepEqual(diffSnapshot(before, snapshot(subjectDir)), []);
  }
});

test('误解记录逐条拒绝旧字段，原件不动', () => {
  const { workspace, subjectDir } = makeV02();
  const file = path.join(subjectDir, 'misconceptions.yaml');
  fs.writeFileSync(file, MISCONCEPTIONS_YAML + '- topic: 二\n  question: 问题\n');
  const before = snapshot(subjectDir);
  assert.throws(() => readLibrary({ workspace }), /misconceptions\.yaml.*第 1 条.*date.*第 2 条.*question/s);
  assert.deepEqual(snapshot(subjectDir), before);
});

test('写回走新落点（attempts/）与新词表；旧文件一个字节都没动', () => {
  const { workspace, subjectDir } = makeV02();
  const before = snapshot(subjectDir);

  // 读一次库（界面拿版本号）→ 写一次作答（服务端落盘）
  const [subject] = readLibrary({ workspace }).subjects;
  const node = subject.nodes.find((one) => one.id === 'net.ip');
  const written = writeAttempts({
    workspace,
    subject: 'computer-networks',
    node: 'net.ip',
    questions: { '掩码的位运算#0': { 选: 1, 对: true } },
    expectedVersion: node.attempts.version,
    operationId: 'v02-acceptance-1',
    now: '2026-09-24T13:05:00.000Z',
  });
  assert.equal(written.ok, true, JSON.stringify(written));

  const after = snapshot(subjectDir);
  const changed = diffSnapshot(before, after);
  assert.deepEqual(changed, ['多 attempts/0003-net.ip.json'],
    '旧文件一个字节都不许动；写回只新增一份作答数据（不迁移旧文件）');

  // 新文件与课件一一对应：编号取课件文件名，节点 id 一致
  assert.equal(fs.existsSync(path.join(subjectDir, 'attempts', '0003-net.ip.json')), true);
  const read = readAttempts({ workspace, subject: 'computer-networks', node: 'net.ip' });
  assert.equal(read.version, written.version);
  assert.deepEqual(read.data['题']['掩码的位运算#0']['上次结果'], {
    时: '2026-09-24T13:05:00.000Z', 选: 1, 对: true,
  });

  // 题库逐字纯净：作答绝不写回 .quiz.json
  assert.equal(before.get('lessons/0003-net.ip.quiz.json').equals(after.get('lessons/0003-net.ip.quiz.json')), true);
});

/* ── 三、退役目录仍可读，且不再产生新文件 ─────────────────────────────── */

test('assessments/ 与 sessions/ 旧文件仍可读，跑完流程后没多文件', () => {
  const { workspace, subjectDir } = makeV02();
  const snapshotOf = () => ({
    assessments: fs.readdirSync(path.join(subjectDir, 'assessments')).sort(),
    sessions: fs.readdirSync(path.join(subjectDir, 'sessions')).sort(),
  });
  const before = snapshotOf();
  assert.deepEqual(before, { assessments: ['0001-net.layers.md'], sessions: ['2026-09-24.md'] });

  // 跑一遍完整流程：读库 → 写作答 → 再读库 → 再写一次
  const [subject] = readLibrary({ workspace }).subjects;
  const first = writeAttempts({
    workspace, subject: 'computer-networks', node: 'net.layers',
    questions: { '每层各管一段#0': { 选: 0, 对: true } },
    expectedVersion: subject.nodes[0].attempts.version,
    operationId: 'v02-retired-1',
  });
  assert.equal(first.ok, true);
  readLibrary({ workspace });
  const second = writeAttempts({
    workspace, subject: 'computer-networks', node: 'net.layers',
    questions: { '每层各管一段#1': { 选: null, 对: true, 自评: '答对了' } },
    expectedVersion: first.version,
    operationId: 'v02-retired-2',
  });
  assert.equal(second.ok, true);
  readLibrary({ workspace });

  assert.deepEqual(snapshotOf(), before, '退役目录不再产生新文件');
  // 旧文件仍可读（内容逐字没变）
  assert.equal(fs.readFileSync(path.join(subjectDir, 'assessments', '0001-net.layers.md'), 'utf8').includes('旧评估记录'), true);
  assert.equal(fs.readFileSync(path.join(subjectDir, 'sessions', '2026-09-24.md'), 'utf8').includes('旧会话摘要'), true);
});

/* ── 四、重放与并发（在 v0.2 工作区上再走一遍）────────────────────────── */

test('v0.2 工作区上：重放同一 operationId 字节不变；版本对不上拒绝并重读', () => {
  const { workspace, subjectDir } = makeV02();
  const [subject] = readLibrary({ workspace }).subjects;
  const submission = {
    workspace, subject: 'computer-networks', node: 'net.layers',
    questions: { '每层各管一段#0': { 选: 0, 对: true } },
    expectedVersion: subject.nodes[0].attempts.version,
    operationId: 'v02-replay',
    now: '2026-09-24T13:05:00.000Z',
  };
  const first = writeAttempts(submission);
  assert.equal(first.ok, true);
  const file = path.join(subjectDir, 'attempts', '0001-net.layers.json');
  const bytes = fs.readFileSync(file);

  const replay = writeAttempts(submission);
  assert.deepEqual(replay, first);
  assert.deepEqual(fs.readFileSync(file), bytes, '重放后文件字节不变');

  // 另一个 operationId + 过期版本：拒绝并重读
  const stale = writeAttempts({ ...submission, operationId: 'v02-stale', expectedVersion: '0000000000000000' });
  assert.equal(stale.ok, false);
  assert.equal(stale.status, 409);
  assert.equal(stale.error.code, 'version-conflict');
  assert.deepEqual(stale.attempts, first.attempts, '拒绝时把当前那份带回去，数据不丢');
  assert.deepEqual(fs.readFileSync(file), bytes, '被拒绝的那次不写盘');
});
