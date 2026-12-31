/* 课件页阅读位置三级恢复· 纯数学那一半
   ────────────────────────────────────────────────────────────────────────
   阅读端（`.build/dsh/client.js`）构建后不公开内部函数，纯函数没有 module 导出可用。
   这里按源码里的两个标记把**位置内核那一段原文**切出来，在只给 ECMAScript 内建对象的
   `vm` 沙箱里求值——顺手也就证明了这一段真的不碰 DOM、不碰存储、不读时钟：
   沙箱里没有 window / document / localStorage / Date，碰一个就 ReferenceError。

   测的是行为（给定已量好的候选与存下来的位置 → 选哪一级、滚到哪），不是实现：
   断言不碰私有变量名，只碰三个内核函数的返回值。 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import {
  clearSubjectReadingMemory, lastReadLesson, readReadingPosition, writeReadingPosition,
} from '../../client/src/position-storage.js';

test('阅读存档兼容旧键，清除时保留其他科目，存储不可用时仍记住最近一课', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const key = 'marmuse.reading.v1';
  const saved = { sectionId: '一', offset: 7, scrollTop: 100, progress: 0.2 };
  const entries = new Map([[key, JSON.stringify({
    'ws::math::1': saved, 'ws::art::1': saved, 'old/math/ch1': saved, 'old\\math\\ch2': saved,
  })]]);
  globalThis.window = { localStorage: {
    getItem: name => entries.get(name) ?? null,
    setItem: (name, data) => entries.set(name, data),
    removeItem: name => entries.delete(name),
  } };
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else delete globalThis.window;
  });
  assert.deepEqual(readReadingPosition('ws::math::1'), saved);
  writeReadingPosition('ws::math::2', { ...saved, unknown: true });
  assert.deepEqual(readReadingPosition('ws::math::2'), saved);
  assert.equal(lastReadLesson('ws', 'math', '2'), '2');
  assert.equal(entries.get('marmuse.lastLesson.v1.["ws","math"]'), '2');
  clearSubjectReadingMemory('ws', 'math');
  assert.deepEqual(JSON.parse(entries.get(key)), { 'ws::art::1': saved });
  assert.equal(lastReadLesson('ws', 'math'), null);
  assert.equal(readReadingPosition('__proto__'), null);
  entries.set(key, 'invalid');
  assert.equal(readReadingPosition('ws::art::1'), null);
  Object.defineProperty(window, 'localStorage', { get() { throw new Error('disabled'); } });
  lastReadLesson('ws', 'math', '3');
  assert.equal(lastReadLesson('ws', 'math'), '3');
  writeReadingPosition('ws::math::3', saved);
  clearSubjectReadingMemory('ws', 'math');
  assert.equal(lastReadLesson('ws', 'math'), null);
});

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLIENT = path.join(ROOT, '.build', 'dsh', 'client.js');

const START = '/* -- MARMUSE_POSITION_KERNEL_START -- */';
const END = '/* -- MARMUSE_POSITION_KERNEL_END -- */';

/** 切出内核原文。标记被删掉就当场报错——不能让这条套件悄悄变成测空气。 */
function kernelSource() {
  const source = fs.readFileSync(CLIENT, 'utf8');
  const from = source.indexOf(START);
  const to = source.indexOf(END);
  assert.ok(from >= 0, `.build/dsh/client.js 里找不到 ${START}`);
  assert.ok(to > from, `.build/dsh/client.js 里找不到 ${END}`);
  return source.slice(from + START.length, to);
}

/** 只给内建对象的沙箱：DOM、存储、时钟一律没有。 */
function loadKernel() {
  const context = vm.createContext(Object.create(null));
  // Object.create(null) 的上下文里连全局对象都没有，逐个补上这一段需要的内建
  const globals = { isFinite, Math, Number, String, Array, Object, JSON };
  for (const [name, value] of Object.entries(globals)) context[name] = value;
  return vm.runInContext(
    kernelSource() + '\n;({ topmostSectionIndex, activeSectionIndex, resolveReadingTargets, readingPositionOf, readingPositionSettled, POSITION_TIERS });',
    context,
    { filename: '.build/dsh/client.js#reading-position-kernel' },
  );
}

