import test from 'node:test';
import assert from 'node:assert/strict';
import { submitAttempt } from '../../lib/workspace/attempt-submit.ts';

const VERSION = '虚构版本-7';

function entry(n, extra = {}) {
  const minute = String(Math.floor(n / 60)).padStart(2, '0');
  const second = String(n % 60).padStart(2, '0');
  return {
    时: `2031-01-01T00:${minute}:${second}.000Z`,
    选: n % 4,
    对: n % 2 === 0,
    自评: `虚构自评-${n}`,
    错因: `虚构错因-${n}`,
    预测: `虚构预测-${n}`,
    作答: `虚构作答-${n}`,
    ...extra,
  };
}

function draft(label) {
  return {
    文本: `虚构草稿-${label}`,
    时: '2031-02-02T02:02:02.000Z',
  };
}

function submission(overrides = {}) {
  return {
    node: '虚构节点-甲',
    lesson: '虚构课件-乙',
    operationId: '虚构操作-001',
    expectedVersion: VERSION,
    at: '2031-03-03T03:03:03.000Z',
    changes: [],
    ...overrides,
  };
}

function makePort({
  replay = { kind: 'fresh' },
  inspect = { corrupt: false, version: VERSION, data: null },
  saveResult = { ok: true, version: VERSION, 标记: '虚构保存成功' },
  pruneImpl = (drafts) => ({ ...drafts }),
} = {}) {
  const events = [];
  const calls = [];
  const state = {
    saved: [],
    remembered: [],
    pruned: [],
    rejected: [],
  };
  const refusals = {
    operation: { ok: false, reason: 'operation' },
    version: { ok: false, reason: 'version' },
    corrupt: { ok: false, reason: 'corrupt' },
  };

  const port = {
    replay() {
      events.push('replay');
      calls.push(['replay']);
      return replay;
    },
    inspect() {
      events.push('inspect');
      calls.push(['inspect']);
      return inspect;
    },
    reject(reason) {
      events.push(`reject:${reason}`);
      calls.push(['reject', reason]);
      state.rejected.push(reason);
      return refusals[reason];
    },
    prune(drafts, written) {
      events.push('prune');
      calls.push(['prune']);
      state.pruned.push({ drafts: { ...drafts }, written: [...written] });
      return pruneImpl(drafts, written);
    },
    save(next) {
      events.push('save');
      calls.push(['save']);
      state.saved.push(next);
      return saveResult;
    },
    remember(result) {
      events.push('remember');
      calls.push(['remember']);
      state.remembered.push(result);
    },
  };

  return { port, events, calls, state, refusals, saveResult };
}

const called = (harness) => harness.calls.map(([name]) => name);

test('回放命中时直接返回回放响应，不触碰其他端口', () => {
  const response = { ok: true, version: VERSION, 标记: '虚构回放' };
  const harness = makePort({ replay: { kind: 'replay', response } });

  const result = submitAttempt(
    submission({ changes: [{ id: 'q1', entry: entry(1) }] }),
    harness.port,
  );

  assert.equal(result, response);
  assert.deepEqual(called(harness), ['replay']);
});

test('回放冲突时按 operation 拒绝，不检查状态', () => {
  const harness = makePort({ replay: { kind: 'conflict' } });

  const result = submitAttempt(
    submission({ changes: [{ id: 'q1', entry: entry(1) }] }),
    harness.port,
  );

  assert.equal(result, harness.refusals.operation);
  assert.deepEqual(called(harness), ['replay', 'reject']);
  assert.deepEqual(harness.state.rejected, ['operation']);
});

test('fresh 损坏优先于版本不符', () => {
  const harness = makePort({
    inspect: { corrupt: true, version: '虚构版本-旧', data: null },
  });

  const result = submitAttempt(
    submission({ changes: [{ id: 'q1', entry: entry(1) }] }),
    harness.port,
  );

  assert.equal(result, harness.refusals.corrupt);
  assert.deepEqual(called(harness), ['replay', 'inspect', 'reject']);
  assert.deepEqual(harness.state.rejected, ['corrupt']);
  assert.equal(harness.state.saved.length, 0);
});

test('fresh 版本不符时按 version 拒绝', () => {
  const harness = makePort({
    inspect: { corrupt: false, version: '虚构版本-新', data: null },
  });

  const result = submitAttempt(
    submission({ changes: [{ id: 'q1', entry: entry(1) }] }),
    harness.port,
  );

  assert.equal(result, harness.refusals.version);
  assert.deepEqual(called(harness), ['replay', 'inspect', 'reject']);
  assert.deepEqual(harness.state.rejected, ['version']);
  assert.equal(harness.state.saved.length, 0);
});

