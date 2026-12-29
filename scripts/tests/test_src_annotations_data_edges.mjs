import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANNOTATION_COLORS, DEFAULT_ANNOTATION_COLOR, ANNOTATION_COLOR_LABELS, normalizeAnnotationColor,
  highlightNameFor, highlightActiveNameFor, ANNOTATION_STATE_TEXT, emptyAnnotations,
  EMPTY_ANNOTATIONS, annotationsFromPayload, annotationsFromReceipt,
} from '../../client/src/annotations-data.js';
test('默认颜色、标签与高亮名称', () => {
  const colors = ['yellow', 'green', 'blue', 'pink', 'underline'];
  assert.deepEqual(ANNOTATION_COLORS, colors); assert.equal(DEFAULT_ANNOTATION_COLOR, 'yellow');
  assert.deepEqual(ANNOTATION_COLOR_LABELS, { yellow: '暖黄', green: '薄荷绿', blue: '晴空蓝', pink: '珊瑚粉', underline: '仅下划线' });
  assert.deepEqual(Object.keys(ANNOTATION_COLOR_LABELS), colors);
  assert.deepEqual(colors.map(normalizeAnnotationColor), colors);
  assert.equal([undefined, null, 7, 'Yellow', ' green ', '', false, [], {}, NaN].map(normalizeAnnotationColor).every((c) => c === 'yellow'), true);
  assert.deepEqual(colors.map(highlightNameFor), ['marmuse-annotations', 'marmuse-annotations-green', 'marmuse-annotations-blue', 'marmuse-annotations-pink', 'marmuse-annotations-underline']);
  assert.deepEqual(colors.map(highlightActiveNameFor), ['marmuse-annotation-active', 'marmuse-annotation-active-green', 'marmuse-annotation-active-blue', 'marmuse-annotation-active-pink', 'marmuse-annotation-active-underline']);
  assert.equal(highlightNameFor('Purple'), 'marmuse-annotations'); assert.equal(highlightActiveNameFor('PINK'), 'marmuse-annotation-active');
  assert.deepEqual(ANNOTATION_STATE_TEXT, { resolved: '原文已对上', stale: '这条标注的原文已变', ambiguous: '同样的原文出现多处，无法唯一重贴', missing: '正文里已经找不到这条标注的原文' });
});
test('空标注模板每次新建且仅顶层冻结', () => {
  const expected = { items: [], version: '', present: false, pending: 0, note: '' };
  const fresh = emptyAnnotations();
  assert.deepEqual(fresh, expected);
  assert.deepEqual(Object.keys(fresh), ['items', 'version', 'present', 'pending', 'note']);
  assert.notStrictEqual(fresh, emptyAnnotations()); assert.notStrictEqual(fresh, EMPTY_ANNOTATIONS);
  assert.deepEqual(EMPTY_ANNOTATIONS, expected);
  assert.equal(Object.isFrozen(EMPTY_ANNOTATIONS), true); assert.equal(Object.isFrozen(EMPTY_ANNOTATIONS.items), false);
  assert.deepEqual([Reflect.set(EMPTY_ANNOTATIONS, 'present', true), Reflect.deleteProperty(EMPTY_ANNOTATIONS, 'note'), Reflect.defineProperty(EMPTY_ANNOTATIONS, 'note', { value: 'x' }), Reflect.set(EMPTY_ANNOTATIONS, 'extra', 1)], [false, false, false, false]);
  assert.deepEqual(EMPTY_ANNOTATIONS, expected);
});
test('载荷读取清洗条目并丢弃无效项', () => {
  for (const annotations of [undefined, null, [], 'x', 4]) assert.deepEqual(annotationsFromPayload({ annotations }), { present: false, version: '', items: [] });
  assert.deepEqual(annotationsFromPayload({}), { present: false, version: '', items: [] }); assert.deepEqual(Object.keys(annotationsFromPayload({})), ['present', 'version', 'items']);
  const raw = { present: 1, version: 9, pending: 4, note: '忽略', items: [
    { id: '  a1  ', note: 5, updatedAt: null, color: 'Pink', extra: 1, anchor: { blockHash: '0123abcd', exact: '  ', hintOffset: '12', section: 9, prefix: null, suffix: '后', extra: true } },
    { id: '   ', anchor: { blockHash: '0123abcd', exact: 'x', hintOffset: 0 } }, { id: 'b2', anchor: { blockHash: '0123ABCD', exact: 'x', hintOffset: 0 } },
    { id: 'c3', anchor: { blockHash: '0123abcd', exact: '', hintOffset: 0 } }, { id: 'd4', anchor: { blockHash: '0123abcd', exact: 'x', hintOffset: -1 } },
    { id: 'e5', anchor: { blockHash: '0123abcd', exact: 'x', hintOffset: 1.5 } }, { id: 'f6', anchor: { blockHash: '0123abcd', exact: 'x', hintOffset: null } }, {}, [], 'bad', null,
    { id: 'g7', anchor: { blockHash: '0123abcd', exact: 'x' } }, { id: 'h8', anchor: { blockHash: '0123abcd', exact: 'x', hintOffset: Infinity } }, { id: 'i9', anchor: { blockHash: '0123abcd', exact: 'x', hintOffset: NaN } }, { id: 7, anchor: { blockHash: '0123abcd', exact: 'x', hintOffset: 0 } }, { id: 'j0', anchor: null }, ] };
  const result = annotationsFromPayload({ annotations: raw }); assert.deepEqual(Object.keys(result), ['present', 'version', 'items']); assert.equal(result.present, true); assert.equal(result.version, '');
  assert.deepEqual(result.items, [{ id: 'a1', note: '', color: 'yellow', updatedAt: '', anchor: { section: '', blockHash: '0123abcd', hintOffset: 12, exact: '  ', prefix: '', suffix: '后' } }, { id: 'f6', note: '', color: 'yellow', updatedAt: '', anchor: { section: '', blockHash: '0123abcd', hintOffset: 0, exact: 'x', prefix: '', suffix: '' } }]);
  assert.deepEqual([Object.keys(result.items[0]), Object.keys(result.items[0].anchor)], [['id', 'note', 'color', 'updatedAt', 'anchor'], ['section', 'blockHash', 'hintOffset', 'exact', 'prefix', 'suffix']]); assert.deepEqual(annotationsFromPayload({ annotations: { present: false, version: 'v2', items: 'x' } }), { present: false, version: 'v2', items: [] });
});
test('收据提取忽略节点并清洗条目', () => {
  for (const annotations of [undefined, null, [], 'x']) assert.deepEqual(annotationsFromReceipt('n1', { annotations, version: 'v9' }), { present: false, items: [], version: 'v9' });
  assert.deepEqual(Object.keys(annotationsFromReceipt('n1', {})), ['present', 'items', 'version']); assert.deepEqual(annotationsFromReceipt('n1', { annotations: { present: false }, version: 7 }), { present: true, items: [], version: '' });
  assert.deepEqual(annotationsFromReceipt('n1', { annotations: { items: 'x' }, version: 'v3' }), { present: true, items: [], version: 'v3' });
  const body = { version: 'r1', annotations: { version: 'wrong', items: [
    { id: '  z1  ', note: '记', updatedAt: 't', color: 'blue', anchor: { blockHash: 'deadbeef', exact: '原文', hintOffset: true, section: 's', prefix: 'p', suffix: 'q' } },
    { id: 'bad', color: 'pink', anchor: { blockHash: 'deadbeef', exact: 'x', hintOffset: -2 } },
    { id: 'z2', note: 8, updatedAt: null, color: 'nope', anchor: { blockHash: 'deadbeef', exact: 'x', hintOffset: 3 } }, ] } };
  const receipt = annotationsFromReceipt('node-a', body); assert.deepEqual(Object.keys(receipt), ['present', 'items', 'version']);
  assert.deepEqual(receipt, { present: true, items: [{ id: 'z1', note: '记', color: 'blue', updatedAt: 't', anchor: { section: 's', blockHash: 'deadbeef', hintOffset: 1, exact: '原文', prefix: 'p', suffix: 'q' } }, { id: 'z2', note: '', color: 'yellow', updatedAt: '', anchor: { section: '', blockHash: 'deadbeef', hintOffset: 3, exact: 'x', prefix: '', suffix: '' } }], version: 'r1' });
  assert.deepEqual(receipt, annotationsFromReceipt(999, body));
});
