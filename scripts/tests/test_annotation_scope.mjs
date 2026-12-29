import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { annotationsVersion, writeAnnotations, readAnnotations } from '../../lib/workspace/annotations.ts';

const item = { id: 'a-1', note: '看看', updatedAt: '2026-12-16T09:00:00.000Z',
  anchor: { section: '章', blockHash: 'a1b2c3d4', hintOffset: 2, exact: '文字', prefix: '', suffix: '' } };

function makeLibrary(t) {
  const workspace = mkdtempSync(join(tmpdir(), 'annotations-scope-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const subjectDir = join(workspace, '.learning', 'subjects', 'demo');
  mkdirSync(subjectDir, { recursive: true });
  mkdirSync(join(subjectDir, 'lessons'), { recursive: true });
  writeFileSync(join(subjectDir, 'subject.yaml'), 'slug: demo\nname: 测试\n');
  writeFileSync(join(subjectDir, 'lessons', '0001-net.layers.md'), '# 课件');
  return { workspace, subject: 'demo', node: 'net.layers' };
}

function write(target, operationId, items = [item], expectedVersion = annotationsVersion(target)) {
  return writeAnnotations({ ...target, expectedVersion, operationId, items });
}

test('两个库同操作同输入分别落盘', (t) => {
  const a = makeLibrary(t);
  const b = makeLibrary(t);
  assert.notEqual(a.workspace, b.workspace);
  for (const target of [a, b]) {
    const receipt = write(target, 'x');
    assert.equal(receipt.ok, true);
    assert.ok(receipt.version);
    assert.deepEqual(receipt.annotations.items, [item]);
    assert.deepEqual(readAnnotations(target).data, receipt.annotations);
  }
});

test('同库回放幂等且冲突不覆盖', (t) => {
  const target = makeLibrary(t);
  const v0 = annotationsVersion(target);
  const first = write(target, 'local-x', [item], v0);
  assert.equal(first.ok, true);
  const replay = write(target, 'local-x', [item], v0);
  assert.equal(replay.ok, true);
  assert.equal(replay.version, first.version);
  assert.deepEqual(replay.annotations.items, [item]);
  assert.deepEqual(readAnnotations(target).data?.items, [item]);
  const changed = [{ ...item, note: '改过' }];
  const sameOpConflict = write(target, 'local-x', changed, first.version);
  assert.equal(sameOpConflict.ok, false);
  assert.deepEqual(readAnnotations(target).data?.items, [item]);
  const next = write(target, 'y', changed, first.version);
  assert.equal(next.ok, true);
  const staleConflict = write(target, 'z', [item], first.version);
  assert.equal(staleConflict.ok, false);
  assert.deepEqual(readAnnotations(target).data?.items, changed);
});
