import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEDGER_MAX,
  OPERATION_ID_MAX,
  checkOperationId,
  fingerprintOf,
  versionMatches,
  IdempotencyLedger,
} from '../../lib/core/fence.ts';
import {
  subscribeNotices,
  setWatchBackend,
  watchBackend,
  publishChange,
  sseFrame,
  sseGreeting,
} from '../../lib/watch/notice.ts';

test('操作 ID 校验按码点计数并区分空与超长', () => {
  assert.equal(LEDGER_MAX, 200);
  assert.equal(OPERATION_ID_MAX, 200);
  assert.deepEqual(checkOperationId('  虚构任务-甲  '), { ok: true, id: '虚构任务-甲' });
  assert.deepEqual(checkOperationId(''), { ok: false, reason: 'empty' });
  assert.deepEqual(checkOperationId(' \t\n '), { ok: false, reason: 'empty' });
  assert.deepEqual(checkOperationId(' '.repeat(OPERATION_ID_MAX + 1)), { ok: false, reason: 'empty' });
  for (const raw of [null, undefined, 0, 200, false, true, {}, [], new String('虚构任务'), Symbol('虚构')]) {
    assert.deepEqual(checkOperationId(raw), { ok: false, reason: 'empty' });
  }
  const atLimit = '😀'.repeat(OPERATION_ID_MAX);
  assert.equal(atLimit.length, OPERATION_ID_MAX * 2);
  assert.deepEqual(checkOperationId(`  ${atLimit}  `), { ok: true, id: atLimit });
  const overLimit = '😀'.repeat(OPERATION_ID_MAX + 1);
  assert.deepEqual(checkOperationId(overLimit), { ok: false, reason: 'too-long' });
  assert.deepEqual(checkOperationId(` ${overLimit} `), { ok: false, reason: 'too-long' });
});

test('指纹按 NUL 拼接，版本比较仅裁剪期望值', () => {
  assert.equal(fingerprintOf([]), '');
  assert.equal(fingerprintOf(['虚构课程', '第1版']), '虚构课程\0第1版');
  assert.equal(fingerprintOf(['', '']), '\0');
  const frozen = Object.freeze(['分段甲', '分段乙']);
  assert.equal(fingerprintOf(frozen), '分段甲\0分段乙');
  assert.equal(versionMatches('  v7  ', 'v7'), true);
  assert.equal(versionMatches('v7', ' v7 '), false);
  assert.equal(versionMatches(7, '7'), true);
  assert.equal(versionMatches(' 7 ', 7), true);
  assert.equal(versionMatches(null, 'null'), true);
  assert.equal(versionMatches(undefined, 'undefined'), true);
  assert.equal(versionMatches('   ', ''), true);
  let nested = false;
  const expected = {
    toString() {
      nested = versionMatches('  内层  ', '内层');
      return '  外层  ';
    },
  };
  assert.equal(versionMatches(expected, '外层'), true);
  assert.equal(nested, true);
  const current = {
    toString() {
      return checkOperationId('  当前版本  ').id;
    },
  };
  assert.equal(versionMatches(' 当前版本 ', current), true);
});

test('账本默认容量为 200，查询分支与实例隔离', () => {
  const ledger = new IdempotencyLedger();
  const other = new IdempotencyLedger();
  assert.equal(ledger.max, LEDGER_MAX);
  assert.equal(ledger.size, 0);
  assert.deepEqual(ledger.lookup('op-miss', 'fp-miss'), { kind: 'fresh', fingerprint: 'fp-miss' });
  assert.equal(ledger.size, 0);
  const stored = [];
  for (let index = 0; index < LEDGER_MAX; index += 1) {
    const response = { id: `虚构响应-${index}`, marker: index };
    stored.push(response);
    ledger.remember(`op-${index}`, `fp-${index}`, response);
  }
  assert.equal(ledger.size, LEDGER_MAX);
  const replay = ledger.lookup('op-0', 'fp-0');
  assert.equal(replay.kind, 'replay');
  assert.equal(replay.response, stored[0]);
  const conflict = ledger.lookup('op-0', 'fp-different');
  assert.equal(conflict.kind, 'conflict');
  assert.equal(conflict.response, stored[0]);
  assert.equal(ledger.lookup('op-0', 'fp-0').response, stored[0]);
  const overflow = { id: '虚构响应-溢出' };
  ledger.remember('op-overflow', 'fp-overflow', overflow);
  assert.equal(ledger.size, LEDGER_MAX);
  assert.equal(ledger.lookup('op-0', 'fp-0').kind, 'fresh');
  assert.equal(ledger.lookup('op-1', 'fp-1').response, stored[1]);
  assert.equal(ledger.lookup('op-overflow', 'fp-overflow').response, overflow);
  other.remember('op-0', 'fp-alias', { id: '虚构响应-另一实例' });
  assert.equal(other.size, 1);
  assert.equal(ledger.lookup('op-0', 'fp-0').kind, 'fresh');
  assert.equal(other.lookup('op-0', 'fp-alias').kind, 'replay');
  assert.equal(ledger.lookup('op-x', 'fp-x').kind, 'fresh');
});

