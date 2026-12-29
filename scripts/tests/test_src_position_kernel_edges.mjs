import test from 'node:test';
import assert from 'node:assert/strict';
import { activeSectionIndex, readingPositionOf, resolveReadingTargets, readingPositionSettled } from '../../client/src/position-kernel.js';

test('可见区域与滚动边界选择章节', () => {
  const 章节 = [
    { id: '封面', top: 0, bottom: 100 },
    { id: '留白', top: 100, bottom: 180 },
    { id: '尾声', top: 180, bottom: 400 },
  ];
  assert.equal(activeSectionIndex([], 0, 100), -1);
  assert.equal(activeSectionIndex(null, 0, 100), -1);
  assert.equal(activeSectionIndex(章节, 0, 400), 0);
  assert.equal(activeSectionIndex(章节, 90, 400), 1);
  assert.equal(activeSectionIndex(章节, 396, 400), 2);
  assert.equal(activeSectionIndex([{ id: '空白', top: 200, bottom: 300 }], 100, 1000), 0);
});

test('阅读位置处理空白段落、缩放进度与空列表', () => {
  const 章节 = [
    { id: '封面', top: 0, bottom: 80 },
    { id: '空行', top: 80, bottom: 80 },
    { id: '留白', top: 120, bottom: 160 },
    { id: '正文', top: 160, bottom: 460 },
  ];
  assert.deepEqual(readingPositionOf(章节, -20, 800), { sectionId: '封面', offset: 0, scrollTop: 0, progress: 0 });
  assert.deepEqual(readingPositionOf(章节, 90, 800), { sectionId: '封面', offset: 80, scrollTop: 90, progress: 0.1125 });
  assert.deepEqual(readingPositionOf(章节, 140, 800), { sectionId: '留白', offset: 20, scrollTop: 140, progress: 0.175 });
  assert.deepEqual(readingPositionOf(章节, 300, 800), { sectionId: '正文', offset: 140, scrollTop: 300, progress: 0.375 });
  assert.deepEqual(readingPositionOf(章节, 300, 400), { sectionId: '正文', offset: 140, scrollTop: 300, progress: 0.75 });
  assert.deepEqual(readingPositionOf([], 50, 200), { sectionId: '', offset: 0, scrollTop: 50, progress: 0.25 });
});

test('恢复目标按章节、偏移、进度的顺序并在缩放后保留目标', () => {
  const 书页 = [
    { id: '序', top: 0, bottom: 120 },
    { id: '正文', top: 200, bottom: 520 },
  ];
  const 全量记录 = { sectionId: '正文', offset: 80, scrollTop: 500, progress: 0.9 };
  assert.deepEqual(resolveReadingTargets(全量记录, 书页, 300), { tier: 'section', top: 280, aim: 280, section: 1 });
  assert.deepEqual(resolveReadingTargets(全量记录, 书页, 150), { tier: 'section', top: 150, aim: 280, section: 1 });
  assert.deepEqual(resolveReadingTargets({ ...全量记录, sectionId: '缺页' }, 书页, 300), { tier: 'offset', top: 300, aim: 500, section: -1 });
  assert.deepEqual(resolveReadingTargets({ sectionId: '', scrollTop: 0, progress: 0.5 }, 书页, 320), { tier: 'progress', top: 160, aim: 160, section: -1 });
  assert.deepEqual(resolveReadingTargets(null, 书页, 320), { tier: '', top: 0, aim: 0, section: -1 });
});

test('等待状态与 24 像素稳定边界', () => {
  assert.equal(readingPositionSettled(120, 144, false), true);
  assert.equal(readingPositionSettled(120, 144.1, false), false);
  assert.equal(readingPositionSettled(120, 120, 1), false);
  assert.equal(readingPositionSettled(Number.NaN, -24, false), true);
});