const { topmostSectionIndex, activeSectionIndex, resolveReadingTargets, readingPositionOf, readingPositionSettled, POSITION_TIERS } = loadKernel();

/**
 * 内核跑在另一个 realm 里，它造的数组/对象原型与这边不同名（`deepStrictEqual` 会因此判不等）。
 * 断言只关心值，所以跨边界时先摊平成这一边的普通值。
 */
const plain = (value) => JSON.parse(JSON.stringify(value));

/** 一节：`top`/`bottom` 都在滚动区坐标系里（与内核的契约一致）。 */
const sec = (index, id, top, bottom) => ({ index, id, top, bottom });

const SECTIONS = [
  sec(0, 'sec-0', 0, 600),
  sec(1, 'sec-1', 600, 1200),
  sec(2, 'sec-2', 1200, 2000),
];

/* ── 当前读到哪一节 ───────────────────────────────────────────────────── */

test('读到哪一节：可见线落在哪一节就算哪一节', () => {
  assert.equal(topmostSectionIndex(SECTIONS, 0, 700), 0);
  assert.equal(topmostSectionIndex(SECTIONS, 620, 700), 1);
  assert.equal(topmostSectionIndex(SECTIONS, 1250, 700), 2);
});

test('读到哪一节：还没滚到第一节时取第一个露头的，空候选给 -1', () => {
  // 正文顶上有一段页头，第一小节从 300 开始：此时可见线上方没有小节，仍应算第 0 节
  const padded = [sec(0, 'sec-0', 300, 900), sec(1, 'sec-1', 900, 1500)];
  assert.equal(topmostSectionIndex(padded, 0, 700), 0);
  assert.equal(topmostSectionIndex([], 0, 700), -1);
  assert.equal(topmostSectionIndex(null, 0, 700), -1);
});

test('读到哪一节：短小节不抢，只有短小节时仍取它', () => {
  // sec-1 只有 100px，撑不起一屏的一半：滚到它内部时仍算第 0 节
  const shorty = [sec(0, 'sec-0', 0, 600), sec(1, 'sec-1', 600, 700), sec(2, 'sec-2', 700, 1400)];
  assert.equal(topmostSectionIndex(shorty, 620, 700), 0);
  assert.equal(topmostSectionIndex(shorty, 760, 700), 2);
  // 全是短小节时兜底取最靠上的那一个，不返回 -1
  const allShort = [sec(0, 'sec-0', 0, 100), sec(1, 'sec-1', 100, 200)];
  assert.equal(topmostSectionIndex(allShort, 0, 700), 0);
  assert.equal(topmostSectionIndex(allShort, 150, 700), 1);
});

test('读到哪一节：可见线给坏值时按顶端算，不返回 NaN 下标', () => {
  assert.equal(topmostSectionIndex(SECTIONS, NaN, 700), 0);
  assert.equal(topmostSectionIndex(SECTIONS, 0, 0), 0);
});

/* ── 三级降级：选哪一级 ───────────────────────────────────────────────── */

test('三级次序就是 section → offset → progress', () => {
  assert.deepEqual(plain(POSITION_TIERS), ['section', 'offset', 'progress']);
});

test('一级：小节还在，按段内偏移落回同一处（正文改过也没关系）', () => {
  const at = resolveReadingTargets({ sectionId: 'sec-2', offset: 120, scrollTop: 1320, progress: 0.66 }, SECTIONS, 1600);
  assert.equal(at.tier, 'section');
  assert.equal(at.section, 2);
  assert.equal(at.top, 1320);
});

test('一级：小节被挪到别处时跟着走，不是回到原来那个像素', () => {
  // 正文在前面插了一节，sec-2 从 1200 挪到 1800；同一段落内偏移 120 应当落在 1920
  const moved = [sec(0, 'sec-0', 0, 800), sec(1, 'sec-1', 800, 1800), sec(2, 'sec-2', 1800, 2600)];
  const at = resolveReadingTargets({ sectionId: 'sec-2', offset: 120, scrollTop: 1320, progress: 0.66 }, moved, 2200);
  assert.equal(at.tier, 'section');
  assert.equal(at.top, 1920);
});

