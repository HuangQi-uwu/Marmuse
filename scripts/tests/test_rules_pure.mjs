/* 纯函数规则层（lib/core/rules.ts）的逐条断言。
   ────────────────────────────────────────────────────────────────────────
   这一层的价值全在「同一条规则只有一份、而且能被钉住」。所以下面不写「跑通就行」的用例，
   而是把规格里的每一条判据逐个断言：四层的通过标准、题型与深度的匹配、三档推进、证据资格、分母口径。

   输入全是内联对象，不碰文件系统——这一层本来也不该碰（decisions.md §2）。 */
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import {
  LAYERS, LAYER_RULES, judgeLayer, meetsLayer, missingCriteria,
  QUESTION_KINDS, QUESTION_KIND_SHAPES, QUESTION_RULES, layersForQuestion, questionsForLayer, servesLayer,
  checkQuestionMix, questionKindProblem, SHARED_QUESTION_FIELDS,
  TIERS, toTier, isTier, checkProgressRows,
  advance,
} from '../../lib/core/rules.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/* ── 一、四层判定 ─────────────────────────────────────────────────────── */

test('四层的词表就是规格 §7.1 的四个，顺序从浅到深', () => {
  assert.deepEqual([...LAYERS], ['读懂', '改对', '查错', '造出']);
  assert.deepEqual(Object.keys(LAYER_RULES), [...LAYERS]);
  for (const layer of LAYERS) assert.equal(LAYER_RULES[layer].layer, layer);
});

test('读懂：说清因果**与**前提，缺一条就不算', () => {
  assert.equal(judgeLayer({ explainsCause: true, statesPreconditions: true }).layer, '读懂');
  assert.equal(judgeLayer({ explainsCause: true }).layer, null);
  assert.equal(judgeLayer({ statesPreconditions: true }).layer, null);
  assert.deepEqual(missingCriteria({ explainsCause: true }, '读懂'), ['说清前提']);
});

test('改对：先预测是前提，「预测一致」与「能解释差异」二者取一', () => {
  const both = { predictedBeforeRun: true, predictionMatches: true };
  assert.equal(judgeLayer(both).layer, '改对');
  assert.equal(judgeLayer({ predictedBeforeRun: true, explainedDifference: true }).layer, '改对');
  // 没先写预测就不叫「改对」：事后诸葛亮不是预测
  assert.equal(judgeLayer({ predictionMatches: true, explainedDifference: true }).layer, null);
  // 预测了但既没对上、也解释不了差异：停在读懂
  assert.equal(judgeLayer({ explainsCause: true, statesPreconditions: true, predictedBeforeRun: true }).layer, '读懂');
  assert.deepEqual(
    missingCriteria({ predictedBeforeRun: true }, '改对'),
    ['预测与实测一致 或 能解释预测与实测的差异'],
  );
});

test('查错：根因、修复、预防三条缺一不可', () => {
  assert.equal(judgeLayer({ rootCause: true, fix: true, prevention: true }).layer, '查错');
  assert.equal(judgeLayer({ rootCause: true, fix: true }).layer, null);
  assert.deepEqual(missingCriteria({ rootCause: true, fix: true }, '查错'), ['给出预防']);
});

test('造出：交付物能跑通**与**能解释取舍', () => {
  assert.equal(judgeLayer({ deliverableRuns: true, explainsTradeoffs: true }).layer, '造出');
  assert.equal(judgeLayer({ deliverableRuns: true }).layer, null);
  assert.deepEqual(missingCriteria({ deliverableRuns: true }, '造出'), ['能解释取舍']);
});

test('判定取**满足了的最高一层**，并给出再上一层缺什么', () => {
  const judgement = judgeLayer({
    explainsCause: true, statesPreconditions: true,
    predictedBeforeRun: true, predictionMatches: true,
    rootCause: true,
  });
  assert.equal(judgement.layer, '改对');
  assert.deepEqual([...judgement.met], ['读懂', '改对']);
  assert.deepEqual([...judgement.missing], ['给出修复', '给出预防']);
  assert.deepEqual([...judgeLayer({}).missing], ['说清因果，不只给结论', '说清前提']);
});

