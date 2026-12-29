/* 纯函数域：写入栅栏的判据（lib/core/fence.ts）+ 题库题型与字段（lib/core/questions.ts）
   + 误解记录的字段定型（lib/core/misconceptions.ts）。
   ────────────────────────────────────────────────────────────────────────
   这三份都是**判据**，不是落盘：落盘那侧在 lib/workspace/reference.ts 与 lib/workspace/attempts.ts
   （各自的特征化套件钉行为）。这里钉的是判据本身——幂等台账的三种结论、operationId
   的归一与上限、版本比较、题型词表与必备字段、旧误解字段的拒绝。

   数据都是内联对象，现造即弃；唯一的读盘是「拿真 schema 做一次词表对齐」。 */
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import {
  IdempotencyLedger, OPERATION_ID_MAX, LEDGER_MAX, checkOperationId, fingerprintOf, versionMatches,
} from '../../lib/core/fence.ts';
import {
  QUESTION_KINDS, QUESTION_KIND_SHAPES, questionKindProblem, SHARED_QUESTION_FIELDS,
} from '../../lib/core/rules.ts';
import { checkPoolKinds } from '../../lib/core/questions.ts';
import { checkMisconceptions } from '../../lib/core/misconceptions.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/* ── 一、operationId 的归一与上限 ─────────────────────────────────────── */

test('operationId：trim 之后判空与长度，200 是上限之内', () => {
  assert.deepEqual(checkOperationId('abc'), { ok: true, id: 'abc' });
  // 双击时多打一个空格算同一次提交——trim 之后再判长度
  assert.deepEqual(checkOperationId('  abc  '), { ok: true, id: 'abc' });
  assert.deepEqual(checkOperationId('x'.repeat(OPERATION_ID_MAX)), { ok: true, id: 'x'.repeat(OPERATION_ID_MAX) });

  for (const bad of [undefined, null, '', '   ', 42, {}, 'x'.repeat(OPERATION_ID_MAX + 1)]) {
    const verdict = checkOperationId(bad);
    assert.equal(verdict.ok, false, JSON.stringify(bad));
    assert.ok(verdict.reason === 'empty' || verdict.reason === 'too-long');
  }
  // 空白不计入长度：`  ` + 200 个 x + `  ` 仍是上限之内
  assert.equal(checkOperationId(`  ${'x'.repeat(OPERATION_ID_MAX)}  `).ok, true);
});

test('指纹：分隔符不可打印，字段里带分隔符也撞不了键', () => {
  assert.equal(fingerprintOf(['a', 'b']), 'a\u0000b');
  // 值里带竖线之类可打印分隔符时，拼出来的键仍然不同（用 \u0000 的理由）
  assert.notEqual(fingerprintOf(['a|b', 'c']), fingerprintOf(['a', 'b|c']));
  assert.equal(fingerprintOf([]), '');
});

test('版本比较：两边都先转字符串再 trim', () => {
  assert.equal(versionMatches('abc', 'abc'), true);
  assert.equal(versionMatches(' abc ', 'abc'), true);
  // 文件里读出来的可能是数字（YAML 的日期/版本号）
  assert.equal(versionMatches(16, '16'), true);
  assert.equal(versionMatches('abc', 'abd'), false);
  // 没带期望版本是**调用方**要拦的（`expected-version-required`），这一层只做比较：
  // `undefined` 转成字符串是 "undefined"，不会与任何真实版本号相等——不会静默放行
  assert.equal(versionMatches(undefined, ''), false);
  assert.equal(versionMatches(null, ''), false);
});

/* ── 二、幂等台账的三种结论 ───────────────────────────────────────────── */

test('台账：没见过 → fresh；同 id 同指纹 → 回放原回执；同 id 换内容 → 冲突', () => {
  const ledger = new IdempotencyLedger();
  assert.equal(ledger.size, 0);

  const fresh = ledger.lookup('op-1', 'fp-1');
  assert.deepEqual(fresh, { kind: 'fresh', fingerprint: 'fp-1' });

  const response = { ok: true, value: 7 };
  ledger.remember('op-1', 'fp-1', response);
  assert.equal(ledger.size, 1);

  // 回放：**同一个对象**原样给回（不是拷贝）——回执里带着写完之后重读的清单，
  // 拷贝一份会让「重放与第一次逐字相等」变成两件事
  const replay = ledger.lookup('op-1', 'fp-1');
  assert.equal(replay.kind, 'replay');
  assert.equal(replay.response, response);

  const conflict = ledger.lookup('op-1', 'fp-2');
  assert.equal(conflict.kind, 'conflict');
  assert.equal(conflict.response, response, '冲突时也把上次的回执给回调用方，好让它说清「那次写的是什么」');
});

