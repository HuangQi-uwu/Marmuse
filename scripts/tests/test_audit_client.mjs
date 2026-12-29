import test from 'node:test';
import assert from 'node:assert/strict';
import { courseDeletionMessage, cleanupReport, initialTargets } from '../../client/src/storage-result.js';

test('图片清理需主动选择，部分失败与忙碌不被成功数量掩盖', () => {
  assert.match(courseDeletionMessage({ name: 'a', pendingRemoval: true }), /仍待清理/);
  assert.equal(initialTargets['unused-images'], false);
  const report = cleanupReport({ removedCount: 2, freedBytes: 256, skippedBusy: ['math'],
    failed: [{ subject: 'book', path: 'a.png', message: '文件占用' }] });
  assert.match(report, /2 项.*256 B.*math.*a.png.*文件占用/);
  assert.equal(cleanupReport({ removedCount: 0, freedBytes: 0 }), '没有可清理的项目。');
});

test('续读小节、作答键与复制回执沿用正式规则', async () => {
  const { findSectionTitle } = await import('../../client/src/markdown.js');
  const { attemptKey, attemptStateKey, attemptQuestionId } = await import('../../client/src/attempt-state.js');
  const { copyTextToClipboard } = await import('../../client/src/clipboard.js');
  assert.equal(findSectionTitle('```js\n## sample\n```\n## 正文\n段落', 'sec-1'), '正文');
  const key = attemptKey('n1', '甲|乙#丙', 2);
  assert.equal(attemptStateKey('n1', attemptQuestionId(key)), key);
  assert.equal(await copyTextToClipboard('path', { writeText: async () => { throw new Error(); } }), false);
});
