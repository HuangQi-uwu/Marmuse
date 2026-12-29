import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { startTreeWatch } from '../../lib/watch/tree.ts';

test('超预算目录换成外部联接后不补查其内容，拆链保留目标', async () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-link-'));
  const workspace = path.join(parent, 'library');
  const child = path.join(workspace, 'course');
  const external = path.join(parent, 'outside');
  const sentinel = path.join(external, 'keep.txt');
  fs.mkdirSync(child, { recursive: true });
  fs.mkdirSync(external);
  fs.writeFileSync(sentinel, 'original');
  const batches = [];
  const tree = await startTreeWatch({
    workspace, backend: 'fake', maxDirectories: 1, backfillMs: 10,
    observe: async () => () => {}, onChanged: dirs => batches.push(dirs),
  });
  try {
    fs.rmdirSync(child);
    fs.symlinkSync(external, child, process.platform === 'win32' ? 'junction' : 'dir');
    assert.equal(fs.realpathSync(child), fs.realpathSync(external));
    const reads = [];
    const read = fs.readdirSync;
    try {
      fs.readdirSync = (directory, ...args) => {
        reads.push(directory);
        return read(directory, ...args);
      };
      tree.setSubscribed(true);
      await wait(80);
      tree.setSubscribed(false);
    } finally { fs.readdirSync = read; }
    assert.ok(!reads.includes(child) && !reads.includes(external));
    assert.deepEqual(tree.directories(), [workspace]);
    assert.ok(!batches.flat().includes(child));
    fs.unlinkSync(child);
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'original');
  } finally {
    await tree.close();
    if (fs.lstatSync(child, {throwIfNoEntry: false})?.isSymbolicLink()) fs.unlinkSync(child);
    fs.unlinkSync(sentinel);
    fs.rmdirSync(external);
    fs.rmdirSync(workspace);
    fs.rmdirSync(parent);
  }
});