test('台账：记满上限先丢最旧的一条（Map 的插入顺序就是「最旧」）', () => {
  const ledger = new IdempotencyLedger(3);
  for (const id of ['a', 'b', 'c']) ledger.remember(id, 'fp', id);
  assert.equal(ledger.size, 3);
  ledger.remember('d', 'fp', 'd');
  assert.equal(ledger.size, 3, '上限就是上限，不无界增长');
  assert.equal(ledger.lookup('a', 'fp').kind, 'fresh', '最旧的 a 被丢掉了');
  assert.equal(ledger.lookup('b', 'fp').kind, 'replay');
  assert.equal(ledger.lookup('d', 'fp').kind, 'replay');
  assert.ok(LEDGER_MAX >= 100, '默认上限不该小到双击都防不住');
});

test('台账：两个实例互不影响（reference/ 与 attempts/ 各持一份）', () => {
  const first = new IdempotencyLedger(2);
  const second = new IdempotencyLedger(2);
  first.remember('op', 'fp', 'first');
  assert.equal(second.lookup('op', 'fp').kind, 'fresh');
  second.remember('op', 'fp', 'second');
  assert.equal(first.lookup('op', 'fp').response, 'first');
  assert.equal(second.lookup('op', 'fp').response, 'second');
});

/* ── 三、题型词表与必备字段 ───────────────────────────────────────────── */

test('题型词表就是三种，与 schema 的 enum 逐个相等', () => {
  assert.deepEqual([...QUESTION_KINDS], ['客观题', '预测验证', '开放题']);
  const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'question.schema.json'), 'utf8'));
  assert.deepEqual(schema.properties.kind.enum, [...QUESTION_KINDS]);
  assert.ok(schema.required.includes('kind'));
  // 每种题型都有自己的字段表，且字段表里的 kind 与键一致
  for (const kind of QUESTION_KINDS) {
    assert.equal(QUESTION_KIND_SHAPES[kind].kind, kind);
    assert.ok(QUESTION_KIND_SHAPES[kind].required.length > 0, `${kind} 的必备字段不该为空`);
  }
});

test('题型必须显式声明，旧字段形状明确拒绝', () => {
  assert.equal(questionKindProblem({ opts: ['a', 'b'], ans: 0, why: 'w' }).code, 'missing-field');
  assert.equal(questionKindProblem({ answer: 'a', criteria: 'c' }).code, 'missing-field');
  assert.equal(questionKindProblem({ q: '只有题面' }).code, 'missing-field');
});

test('显式 kind：不在词表里报 unknown-kind，字段不对报 missing-field / ambiguous', () => {
  const unknown = questionKindProblem({ kind: '选择题', q: 'q' });
  assert.equal(unknown.code, 'unknown-kind');
  assert.match(unknown.message, /不在词表里/);
  assert.match(unknown.message, /客观题、预测验证、开放题/);

  const missing = questionKindProblem({ kind: '客观题', q: 'q', opts: ['a', 'b'] });
  assert.equal(missing.code, 'missing-field');
  assert.match(missing.message, /正确答案下标/);

  const ambiguous = questionKindProblem({ kind: '预测验证', q: 'q', 预测: 'p', 比对: 'b', opts: ['a', 'b'], ans: 0 });
  assert.equal(ambiguous.code, 'ambiguous');

  // 三种题型各来一条合格的
  assert.equal(questionKindProblem({ kind: '客观题', q: 'q', opts: ['a', 'b'], ans: 1, why: 'w' }), null);
  assert.equal(questionKindProblem({ kind: '预测验证', q: 'q', 预测: 'p', 比对: 'b' }), null);
  assert.equal(questionKindProblem({ kind: '开放题', q: 'q', answer: 'a', criteria: 'c' }), null);
});

