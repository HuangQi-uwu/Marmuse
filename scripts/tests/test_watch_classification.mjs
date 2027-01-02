import test from 'node:test';
import assert from 'node:assert/strict';
import { domainsOfPath, mergeDomains } from '../../lib/watch/domains.ts';

test('normalizes mixed separators and segment handling', () => {
  assert.deepEqual(domainsOfPath(''), ['workspace']);
  assert.deepEqual(domainsOfPath('/\\/.\\'), ['workspace']);
  assert.deepEqual(domainsOfPath('./.learning//subjects\\astronomy///missions/../MISSION.md'), ['subject']);
  assert.deepEqual(domainsOfPath('.learning\\..\\subjects'), ['workspace']);
  assert.deepEqual(domainsOfPath('.Learning/subjects'), ['workspace']); assert.deepEqual(domainsOfPath('data/.learning/subjects'), ['workspace']);
  assert.deepEqual(domainsOfPath('.learning\\subjects\\physics/lessons\\\\unit/a.quiz.json'), ['pool']);
  assert.deepEqual(domainsOfPath('.learning/subjects/physics/lessons\\unit/notes.md'), ['lesson']);
});
test('resolves workspace-tree levels', () => {
  assert.deepEqual(domainsOfPath('.learning'), ['learning']);
  assert.deepEqual(domainsOfPath('./.learning//learning-memory.json/archive/2026'), ['memory']);
  assert.deepEqual(domainsOfPath('.learning/profile.json'), ['memory']); assert.deepEqual(domainsOfPath('.learning/qa-defaults.json/x'), ['memory']);
  assert.deepEqual(domainsOfPath('.learning/subjects'), ['subjects']); assert.deepEqual(domainsOfPath('.learning\\subjects\\chemistry'), ['subjects']);
  assert.deepEqual(domainsOfPath('.learning/subjects/chemistry/notes'), ['subject']);
});
test('classifies first-level subject keys and deeper files', () => {
  const b = '.learning/subjects/chemistry';
  assert.deepEqual(domainsOfPath(`${b}/attempts/2026/a1`), ['attempts']);
  assert.deepEqual(domainsOfPath(`${b}/annotations/unit.md`), ['annotations']);
  assert.deepEqual(domainsOfPath(`${b}/learning-records`), ['records']);
  assert.deepEqual(domainsOfPath(`${b}/reference/deep/x.quiz.json`), ['reference']);
  assert.deepEqual(domainsOfPath(`${b}/lab/exp.quiz.json`), ['subject']);
  assert.deepEqual(domainsOfPath(`${b}/lessons/unit/quiz.json`), ['lesson']);
  const r = '.learning\\subjects\\chemistry';
  const files = [
    ['curriculum.yaml', 'curriculum'], ['progress.yaml', 'progress'], ['subject.yaml', 'subject'],
    ['cover-motif.svg', 'subject'], ['cover-preference.json', 'subject'], ['qa-settings.json', 'subject'],
    ['misconceptions.yaml', 'misconceptions'], ['MISSION.md', 'mission'], ['GLOSSARY.md', 'glossary'],
    ['RESOURCES.md', 'resources'], ['MEMORY.yaml', 'subject-memory'], ['learning-memory.json', 'subject-memory'],
    ['memory-controls.json', 'subject-memory'], ['profile.json', 'subject'],
  ];
  for (const [f, d] of files) assert.deepEqual(domainsOfPath(`${r}\\${f}`), [d]);
  assert.deepEqual(domainsOfPath(`${r}/lessons/deep/MEMORY.yaml`), ['lesson']);
  assert.deepEqual(domainsOfPath(`${r}\\reference/unit/GLOSSARY.md`), ['reference']);
  assert.deepEqual(domainsOfPath(`${r}/notes/deep/curriculum.yaml`), ['subject']);
});
test('merges domains deterministically and leaves inputs untouched', () => {
  const paths = ['.learning/subjects/a/lessons/u/x.quiz.json', '.learning/subjects/a/annotations/u.md', '.learning\\subjects\\a\\reference\\deep\\y.quiz.json', '.learning/subjects/a/lessons/u/notes.md', '.learning/subjects/a/lessons/u/x.quiz.json'];
  const snapshot = [...paths];
  assert.deepEqual(mergeDomains(paths), ['annotations', 'lesson', 'pool', 'reference']);
  assert.deepEqual(mergeDomains([...paths].reverse()), ['annotations', 'lesson', 'pool', 'reference']);
  assert.deepEqual(paths, snapshot); assert.deepEqual(mergeDomains([]), ['workspace']);
  assert.deepEqual(mergeDomains(['x/y', '.learning/nope']), ['workspace']); assert.notEqual(mergeDomains(paths), mergeDomains(paths));
});

test('监听输入为空时回到工作区，普通文件名不会被误认作对象属性', () => {
  assert.deepEqual(domainsOfPath(null), ['workspace']);
  for (const name of ['toString', 'constructor', '__proto__']) {
    assert.deepEqual(domainsOfPath('.learning/subjects/demo/' + name), ['subject']);
  }
});
