import { RECORD_FIELDS } from '../../lib/core/contracts.ts';
import { removeTree } from './fixtures/fs-rm.mjs';
import { resolveWorkspace } from '../../lib/workspace/workspace.ts';
/* 特征化测试：Host 路由 · `POST /api/marmuse/annotations`（新同构格式） */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

import { ANNOTATIONS_PATH, registerAnnotationRoutes } from '../../lib/routes/records.ts';
import { annotationsVersion, readAnnotations } from '../../lib/workspace/annotations.ts';
import { readLibrary } from '../../lib/workspace/library.ts';

const TEMPS = [];
after(() => {
  for (const dir of TEMPS) removeTree(dir);
});

const SUBJECT = 'demo';
const NODE = 'net.layers';

function makeHome() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'marmuse-annotations-route-'));
  TEMPS.push(root);
  const home = path.join(root, 'dsh');
  const workspace = path.join(root, 'ws');
  const subjectDir = path.join(workspace, '.learning', 'subjects', SUBJECT);
  fs.mkdirSync(path.join(subjectDir, 'lessons'), { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'marmuse-config.yaml'), `workspace: ${JSON.stringify(workspace)}\n`);
  fs.writeFileSync(path.join(subjectDir, 'subject.yaml'), `slug: ${SUBJECT}\nname: 标注\n`);
  fs.writeFileSync(path.join(subjectDir, 'curriculum.yaml'), `nodes:\n  - id: ${NODE}\n    title: 分层\n    status: 未开始\n`);
  fs.writeFileSync(path.join(subjectDir, 'progress.yaml'), 'updated_at: "2026-09-24"\nnodes: {}\nproject:\n  current: ""\n');
  fs.writeFileSync(path.join(subjectDir, 'lessons', `0001-${NODE}.md`), '## 分层\n\n网络分四层。\n\n每层各管一段。\n');
  return { root, home, workspace, subjectDir, annotationsDir: path.join(subjectDir, 'annotations') };
}

function connect() {
  const routes = [];
  const labels = [];
  const child = {
    connection: { fetch: { register: (route) => { routes.push(route); return () => {}; } } },
    effect: (fn, label) => { labels.push(label); return fn(); },
  };
  const injections = [];
  const ctx = { inject: (names, handler) => { injections.push(names); handler(child); } };
  registerAnnotationRoutes(ctx);
  return { injections, routes, labels, route: routes[0] };
}

function post(route, body, init = {}) {
  return route.fetch(new Request('http://127.0.0.1' + ANNOTATIONS_PATH, Object.assign({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body && !Array.isArray(body) && typeof body === 'object' ? { workspace: resolveWorkspace(), ...body } : body),
  }, init)));
}

let seq = 0;
const op = (name) => `${name}-${process.pid}-${++seq}`;

function annotation(overrides = {}) {
  return {
    id: 'a-1',
    note: '这里要回看',
    updatedAt: '2026-12-16T09:00:00.000Z',
    anchor: {
      section: '分层',
      blockHash: 'a1b2c3d4',
      hintOffset: 2,
      exact: '网络分四层',
      prefix: '分层\n',
      suffix: '。\n每层各管一段。',
      ...(overrides.anchor || {}),
    },
    ...overrides,
    ...(overrides.anchor ? { anchor: { section: '分层', blockHash: 'a1b2c3d4', hintOffset: 2, exact: '网络分四层', prefix: '分层\n', suffix: '。\n每层各管一段。', ...overrides.anchor } } : {}),
  };
}

function submission(workspace, overrides = {}) {
  return Object.assign({
    subject: SUBJECT,
    node: NODE,
    items: [annotation()],
    operationId: op('post'),
    expectedVersion: annotationsVersion({ workspace, subject: SUBJECT, node: NODE }),
  }, overrides);
}

test('路由注册形状正确，缺 connection / effect 时安全跳过', () => {
  const { routes, labels, injections } = connect();
  assert.equal(routes.length, 1);
  assert.equal(routes[0].path, '/api/marmuse/annotations');
  assert.deepEqual(routes[0].methods, ['POST']);
  assert.equal(routes[0].requestBody, 'buffered');
  assert.deepEqual(labels, ['marmuse: 课件标注路由']);
  assert.deepEqual(injections, [['connection']]);

  const nothing = [];
  for (const ctx of [undefined, null, {}, { inject: (_n, h) => h({}) },
    { inject: (_n, h) => h({ connection: { fetch: { register: (r) => nothing.push(r) } } }) }]) {
    assert.doesNotThrow(() => registerAnnotationRoutes(ctx));
  }
  assert.deepEqual(nothing, []);
});

