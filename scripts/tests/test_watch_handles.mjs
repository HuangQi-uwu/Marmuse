import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createDirectoryHandles } from '../../lib/watch/handles.ts';

test('sync notify, stale callback drop, remount, close once', async () => {
  const events = [], closes = [], notifiers = []; let id = 0;
  const h = createDirectoryHandles((dir, notify) => {
    const n = ++id; notifiers.push(notify); notify();
    return Promise.resolve(() => { closes.push(n); });
  }, (dir, error) => events.push([dir, error]), () => {});
  await h.open('alpha'); await Promise.all([h.open('alpha'), h.open('alpha')]);
  assert.deepEqual([h.has('alpha'), h.directories(), events], [true, ['alpha'], [['alpha', undefined]]]);
  await h.release((d) => d === 'alpha');
  assert.deepEqual([h.has('alpha'), h.directories(), closes], [false, [], [1]]);
  notifiers[0](); await h.open('alpha'); notifiers[0](); notifiers[1]();
  assert.equal(events.length, 3);
  await h.release(() => true); await h.release(() => true);
  assert.deepEqual(closes, [1, 2]);
});

test('release invalidates opening and waits for late close', async () => {
  const events = [], failures = [], result = Promise.withResolvers(), gate = Promise.withResolvers();
  let closes = 0, notify, released = false;
  const h = createDirectoryHandles((dir, n) => { notify = n; return result.promise; },
    (dir) => events.push(dir), (dir, error) => failures.push(error));
  void h.open('pending').catch(() => {});
  assert.deepEqual([h.has('pending'), h.directories()], [true, []]);
  const releasing = h.release((d) => d === 'pending'); releasing.then(() => { released = true; });
  assert.equal(h.has('pending'), false);
  result.resolve(async () => { closes++; await gate.promise; });
  await tick(); assert.deepEqual([closes, released], [1, false]);
  notify(); assert.deepEqual([events, failures], [[], []]);
  gate.resolve(); await releasing; assert.equal(released, true);
});

test('concurrent releases share one close and isolate close failure', async () => {
  const gate = Promise.withResolvers(); let bad = 0, slow = 0, done = [false, false];
  const h = createDirectoryHandles(async (dir) => dir === 'bad'
    ? () => { bad++; throw new Error('close-bad'); }
    : async () => { slow++; await gate.promise; }, () => {}, () => {});
  await Promise.all([h.open('bad'), h.open('slow')]);
  const r1 = h.release((d) => d === 'bad' || d === 'slow'); const r2 = h.release((d) => d === 'slow');
  r1.then(() => { done[0] = true; }); r2.then(() => { done[1] = true; });
  assert.deepEqual([h.directories(), h.has('bad'), h.has('slow')], [[], false, false]);
  await tick(); assert.deepEqual([bad, slow, ...done], [1, 1, false, false]);
  gate.resolve(); await Promise.all([r1, r2]);
  assert.deepEqual([bad, slow, ...done], [1, 1, true, true]);
  await h.release(() => true); assert.deepEqual([bad, slow], [1, 1]);
});

test('open waits for old close and release catches that wait', async () => {
  const gate = Promise.withResolvers(), closes = []; let observed = 0, done = false;
  const h = createDirectoryHandles((dir, notify) => { observed++; const n = observed;
    return Promise.resolve(async () => { closes.push(n); if (n === 1) await gate.promise; }); }, () => {}, () => {});
  await h.open('dir');
  const r1 = h.release((d) => d === 'dir'), reopening = h.open('dir'), r2 = h.release((d) => d === 'dir');
  void reopening.catch(() => {}); r2.then(() => { done = true; });
  assert.equal(observed, 1);
  await tick(); assert.equal(done, false);
  gate.resolve(); await Promise.all([r1, r2, reopening.catch(() => {})]);
  assert.deepEqual([observed, closes, h.has('dir'), h.directories()], [1, [1], false, []]);
});

test('observe failure unregisters, reports, and allows retry', async () => {
  const failures = []; let attempts = 0;
  const h = createDirectoryHandles((dir, notify) => {
    if (++attempts === 1) throw new Error('sync-fail');
    if (attempts === 2) return Promise.reject(new Error('async-fail'));
    return Promise.resolve(() => {});
  }, () => {}, (dir, error) => failures.push(error.message));
  await h.open('retry').catch(() => {});
  assert.deepEqual([h.has('retry'), h.directories(), failures], [false, [], ['sync-fail']]);
  await h.open('retry').catch(() => {});
  assert.deepEqual([h.has('retry'), h.directories(), failures], [false, [], ['sync-fail', 'async-fail']]);
  await h.open('retry');
  assert.deepEqual([attempts, h.has('retry'), h.directories()], [3, true, ['retry']]);
});
