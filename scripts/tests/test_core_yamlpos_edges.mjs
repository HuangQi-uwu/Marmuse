import test from 'node:test';
import assert from 'node:assert/strict';
import { indexYaml, hasOuterWhitespace } from '../../lib/core/yamlpos.ts';

test('混合换行下嵌套字段定位与计数', () => {
  const input = 'title: "星港纪事"\r\nmeta:\n  owner: "林雾"\r  tags:\n    - "科幻"\n    - "冒险"\ndone: true\n';
  const index = indexYaml(input);
  assert.equal(index.size, 8);
  assert.deepEqual([index.at([]).line, index.at([]).exact], [1, true]);
  const cases = [[['title'], 1], [['meta'], 2], [['meta', 'owner'], 3], [['meta', 'tags'], 4], [['meta', 'tags', 0], 5], [['meta', 'tags', 1], 6], [['done'], 7]];
  for (const [path, line] of cases) {
    const hit = index.at(path);
    assert.deepEqual([hit.exact, hit.line], [true, line]);
  }
});

test('空值节点和空序列元素仍可命中', () => {
  const input = 'empty:\nseq:\n  -\n  - "微光"\n  -\n';
  const index = indexYaml(input);
  assert.equal(index.size, 6);
  assert.equal(index.at(['empty']).exact, true);
  assert.equal(index.at(['seq']).exact, true);
  for (const [i, line] of [[0, 3], [1, 4], [2, 5]]) {
    const hit = index.at(['seq', i]);
    assert.deepEqual([hit.exact, hit.line], [true, line]);
  }
});

test('缺失路径回退并区分键与下标', () => {
  const input = 'rootKey: "起点"\r\nlist:\n  - "甲"\r\n  - "乙"\n';
  const index = indexYaml(input);
  assert.equal(index.size, 5);
  const rootMiss = { ...index.at([]), exact: false };
  assert.deepEqual(index.at(['missing']), rootMiss);
  assert.deepEqual(index.at(['missing', 'deep']), rootMiss);
  const listMiss = { ...index.at(['list']), exact: false };
  assert.deepEqual(index.at(['list', '0']), listMiss);
  assert.deepEqual(index.at(['list', 2]), listMiss);
  const second = index.at(['list', 1]);
  assert.equal(second.exact, true);
  assert.deepEqual(index.at(['list', 1, 'extra']), { ...second, exact: false });
  const empty = indexYaml('');
  assert.equal(empty.size, 0);
  assert.deepEqual(empty.at([]), { line: 1, column: 1, exact: false });
  assert.deepEqual(empty.at(['x', 0]), { line: 1, column: 1, exact: false });
});

test('首尾空白判定与空串', () => {
  const cases = [['', false], ['星港', false], ['星 港', false], [' 星港', true], ['星港\n', true], ['\t星港\r', true], ['   ', true]];
  for (const [text, expected] of cases) assert.equal(hasOuterWhitespace(text), expected);
});