test('POST 落盘 + 跨请求 readLibrary 读回 + 幂等重放 + 全量替换', async () => {
  const { home, workspace, annotationsDir } = makeHome();
  process.env.DSH_HOME = home;
  const { route } = connect();

  const before = readLibrary({ workspace }).subjects[0].nodes[0];
  assert.equal(before.annotations.present, false);

  const body = submission(workspace, { expectedVersion: before.annotations.version });
  const response = await post(route, body);
  assert.equal(response.status, 200);
  const receipt = await response.json();
  assert.deepEqual(Object.keys(receipt).sort(), [...RECORD_FIELDS.annotations.success].sort());
  assert.equal(receipt.ok, true);
  assert.equal(receipt.annotations.node, NODE);
  assert.equal(receipt.annotations.items[0].note, '这里要回看');

  // 跨请求读回
  const refreshed = readLibrary({ workspace }).subjects[0].nodes[0];
  assert.equal(refreshed.annotations.present, true);
  assert.equal(refreshed.annotations.version, receipt.version);
  assert.deepEqual(refreshed.annotations.items, receipt.annotations.items);

  // 同 opId 重放：字节不变
  const file = path.join(annotationsDir, `0001-${NODE}.json`);
  const bytes = fs.readFileSync(file);
  const replay = await post(route, body);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), receipt);
  assert.deepEqual(fs.readFileSync(file), bytes);

  // 旧版使用 annotations 字段。重放应返回同一回执并保留原文件。
  const { items, ...legacy } = body;
  assert.deepEqual(await (await post(route, { ...legacy, annotations: items })).json(), receipt);
  assert.deepEqual(fs.readFileSync(file), bytes);

  // 全量替换
  const second = await (await post(route, submission(workspace, {
    items: [annotation({ id: 'b-2', note: '只留第二条' })],
    expectedVersion: receipt.version,
    operationId: op('replace'),
  }))).json();
  assert.equal(second.ok, true);
  assert.deepEqual(second.annotations.items.map((x) => x.id), ['b-2']);
});

test('版本冲突与同 opId 换内容：409 拒绝并带回当前标注，不写盘', async () => {
  const { home, workspace, annotationsDir } = makeHome();
  process.env.DSH_HOME = home;
  const { route } = connect();

  const opId = op('first');
  const first = await (await post(route, submission(workspace, { operationId: opId }))).json();
  const file = path.join(annotationsDir, `0001-${NODE}.json`);
  const bytes = fs.readFileSync(file);

  const stale = await post(route, submission(workspace, {
    items: [annotation({ id: 'b-2', note: '乙' })],
    expectedVersion: '0000000000000000',
    operationId: op('stale'),
  }));
  assert.equal(stale.status, 409);
  const refused = await stale.json();
  assert.equal(refused.error.code, 'version-conflict');
  assert.equal(refused.version, first.version);
  assert.deepEqual(refused.annotations, first.annotations);
  assert.deepEqual(fs.readFileSync(file), bytes);

  const opConflict = await post(route, submission(workspace, {
    operationId: opId,
    items: [annotation({ note: '换内容' })],
    expectedVersion: first.version,
  }));
  assert.equal(opConflict.status, 409);
  assert.equal((await opConflict.json()).error.code, 'operation-id-conflict');
});

test('坏请求 400 / 非 POST 405 / 无工作区 500，且绝不改写课件', async () => {
  const { home, workspace, subjectDir } = makeHome();
  process.env.DSH_HOME = home;
  const { route } = connect();
  const lesson = path.join(subjectDir, 'lessons', `0001-${NODE}.md`);
  const lessonBytes = fs.readFileSync(lesson);

  assert.equal((await post(route, null, { body: '非 JSON' })).status, 400);
  assert.equal((await route.fetch(new Request('http://127.0.0.1' + ANNOTATIONS_PATH, { method: 'GET' }))).status, 405);
  assert.equal((await post(route, submission(workspace, { items: {}, operationId: op('bad') }))).status, 400);

  process.env.DSH_HOME = path.join(home, 'missing');
  const noWs = await post(route, { subject: SUBJECT, node: NODE });
  assert.equal(noWs.status, 500);
  assert.equal((await noWs.json()).error.code, 'no-workspace');

  process.env.DSH_HOME = home;
  assert.deepEqual(fs.readFileSync(lesson), lessonBytes);
  assert.equal(readAnnotations({ workspace, subject: SUBJECT, node: NODE }), null);
});