test('课型不再限层级（规格 §7.1 取消了这条）：证据里有 kind 也不影响判定', () => {
  // 回归防线：旧规则是「概念止于 L3」，谁把 kind 参数加回来，这条会红。
  const evidence = { deliverableRuns: true, explainsTradeoffs: true };
  assert.equal(judgeLayer(evidence).layer, '造出');
  assert.equal(judgeLayer({ ...evidence, kind: '概念' }).layer, '造出');
  assert.equal(judgeLayer({ ...evidence, nodeKind: '概念' }).layer, '造出');
});

test('meetsLayer：拿节点的目标层级来问够不够得着', () => {
  const evidence = { explainsCause: true, statesPreconditions: true, predictedBeforeRun: true, predictionMatches: true };
  assert.deepEqual(meetsLayer(evidence, '读懂'), { ok: true, missing: [] });
  assert.equal(meetsLayer(evidence, '改对').ok, true);
  const short = meetsLayer(evidence, '查错');
  assert.equal(short.ok, false);
  assert.deepEqual([...short.missing], ['说出根因', '给出修复', '给出预防']);
});

/* ── 二、题型与深度的匹配（规格 §7.2 / §7.3）────────────────────────────── */

test('三种题型与它们服务的层，逐条对齐规则层', () => {
  const expected = {
    客观题: { layers: ['读懂'], grading: '阅读端即时判' },
    预测验证: { layers: ['改对', '查错'], grading: '学生自评' },
    开放题: { layers: ['读懂', '查错', '造出'], grading: '学生自评' },
  };
  assert.deepEqual([...QUESTION_KINDS], Object.keys(expected));
  for (const [kind, want] of Object.entries(expected)) {
    assert.deepEqual([...layersForQuestion(kind)], want.layers, `${kind} 服务哪一层`);
    assert.equal(QUESTION_RULES[kind].grading, want.grading, `${kind} 走哪条判分轨`);
    assert.equal(typeof QUESTION_RULES[kind].display, 'string');
    assert.ok(QUESTION_RULES[kind].display.length > 0);
  }
});

test('servesLayer 是全表判据，不靠特例', () => {
  for (const kind of QUESTION_KINDS) {
    for (const layer of LAYERS) {
      assert.equal(servesLayer(kind, layer), layersForQuestion(kind).includes(layer), `${kind} / ${layer}`);
    }
  }
  assert.equal(servesLayer('客观题', '造出'), false);
  assert.equal(servesLayer('开放题', '造出'), true);
});

test('反查：某一层该出什么题，且每种题型至少服务一层', () => {
  assert.deepEqual(questionsForLayer('读懂').sort(), ['客观题', '开放题'].sort());
  assert.deepEqual(questionsForLayer('改对'), ['预测验证']);
  assert.deepEqual(questionsForLayer('查错').sort(), ['开放题', '预测验证'].sort());
  assert.deepEqual(questionsForLayer('造出'), ['开放题']);
  for (const layer of LAYERS) assert.ok(questionsForLayer(layer).length > 0, `${layer} 没有任何题型能判`);
});

test('checkQuestionMix：题型与层不匹配要逐条报出来', () => {
  const problems = checkQuestionMix([
    { kind: '客观题', layer: '读懂' },
    { kind: '客观题', layer: '造出' },
    { kind: '开放题', layer: '查错', hasReferenceAnswer: false },
  ]);
  assert.equal(problems.length, 2);
  assert.deepEqual(problems.map((problem) => problem.index), [1, 2]);
  assert.match(problems[0].message, /第 2 题：题型「客观题」不服务「造出」层（它服务：读懂）/);
  assert.match(problems[1].message, /开放题必须同时给参考答案与判分要点/);
});