test('自定义容量下淘汰最早项且查询不改变顺序', () => {
  const ledger = new IdempotencyLedger(3);
  assert.equal(ledger.max, 3);
  const responses = ['甲', '乙', '丙'].map((tag) => ({ tag }));
  ledger.remember('op-甲', 'fp-甲', responses[0]);
  ledger.remember('op-乙', 'fp-乙', responses[1]);
  ledger.remember('op-丙', 'fp-丙', responses[2]);
  assert.equal(ledger.size, 3);
  assert.equal(ledger.lookup('op-甲', 'fp-甲').response, responses[0]);
  assert.equal(ledger.lookup('op-甲', 'fp-错').kind, 'conflict');
  ledger.remember('op-丁', 'fp-丁', { tag: '丁' });
  assert.equal(ledger.size, 3);
  assert.equal(ledger.lookup('op-甲', 'fp-甲').kind, 'fresh');
  assert.equal(ledger.lookup('op-乙', 'fp-乙').response, responses[1]);
  assert.equal(ledger.lookup('op-丙', 'fp-丙').response, responses[2]);
  assert.equal(ledger.lookup('op-丁', 'fp-丁').response.tag, '丁');
  assert.equal(ledger.lookup('op-乙', 'fp-乙').kind, 'replay');
  ledger.remember('op-戊', 'fp-戊', { tag: '戊' });
  assert.equal(ledger.lookup('op-乙', 'fp-乙').kind, 'fresh');
  assert.equal(ledger.lookup('op-丙', 'fp-丙').response, responses[2]);
  assert.equal(ledger.lookup('op-丁', 'fp-丁').response.tag, '丁');
  assert.equal(ledger.lookup('op-戊', 'fp-戊').response.tag, '戊');
});

test('容量已满时覆盖写入也先淘汰最早项', () => {
  const ledger = new IdempotencyLedger(2);
  const first = { tag: '旧甲' };
  const second = { tag: '旧乙' };
  const replacement = { tag: '新乙' };
  ledger.remember('op-甲', 'fp-甲', first);
  ledger.remember('op-乙', 'fp-乙', second);
  ledger.remember('op-乙', 'fp-乙-新', replacement);
  assert.equal(ledger.size, 1);
  assert.equal(ledger.lookup('op-甲', 'fp-甲').kind, 'fresh');
  const replay = ledger.lookup('op-乙', 'fp-乙-新');
  assert.equal(replay.kind, 'replay');
  assert.equal(replay.response, replacement);
  const conflict = ledger.lookup('op-乙', 'fp-乙');
  assert.equal(conflict.kind, 'conflict');
  assert.equal(conflict.response, replacement);
  const single = new IdempotencyLedger(1);
  const singleReplacement = { tag: '单新' };
  single.remember('op-单', 'fp-一', { tag: '单一' });
  single.remember('op-单', 'fp-二', singleReplacement);
  assert.equal(single.size, 1);
  assert.equal(single.lookup('op-单', 'fp-二').response, singleReplacement);
});

