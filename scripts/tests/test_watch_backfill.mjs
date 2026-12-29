import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTreeWatch } from '../../lib/watch/tree.ts';
import { createChannel } from '../../lib/watch/channel.ts';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(5); } return fn(); };
test('tree watch backfill rotation subscription and close', async t => {
  const root = mkdtempSync(join(tmpdir(), 'watch-backfill-'));
  let watch, closed = false;
  t.after(async () => { if (watch && !closed) await watch.close(); rmSync(root, { recursive: true, force: true }); });
  for (let i = 0; i < 30; i++) { const d = join(root, '.learning', 'subjects', `s${i}`, 'lessons'); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'note.txt'), 'x'); }
  const lastDir = join(root, '.learning', 'subjects', 's29', 'lessons'), lastFile = join(lastDir, 'note.txt');
  let active = 0, peak = 0;
  const batches = [];
  watch = await startTreeWatch({
    workspace: root, backend: 'fake',
    observe: async () => { active++; peak = Math.max(peak, active); return () => { active--; }; },
    onChanged: dirs => batches.push(dirs),
    maxDirectories: 4, maxDepth: 4, debounceMs: 5, backfillMs: 10,
  });
  await sleep(60);
  assert.equal(batches.length, 0, 'no initial backfill');
  watch.setSubscribed(true);
  assert.ok(await until(() => batches.length >= 1), 'first warmup notifies');
  await sleep(40);
  assert.equal(batches.length, 1, 'one conservative warmup notice');
  const beforeChange = batches.length;
  writeFileSync(lastFile, 'xy');
  const hasLast = dirs => dirs.some(d => String(d).replaceAll('\\', '/').endsWith('.learning/subjects/s29/lessons'));
  assert.ok(await until(() => batches.slice(beforeChange).some(hasLast)), 'rotation sees unattached dir');
  const detected = batches.length;
  await sleep(400);
  assert.equal(batches.length, detected, 'no repeat without change');
  assert.ok(peak <= 4 && active <= 4, 'handles stay bounded');
  watch.setSubscribed(false);
  await sleep(50);
  const afterUnsub = batches.length;
  writeFileSync(lastFile, 'xyz');
  await sleep(400);
  assert.equal(batches.length, afterUnsub, 'unsubscribed ignores changes');
  watch.setSubscribed(true);
  assert.ok(await until(() => batches.length > afterUnsub), 'resubscribe warms up');
  const beforeClose = batches.length;
  await watch.close();
  closed = true;
  writeFileSync(lastFile, 'xyzw');
  await sleep(400);
  assert.equal(batches.length, beforeClose, 'closed ignores changes');
});
test('channel active only on first join and last leave', () => {
  const events = [];
  const channel = createChannel(undefined, active => events.push(active));
  const a = { send() {}, close() {} };
  const b = { send() {}, close() {} };
  channel.add(a); channel.add(b); channel.add(a);
  assert.deepEqual(events, [true]);
  channel.remove(a); channel.remove(a);
  assert.deepEqual(events, [true]);
  channel.remove(b); channel.remove(b);
  assert.deepEqual(events, [true, false]);
  channel.add(a); channel.add(b);
  assert.deepEqual(events, [true, false, true]);
  channel.closeAll(); channel.closeAll();
  assert.deepEqual(events, [true, false, true, false]);
});