test('checkQuestionMix：合规的一组题不出问题', () => {
  assert.deepEqual(checkQuestionMix([
    { kind: '客观题', layer: '读懂' },
    { kind: '预测验证', layer: '改对' },
    { kind: '开放题', layer: '造出', hasReferenceAnswer: true },
  ]), []);
});

/* ── 二之二、题库里一道题的字段要求（三种题型）────────────────────────────── */

test('每种题型的字段表：kind 与键一致，必备字段非空', () => {
  assert.deepEqual(Object.keys(QUESTION_KIND_SHAPES), [...QUESTION_KINDS]);
  for (const kind of QUESTION_KINDS) {
    assert.equal(QUESTION_KIND_SHAPES[kind].kind, kind);
    assert.ok(QUESTION_KIND_SHAPES[kind].required.length > 0, `${kind} 的必备字段不该为空`);
  }
  assert.deepEqual(QUESTION_KIND_SHAPES['客观题'].required, ['opts', 'ans', 'why']);
  assert.deepEqual(QUESTION_KIND_SHAPES['预测验证'].required, ['预测', '比对']);
  assert.deepEqual(QUESTION_KIND_SHAPES['开放题'].required, ['answer', 'criteria']);
});

test('题型必须显式声明，旧字段形状明确拒绝', () => {
  assert.equal(questionKindProblem({ opts: ['a', 'b'], ans: 0, why: 'w' }).code, 'missing-field');
  assert.equal(questionKindProblem({ answer: 'a', criteria: 'c' }).code, 'missing-field');
  assert.equal(questionKindProblem({ q: '只有题面' }).code, 'missing-field');
});

test('显式 kind：未知题型 / 字段不全 / 字段与 kind 不一致，各报一条', () => {
  const unknown = questionKindProblem({ kind: '选择题', q: 'q' });
  assert.equal(unknown.code, 'unknown-kind');
  assert.match(unknown.message, /不在词表里/);
  assert.match(unknown.message, /客观题、预测验证、开放题/);
  assert.equal(questionKindProblem({ kind: '交付物', q: 'q' }).code, 'unknown-kind');

  const missing = questionKindProblem({ kind: '客观题', q: 'q', opts: ['a', 'b'] });
  assert.equal(missing.code, 'missing-field');
  assert.match(missing.message, /正确答案下标/);
  assert.match(missing.message, /选项（opts）、正确答案下标（ans）、答完的一句解释（why）/);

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
  assert.match(both.message, /缺少题型 kind/);
});

test('criteria 是共享字段：显式三种题型都能带，混用只按题型专属字段判', () => {
  assert.equal(questionKindProblem({ kind: '客观题', q: 'q', opts: ['a', 'b'], ans: 0, why: 'w', criteria: 'c' }), null);
  assert.equal(questionKindProblem({ kind: '预测验证', q: 'q', 预测: 'p', 比对: 'b', criteria: 'c' }), null);
  assert.equal(questionKindProblem({ kind: '开放题', q: 'q', answer: 'a', criteria: 'c' }), null);

  // 共享 ≠ 都不要：开放题缺 criteria 仍报 missing-field
  assert.equal(questionKindProblem({ kind: '开放题', q: 'q', answer: 'a' }).code, 'missing-field');

  // 真正的混用照旧报 ambiguous，且点名的是另一组的**专属字段**
  const choiceInPredict = questionKindProblem({ kind: '预测验证', q: 'q', 预测: 'p', 比对: 'b', opts: ['a', 'b'], ans: 0, criteria: 'c' });
  assert.equal(choiceInPredict.code, 'ambiguous');
  assert.match(choiceInPredict.message, /客观题/);
  const answerInPredict = questionKindProblem({ kind: '预测验证', q: 'q', answer: 'a' });
  assert.equal(answerInPredict.code, 'ambiguous');
  assert.match(answerInPredict.message, /开放题/);

  // 未知题型照旧先报 unknown-kind（带 criteria 也不改变）
  assert.equal(questionKindProblem({ kind: '选择题', q: 'q', criteria: 'c' }).code, 'unknown-kind');
});

