import test from 'node:test';
import assert from 'node:assert/strict';
import { permitsField } from '../../lib/guard/field-policy.ts';
import { createAccess } from '../../lib/guard/access.ts';
const isDomainViolation = (error) => { assert.ok(error?.name === 'DomainViolationError' || error?.constructor?.name === 'DomainViolationError'); return true; };
const R1 = ['lessons/*#empty_reason'], R2 = ['lessons/*'], R3 = ['global/entries', 'subjects/*/entries'];
const cases = [
  [R1, 'lessons/fictional-topic#empty_reason', true], [R1, 'lessons/#empty_reason', true],
  [R1, 'lessons/tag[1].v2+$#empty_reason', true], [R1, 'lessons/fictional-topic', false],
  [R1, 'lessons/fictional-topic#Empty_Reason', false], [R1, 'lessons/fictional-topic#empty_reason/extra', false],
  [R2, 'lessons/fictional-topic', true], [R2, 'lessons/', true],
  [R2, 'lessons/fictional-topic.md', true], [R2, 'lessons', false],
  [R2, 'other/fictional-topic', false], [R2, 'Lessons/fictional-topic', false],
  [R3, 'global/entries', true], [R3, 'subjects/fictional-subject/entries', true],
  [R3, 'subjects//entries', true], [R3, 'subjects/fictional-subject', false],
  [R3, 'subjects/fictional-subject/entries/extra', false], [R3, 'global/Entries', false],
  [R3, 'subjects/fictional-subject/Entries', false], [R3, 'GLOBAL/entries', false],
  [['global//entries'], 'global//entries', true], [['global//entries'], 'global/entries', false],
  [['/lessons/*'], '/lessons/fictional-topic', true], [['/lessons/*'], 'lessons/fictional-topic', false],
  [['lessons/*/'], 'lessons/fictional-topic/', true], [['lessons/*/'], 'lessons/fictional-topic', false],
  [['lessons//*'], 'lessons//fictional-topic', true], [['lessons//*'], 'lessons/fictional-topic', false],
  [['global/**/entries'], 'global/entries', true], [['global/**/entries'], 'global//entries', true],
  [['global/**/entries'], 'global/unit/entries', true], [['global/**/entries'], 'global/unit/topic/entries/extra', false],
  [['**/entries'], 'entries', true], [['**/entries'], 'topic/entries', true],
  [['lessons/**'], 'lessons', true], [['lessons/**'], 'lessons/unit', true],
  [['a/**/**/b'], 'a/b', true], [['a/**/**/b'], 'a/unit/topic/b', true],
  [['lessons/**note'], 'lessons/fictionalnote', true], [['lessons/a**b'], 'lessons/axxb', true],
  [['lessons/*.md'], 'lessons/demo.md', true], [['lessons/*.md'], 'lessons/demoxmd', false],
  [['lessons/v1.2/*'], 'lessons/v1.2/notes', true], [['lessons/v1.2/*'], 'lessons/v1x2/notes', false],
  [['lessons/../*'], 'lessons/../notes', true], [['lessons/../*'], 'lessons/notes', false],
  [['lessons/*/../notes'], 'lessons/unit/../notes', true], [['lessons/[draft].v1+/*'], 'lessons/[draft].v1+/notes', true],
  [['lessons/[draft].v1+/*'], 'lessons/d.v1/notes', false], [['lessons/a?b/*'], 'lessons/a?b/notes', true],
  [['lessons/a?b/*'], 'lessons/ab/notes', false], [['lessons/(v1|v2)/*'], 'lessons/(v1|v2)/notes', true],
  [['lessons/(v1|v2)/*'], 'lessons/v1/notes', false], [['Lessons/*#Empty_Reason'], 'Lessons/demo#Empty_Reason', true],
  [['Lessons/*#Empty_Reason'], 'lessons/demo#Empty_Reason', false], [['Lessons/*#Empty_Reason'], 'Lessons/demo#empty_reason', false],
  [['GLOBAL/**/Entries'], 'GLOBAL/unit/Entries', true], [['GLOBAL/**/Entries'], 'global/unit/Entries', false],
  [['GLOBAL/**/Entries'], 'GLOBAL/unit/entries', false], [['lessons/*#empty_reason', 'global/**/entries', 'subjects/*/entries'], 'lessons/demo#empty_reason', true],
  [['lessons/*#empty_reason', 'global/**/entries', 'subjects/*/entries'], 'subjects/unit/entries', true], [['lessons/*#empty_reason', 'global/**/entries', 'subjects/*/entries'], 'global/unit/entries', true],
  [['lessons/*#empty_reason', 'global/**/entries', 'subjects/*/entries'], 'global/entries', true], [['lessons/*#empty_reason', 'global/**/entries', 'subjects/*/entries'], 'other/entries', false],

  [['lessons/*'], 'lessons/unit/topic', false], [['lessons/*#empty_reason'], 'lessons/unit/topic#empty_reason', false],
  [['subjects/*/entries'], 'subjects/unit/topic/entries', false], [['lessons/*'], 'lessons/unit/', false],
  [['lessons/*/../notes'], 'lessons/unit/sub/../notes', false], [['global/**/entries'], 'global/unit/topic/entries', true],
  [['lessons/**'], 'lessons/unit/topic', true], [['lessons/**note'], 'lessons/unit/bnote', false],
  [['lessons/a**b'], 'lessons/a/unit/b', false], [['lessons/*#empty_reason'], 'lessons/a\nb#empty_reason', true],
];
test('字段声明决定写入能否执行，拒绝时不调用写入函数', () => {
  assert.equal(permitsField(undefined, 'lessons/fictional-topic'), false); assert.equal(permitsField([], 'lessons/fictional-topic'), false);
  for (const [patterns, field, expected] of cases) {
    assert.equal(permitsField(patterns, field), expected, field);
    const domain = patterns === R3 ? 'learning-memory' : 'lessons';
    const declaration = { writes: { [domain]: patterns } };
    const access = createAccess({ tool: 'test', declaration }, () => {});
    let writes = 0;
    const write = () => access.write(domain, field, () => ++writes);
    if (expected) assert.equal(write(), 1);
    else assert.throws(write, isDomainViolation);
    assert.equal(writes, Number(expected));
  }
});
