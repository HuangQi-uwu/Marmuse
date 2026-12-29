import test from 'node:test';
import assert from 'node:assert/strict';
import { indexJson, JsonSyntaxError } from '../../lib/core/jsonpos.ts';

test('重复键按解码后的键判定并记录位置', () => {
  const idx = indexJson('{\r\n "a": 1,\r\n "\\u0061": 2,\r\n "a": {"b": 3}\r\n}');
  assert.deepEqual(idx.value, { a: { b: 3 } });
  assert.equal(idx.size, 3);
  assert.deepEqual(idx.duplicates, [
    { path: ['a'], key: 'a', line: 3, column: 2 },
    { path: ['a'], key: 'a', line: 4, column: 2 },
  ]);
  assert.deepEqual(idx.at(['a']), { line: 2, column: 2, exact: true });
  assert.deepEqual(idx.at(['a', 'b']), { line: 4, column: 8, exact: true });
});

test('路径定位区分段类型并支持特殊键与嵌套回退', () => {
  const idx = indexJson('{"0":"zero","a/b":{"0":[10,{"x y":20}]},"~/":true}');
  assert.deepEqual(idx.at([]), { line: 1, column: 1, exact: true });
  assert.deepEqual(idx.at(['0']), { line: 1, column: 2, exact: true });
  assert.deepEqual(idx.at([0]), { line: 1, column: 1, exact: false });
  assert.deepEqual(idx.at(['a/b']), { line: 1, column: 13, exact: true });
  assert.deepEqual(idx.at(['a/b', '0', 1, 'x y']), { line: 1, column: 29, exact: true });
  assert.deepEqual(idx.at(['a/b', '0', 2]), { line: 1, column: 20, exact: false });
  assert.deepEqual(idx.at(['~/']), { line: 1, column: 41, exact: true });
});

test('嵌套位置按代码单元与混合换行计算', () => {
  const idx = indexJson(' \t\r\n{"😀":[1],\r"b":2}');
  assert.deepEqual(idx.at([]), { line: 2, column: 1, exact: true });
  assert.deepEqual(idx.at(['😀']), { line: 2, column: 2, exact: true });
  assert.deepEqual(idx.at(['😀', 0]), { line: 2, column: 8, exact: true });
  assert.deepEqual(idx.at(['😀', 5]), { line: 2, column: 2, exact: false });
  assert.deepEqual(idx.at(['b']), { line: 3, column: 1, exact: true });
  assert.deepEqual(idx.at(['缺少']), { line: 2, column: 1, exact: false });
});

test('语法错误按模式归类并定位到行列', () => {
  assert.throws(() => indexJson(''), (e) => e instanceof JsonSyntaxError && !(e instanceof SyntaxError)
    && e.name === 'JsonSyntaxError' && e.line === 1 && e.column === 1
    && e.message === '第 1 行第 1 列：文件是空的：JSON 文档至少要有一个值');
  assert.throws(() => indexJson('{\n "a" 1\n}'), { name: 'JsonSyntaxError', message: '第 2 行第 6 列：键后面缺少冒号', line: 2, column: 6 });
  assert.throws(() => indexJson('{"a":1,}'), { message: '第 1 行第 8 列：对象的键必须是双引号字符串' });
  assert.throws(() => indexJson('[1 2]'), { message: '第 1 行第 4 列：数组里期待 , 或 ]' });
  assert.throws(() => indexJson('[1,2] tail'), { message: '第 1 行第 7 列：文档结束后还有多余内容' });
  assert.throws(() => indexJson('{"a":"\\x"}'), { message: /：不认识的转义$/ });
});