test('空数据有新草稿时按指定顺序建记录并交 prune', () => {
  const d = draft('甲');
  const cmd = submission({ changes: [{ id: 'q-draft', draft: d }] });
  const harness = makePort();

  const result = submitAttempt(cmd, harness.port);

  assert.equal(result, harness.saveResult);
  assert.equal(harness.state.saved.length, 1);

  const next = harness.state.saved[0];
  assert.deepEqual(Object.keys(next), [
    '节点',
    '课件',
    '最后写入',
    '题',
    '草稿',
    '幂等键',
  ]);
  assert.equal(next.节点, cmd.node);
  assert.equal(next.课件, cmd.lesson);
  assert.equal(next.最后写入, cmd.at);
  assert.equal(next.幂等键, cmd.operationId);
  assert.deepEqual(next.题, {});
  assert.deepEqual(next.草稿, { 'q-draft': d });

  assert.deepEqual(harness.state.pruned, [
    { drafts: { 'q-draft': d }, written: ['q-draft'] },
  ]);
  assert.equal(harness.state.remembered[0], harness.saveResult);
});

test('空数据正式作答按指定顺序建题记录且不生成草稿字段', () => {
  const e = entry(1);
  const harness = makePort();

  const result = submitAttempt(
    submission({ changes: [{ id: 'q-new', entry: e }] }),
    harness.port,
  );

  assert.equal(result, harness.saveResult);
  const next = harness.state.saved[0];

  assert.deepEqual(Object.keys(next), [
    '节点',
    '课件',
    '最后写入',
    '题',
    '幂等键',
  ]);
  assert.deepEqual(Object.keys(next.题), ['q-new']);
  assert.deepEqual(Object.keys(next.题['q-new']), [
    'id',
    '作答历史',
    '上次结果',
  ]);
  assert.equal(next.题['q-new'].id, 'q-new');
  assert.deepEqual(next.题['q-new'].作答历史, [e]);
  assert.deepEqual(next.题['q-new'].上次结果, e);
  assert.equal('草稿' in next, false);
});

test('正式作答保留已有草稿', () => {
  const oldEntry = entry(1);
  const freshEntry = entry(2);
  const data = {
    节点: '旧节点',
    课件: '旧课件',
    最后写入: '旧时间',
    题: {
      q1: {
        id: 'q1',
        作答历史: [oldEntry],
        上次结果: oldEntry,
      },
    },
    草稿: { q1: draft('保留'), q2: draft('旁观') },
    幂等键: '旧操作',
  };
  const harness = makePort({
    inspect: { corrupt: false, version: VERSION, data },
  });

  const result = submitAttempt(
    submission({ changes: [{ id: 'q1', entry: freshEntry }] }),
    harness.port,
  );

  assert.equal(result, harness.saveResult);
  const next = harness.state.saved[0];
  assert.deepEqual(next.题.q1.作答历史, [oldEntry, freshEntry]);
  assert.deepEqual(next.题.q1.上次结果, freshEntry);
  assert.deepEqual(next.草稿, data.草稿);
});

test('草稿变更只改草稿，交给 prune 并采用其结果', () => {
  const prior = entry(1);
  const data = {
    节点: '旧节点',
    课件: '旧课件',
    最后写入: '旧时间',
    题: {
      q1: {
        id: 'q1',
        作答历史: [prior],
        上次结果: prior,
      },
    },
    草稿: { 'q-old': draft('旧') },
    幂等键: '旧操作',
  };
  const snapshot = structuredClone(data);
  const freshDraft = draft('新');
  const prunedDraft = draft('剪后出现');
  const harness = makePort({
    inspect: { corrupt: false, version: VERSION, data },
    pruneImpl: (drafts) => ({ ...drafts, 'q-extra': prunedDraft }),
  });

  const result = submitAttempt(
    submission({ changes: [{ id: 'q-new', draft: freshDraft }] }),
    harness.port,
  );

  assert.equal(result, harness.saveResult);
  assert.deepEqual(data, snapshot);
  assert.deepEqual(harness.state.pruned, [
    {
      drafts: { 'q-old': data.草稿['q-old'], 'q-new': freshDraft },
      written: ['q-new'],
    },
  ]);

  const next = harness.state.saved[0];
  assert.deepEqual(next.题, snapshot.题);
  assert.deepEqual(next.草稿, {
    'q-old': data.草稿['q-old'],
    'q-new': freshDraft,
    'q-extra': prunedDraft,
  });
});

