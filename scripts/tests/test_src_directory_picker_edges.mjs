import test from 'node:test';
import assert from 'node:assert/strict';
import { canPickDirectory, selectDirectory } from '../../hosts/dsh/client/directory-picker.js';

test('能力判断识别服务并拒绝缺失选择器', async () => {
  assert.equal(canPickDirectory({ pickDirectory() { return null; } }), true);
  assert.equal(canPickDirectory(), false);
  assert.equal(canPickDirectory({ pickDirectory: 42 }), false);
  await assert.rejects(
    selectDirectory({ pickDirectory: 42 }),
    (err) => err instanceof Error && err.message === 'no-directory-picker',
  );
});

test('成功选择时原样兑现且不传参数', async () => {
  const selected = { path: '虚构/春日相册' };
  const calls = [];
  const service = {
    pickDirectory(...args) {
      calls.push(args);
      return selected;
    },
  };
  assert.equal(await selectDirectory(service), selected);
  assert.deepEqual(calls, [[]]);
});

test('取消选择时保留空结果且不回退', async () => {
  let calls = 0;
  const cancelled = {
    pickDirectory() {
      calls += 1;
      return null;
    },
  };
  assert.equal(await selectDirectory(cancelled), null);
  assert.equal(calls, 1);
  assert.equal(await selectDirectory({ pickDirectory: () => '' }), '');
});

test('失败时原样传播拒绝与同步异常', async () => {
  const rejected = new Error('虚构：目录权限不足');
  const rejectedService = { pickDirectory: () => Promise.reject(rejected) };
  await assert.rejects(selectDirectory(rejectedService), (err) => err === rejected);
  const thrown = new Error('虚构：选择器崩溃');
  const throwingService = {
    pickDirectory() {
      throw thrown;
    },
  };
  await assert.rejects(selectDirectory(throwingService), (err) => err === thrown);
});
