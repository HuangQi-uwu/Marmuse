import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { recordScope, invalidateRecordScope, createScopedLedger } from '../../lib/workspace/record-scope.ts';
import { updateProgressDocument } from '../../lib/core/progress-update.ts';
import { subjectDecision } from '../../lib/guard/subject-policy.ts';

test('record scope: identity, path switch, invalidation, and independent ledgers', () => {
  const rootA = path.resolve('fictional-library-alpha');
  const rootB = path.resolve('fictional-library-beta');
  const aliasA = path.resolve(rootA, '.', 'records', '..');

  invalidateRecordScope();
  const tokenA = recordScope(rootA);
  assert.equal(recordScope(aliasA), tokenA);

  const tokenB = recordScope(rootB);
  assert.notEqual(tokenB, tokenA);
  const tokenA2 = recordScope(rootA);
  assert.notEqual(tokenA2, tokenA);

  invalidateRecordScope();
  const tokenA3 = recordScope(rootA);
  assert.notEqual(tokenA3, tokenA);
  assert.notEqual(tokenA3, tokenA2);

  const factoryA = createScopedLedger();
  const factoryB = createScopedLedger();
  const ledgerA = factoryA(rootA);
  assert.equal(factoryA(aliasA), ledgerA);
  assert.notEqual(factoryB(rootA), ledgerA);

  const ledgerB = factoryA(rootB);
  assert.notEqual(ledgerB, ledgerA);
  const ledgerA2 = factoryA(rootA);
  assert.notEqual(ledgerA2, ledgerA);

  invalidateRecordScope();
  const ledgerA3 = factoryA(rootA);
  assert.notEqual(ledgerA3, ledgerA);
  assert.notEqual(ledgerA3, ledgerA2);
});

test('progress update: field preservation, order, tier updates, invalid maps, and frozen input', () => {
  const tiers = ['未开始', '学习中', '已学完'];
  const otherNode = Object.freeze({ title: '虚构节点甲', status: '学习中', note: '保留引用' });
  const targetNode = Object.freeze({ owner: '虚构教师', status: '未开始', memo: '扩展字段' });
  const doc = Object.freeze({
    version: '虚构版本',
    nodes: Object.freeze({ 'node-other': otherNode, 'node-target': targetNode }),
    project: Object.freeze({ current: '', label: '虚构项目', extra: '保留' }),
    topExtra: '顶层扩展',
  });

  for (const [index, status] of tiers.entries()) {
    const updatedAt = `2030-01-0${index + 1}T00:00:00.000Z`;
    const out = updateProgressDocument(doc, 'node-target', status, updatedAt, '虚构默认科目');
    assert.notEqual(out, doc);
    assert.deepEqual(Object.keys(out), ['version', 'nodes', 'project', 'topExtra', 'updated_at']);
    assert.equal(out.version, '虚构版本');
    assert.equal(out.topExtra, '顶层扩展');
    assert.equal(out.updated_at, updatedAt);
    assert.notEqual(out.nodes, doc.nodes);
    assert.equal(out.nodes['node-other'], otherNode);
    assert.notEqual(out.nodes['node-target'], targetNode);
    assert.deepEqual(Object.keys(out.nodes['node-target']), ['owner', 'status', 'memo']);
    assert.deepEqual(out.nodes['node-target'], { owner: '虚构教师', status, memo: '扩展字段' });
    assert.notEqual(out.project, doc.project);
    assert.deepEqual(Object.keys(out.project), ['current', 'label', 'extra']);
    assert.deepEqual(out.project, { current: '', label: '虚构项目', extra: '保留' });
    assert.equal(doc.nodes['node-target'].status, '未开始');
  }

  const intact = Object.freeze({ status: '未开始', note: '保留引用' });
  const nonPlain = updateProgressDocument(
    { nodes: null, project: '虚构坏项目', keep: '顶层保留' },
    'node-new',
    '学习中',
    '2030-02-01T00:00:00.000Z',
    '虚构默认科目',
  );
  assert.equal(nonPlain.keep, '顶层保留');
  assert.deepEqual(nonPlain.nodes, { 'node-new': { status: '学习中' } });
  assert.deepEqual(nonPlain.project, { current: '虚构默认科目' });

  const badRow = updateProgressDocument(
    { nodes: { broken: '不是映射', intact }, project: {} },
    'broken',
    '已学完',
    '2030-02-02T00:00:00.000Z',
    '虚构默认科目',
  );
  assert.deepEqual(badRow.nodes.broken, { status: '已学完' });
  assert.equal(badRow.nodes.intact, intact);
  assert.deepEqual(badRow.project, { current: '虚构默认科目' });

  const nonString = updateProgressDocument(
    { nodes: { n: { status: '未开始' } }, project: { current: 7, label: '虚构标签' } },
    'n',
    '已学完',
    '2030-02-03T00:00:00.000Z',
    '虚构默认科目',
  );
  assert.equal(nonString.project.current, '虚构默认科目');
  assert.deepEqual(Object.keys(nonString.project), ['current', 'label']);
  assert.equal(nonString.project.label, '虚构标签');

  const minimal = updateProgressDocument(
    { note: '虚构顶层' },
    'n-min',
    '未开始',
    '2030-02-04T00:00:00.000Z',
    '虚构默认科目',
  );
  assert.deepEqual(Object.keys(minimal), ['note', 'updated_at', 'nodes', 'project']);
  assert.deepEqual(minimal.nodes, { 'n-min': { status: '未开始' } });
  assert.deepEqual(minimal.project, { current: '虚构默认科目' });
});

test('subject policy: unbound, wrong workspace, widened subject, unauthorized', () => {
  const scope = Object.freeze({
    workspace: '虚构书库甲',
    subject: '虚构数学',
    extraSubjects: new Set(['虚构物理']),
  });

  assert.equal(subjectDecision(null, '虚构书库甲', '虚构数学'), 'unbound');
  assert.equal(subjectDecision(null, '', ''), 'unbound');
  assert.equal(subjectDecision(scope, '虚构书库乙', '虚构数学'), 'workspace');
  assert.equal(subjectDecision(scope, '', '虚构数学'), 'workspace');
  assert.equal(subjectDecision(scope, '虚构书库甲', ''), 'allow');
  assert.equal(subjectDecision(scope, '虚构书库甲', '虚构数学'), 'allow');
  assert.equal(subjectDecision(scope, '虚构书库甲', '虚构物理'), 'allow');
  assert.equal(subjectDecision(scope, '虚构书库甲', '虚构化学'), 'subject');
});
