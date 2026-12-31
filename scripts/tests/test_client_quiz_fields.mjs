/* 主观题展开面板**按题型给字段**· **阅读端这一半**
   ────────────────────────────────────────────────────────────────────────
   判分要点（`criteria`）是**共享字段**：出题规范要求每题的判分要点都写进它，不只开放题。
   所以在 Node 里跑真的 `.build/dsh/client.js`（`fixtures/client_harness.mjs`，React 是桩），把
   `SubjectiveBody` 这一支逐题型调起来，断言：

     · **预测验证 / 开放题**展开后有「判分要点」那一块（带 criteria 时）；
     · **开放题**照旧两块：参考答案 + 判分要点（展示不变，`criteria` 仍是它的必填字段）；
     · 其余题型**没写** criteria 时不占一块只有标题的空档。

   渲染结果在真浏览器里长什么样在 `--browser` 组的 `reading_routes_test.mjs`（右栏题库那一场）；
   这里断的是「元素树里有没有那一块、标题与正文对不对」。 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { clientInternals, findByProp, viewText } from './fixtures/client_harness.mjs';
import { gradeChoice, gradeSelf, groupResult, optionState } from '../../client/src/grading.js';

test('客观题严格比较选项下标，未答不显示答案，错答同时标出正确项', () => {
  assert.deepEqual(gradeChoice(0, 0), { chosen: 0, correct: true });
  assert.deepEqual(gradeChoice(0, '0'), { chosen: 0, correct: false });
  const states = chosen => [0, 1, 2].map(i => optionState(i, chosen, 0));
  assert.deepEqual(states(null), [null, null, null]);
  assert.deepEqual(states(0), ['right', null, null]);
  assert.deepEqual(states(1), ['answer', 'wrong', null]);
});

test('自评分档决定对错，预测和开放题分别保留原始快照及主动清空', () => {
  for (const [kind, field] of [['预测验证', 'prediction'], ['开放题', 'text']]) {
    for (const label of ['答对了', '答了一半', '没答上']) {
      for (const latest of ['', '  原文\n', undefined]) {
        assert.deepEqual(gradeSelf(kind, label, latest, '原答案'), {
          chosen: null, correct: label === '答对了', self: label, [field]: latest ?? '原答案',
        });
      }
    }
  }
});

test('题组只看当前题的最新记录，半对计为已答，错题优先', () => {
  const group = { questions: [{}, {}], anchor: { keys: ['q'] } };
  const records = new Map();
  const result = () => groupResult(group, { id: 'n' }, records);
  assert.equal(result().state, 'blank');
  records.set('n|q|0', gradeChoice(0, 0));
  assert.equal(result().state, 'partial');
  records.set('n|q|1', gradeSelf('开放题', '答了一半', '草稿'));
  assert.deepEqual(result(), { state: 'partial', label: '部分完成，已答 2 / 2' });
  records.set('n|q|0', gradeChoice(1, 0));
  assert.equal(result().state, 'wrong');
  records.set('n|q|0', gradeChoice(0, 0));
  records.set('n|q|1', gradeSelf('开放题', '答对了', '新答案'));
  assert.equal(result().state, 'right');
});

const { SubjectiveBody } = clientInternals();

/** 展开态的主观题正文（`open` 是父组件给的 prop，这里直接置 true）。 */
function body(item, kind) {
  return SubjectiveBody({
    item, kind, open: true, setOpen: () => {}, self: null, onSelf: () => {},
  });
}

/** 元素树里的「参考内容」块（每块一个标题 + 一段正文）。 */
const refs = (node) => findByProp(node, 'className', 'mm-ref');
const refTitles = (node) => refs(node).map((ref) => viewText(ref));

test('预测验证展开后有判分要点（criteria 是共享字段）', () => {
  const node = body({
    kind: '预测验证', q: '先预测整数除法的结果，再运行比较。',
    预测: '整除了，结果是 4。', 比对: '实测 4——它真的整除了。', criteria: '先预测、有实测、能解释差异。',
  }, '预测验证');

  assert.equal(refs(node).length, 3, '预测 / 比对 / 判分要点三块都要在');
  const titles = refTitles(node);
  assert.ok(titles.some((text) => text.startsWith('题目提供的预测') && text.includes('整除了，结果是 4。')), `少了预测那块：${titles.join('｜')}`);
  assert.ok(titles.some((text) => text.startsWith('运行结果对照') && text.includes('实测 4——它真的整除了。')), `少了比对那块：${titles.join('｜')}`);
  assert.ok(titles.some((text) => text.includes('判分要点')), `少了判分要点那块：${titles.join('｜')}`);
  assert.match(titles.join('｜'), /先预测、有实测、能解释差异。/, '判分要点的正文要原样在');
});

test('开放题展示不变（参考答案 + 判分要点两块）', () => {
  const node = body({ kind: '开放题', q: '为什么？', answer: '因为……', criteria: '说清因果。' }, '开放题');
  const titles = refTitles(node);
  assert.equal(titles.length, 2, `开放题仍是两块：${titles.join('｜')}`);
  assert.ok(titles[0].startsWith('参考答案'), `第一块是参考答案：${titles[0]}`);
  assert.ok(titles[1].startsWith('判分要点'), `第二块是判分要点：${titles[1]}`);
});

test('非开放题没写 criteria 时不占一块只有标题的空档', () => {
  const predict = body({ kind: '预测验证', q: '?', 预测: 'p', 比对: 'b' }, '预测验证');
  assert.equal(refs(predict).length, 2, '没有判分要点就只渲染预测与比对');
});
