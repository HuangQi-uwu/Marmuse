import test from 'node:test';
import assert from 'node:assert/strict';
import { groupResult } from '../../client/src/grading.js';
import { attemptKey } from '../../client/src/attempt-state.js';

const g = (count, anchor = '锚点甲') => ({ questions: Array(count).fill('虚构题目'), anchor: { keys: [anchor, '第二键'] } });

test('零题与完全未答时显示未作答和已答数', () => {
  assert.deepEqual(groupResult(g(0), { id: '节点-空白' }, new Map()), { state: 'blank', label: '暂无题目，已答 0 / 0' });
  const attempts = new Map([
    [attemptKey('另一节点', '锚点甲', 0), { self: '答对了', correct: true }],
    [attemptKey('节点-空白', '锚点乙', 0), { self: '答错了', correct: false }],
    [attemptKey('节点-空白', '第二键', 0), { self: '答了一半', correct: false }],
  ]);
  assert.deepEqual(groupResult(g(3), { id: '节点-空白' }, attempts), { state: 'blank', label: '未作答，已答 0 / 3' });
});

test('全部答对时仅按当前节点与首个锚点键计数', () => {
  const attempts = new Map([
    [attemptKey('节点-星图', '锚点-北', 0), { self: '答对了', correct: true }],
    [attemptKey('节点-星图', '锚点-北', 1), { self: '', correct: true }],
    [attemptKey('节点-星图', '锚点-南', 0), { self: '答错了', correct: false }],
    [attemptKey('其他节点', '锚点-北', 1), { self: '答错了', correct: false }],
    [attemptKey('节点-星图', '锚点-北', 2), { self: '答错了', correct: false }],
  ]);
  assert.deepEqual(groupResult(g(2, '锚点-北'), { id: '节点-星图' }, attempts), { state: 'right', label: '全部答对，已答 2 / 2' });
});

test('部分作答与主动半答均归为部分完成', () => {
  const full = new Map([
    [attemptKey('节点-极光', '锚点-主', 0), { self: '答对了', correct: true }],
    [attemptKey('节点-极光', '锚点-主', 1), { self: '答了一半', correct: false }],
  ]);
  assert.deepEqual(groupResult(g(2, '锚点-主'), { id: '节点-极光' }, full), { state: 'partial', label: '部分完成，已答 2 / 2' });
  const gap = new Map([
    [attemptKey('节点-极光', '锚点-主', 0), { self: '答对了', correct: true }],
    [attemptKey('节点-极光', '锚点-主', 2), { self: '答对了', correct: true }],
  ]);
  assert.deepEqual(groupResult(g(3, '锚点-主'), { id: '节点-极光' }, gap), { state: 'partial', label: '部分完成，已答 2 / 3' });
});

test('错题优先于未答完和部分作答并统计已答数', () => {
  const attempts = new Map([
    [attemptKey('节点-潮汐', '锚点-甲', 0), { self: '答对了', correct: true }],
    [attemptKey('节点-潮汐', '锚点-甲', 2), { self: '答了一半', correct: true }],
    [attemptKey('节点-潮汐', '锚点-甲', 3), { self: '答错了', correct: false }],
  ]);
  assert.deepEqual(groupResult(g(4, '锚点-甲'), { id: '节点-潮汐' }, attempts), { state: 'wrong', label: '有错题，已答 3 / 4' });
});
