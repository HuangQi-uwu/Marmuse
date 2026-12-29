import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTreeWatch } from '../../lib/watch/tree.ts';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(pred, label, timeout = 1500) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await pred()) return; await sleep(5); }
  assert.fail(`timed out: ${label}`);
}
async function setup(t, hook) {
  const root = mkdtempSync(join(tmpdir(), 'watch-recovery-'));
  const child = join(root, 'child');
  mkdirSync(child);
  writeFileSync(join(child, 'new.txt'), 'old');
  const batches = [], seen = [];
  const observe = async (dir, emit) => {
    const rec = { dir, emit, closed: 0 };
    seen.push(rec);
    await hook?.(dir, emit, rec, root, child);
    return () => { rec.closed += 1; };
  };
  const watch = await startTreeWatch({ workspace: root, observe, backend: 'test', debounceMs: 5, retryMs: 20, onChanged: dirs => batches.push(dirs) });
  t.after(async () => { await watch.close(); rmSync(root, { recursive: true, force: true }); });
  return { root, child, watch, batches, seen };
}
test('catches child change written during observer registration', async t => {
  const { child, batches } = await setup(t, async (dir, emit, rec, root, child) => {
    if (dir === child) { writeFileSync(join(dir, 'during-mount.txt'), 'fake'); await sleep(30); }
  });
  await until(() => batches.some(dirs => [...dirs].includes(child)), 'child change');
});
test('debounced batch reports only changed child', async t => {
  let rootEmit, childEmit;
  const { root, child, batches } = await setup(t, (dir, emit, rec, root, child) => {
    if (dir === root) rootEmit = emit;
    else if (dir === child) childEmit = emit;
  });
  await until(() => rootEmit && childEmit, 'initial mounts');
  writeFileSync(join(child, 'new.txt'), 'fake');
  rootEmit(); childEmit();
  await until(() => batches.length > 0, 'change batch');
  await sleep(30);
  assert.deepEqual(batches.map(dirs => [...dirs]), [[child]]);
});
test('error closes old observer, remounts child, invalidates old callback', async t => {
  let first, replacement;
  const { child, batches, seen } = await setup(t, (dir, emit, rec, root, child) => {
    if (dir !== child) return;
    if (first) replacement = { rec, emit };
    else first = { rec, emit };
  });
  await until(() => first, 'first child mount');
  first.emit(new Error('fake failure'));
  await until(() => replacement && first.rec.closed === 1, 'child remount');
  await sleep(30);
  const seenCount = seen.length, batchCount = batches.length;
  writeFileSync(join(child, 'stale.txt'), 'fake');
  first.emit(); first.emit(new Error('stale failure'));
  await sleep(70);
  assert.equal(first.rec.closed, 1); assert.equal(replacement.rec.closed, 0);
  assert.equal(seen.length, seenCount); assert.equal(batches.length, batchCount);
});
test('retries rejected child mount without remounting others', async t => {
  let attempts = 0;
  const { root, child, seen } = await setup(t, (dir, emit, rec, root, child) => {
    if (dir === child && ++attempts === 1) throw new Error('fake mount failure');
  });
  await until(() => seen.filter(r => r.dir === child).length === 2, 'child retry');
  await sleep(70);
  assert.equal(attempts, 2); assert.equal(seen.filter(r => r.dir === root).length, 1);
  assert.equal(seen.filter(r => r.dir === child).length, 2);
});
test('nested paused prefix delays remount until outer pause ends', async t => {
  let first;
  const { child, watch, seen } = await setup(t, (dir, emit, rec, root, child) => {
    if (dir === child && !first) first = { rec, emit };
  });
  await until(() => first, 'child mount');
  await watch.withPausedPrefix(child, async () => {
    first.emit(new Error('paused failure'));
    await watch.withPausedPrefix(child, async () => { await sleep(15); });
    await sleep(70);
    assert.equal(first.rec.closed, 1); assert.equal(seen.filter(r => r.dir === child).length, 1);
  });
  await until(() => seen.filter(r => r.dir === child).length === 2, 'child resume');
});