test('通知默认状态、后端设置与首次发布序号', () => {
  assert.equal(watchBackend(), '未起');
  assert.equal(sseGreeting(), ': marmuse connected backend=未起 seq=0\n\n');
  setWatchBackend('虚构后端-甲');
  assert.equal(watchBackend(), '虚构后端-甲');
  assert.equal(sseGreeting(), ': marmuse connected backend=虚构后端-甲 seq=0\n\n');
  const domains = Object.freeze(['lesson', 'lesson']);
  const first = publishChange(domains, new Date('2031-01-02T03:04:05.678Z'));
  assert.equal(first.kind, 'changed');
  assert.equal(first.seq, 1);
  assert.deepEqual(first.domains, ['lesson']);
  assert.equal(first.at, '2031-01-02T03:04:05.678Z');
  assert.deepEqual(domains, ['lesson', 'lesson']);
  const before = Date.now();
  const second = publishChange(['lesson']);
  const after = Date.now();
  assert.equal(second.kind, 'changed');
  assert.equal(second.seq, 2);
  assert.deepEqual(second.domains, ['lesson']);
  const timestamp = Date.parse(second.at);
  assert.equal(Number.isNaN(timestamp), false);
  assert.equal(new Date(timestamp).toISOString(), second.at);
  assert.ok(timestamp >= before && timestamp <= after);
  assert.notEqual(first, second);
});

test('相同通知订阅函数只登记一次且注销幂等', (t) => {
  const calls = [];
  const sink = (notice) => calls.push(notice.seq);
  const offFirst = subscribeNotices(sink);
  const offSecond = subscribeNotices(sink);
  t.after(() => {
    offFirst();
    offSecond();
  });
  const first = publishChange(['lesson'], new Date('2031-02-01T00:00:00.000Z'));
  assert.deepEqual(calls, [first.seq]);
  offFirst();
  offFirst();
  offSecond();
  const second = publishChange(['lesson'], new Date('2031-02-01T00:00:01.000Z'));
  assert.deepEqual(calls, [first.seq]);
  assert.ok(second.seq > first.seq);
});

test('投递按调用开始快照并隔离同步异常', (t) => {
  const seen = [];
  let offB;
  const listenerA = (notice) => {
    seen.push(['甲', notice]);
    offB();
    throw new Error('虚构订阅者异常');
  };
  const listenerB = (notice) => {
    seen.push(['乙', notice]);
  };
  const offA = subscribeNotices(listenerA);
  offB = subscribeNotices(listenerB);
  t.after(() => {
    offA();
    offB();
  });
  let returned;
  assert.doesNotThrow(() => {
    returned = publishChange(['lesson'], new Date('2031-03-01T00:00:00.000Z'));
  });
  assert.deepEqual(seen.map(([name]) => name), ['甲', '乙']);
  assert.equal(seen[0][1], returned);
  assert.equal(seen[1][1], returned);
});

test('嵌套发布与订阅变化遵循各自调用开始时的快照', (t) => {
  const events = [];
  let outerNotice;
  let nestedNotice;
  let offB;
  let offD;
  const listenerD = (notice) => events.push(['丁', notice.seq]);
  const listenerA = (notice) => {
    events.push(['甲', notice.seq]);
    if (outerNotice === undefined) {
      outerNotice = notice;
      offB();
      offD = subscribeNotices(listenerD);
      nestedNotice = publishChange(['lesson'], new Date('2031-04-01T00:00:02.000Z'));
    }
  };
  const listenerB = (notice) => events.push(['乙', notice.seq]);
  const offA = subscribeNotices(listenerA);
  offB = subscribeNotices(listenerB);
  t.after(() => {
    offA();
    offB();
    offD?.();
  });
  const returned = publishChange(['lesson'], new Date('2031-04-01T00:00:01.000Z'));
  assert.equal(returned, outerNotice);
  assert.equal(nestedNotice.seq, returned.seq + 1);
  assert.deepEqual(events, [
    ['甲', returned.seq],
    ['甲', nestedNotice.seq],
    ['丁', nestedNotice.seq],
    ['乙', returned.seq],
  ]);
});

test('SSE 帧与问候反映当前后端与序号', () => {
  setWatchBackend('虚构后端-乙');
  const notice = publishChange(['lesson'], new Date('2031-05-01T06:07:08.090Z'));
  assert.equal(sseFrame(notice), `data: ${JSON.stringify(notice)}\n\n`);
  assert.deepEqual(JSON.parse(sseFrame(notice).slice(6, -2)), notice);
  assert.equal(sseGreeting(), `: marmuse connected backend=虚构后端-乙 seq=${notice.seq}\n\n`);
});
