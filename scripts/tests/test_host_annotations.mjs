import { removeTree } from './fixtures/fs-rm.mjs';
/* 特征化测试：Host 数据层 · lib/workspace/annotations.ts（新同构格式，零内容解析）
   覆盖：
     1. 落盘形状 `{ node, operationId, updatedAt, items }` 与单锚点 `{ section, blockHash, hintOffset, exact, prefix, suffix }`；
     2. 不兼容旧格式：旧 `{ 节点, 课件, 标 }` 文件按空标注安全降级，但保留原文版本号防止静默覆盖；
     3. 幂等重放与 `operation-id-conflict`；
     4. `expectedVersion` 乐观锁（409 拒绝并重读）；
     5. 全量替换语义（含空数组清空）；
     6. 路径越界、坏请求、坏 JSON 与 schema 对账；
     7. 监听域 `annotations` 与绝不改写课件 `.md`。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { annotationsVersion, readAnnotations, writeAnnotations } from '../../lib/workspace/annotations.ts';
import { readLibrary } from '../../lib/workspace/library.ts';
import { validateAgainstSchema } from '../../lib/core/schema.ts';
import { WATCH_DOMAINS, domainsOfPath } from '../../lib/watch/domains.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function versionOf(data) {
  return createHash('sha256').update(`${JSON.stringify(data, null, 2)}\n`).digest('hex').slice(0, 16);
}

const TEMPS = [];
after(() => {
  for (const dir of TEMPS) removeTree(dir);
});

const SUBJECT = 'demo';
const NODE = 'net.layers';

function makeSubject() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'marmuse-annotations-'));
  TEMPS.push(root);
  const workspace = path.join(root, 'ws');
  const subjectDir = path.join(workspace, '.learning', 'subjects', SUBJECT);
  fs.mkdirSync(path.join(subjectDir, 'lessons'), { recursive: true });
  fs.writeFileSync(path.join(subjectDir, 'subject.yaml'), 'slug: demo\nname: 标注\n');
  fs.writeFileSync(path.join(subjectDir, 'curriculum.yaml'), 'nodes:\n  - id: net.layers\n    title: 分层\n    status: 未开始\n');
  fs.writeFileSync(path.join(subjectDir, 'progress.yaml'), 'updated_at: "2026-09-24"\nnodes: {}\nproject:\n  current: ""\n');
  fs.writeFileSync(path.join(subjectDir, 'lessons', '0001-net.layers.md'), '---\ntitle: 分层\ngoal: 理解分层\n---\n\n## 分层\n\n网络分四层。\n\n每层各管一段。\n');
  return { root, workspace, subjectDir, annotationsDir: path.join(subjectDir, 'annotations') };
}

let seq = 0;
function op(name) {
  seq += 1;
  return `${name}-${process.pid}-${seq}`;
}

function countFiles(dir) {
  try { return fs.readdirSync(dir).length; } catch { return 0; }
}

function anchor(overrides = {}) {
  return {
    section: '分层',
    blockHash: 'a1b2c3d4',
    hintOffset: 2,
    exact: '网络分四层',
    prefix: '分层\n',
    suffix: '。\n每层各管一段。',
    ...overrides,
  };
}

function annotation(overrides = {}) {
  return {
    id: 'a-1',
    note: '这里要回看',
    updatedAt: '2026-12-16T09:00:00.000Z',
    anchor: anchor(overrides.anchor),
    ...overrides,
    ...(overrides.anchor ? { anchor: anchor(overrides.anchor) } : {}),
  };
}

function request(workspace, overrides = {}) {
  return {
    workspace,
    subject: SUBJECT,
    node: NODE,
    items: [annotation()],
    expectedVersion: annotationsVersion({ workspace, subject: SUBJECT, node: NODE }),
    operationId: op('write'),
    now: '2026-12-16T10:05:00.000Z',
    ...overrides,
  };
}

function readAt(workspace) {
  return readAnnotations({ workspace, subject: SUBJECT, node: NODE });
}

test('落一份标注：新同构形状、落盘字节与内容版本号', () => {
  const { workspace, annotationsDir } = makeSubject();
  const before = annotationsVersion({ workspace, subject: SUBJECT, node: NODE });
  assert.match(before, /^[0-9a-f]{16}$/);

  const opId = op('first');
  const result = writeAnnotations(request(workspace, {
    operationId: opId,
    items: [annotation({ note: '  前后有空白  ' })],
  }));
  assert.equal(result.ok, true);
  assert.match(result.version, /^[0-9a-f]{16}$/);
  assert.notEqual(result.version, before);
  assert.deepEqual(Object.keys(result.annotations).sort(), ['items', 'node', 'operationId', 'updatedAt']);
  assert.equal(result.annotations.node, NODE);
  assert.equal(result.annotations.operationId, opId);
  assert.equal(result.annotations.updatedAt, '2026-12-16T10:05:00.000Z');
  assert.equal(result.annotations.items.length, 1);
  assert.equal(result.annotations.items[0].note, '前后有空白');
  assert.deepEqual(result.annotations.items[0].anchor, anchor());

  const file = path.join(annotationsDir, '0001-net.layers.json');
  const text = fs.readFileSync(file, 'utf8');
  const onDisk = JSON.parse(text);
  assert.deepEqual(onDisk, result.annotations);
  assert.equal(text, `${JSON.stringify(onDisk, null, 2)}\n`);
  assert.equal(result.version, versionOf(onDisk));

  const read = readAt(workspace);
  assert.equal(read.version, result.version);
  assert.deepEqual(read.data, result.annotations);
  assert.equal(read.file, file);
});

test('全量替换：按 id 升序落盘，空数组清空但保留文件', () => {
  const { workspace, annotationsDir } = makeSubject();
  const first = writeAnnotations(request(workspace, {
    items: [annotation({ id: 'b-2', note: '第二条' }), annotation({ id: 'a-1' })],
  }));
  assert.equal(first.ok, true);
  assert.deepEqual(first.annotations.items.map((x) => x.id), ['a-1', 'b-2']);

  const second = writeAnnotations(request(workspace, {
    items: [annotation({ id: 'b-2', note: '改过的第二条', updatedAt: '2026-12-16T10:06:00.000Z' })],
    expectedVersion: first.version,
    operationId: op('replace'),
  }));
  assert.equal(second.ok, true);
  assert.deepEqual(second.annotations.items.map((x) => x.id), ['b-2']);
  assert.equal(second.annotations.items[0].note, '改过的第二条');

  const cleared = writeAnnotations(request(workspace, {
    items: [],
    expectedVersion: second.version,
    operationId: op('clear'),
  }));
  assert.equal(cleared.ok, true);
  assert.deepEqual(cleared.annotations.items, []);
  assert.equal(fs.existsSync(path.join(annotationsDir, '0001-net.layers.json')), true);

  const node = readLibrary({ workspace }).subjects[0].nodes[0];
  assert.equal(node.annotations.present, true);
  assert.deepEqual(node.annotations.items, []);
  assert.equal(node.annotations.version, cleared.version);
});

test('幂等重放先于版本校验，同 opId 换内容返回 409 operation-id-conflict', () => {
  const { workspace, annotationsDir } = makeSubject();
  const submission = request(workspace, { operationId: op('replay') });
  const first = writeAnnotations(submission);
  assert.equal(first.ok, true);

  const file = path.join(annotationsDir, '0001-net.layers.json');
  const bytes = fs.readFileSync(file);
  const replay = writeAnnotations({ ...submission, expectedVersion: '0000000000000000' });
  assert.deepEqual(replay, first);
  assert.deepEqual(fs.readFileSync(file), bytes);

  const conflict = writeAnnotations(request(workspace, {
    operationId: submission.operationId,
    items: [annotation({ note: '换了内容' })],
    expectedVersion: first.version,
  }));
  assert.equal(conflict.ok, false);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.error.code, 'operation-id-conflict');
  assert.equal(conflict.version, first.version);
  assert.deepEqual(conflict.annotations, first.annotations);
});

test('乐观锁：过期 expectedVersion 返回 409 并带回当前标注与版本号', () => {
  const { workspace, annotationsDir } = makeSubject();
  const first = writeAnnotations(request(workspace, {
    items: [annotation({ id: 'a-1', note: '甲写的' })],
    operationId: op('jia'),
  }));
  assert.equal(first.ok, true);
  const file = path.join(annotationsDir, '0001-net.layers.json');
  const bytes = fs.readFileSync(file);

  const stale = writeAnnotations(request(workspace, {
    items: [annotation({ id: 'b-2', note: '乙写的' })],
    expectedVersion: '0000000000000000',
    operationId: op('yi'),
  }));
  assert.equal(stale.ok, false);
  assert.equal(stale.status, 409);
  assert.equal(stale.error.code, 'version-conflict');
  assert.equal(stale.version, first.version);
  assert.deepEqual(stale.annotations, first.annotations);
  assert.deepEqual(fs.readFileSync(file), bytes);

  const retried = writeAnnotations(request(workspace, {
    items: [annotation({ id: 'b-2', note: '乙写的' })],
    expectedVersion: stale.version,
    operationId: op('yi-retry'),
  }));
  assert.equal(retried.ok, true);
  assert.equal(retried.annotations.items[0].id, 'b-2');
});

test('坏请求与形状校验：逐字段拦下，一律 400 且不写盘', () => {
  const { workspace, annotationsDir } = makeSubject();
  const base = request(workspace);

  for (const operationId of [undefined, '', '   ', 'x'.repeat(201)]) {
    const r = writeAnnotations({ ...base, operationId });
    assert.equal(r.status, 400);
    assert.equal(r.error.code, 'operation-id-invalid');
  }
  for (const items of [undefined, null, {}, 'x']) {
    const r = writeAnnotations({ ...base, items, operationId: op('items') });
    assert.equal(r.status, 400);
    assert.equal(r.error.code, 'annotations-invalid');
  }
  for (const expectedVersion of [undefined, null, '', '   ']) {
    const r = writeAnnotations({ ...base, expectedVersion, operationId: op('ver') });
    assert.equal(r.status, 400);
    assert.equal(r.error.code, 'expected-version-required');
  }

  const badItems = [
    ['条目非对象', [null]],
    ['id 空串', [annotation({ id: '  ' })]],
    ['id 重复', [annotation({ id: 'dup' }), annotation({ id: ' dup ' })]],
    ['note 非字符串', [annotation({ note: 1 })]],
    ['note 超长', [annotation({ note: 'x'.repeat(20001) })]],
    ['updatedAt 缺失', [annotation({ updatedAt: '' })]],
    ['anchor 缺失', [{ id: 'a-1', note: '', updatedAt: '2026-12-16T00:00:00Z' }]],
    ['blockHash 非 8 位 hex', [annotation({ anchor: { blockHash: 'XYZ' } })]],
    ['hintOffset 为负', [annotation({ anchor: { hintOffset: -1 } })]],
    ['exact 为空', [annotation({ anchor: { exact: '' } })]],
    ['prefix 非字符串', [annotation({ anchor: { prefix: 123 } })]],
    ['suffix 超长', [annotation({ anchor: { suffix: 'x'.repeat(65) } })]],
    ['section 非字符串', [annotation({ anchor: { section: null } })]],
  ];
  for (const [label, items] of badItems) {
    const r = writeAnnotations({ ...base, items, operationId: op('bad') });
    assert.equal(r.status, 400, label);
    assert.equal(r.error.code, 'annotations-invalid', label);
    assert.ok(r.error.message.length > 0, label);
  }

  const tooMany = Array.from({ length: 501 }, (_, i) => annotation({ id: `a-${i}` }));
  const over = writeAnnotations({ ...base, items: tooMany, operationId: op('many') });
  assert.equal(over.status, 400);
  assert.equal(over.error.code, 'annotations-invalid');
  assert.equal(countFiles(annotationsDir), 0);
});

test('不兼容旧格式与坏 JSON：安全降级为空标注，但按原文保留版本号防止盲目覆盖', () => {
  const { workspace, annotationsDir } = makeSubject();
  fs.mkdirSync(annotationsDir, { recursive: true });
  const file = path.join(annotationsDir, '0001-net.layers.json');

  // 旧格式文件（节点/课件/标）
  const legacy = JSON.stringify({
    节点: NODE, 课件: '0001-net.layers.md', 最后写入: '2026-11-10T00:00:00Z',
    标: { 'a-1': { id: 'a-1', note: '旧标注', ranges: [{ line: 3, kind: 'para', hash: 'h-1', start: 0, end: 2 }], created: 'x', modified: 'x' } },
  });
  fs.writeFileSync(file, legacy);
  assert.equal(readAt(workspace), null, '旧格式不兼容，读侧按空降级');
  const node = readLibrary({ workspace }).subjects[0].nodes[0];
  assert.equal(node.annotations.present, false);
  assert.deepEqual(node.annotations.items, []);
  const ver = annotationsVersion({ workspace, subject: SUBJECT, node: NODE });
  assert.match(ver, /^[0-9a-f]{16}$/);

  // 持错误版本号写入被拒，持按原文算出的版本号允许覆盖升级
  assert.equal(writeAnnotations(request(workspace, { expectedVersion: '0000000000000000' })).status, 409);
  const upgraded = writeAnnotations(request(workspace, { expectedVersion: ver, operationId: op('upgrade') }));
  assert.equal(upgraded.ok, true);
  assert.deepEqual(readAt(workspace).data, upgraded.annotations);

  // 损坏 JSON 同理安全降级
  fs.writeFileSync(file, '{ 坏 JSON');
  assert.equal(readAt(workspace), null);
  const corruptWrite = writeAnnotations(request(workspace, { expectedVersion: annotationsVersion({ workspace, subject: SUBJECT, node: NODE }) }));
  assert.equal(corruptWrite.error.code, 'record-corrupt');
  assert.equal(fs.readFileSync(file, 'utf8'), '{ 坏 JSON', '坏记录必须保留，禁止按空文件覆盖');
  assert.equal(readLibrary({ workspace }).subjects.length, 1);
});

test('路径越界与缺少课件均 400 拒绝；监听域归属 annotations', () => {
  const { workspace, annotationsDir } = makeSubject();
  const base = request(workspace);
  for (const subject of ['', 'a/b', 'a\\b', '..', 'no-such']) {
    assert.equal(writeAnnotations({ ...base, subject, operationId: op('sub') }).error.code, 'subject-invalid');
  }
  for (const node of ['', 'Bad.Node', '../x', 'a/b']) {
    assert.equal(writeAnnotations({ ...base, node, operationId: op('nd') }).error.code, 'node-invalid');
  }
  assert.equal(writeAnnotations({ ...base, node: 'net.tcp', operationId: op('miss') }).error.code, 'lesson-missing');
  assert.equal(countFiles(annotationsDir), 0);

  assert.ok(WATCH_DOMAINS.includes('annotations'));
  assert.deepEqual(domainsOfPath('.learning/subjects/demo/annotations/0001-net.layers.json'), ['annotations']);
  assert.deepEqual(domainsOfPath('.learning\\subjects\\demo\\annotations\\0001-net.layers.json'), ['annotations']);
});

test('schema 与落盘文件严格对账，且绝不修改课件 .md', () => {
  const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas/annotations.schema.json'), 'utf8'));
  assert.equal(schema.title, 'Annotations');
  assert.deepEqual(schema.required, ['node', 'operationId', 'updatedAt', 'items']);
  assert.equal(schema.additionalProperties, false);
  const itemSchema = schema.properties.items.items;
  assert.deepEqual(itemSchema.required, ['id', 'note', 'updatedAt', 'anchor']);
  assert.equal(itemSchema.additionalProperties, false);
  const anchorSchema = itemSchema.properties.anchor;
  assert.deepEqual(anchorSchema.required, ['section', 'blockHash', 'hintOffset', 'exact', 'prefix', 'suffix']);
  assert.equal(anchorSchema.additionalProperties, false);

  const { workspace, subjectDir, annotationsDir } = makeSubject();
  const lesson = path.join(subjectDir, 'lessons', '0001-net.layers.md');
  const beforeLesson = fs.readFileSync(lesson);

  const written = writeAnnotations(request(workspace, { operationId: op('schema') }));
  assert.equal(written.ok, true);
  const onDisk = JSON.parse(fs.readFileSync(path.join(annotationsDir, '0001-net.layers.json'), 'utf8'));
  assert.deepEqual(validateAgainstSchema(onDisk, schema), []);
  assert.deepEqual(fs.readFileSync(lesson), beforeLesson, '课件正文必须逐字节不变');

  const bad = {
    node: NODE, operationId: 'op-1', updatedAt: '2026-12-16T00:00:00Z',
    items: [{
      id: 'a-1', note: '', updatedAt: '2026-12-16T00:00:00Z',
      anchor: { section: '', blockHash: 'bad', hintOffset: -1, exact: '', prefix: '', suffix: '', extra: 1 },
    }],
  };
  const problems = validateAgainstSchema(bad, schema);
  assert.ok(problems.some((p) => p.keyword === 'pattern'));
  assert.ok(problems.some((p) => p.keyword === 'minimum'));
  assert.ok(problems.some((p) => p.keyword === 'minLength'));
  assert.ok(problems.some((p) => p.keyword === 'additionalProperties'));
});