test('二级：小节没了就退到存下来的 scrollTop，不回到顶部', () => {
  const at = resolveReadingTargets({ sectionId: 'sec-gone', offset: 120, scrollTop: 1320, progress: 0.66 }, SECTIONS, 1600);
  assert.equal(at.tier, 'offset');
  assert.equal(at.section, -1);
  assert.equal(at.top, 1320);
});

test('三级：连 scrollTop 都没有（或太离谱被夹掉）才退到比例', () => {
  const only = resolveReadingTargets({ sectionId: 'sec-gone', offset: 120, progress: 0.5 }, SECTIONS, 1600);
  assert.equal(only.tier, 'progress');
  assert.equal(only.top, 800);

  // scrollTop 为 0 不算「存过位置」：那是回到顶部的意思，不该拦着比例那一级
  const zero = resolveReadingTargets({ sectionId: 'sec-gone', offset: 0, scrollTop: 0, progress: 0.25 }, SECTIONS, 1600);
  assert.equal(zero.tier, 'progress');
  assert.equal(zero.top, 400);
});

test('三级都退无可退：没有存过位置就回顶部，且 tier 是空串', () => {
  assert.deepEqual(plain(resolveReadingTargets(null, SECTIONS, 1600)), { tier: '', top: 0, aim: 0, section: -1 });
  assert.deepEqual(plain(resolveReadingTargets({}, SECTIONS, 1600)), { tier: '', top: 0, aim: 0, section: -1 });
  // 标题那一段没有 data-section，正文里一个候选都量不到时只能回顶部
  const none = resolveReadingTargets({ sectionId: 'sec-2', offset: 10 }, [], 1600);
  assert.equal(none.tier, '');
  assert.equal(none.top, 0);
});

test('段内偏移不会溢出到下一节：小节自己缩短时夹在本节末尾', () => {
  const shrunk = [sec(0, 'sec-0', 0, 600), sec(1, 'sec-1', 600, 900)];
  const at = resolveReadingTargets({ sectionId: 'sec-1', offset: 500 }, shrunk, 2000);
  assert.equal(at.tier, 'section');
  assert.equal(at.top, 900);            // 600 + min(500, 300)
});

test('目标一律夹进可滚范围：不会滚到不存在的像素上', () => {
  const past = resolveReadingTargets({ sectionId: 'sec-2', offset: 900, scrollTop: 5000 }, SECTIONS, 1600);
  assert.equal(past.top, 1600);
  assert.equal(past.tier, 'section');
  const beyond = resolveReadingTargets({ sectionId: 'x', scrollTop: 5000 }, SECTIONS, 1600);
  assert.equal(beyond.tier, 'offset');
  assert.equal(beyond.top, 1600);
  const negative = resolveReadingTargets({ sectionId: 'x', scrollTop: -40 }, SECTIONS, 1600);
  assert.equal(negative.top, 0);
  // 还量不到可滚高度（首帧）时一切落点都被夹到 0，但 tier 仍说清是哪一级兜的
  assert.equal(resolveReadingTargets({ sectionId: 'sec-1', offset: 30 }, SECTIONS, 0).top, 0);
  assert.equal(resolveReadingTargets({ sectionId: 'sec-1', offset: 30 }, SECTIONS, 0).tier, 'section');
  // 夹的是**落点**，不是意图：首帧正文只有一屏时 `top` 被夹成 0，`aim` 仍然是
  // 上次真读到的那一处——恢复该不该收尾只能拿 `aim` 比
  assert.equal(resolveReadingTargets({ sectionId: 'sec-1', offset: 30 }, SECTIONS, 0).aim, 630);
  assert.equal(past.aim, 2000);                       // sec-2 节首 1200 + 段内偏移（夹到本节末尾 800）
  assert.equal(beyond.aim, 5000);                      // offset 那一级：存下来的原像素
});

test('坏几何不静默取第一个：这一级的 top 不是数就退下一级', () => {
  const broken = [sec(0, 'sec-0', NaN, NaN), sec(1, 'sec-1', 600, 1200)];
  const at = resolveReadingTargets({ sectionId: 'sec-0', offset: 10, scrollTop: 700 }, broken, 1600);
  assert.equal(at.tier, 'offset');
  assert.equal(at.top, 700);
});

/* ── 捕获：量到的几何 → 存下来的三元组 ────────────────────────────────── */

