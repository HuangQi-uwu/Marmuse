import test from 'node:test';
import assert from 'node:assert/strict';
import { NOTE_MAX, cleanNoteText, fileNameStem, quotedScalar, quoteScalar, parseFrontMatter } from '../../lib/workspace/reference-format.ts';
import { resolvePlainScalar } from '../../lib/core/yaml.ts';
import { RESERVED_STEMS } from '../../lib/core/reserved-stems.ts';

test('注释与文件名边界', () => {
  assert.equal(NOTE_MAX, 200);
  const noteCases = [[null, ''], [undefined, ''], [42, null], ['  Fictitious\t\n  note  ', 'Fictitious note'], ['😀'.repeat(200), '😀'.repeat(200)], ['😀'.repeat(201), null]];
  for (const [raw, expected] of noteCases) assert.equal(cleanNoteText(raw), expected);

  assert.equal(fileNameStem('\u0000..Acme:"Q"?*<>|/\\\t  ..'), 'AcmeQ');
  const reserved = [...RESERVED_STEMS][0]; assert.ok(typeof reserved === 'string' && reserved.length > 0);
  assert.equal(fileNameStem(`..${reserved.toUpperCase()}..`), '参考资料');
  assert.equal(fileNameStem(' ..\t .. '), '参考资料');
  assert.equal(fileNameStem('a'.repeat(59) + '😀tail'), 'a'.repeat(59) + '😀');
  assert.equal(fileNameStem('a'.repeat(59) + '.tail'), 'a'.repeat(59));
});

test('引用、转义表与回读', () => {
  const named = { 0: '0', 7: 'a', 8: 'b', 9: 't', 10: 'n', 11: 'v', 12: 'f', 13: 'r', 27: 'e' };
  for (let cp = 0; cp < 32; cp++) {
    const core = named[cp] ?? `u${cp.toString(16).padStart(4, '0')}`;
    assert.equal(quotedScalar(String.fromCharCode(cp)), `"\\${core}"`);
  }
  assert.deepEqual([quotedScalar('\x7f'), quotedScalar('"\\'), quotedScalar(''), quotedScalar('Fictitious')], ['"\\u007f"', '"\\"\\\\"', '""', '"Fictitious"']);
  const round = 'Fictitious "A" \\ line\n\t\0\x7f😀';
  assert.equal(quoteScalar(round), quotedScalar(round));
  assert.equal(parseFrontMatter(`---\r\nnote: ${quoteScalar(round)}\r\n---`)?.get('note'), round);

  for (const v of ['-x', '?x', ':x', ',x', '[x', ']x', '{x', '}x', '#x', '&x', '*x', '!x', '|x', '>x', "'x", '"x', '%x', '@x', '`x']) assert.equal(quoteScalar(v), quotedScalar(v));
  for (const v of ['', ' Fictitious', 'Fictitious ', 'Acme: Q', 'Acme\t#1', 'Acme:', '2024-1-2 note']) assert.equal(quoteScalar(v), quotedScalar(v));
  for (const v of ['Acme"Q', 'Acme\\Q', 'Acme\x01', 'Acme\x7f']) assert.equal(quoteScalar(v), quotedScalar(v));
  assert.equal(quoteScalar('Fictitious plain note'), 'Fictitious plain note');
  const resolvedCases = ['true', 'false', 'null', '~', '123', '1.5'];
  for (const v of resolvedCases) assert.equal(quoteScalar(v), resolvePlainScalar(v) !== v ? quotedScalar(v) : v);
  assert.ok(resolvedCases.some((v) => resolvePlainScalar(v) !== v));
});

test('front matter 分隔、换行与解码', () => {
  for (const bad of [null, 42, 'Acme: one\n---', '---\nAcme: one\n', '---\nAcme: one\n--- trailing']) assert.equal(parseFrontMatter(bad), null);
  const doc = '\uFEFF \t---  \r\n  Acme  :  one  \rDraft: first\nNoColon\r: ignored\n' +
    'Draft:  two: three  \rnote: "a\\"b\\\\c\\n\\x41\\u0042\\U0001F600\\N\\_\\L\\P"\r\nraw: "a" tail\n' +
    "single: 'a'\r  --- \n";
  const fm = parseFrontMatter(doc);
  assert.ok(fm);
  assert.equal(fm.size, 5);
  assert.equal(fm.has('NoColon') || fm.has(''), false);
  assert.deepEqual(['Acme', 'Draft', 'note', 'raw', 'single'].map((k) => fm.get(k)), ['one', 'two: three', 'a"b\\c\nAB😀\u0085\u00a0\u2028\u2029', '"a" tail', "'a'"]);
  const bad = parseFrontMatter('---\nbad: "ok\\q \\x4G \\u12G4 \\U00110000"\n---');
  assert.equal(bad?.get('bad'), 'ok\\q \\x4G \\u12G4 \\U00110000');
});