test('共享字段表只有题面与判分要点，且每种题型都剩得下专属字段', () => {
  assert.deepEqual([...SHARED_QUESTION_FIELDS], ['q', 'criteria']);
  assert.ok(QUESTION_KIND_SHAPES['开放题'].required.includes('criteria'), '开放题仍必填 criteria');
  // 专属字段两两不交：一个字段只属于一种题型，混用判定才能「谁先命中就是谁」（没有二义）
  const ownerOf = new Map();
  for (const kind of QUESTION_KINDS) {
    const exclusive = QUESTION_KIND_SHAPES[kind].required.filter((field) => !SHARED_QUESTION_FIELDS.includes(field));
    assert.ok(exclusive.length > 0, `${kind} 一个专属字段都没有——混用就无从判起`);
    for (const field of exclusive) {
      assert.equal(ownerOf.has(field), false, `专属字段 ${field} 同时属于「${ownerOf.get(field)}」与「${kind}」`);
      ownerOf.set(field, kind);
    }
  }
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

test('题面（q）是所有题目的共同前提：缺 q / 空串 / 纯空白 / 非字符串都报，与题型无关', () => {
  // 真机事故的写法：字段都对，题干却写成了 stem——阅读端无脑取 `item.q`，一取就 TypeError。
  const stem = questionKindProblem({ kind: '客观题', stem: '题干写成了 stem', opts: ['a', 'b'], ans: 0, why: 'w' });
  assert.equal(stem.code, 'missing-field');
  assert.equal(stem.kind, '客观题');
  assert.match(stem.message, /题面（q）/);

  for (const item of [
    { kind: '客观题' },                               // 空壳题
    { kind: '客观题', q: '' },
    { kind: '客观题', q: '   ' },
    { kind: '客观题', q: 42 },
    { kind: '客观题', opts: ['a', 'b'], ans: 0, why: 'w' },
    { kind: '预测验证', 预测: 'p', 比对: 'b' },
    { kind: '开放题', answer: 'a', criteria: 'c' },
  ]) {
    const problem = questionKindProblem(item);
    assert.equal(problem?.code, 'missing-field', JSON.stringify(item));
    assert.match(problem.message, /题面（q）/, JSON.stringify(item));
  }

  // 题面与题型专属字段同时缺：先报题面（共同前提排在专属字段之前，一次只报一条）
  const both = questionKindProblem({ kind: '客观题', opts: ['a', 'b'], ans: 0 });
  assert.equal(both.code, 'missing-field');
  assert.match(both.message, /题面（q）/);
  assert.doesNotMatch(both.message, /答完的一句解释/);

  // 有题面的三种题型照旧零问题（这条判据不额外要求别的字段）
  assert.equal(questionKindProblem({ kind: '客观题', q: 'q', opts: ['a', 'b'], ans: 1, why: 'w' }), null);
  assert.equal(questionKindProblem({ kind: '预测验证', q: 'q', 预测: 'p', 比对: 'b' }), null);
  assert.equal(questionKindProblem({ kind: '开放题', q: 'q', answer: 'a', criteria: 'c' }), null);
  assert.equal(questionKindProblem({ q: '旧写法只有题面' }).code, 'missing-field');
});

test('knownKinds 可注入：词表换了判据跟着换（不在函数里硬编码第二份）', () => {
  const custom = ['选择', '填空'];
  assert.equal(questionKindProblem({ kind: '选择', q: 'q' }, custom), null, '认得的词就不报');
  assert.equal(questionKindProblem({ kind: '客观题', q: 'q' }, custom).code, 'unknown-kind');
  // 没有字段表的自定义题型也逃不掉题面这条共同前提（那条判据不依赖字段表）
  assert.match(questionKindProblem({ kind: '选择' }, custom).message, /题面（q）/);
});

test('校验已有行且只拒绝指定旧字段，空进度与其他扩展合法', () => {
  for (const value of [{}, { nodes: {} }, { nodes: { n: { status: '已学完', extra: true } } }]) {
    assert.doesNotThrow(() => checkProgressRows(value));
  }
  for (const bad of [null, [], 1, { nodes: null }, { nodes: [] }, { misconceptions: [] }]) {
    assert.throws(() => checkProgressRows(bad), /progress\.yaml/);
  }
  for (const bad of [null, [], 1, {}, { status: '需要复习' }, { status: '已学完', mastery: null }]) {
    assert.throws(() => checkProgressRows({ nodes: { n: bad } }), /节点 n/);
  }
});

test('只接受三档，未知或缺失状态拒绝推进', () => {
  for (const tier of TIERS) assert.equal(toTier(tier), tier);
  for (const v of ['', '初步理解', 'constructor', null, undefined, 3, {}, ['学习中']]) {
    assert.equal(isTier(v), false);
    assert.throws(() => advance(v, { kind: '开始学习' }), /status/);
  }
});

/* ── 四、三档推进（开始学习 / 完成学习 / 要求复习） ──────────────────────── */

test('推进：开始学习只把「未开始」推到「学习中」', () => {
  assert.deepEqual(advance('未开始', { kind: '开始学习' }), {
    from: '未开始', to: '学习中', changed: true, reason: '开始学习：未开始 → 学习中',
  });
  assert.equal(advance('学习中', { kind: '开始学习' }).changed, false);
  assert.equal(advance('已学完', { kind: '开始学习' }).changed, false);
});

test('推进：完成学习把「未开始 / 学习中」推到「已学完」', () => {
  assert.deepEqual(advance('学习中', { kind: '完成学习' }), {
    from: '学习中', to: '已学完', changed: true, reason: '完成学习：学习中 → 已学完',
  });
  assert.equal(advance('未开始', { kind: '完成学习' }).to, '已学完');
  assert.equal(advance('已学完', { kind: '完成学习' }).changed, false);
});

test('推进：「要求复习」是一次回退，未开始不动', () => {
  assert.equal(advance('已学完', { kind: '要求复习' }).to, '学习中');
  assert.equal(advance('已学完', { kind: '要求复习' }).changed, true);
  assert.equal(advance('学习中', { kind: '要求复习' }).changed, false);
  assert.equal(advance('未开始', { kind: '要求复习' }).to, '未开始');
});

test('推进：不认识的事件一律不动，绝不猜测置位', () => {
  const unknownEvent = advance('未开始', { kind: '模型判定通过' });
  assert.equal(unknownEvent.to, '未开始');
  assert.equal(unknownEvent.changed, false);
  assert.match(unknownEvent.reason, /不认识的推进事件/);
});

/* ── 七、这一层真的不碰文件系统 ───────────────────────────────────────── */

test('lib/core/** 不 import 任何 node:*（decisions.md §2）', () => {
  const directory = path.join(ROOT, 'lib', 'core');
  const files = fs.readdirSync(directory).filter((name) => name.endsWith('.ts'));
  assert.ok(files.length >= 3, `lib/core/ 下至少有三个模块，实际 ${JSON.stringify(files)}`);
  for (const name of files) {
    const source = fs.readFileSync(path.join(directory, name), 'utf8');
    assert.equal(/from\s+['"]node:/.test(source), false, `${name} 里出现了 node: import`);
    assert.equal(/require\s*\(/.test(source), false, `${name} 里出现了 require`);
    assert.equal(/from\s+['"]\.\.\//.test(source), false, `${name} import 了 lib/core/ 之外的东西`);
  }
});