test('捕获：三元组按当前读到的节算出段内偏移与整篇比例', () => {
  const at = readingPositionOf(SECTIONS, 1300, 1600);
  assert.deepEqual(plain(at), { sectionId: 'sec-2', offset: 100, scrollTop: 1300, progress: 1300 / 1600 });
});

test('捕获：段内偏移永远落在本节里，比例永远在 0..1', () => {
  const at = readingPositionOf(SECTIONS, 3600, 1600);       // 越界的 scrollTop（滚动区刚变矮的那些帧）
  assert.equal(at.sectionId, 'sec-2');
  assert.equal(at.offset, 800);                              // 夹在 sec-2 的长度里
  assert.equal(at.progress, 1);
  const top = readingPositionOf(SECTIONS, 0, 1600);
  assert.deepEqual(plain(top), { sectionId: 'sec-0', offset: 0, scrollTop: 0, progress: 0 });
  // 量不到可滚高度时比例记 0，不记 NaN——NaN 会一路混进 JSON
  assert.equal(readingPositionOf(SECTIONS, 100, 0).progress, 0);
});

test('捕获：坏输入不产生 NaN', () => {
  const at = readingPositionOf(SECTIONS, NaN, NaN);
  assert.equal(at.scrollTop, 0);
  assert.equal(at.progress, 0);
  assert.equal(typeof at.offset, 'number');
  assert.ok(Number.isFinite(at.offset));
});

test('存下来的位置按 id 认小节，不按下标：插入一节不会让所有位置串位', () => {
  const saved = readingPositionOf(SECTIONS, 1300, 1600);
  const inserted = [sec(0, 'sec-new', 0, 500), ...SECTIONS.map((s, i) => sec(i + 1, s.id, s.top + 500, s.bottom + 500))];
  const at = resolveReadingTargets(saved, inserted, 2100);
  assert.equal(at.section, 3);            // 同一节（sec-2）在新的候选里排第 3
  assert.equal(at.top, 1800);             // 1200 + 500 的节首 + 原来的段内偏移 100
});

/* ── 什么时候可以下结论「恢复完了」 ───────────────────────────────────── */

test('恢复是否到位：只看离目标够不够近；够不到、正文还在长都不算到位', () => {
  assert.equal(readingPositionSettled(1000, 1000, false), true);
  assert.equal(readingPositionSettled(1000, 980, false), true);      // 容差之内
  assert.equal(readingPositionSettled(1000, 300, false), false);     // 没到位，应重试
  // 正文还矮的那一帧目标被夹成 0，以前跟「0 处的位置」一比就判「到位」，恢复当场
  // 收尾、停在顶部。旧断言把这条错误行为写成了「布局还在长：先接受，等长起来再重算」——
  // 可代码里 `run.done = true` 之后就再没有「重算」，于是每次重进课件都回到顶部。
  assert.equal(readingPositionSettled(1750, 0, false), false);       // 够不到 ≠ 到位
  assert.equal(readingPositionSettled(1750, 0, true), false);        // 正文还在长：这一帧不作数
  assert.equal(readingPositionSettled(1000, 1000, true), false);     // 到位了也在长：再等一帧
  assert.equal(readingPositionSettled(0, 0, false), true);           // 目标本来就是顶部才算到位
});

test('导航高亮 activeSectionIndex：不跳过短小节，滚到底部高亮最后一节', () => {
  const mixed = [
    sec(0, 'intro', 0, 600),
    sec(1, 'short-a', 600, 740),
    sec(2, 'short-b', 740, 880),
    sec(3, 'main', 880, 1800),
    sec(4, 'tail', 1800, 1950),
  ];
  assert.equal(activeSectionIndex(mixed, 0, 1200), 0);
  assert.equal(activeSectionIndex(mixed, 580, 1200), 1);   // 距 short-a 顶 <= 32px，切到 short-a
  assert.equal(activeSectionIndex(mixed, 730, 1200), 2);   // 绝不跳过不足半屏的短小节
  assert.equal(activeSectionIndex(mixed, 900, 1200), 3);
  assert.equal(activeSectionIndex(mixed, 1198, 1200), 4);  // 滚到底部高亮最后一节
});
