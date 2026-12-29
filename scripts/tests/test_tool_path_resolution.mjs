import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathFactsOf, joinPath, resolveGiven, subjectDirOf, lessonFilesUnder } from '../../lib/tools/paths.ts';
const missing = (p) => ({ kind: 'missing', path: p }), file = (p) => ({ kind: 'file', path: p });
const dir = (p, entries = []) => ({ kind: 'dir', path: p, entries }), accessOf = (read) => ({ read: (d, t) => { assert.equal(d, 'workspace'); return read(t); } });
test('pathFactsOf reads target and joinPath follows path.join', () => {
  const fact = file('/mock/observed.md'); let seen;
  const access = accessOf((t) => { seen = t; return fact; });
  assert.deepEqual(pathFactsOf(access, '/mock/requested'), fact); assert.equal(seen, '/mock/requested');
  assert.equal(joinPath('/mock/base', '../leaf'), path.join('/mock/base', '../leaf'));
  assert.equal(joinPath('relative', 'part'), path.join('relative', 'part'));
});
test('resolveGiven prefers direct, then subjectsDir fallback, else direct missing', () => {
  const given = '/mock/direct.md', subjectsDir = '/mock/subjects', nested = path.join(subjectsDir, given), direct = file(given), fallback = file(nested);
  let access = accessOf((t) => t === undefined ? { subjectsDir } : t === given ? direct : fallback);
  assert.deepEqual(resolveGiven(access, given), direct);
  access = accessOf((t) => t === undefined ? { subjectsDir } : t === given ? missing(given) : fallback);
  assert.deepEqual(resolveGiven(access, given), fallback);
  access = accessOf((t) => t === undefined ? { subjectsDir } : t === given ? missing(given) : missing(nested));
  assert.deepEqual(resolveGiven(access, given), missing(given));
  access = accessOf((t) => { if (t === nested) throw new Error('unexpected fallback'); return t === undefined ? { subjectsDir: '' } : missing(given); });
  assert.deepEqual(resolveGiven(access, given), missing(given));
});
test('subjectDirOf reads workspace first, tries candidates in order, keeps duplicates', () => {
  const given = 'topic', subjectsDir = '/mock/subjects', nested = path.join(subjectsDir, given), actual = '/mock/resolved/topic', calls = [];
  let access = accessOf((t) => { calls.push(t); return t === undefined ? { subjectsDir } : t === given ? file('fake') : dir(actual, []); });
  assert.deepEqual(subjectDirOf(access, given), { dir: actual, tried: [given, nested] });
  assert.deepEqual(calls, [undefined, given, nested]);
  calls.length = 0; access = accessOf((t) => { calls.push(t); return t === undefined ? { subjectsDir: '.' } : missing(t); });
  assert.deepEqual(subjectDirOf(access, given), { dir: null, tried: [given, given] });
  assert.deepEqual(calls, [undefined, given, given]);
});
test('lessonFilesUnder follows lessons dir path and keeps .md order and duplicates', () => {
  const target = '/mock/entry', base = '/mock/course', candidate = path.join(base, 'lessons'), D = '/mock/actual-lessons', lessonFact = dir(D, ['b.md', 'a.txt', 'a.md', 'b.md', 'x.quiz.json']), calls = [];
  const access = accessOf((t) => { calls.push(t); if (t === target) return dir(base, ['stale.md']); if (t === candidate || t === D) return lessonFact; throw new Error(`unexpected ${t}`); });
  assert.deepEqual(lessonFilesUnder(access, target), [path.join(D, 'b.md'), path.join(D, 'a.md'), path.join(D, 'b.md')]);
  assert.deepEqual(calls, [target, candidate, D]);
});
test('lessonFilesUnder rereads parent when lessons is not a directory and stops for non-directories', () => {
  const target = '/mock/unit', parent = dir(target, ['z.md', 'drop.txt', 'a.md']), candidate = path.join(target, 'lessons'), calls = [];
  let access = accessOf((t) => { calls.push(t); return t === candidate ? missing(candidate) : parent; });
  assert.deepEqual(lessonFilesUnder(access, target), [path.join(target, 'z.md'), path.join(target, 'a.md')]);
  assert.deepEqual(calls, [target, candidate, target]);
  calls.length = 0; access = accessOf((t) => { calls.push(t); return file('/mock/note.md'); });
  assert.deepEqual(lessonFilesUnder(access, '/mock/anything'), ['/mock/note.md']);
  assert.deepEqual(calls, ['/mock/anything']);
  access = accessOf(t => t === undefined ? { subjectsDir: '' } : missing('/mock/gone'));
  assert.deepEqual(lessonFilesUnder(access, '/mock/missing'), ['/mock/gone']);
});

test('用科目短名查找课件时回退到科目目录', () => {
  const root = path.join('subjects', 'demo');
  const lessons = path.join(root, 'lessons');
  const access = accessOf(target => {
    if (target === undefined) return { subjectsDir: 'subjects' };
    if (target === root) return dir(root);
    if (target === lessons) return dir(lessons, ['01.md']);
    return missing(target);
  });
  assert.deepEqual(lessonFilesUnder(access, 'demo'), [path.join(lessons, '01.md')]);
});