test('每题历史只保留最近50条并保留未知字段', () => {
  const history = Array.from({ length: 50 }, (_, i) => entry(i + 1));
  const q2Entry = entry(60);
  const data = {
    节点: '旧节点',
    课件: '旧课件',
    最后写入: '旧时间',
    幂等键: '旧操作',
    题: {
      q1: {
        id: 'q1',
        作答历史: history,
        上次结果: history[49],
        题目未知: '保留',
      },
      q2: {
        id: 'q2',
        作答历史: [q2Entry],
        上次结果: q2Entry,
      },
    },
    草稿: { q1: draft('旧草稿') },
  };
  const q2Snapshot = structuredClone(data.题.q2);
  const freshEntry = entry(51, { 作答未知: '保留' });
  const harness = makePort({
    inspect: { corrupt: false, version: VERSION, data },
  });

  const result = submitAttempt(
    submission({ changes: [{ id: 'q1', entry: freshEntry }] }),
    harness.port,
  );

  assert.equal(result, harness.saveResult);
  const next = harness.state.saved[0];
  assert.equal(next.题.q1.作答历史.length, 50);
  assert.deepEqual(next.题.q1.作答历史, [...history.slice(1), freshEntry]);
  assert.deepEqual(next.题.q1.上次结果, freshEntry);
  assert.equal(next.题.q1.题目未知, '保留');
  assert.deepEqual(Object.keys(next.题.q1), [
    'id',
    '作答历史',
    '上次结果',
    '题目未知',
  ]);
  assert.deepEqual(next.题.q2, q2Snapshot);
  assert.deepEqual(next.草稿, data.草稿);
});

test('写入失败时返回拒绝且不 remember', () => {
  const saveRefusal = { ok: false, reason: 'save' };
  const harness = makePort({
    inspect: { corrupt: false, version: VERSION, data: null },
    saveResult: saveRefusal,
  });

  const result = submitAttempt(
    submission({ changes: [{ id: 'q1', entry: entry(1) }] }),
    harness.port,
  );

  assert.equal(result, saveRefusal);
  assert.equal(harness.state.saved.length, 1);
  assert.deepEqual(harness.state.remembered, []);
  assert.equal(called(harness).filter((name) => name === 'save').length, 1);
});

test('成功后只保存一次，并按 save→remember 顺序收尾', () => {
  const harness = makePort();

  const result = submitAttempt(
    submission({ changes: [{ id: 'q1', entry: entry(1) }] }),
    harness.port,
  );

  assert.equal(result, harness.saveResult);
  assert.equal(called(harness).filter((name) => name === 'save').length, 1);
  assert.deepEqual(
    harness.events.filter((event) =>
      ['save', 'remember'].includes(event),
    ),
    ['save', 'remember'],
  );
  assert.equal(harness.state.remembered[0], harness.saveResult);
});

test('不修改 inspect 数据，保留未知字段和原有属性顺序', () => {
  const oldEntry = entry(1);
  const data = {
    顶层未知甲: { 说明: '虚构' },
    节点: '旧节点',
    题: {
      q1: {
        id: 'q1',
        作答历史: [oldEntry],
        上次结果: oldEntry,
        题目未知: '保留',
      },
    },
    课件: '旧课件',
    最后写入: '旧时间',
    草稿: { q1: draft('旧草稿') },
    幂等键: '旧操作',
    顶层未知乙: 42,
  };
  const snapshot = structuredClone(data);
  const freshEntry = entry(2, { 作答未知: '保留' });
  const cmd = submission({
    node: '新节点',
    lesson: '新课件',
    operationId: '新操作',
    at: '2031-04-04T04:04:04.000Z',
    changes: [{ id: 'q1', entry: freshEntry }],
  });
  const harness = makePort({
    inspect: { corrupt: false, version: VERSION, data },
  });

  const result = submitAttempt(cmd, harness.port);

  assert.equal(result, harness.saveResult);
  assert.deepEqual(data, snapshot);

  const next = harness.state.saved[0];
  assert.notEqual(next, data);
  assert.deepEqual(Object.keys(next), Object.keys(snapshot));
  assert.equal(next.节点, cmd.node);
  assert.equal(next.课件, cmd.lesson);
  assert.equal(next.最后写入, cmd.at);
  assert.equal(next.幂等键, cmd.operationId);
  assert.deepEqual(next.顶层未知甲, snapshot.顶层未知甲);
  assert.equal(next.顶层未知乙, 42);
  assert.deepEqual(next.草稿, snapshot.草稿);

  assert.notEqual(next.题.q1, data.题.q1);
  assert.notEqual(next.题.q1.作答历史, data.题.q1.作答历史);
  assert.deepEqual(Object.keys(next.题.q1), [
    'id',
    '作答历史',
    '上次结果',
    '题目未知',
  ]);
  assert.deepEqual(next.题.q1.作答历史, [oldEntry, freshEntry]);
  assert.equal(next.题.q1.题目未知, '保留');
});
