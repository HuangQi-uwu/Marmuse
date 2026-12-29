import assert from 'node:assert/strict';
import test from 'node:test';
import { PY_WS, pyIsSpace, pyStrip, pyRstrip, splitLines } from '../../lib/core/text.ts';

test('PY_WS 精确覆盖 Python 空白集合且 pyIsSpace 严格判定', () => {
  assert.equal(PY_WS, '\\t\\n\\v\\f\\r \\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000');
  const range2000 = Array.from({ length: 11 }, (_, i) => String.fromCodePoint(0x2000 + i)).join('');
  const all = '\t\n\v\f\r \x1c\x1d\x1e\x1f\x85\xa0\u1680' + range2000 + '\u2028\u2029\u202f\u205f\u3000';
  assert.equal(pyIsSpace(all), true);
  assert.equal(pyIsSpace(''), false);
  assert.equal(pyIsSpace('a'), false);
  assert.equal(pyIsSpace('\uFEFF'), false);
  assert.equal(pyIsSpace('\u200B'), false);
  assert.equal(pyIsSpace('\u180E'), false);
  assert.equal(pyIsSpace(all + '虚'), false);
  assert.equal(pyIsSpace(' \u3000虚\u3000 '), false);
});

test('pyStrip 与 pyRstrip 去除首尾 Unicode 空白并保留 BOM 与中间字符', () => {
  const text = '\u3000\u00A0\uFEFF虚构文本\u2028\u2007\r\n';
  assert.equal(pyStrip(text), '\uFEFF虚构文本');
  assert.equal(pyRstrip(text), '\u3000\u00A0\uFEFF虚构文本');
  assert.equal(pyStrip('\u1680甲\u3000乙\u2000'), '甲\u3000乙');
  assert.equal(pyStrip('\u001C\u0085\u2029'), '');
  assert.equal(pyRstrip('\t\n\u205F\u3000'), '');
  assert.equal(pyStrip('\uFEFF虚构\uFEFF'), '\uFEFF虚构\uFEFF');
  assert.equal(pyStrip('\n虚构\n'), '虚构');
  assert.equal(pyRstrip('虚构\n\n'), '虚构');
  assert.equal(pyStrip(pyStrip(text)), pyStrip(text));
  assert.equal(pyRstrip(pyRstrip(text)), pyRstrip(text));
});

test('splitLines 按全部特殊换行切分并保留空段与孤立字符', () => {
  const text = '甲\r\n乙\r丙\n丁\v戊\f己\u001C庚\u001D辛\u001E壬\u0085癸\u2028子\u2029丑';
  assert.deepEqual(splitLines(text), ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸', '子', '丑']);
  assert.deepEqual(splitLines(''), ['']);
  assert.deepEqual(splitLines('甲\n'), ['甲', '']);
  assert.deepEqual(splitLines('\r\n\r\n'), ['', '', '']);
  assert.deepEqual(splitLines('甲\r\r\n乙'), ['甲', '', '乙']);
  assert.deepEqual(splitLines('\u001F\u00A0\uFEFF甲'), ['\u001F\u00A0\uFEFF甲']);
});

test('BOM 与尾随换行不触发裁剪且保留尾部空行', () => {
  assert.deepEqual(splitLines('\uFEFF甲\r\n'), ['\uFEFF甲', '']);
  assert.deepEqual(splitLines('\uFEFF甲\n乙\n'), ['\uFEFF甲', '乙', '']);
  assert.deepEqual(splitLines('甲\u2028\u2028'), ['甲', '', '']);
  assert.deepEqual(splitLines('\n'), ['', '']);
  assert.equal(pyStrip('\uFEFF甲\n'), '\uFEFF甲');
  assert.equal(pyRstrip('\uFEFF甲\n'), '\uFEFF甲');
  assert.equal(pyStrip('\n\uFEFF甲'), '\uFEFF甲');
});