test('题型缺失时明确报错，不猜测字段', () => {
  // 缺 why / opts 只有一项 / answer 是空串——缺少显式 kind 先明确拒绝
  assert.equal(questionKindProblem({ q: 'q', opts: ['a'], ans: 9 }).code, 'missing-field');
  assert.equal(questionKindProblem({ q: 'q', answer: '', criteria: '' }).code, 'missing-field');
  assert.equal(questionKindProblem({ q: '只有题面' }).code, 'missing-field');
  // 即使混用两组字段，首先也要显式声明题型。
  const both = questionKindProblem({ q: 'q', opts: ['a', 'b'], ans: 0, why: 'w', answer: 'a', criteria: 'c' });
  assert.equal(both.code, 'missing-field');
});

test('criteria 是共享字段：显式三种题型都能带；混用只看专属字段', () => {
  assert.deepEqual([...SHARED_QUESTION_FIELDS], ['q', 'criteria']);
  // 三种题型各带一份判分要点——都不报
  assert.equal(questionKindProblem({ kind: '客观题', q: 'q', opts: ['a', 'b'], ans: 0, why: 'w', criteria: 'c' }), null);
  assert.equal(questionKindProblem({ kind: '预测验证', q: 'q', 预测: 'p', 比对: 'b', criteria: 'c' }), null);
  assert.equal(questionKindProblem({ kind: '开放题', q: 'q', answer: 'a', criteria: 'c' }), null);
  // 开放题仍必填 criteria
  assert.equal(questionKindProblem({ kind: '开放题', q: 'q', answer: 'a' }).code, 'missing-field');
  // 真正的混用照旧报 ambiguous
  assert.equal(questionKindProblem({ kind: '预测验证', q: 'q', 预测: 'p', 比对: 'b', opts: ['a', 'b'], ans: 0, criteria: 'c' }).code, 'ambiguous');
  assert.equal(questionKindProblem({ kind: '预测验证', q: 'q', answer: 'a' }).code, 'ambiguous');
  assert.equal(questionKindProblem({ kind: '选择题', q: 'q', criteria: 'c' }).code, 'unknown-kind');
});

test('字段的非空判据：空串、纯空白、选项少于两项、ans 不是整数都算缺', () => {
  for (const item of [
    { kind: '客观题', q: 'q', opts: ['a', 'b'], ans: 0, why: '   ' },
    { kind: '客观题', q: 'q', opts: ['a'], ans: 0, why: 'w' },
    { kind: '客观题', q: 'q', opts: ['a', ''], ans: 0, why: 'w' },
    { kind: '客观题', q: 'q', opts: ['a', 'b'], ans: 1.5, why: 'w' },
    { kind: '客观题', q: 'q', opts: ['a', 'b'], ans: '0', why: 'w' },
    { kind: '开放题', q: 'q', answer: 'a', criteria: '' },
    { kind: '预测验证', q: 'q', 预测: '', 比对: 'b' },
  ]) {
    assert.equal(questionKindProblem(item).code, 'missing-field', JSON.stringify(item));
  }
});

/* ── 四、题库逐题检查（带真实行号）─────────────────────────────────────── */

test('checkPoolKinds：未知题型带题库文件与**真实行号**，合格题库零问题', () => {
  const raw = [
    '{',
    '  "锚点一": [',
    '    { "kind": "客观题", "q": "题", "opts": ["a", "b"], "ans": 0, "why": "w" },',
    '    { "kind": "选择题", "q": "题" }',
    '  ],',
    '  "锚点二": [',
    '    { "kind": "开放题", "q": "旧题面", "answer": "a", "criteria": "c" }',
    '  ]',
    '}',
    '',
  ].join('\n');
  const pool = JSON.parse(raw);
  const issues = checkPoolKinds(pool, { poolFile: 'a.quiz.json', poolRaw: raw });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].file, 'a.quiz.json');
  assert.equal(issues[0].line, 4, '行号指向那道题的对象，不是锚点键');
  assert.equal(issues[0].code, 'unknown-kind');
  assert.equal(issues[0].anchor, '锚点一');
  assert.equal(issues[0].index, 1);

  // 没有原文时行号退化成 1（**退化成 1 而不是猜**）
  const noRaw = checkPoolKinds(pool, { poolFile: 'a.quiz.json' });
  assert.equal(noRaw[0].line, 1);

  // 显式题型的干净题库零问题
  assert.deepEqual(checkPoolKinds({ 锚点: [{ kind: '客观题', q: 'q', opts: ['a', 'b'], ans: 0, why: 'w' }] }, {}), []);
});

test('checkPoolKinds：带 criteria 的预测验证不报；真混用仍按题库行号报', () => {
  const raw = [
    '{',
    '  "锚点一": [',
    '    { "kind": "预测验证", "q": "先预测再跑", "预测": "5 次", "比对": "实测 5 次", "criteria": "先预测、有实测、能解释差异" }',
    '  ],',
    '  "锚点二": [',
    '    { "kind": "预测验证", "q": "只有答案", "answer": "a" }',
    '  ]',
    '}',
    '',
  ].join('\n');
  const issues = checkPoolKinds(JSON.parse(raw), { poolFile: 'a.quiz.json', poolRaw: raw });
  assert.equal(issues.length, 1, JSON.stringify(issues));
  assert.equal(issues[0].anchor, '锚点二');
  assert.equal(issues[0].line, 6, '行号指向那道混用的题');
  assert.equal(issues[0].code, 'ambiguous');
  assert.match(issues[0].message, /开放题/);
});

test('checkPoolKinds：缺题面（q）按那道题的真实行号报 missing-field，合格题库零问题', () => {
  const raw = [
    '{',
    '  "锚点一": [',
    '    { "kind": "客观题", "q": "题", "opts": ["a", "b"], "ans": 0, "why": "w" },',
    '    { "kind": "客观题", "stem": "题干写成了 stem", "opts": ["a", "b"], "ans": 0, "why": "w" },',
    '    { "kind": "客观题", "opts": ["a", "b"], "ans": 0, "why": "w" }',
    '  ]',
    '}',
    '',
  ].join('\n');
  const issues = checkPoolKinds(JSON.parse(raw), { poolFile: 'p.quiz.json', poolRaw: raw });
  assert.deepEqual(
    issues.map((issue) => [issue.line, issue.code, issue.index]),
    [[4, 'missing-field', 1], [5, 'missing-field', 2]],
    '行号指向那道题的对象，缺题面也要报',
  );
  assert.equal(issues[0].file, 'p.quiz.json');
  assert.equal(issues[0].anchor, '锚点一');
  assert.match(issues[0].message, /题面（q）/);

  // 三种题型各一道、都带题面 → 零问题
  assert.deepEqual(checkPoolKinds({
    锚点: [
      { kind: '客观题', q: 'q1', opts: ['a', 'b'], ans: 0, why: 'w' },
      { kind: '预测验证', q: 'q2', 预测: 'p', 比对: 'b' },
      { kind: '开放题', q: 'q3', answer: 'a', criteria: 'c' },
    ],
  }, { poolFile: 'p.quiz.json' }), []);
});

test('checkPoolKinds：值不是数组的键不在这里报（形状坏由 pool-shape 说）', () => {
  const issues = checkPoolKinds({ 锚点: { q: '不是数组' }, 空: [] }, { poolFile: 'a.quiz.json' });
  assert.deepEqual(issues, []);
});

const misSchema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas/misconceptions.schema.json'), 'utf8'));
const record = { topic: '掩码', source: '问答面板', evidence: '提问原文', status: '已补练', at: '2026-09-24' };

test('误解记录原样保留现行来源和扩展字段', () => {
  const rows = [{ ...record, extra: 1 }];
  assert.deepEqual(checkMisconceptions(rows, misSchema), rows);
  assert.deepEqual(checkMisconceptions([], misSchema), []);
});

test('误解记录的旧字段与缺项逐条报错，不取默认值', () => {
  for (const field of ['date', 'node', 'question', 'misunderstanding', 'answer_summary', 'follow_up', 'importance', 'legacy']) {
    assert.throws(() => checkMisconceptions([{ ...record, [field]: null }], misSchema), new RegExp(field));
  }
  for (const field of Object.keys(record)) {
    const bad = { ...record };
    delete bad[field];
    assert.throws(() => checkMisconceptions([bad], misSchema), new RegExp(field));
    assert.throws(() => checkMisconceptions([{ ...record, [field]: '  ' }], misSchema), new RegExp(field));
  }
  assert.throws(() => checkMisconceptions([null, { ...record, status: '未知' }, { ...record, source: '未知' }], misSchema),
    /第 1 条.*第 2 条 status.*第 3 条 source/);
});

test('题库中的 null 是无效题目，稀疏数组的空位不产生额外错误', () => {
  const issues = checkPoolKinds({ 锚点: [, null] });
  assert.deepEqual(issues.map(({ index, code }) => [index, code]), [[1, 'missing-field']]);
});
