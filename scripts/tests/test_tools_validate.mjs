/* Marmuse 原生工具 · **四个校验器**（`lib/tools/validate.ts`）
   ────────────────────────────────────────────────────────────────────────
   验收面是「逐条问题（文件 + 行号 + 是否阻断）+ 一句明确结论」，不是 exit code。
   所以每条造坏都断言三件事：结论是阻断、**具体那一条**在列表里、行号指向真位置。

   四个工具替掉的四份口径（迁移前都是 Python 校验器，已退役）：大纲/进度/科目三份数据文件、
   课件**内容层**（DOM 检查随静态渲染退役）、图片库（行为移植）、交接门禁。
   夹具在 `fixtures/tools.mjs`，工作区按需创建并在测试后清理。 */
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { assertOutput, execute, fakeContext, loadCore, loadTools, useHome, writeSubject } from './fixtures/tools.mjs';
import {
  gifBytes, htmlBytes, jpegBytes, pngBytes, truncatedBytes, webpBytes, webpExtendedBytes, webpLossyBytes,
} from './fixtures/images.mjs';
import { imageKindOfExtension, parseImageHeader, parseSizeCell } from '../../lib/core/image.ts';

test('尺寸识别限定在子视图，逐字节截断不能越界或抛错', () => {
  for (const build of [pngBytes, gifBytes, jpegBytes, webpBytes, webpLossyBytes, webpExtendedBytes]) {
    const bytes = build(480, 320);
    const view = Buffer.concat([Buffer.alloc(7), bytes, Buffer.alloc(8)]).subarray(7, 7 + bytes.length);
    const full = parseImageHeader(bytes);
    assert.deepEqual(parseImageHeader(view), full);
    for (let n = 0; n < view.length; n++) {
      const partial = view.subarray(0, n);
      assert.deepEqual(parseImageHeader(partial), parseImageHeader(Uint8Array.from(partial)));
    }
  }
  assert.equal(parseImageHeader(Uint8Array.of(255,216,255,255,255,255,255,255,255)), null);
});
import { removeFile } from './fixtures/fs-rm.mjs';

const tools = await loadTools();

function withTools(t, options = {}) {
  const home = useHome(t);
  const subject = writeSubject(home.workspace, 'demo', options);
  const ctx = fakeContext();
  tools.registerValidatorTools(ctx.ctx);
  return { ...home, subject, ctx };
}

function messages(report) {
  return report.problems.map((problem) => `${problem.file}:${problem.line} ${problem.message}`);
}

function find(report, needle) {
  return report.problems.find((problem) => problem.message.includes(needle));
}

async function call(ctx, name, args) {
  const definition = ctx.definitions.get(name);
  const value = await execute(ctx, name, args);
  await assertOutput(assert, definition, value);
  return value;
}

/* ── 一、marmuse_validate_curriculum：数据层三份文件 ─────────────────── */

test('科目目录一次校验三份数据文件；干净的夹具放行', async (t) => {
  const f = withTools(t);
  const value = await call(f.ctx, 'marmuse_validate_curriculum', { paths: ['demo'] });
  assert.equal(value.blocking, false, messages(value.reports[0]));
  assert.deepEqual(value.reports.map((report) => report.kind), ['curriculum', 'progress', 'subject']);
  assert.match(value.summary, /放行/);
});

test('大纲造坏：id 重复、引用不存在的节点、依赖倒挂、环 —— 逐条带行号且阻断', async (t) => {
  const home = useHome(t);
  writeSubject(home.workspace, 'demo', {
    curriculum: [
      'nodes:',
      '  - id: var',
      '    title: 变量',
      '    kind: 概念',
      '    status: 未开始',
      '    objective: 懂变量',
      '    prerequisites: [fn]',      // 5：依赖排在后面的节点（倒挂）
      '  - id: var',                   // 7：id 重复
      '    title: 又一个变量',
      '    kind: 概念',
      '    status: 未开始',
      '    objective: 懂变量',
      '    prerequisites: [nope]',     // 12：引用不存在的节点
      '  - id: fn',
      '    title: 函数',
      '    kind: 概念',
      '    status: 未开始',
      '    objective: 懂函数',
      '    prerequisites: [var]',
      'edges: []',
      '',
    ].join('\n'),
  });
  const ctx = fakeContext();
  tools.registerValidatorTools(ctx.ctx);
  const value = await call(ctx, 'marmuse_validate_curriculum', { paths: ['demo/curriculum.yaml'] });
  assert.equal(value.blocking, true);
  const report = value.reports[0];
  assert.equal(report.kind, 'curriculum');
  assert.equal(report.blockingCount > 0, true);
  const lines = report.problems.map((problem) => problem.line);
  assert.ok(lines.some((line) => line >= 5 && line <= 20), `行号要落在真位置：${lines.join(',')}`);
  assert.ok(find(report, 'var'), messages(report).join('\n'));
  assert.ok(report.problems.every((problem) => typeof problem.file === 'string' && problem.file !== ''));
  assert.ok(report.problems.some((problem) => problem.blocking));
  assert.match(report.summary, /阻断/);
});

test('YAML 解不开 → 一条带行号的阻断问题（不抛异常）', async (t) => {
  const home = useHome(t);
  const subject = writeSubject(home.workspace, 'demo');
  fs.writeFileSync(path.join(subject.dir, 'curriculum.yaml'), 'nodes: [\n  - id: var\n');
  const ctx = fakeContext();
  tools.registerValidatorTools(ctx.ctx);
  const value = await call(ctx, 'marmuse_validate_curriculum', { paths: ['demo'] });
  assert.equal(value.blocking, true);
  const report = value.reports.find((entry) => entry.kind === 'curriculum');
  assert.ok(find(report, 'YAML 解不开'), messages(report).join('\n'));
});

test('进度校验接上同一科目的节点 id（引用完整性）；缺文件也逐条报', async (t) => {
  const home = useHome(t);
  const subject = writeSubject(home.workspace, 'demo');
  fs.writeFileSync(path.join(subject.dir, 'progress.yaml'), [
    'updated_at: 2026-05-06T10:00:00+08:00',
    'nodes:',
    '  var:',
    '    status: 未开始',
    '  ghost:',
    '    status: 未开始',
    'project:',
    '  current: var',
    '',
  ].join('\n'));
  const ctx = fakeContext();
  tools.registerValidatorTools(ctx.ctx);
  const value = await call(ctx, 'marmuse_validate_curriculum', { paths: ['demo'] });
  const progress = value.reports.find((entry) => entry.kind === 'progress');
  assert.ok(find(progress, 'ghost'), messages(progress).join('\n'));
  assert.equal(progress.blocking, true);

  const missing = await call(ctx, 'marmuse_validate_curriculum',
    { paths: ['demo/does-not-exist.yaml'] });
  assert.equal(missing.blocking, true);
  assert.match(missing.reports[0].summary, /阻断/);
});

/* ── 二、marmuse_validate_lesson：内容格式 + 锚点四态 + 图片 ─────────── */

test('干净的课件放行，并给出锚点四态（resolved）', async (t) => {
  const f = withTools(t);
  const value = await call(f.ctx, 'marmuse_validate_lesson', { paths: ['demo/lessons/0001-var.md'] });
  const report = value.reports[0];
  assert.equal(value.blocking, false, messages(report).join('\n'));
  assert.equal(report.poolPresent, true);
  assert.deepEqual(report.anchors.map((anchor) => anchor.resolution), ['resolved']);
  assert.deepEqual(report.orphans, []);
  assert.deepEqual(report.node, { id: 'var', title: '变量', number: '0001' });
});

test('带 criteria 的预测验证题库放行，真混用仍逐条阻断', async (t) => {
  const clean = withTools(t, {
    pool: JSON.stringify({
      什么是变量: [
        { kind: '预测验证', q: '先预测再跑', 预测: '5 次', 比对: '实测 5 次', criteria: '先预测、有实测、能解释差异' },
      ],
    }, null, 2),
  });
  const value = await call(clean.ctx, 'marmuse_validate_lesson', { paths: ['demo/lessons/0001-var.md'] });
  assert.equal(value.blocking, false, messages(value.reports[0]).join('\n'));

  // 真正混用专属字段（预测验证题带开放题的 answer）照旧阻断
  const mixed = withTools(t, {
    pool: JSON.stringify({ 什么是变量: [{ kind: '预测验证', q: '只有答案', answer: 'a' }] }, null, 2),
  });
  const bad = await call(mixed.ctx, 'marmuse_validate_lesson', { paths: ['demo/lessons/0001-var.md'] });
  assert.equal(bad.blocking, true);
  assert.ok(find(bad.reports[0], '题型专属字段不能混用'), messages(bad.reports[0]).join('\n'));
});

test('造坏：锚点没题、题库多余键、title 与大纲不一致、图片不存在 —— 逐条带行号', async (t) => {
  const home = useHome(t);
  const subject = writeSubject(home.workspace, 'demo', {
    lesson: [
      '---',
      'title: 变量（与大纲不一致）',     // 2：title 与 curriculum 不一致
      'goal: 一句话。',
      '---',
      '',
      '::: figure ../assets/img/pool/missing-变量-赋值-wiki-01.png',   // 6：图片不存在
      ':::',
      '',
      '::: quiz 理解 锚点：没有题的锚点',   // 9：题库里没有这个键
      ':::',
      '',
      '::: quiz 理解 锚点：什么是变量',     // 12：题库里有题（对账通过）
      ':::',
      '',
    ].join('\n'),
    pool: JSON.stringify({
      什么是变量: [{ kind: '开放题', q: '题面', answer: '参考答案', criteria: '判分要点' }],
      没人引用的锚点: [{ kind: '开放题', q: '孤儿题', answer: '参考答案', criteria: '判分要点' }],
    }, null, 2),
  });
  void subject;
  const ctx = fakeContext();
  tools.registerValidatorTools(ctx.ctx);
  const value = await call(ctx, 'marmuse_validate_lesson', { paths: ['demo'] });
  const report = value.reports[0];
  assert.equal(value.blocking, true);
  const all = messages(report).join('\n');
  assert.ok(find(report, '图片文件不存在'), all);
  assert.equal(find(report, '图片文件不存在').line, 6);
  assert.ok(find(report, '没有题'), all);
  assert.equal(find(report, '没有题').line, 9);
  assert.ok(find(report, 'title'), all);
  assert.equal(find(report, 'title').line, 2);
  assert.ok(find(report, '没人引用的锚点'), all);
  assert.deepEqual(report.orphans.map((orphan) => orphan.key), ['没人引用的锚点']);
  assert.deepEqual(report.anchors.map((anchor) => anchor.resolution), ['missing', 'resolved']);
});

test('题面写成 stem（缺 q）的题库逐条阻断，补上题面就放行', async (t) => {
  const f = withTools(t);
  const poolOf = (first) => JSON.stringify({
    什么是变量: [first, { kind: '开放题', q: '举一个跨层的例子。', answer: '隧道。', criteria: '两层以上。' }],
  }, null, 2);
  const quizPath = path.join(f.subject.lessonsDir, '0001-var.quiz.json');
  // 字段都对，唯独把题干写成了 stem——阅读端取 `item.q` 就崩
  fs.writeFileSync(quizPath, poolOf({ kind: '客观题', stem: '题干写成了 stem', opts: ['a', 'b'], ans: 0, why: 'w' }));

  const broken = await call(f.ctx, 'marmuse_validate_lesson', { paths: ['demo/lessons/0001-var.md'] });
  assert.equal(broken.blocking, true);
  const problem = find(broken.reports[0], '题面（q）');
  assert.ok(problem, messages(broken.reports[0]).join('\n'));
  assert.match(problem.file, /0001-var\.quiz\.json$/);
  assert.equal(problem.line, 3, '行号指向那道题的对象位置');

  // 同一道题补上题面（其余字段一个没动）→ 放行
  fs.writeFileSync(quizPath, poolOf({ kind: '客观题', q: '题干写对了', opts: ['a', 'b'], ans: 0, why: 'w' }));
  const fixed = await call(f.ctx, 'marmuse_validate_lesson', { paths: ['demo/lessons/0001-var.md'] });
  assert.equal(fixed.blocking, false, messages(fixed.reports[0]).join('\n'));
});

test('题库坏 JSON / 顶层不是对象 —— 各报一条，不当成崩溃', async (t) => {
  const home = useHome(t);
  const subject = writeSubject(home.workspace, 'demo', { pool: '{ "什么是变量": [ ' });
  const ctx = fakeContext();
  tools.registerValidatorTools(ctx.ctx);
  let value = await call(ctx, 'marmuse_validate_lesson', { paths: ['demo/lessons/0001-var.md'] });
  assert.ok(find(value.reports[0], '题库不是合法 JSON'), messages(value.reports[0]).join('\n'));
  // 文件**在**、内容读不进来 → 照旧逐条阻断。分层只看「文件在不在」，坏 JSON 不算「未产出」。
  assert.equal(value.reports[0].poolPresent, true);
  assert.equal(value.blocking, true);
  assert.ok(find(value.reports[0], '没有题'), messages(value.reports[0]).join('\n'));
  assert.ok(!messages(value.reports[0]).some((line) => line.includes('待对账')),
    '文件在盘上就不该出现「待对账」那条提示');

  fs.writeFileSync(path.join(subject.lessonsDir, '0001-var.quiz.json'), '[]\n');
  value = await call(ctx, 'marmuse_validate_lesson', { paths: ['demo/lessons/0001-var.md'] });
  assert.ok(find(value.reports[0], '最外层是对象'), messages(value.reports[0]).join('\n'));
});

/* 题库文件没产出时，讲解交稿第一次有可信的放行结论——题目位置相关的问题降级成一条
   「待对账」提示（搬入后由总控跑对账），格式类问题照旧阻断。 */
test('题库文件不在 → 放行，只剩一条「待对账」提示带处数', async (t) => {
  const f = withTools(t, { pool: null });   // 只写内容文件，题库文件不落盘
  const value = await call(f.ctx, 'marmuse_validate_lesson', { paths: ['demo/lessons/0001-var.md'] });
  const report = value.reports[0];
  assert.equal(report.poolPresent, false);
  assert.equal(value.blocking, false, messages(report).join('\n'));
  assert.match(value.summary, /放行/);
  assert.equal(report.problems.length, 1);
  assert.equal(report.problems[0].blocking, false);
  assert.match(report.problems[0].message, /1 处锚点待对账/);
  assert.match(report.problems[0].message, /搬入后由总控跑对账/);
  assert.deepEqual(report.anchors, []);
  assert.deepEqual(report.orphans, []);
});

test('题库文件不在不放松格式层——格式类问题照旧阻断，提示只是不拦', async (t) => {
  const f = withTools(t, {
    pool: null,
    lesson: [
      '---',
      'title: 变量',
      'goal: 一句话。',
      '---',
      '',
      '::: fancy 没有这个指令',   // 6：格式层的问题，阻断
      ':::',
      '',
      '::: quiz 理解 锚点：什么是变量',
      ':::',
      '',
    ].join('\n'),
  });
  const value = await call(f.ctx, 'marmuse_validate_lesson', { paths: ['demo/lessons/0001-var.md'] });
  const report = value.reports[0];
  assert.equal(value.blocking, true);
  assert.ok(find(report, '未知指令'), messages(report).join('\n'));
  assert.ok(find(report, '1 处锚点待对账'), messages(report).join('\n'));
});

test('工具参数仍然只有「路径 + 科目」——没有开关可加', async () => {
  const ctx = fakeContext();
  tools.registerValidatorTools(ctx.ctx);
  const definition = ctx.definitions.get('marmuse_validate_lesson');
  assert.deepEqual(Object.keys(definition.parameters.properties), ['paths', 'subject']);
  assert.deepEqual(definition.parameters.required, ['paths']);
  assert.equal(definition.parameters.additionalProperties, false);
});

test('科目目录一次校验目录下每一课；文件不存在报一条阻断', async (t) => {
  const f = withTools(t);
  const value = await call(f.ctx, 'marmuse_validate_lesson', { paths: ['demo/lessons'] });
  assert.equal(value.reports.length, 2, '两课都查');
  const missing = await call(f.ctx, 'marmuse_validate_lesson', { paths: ['demo/lessons/0009-nope.md'] });
  assert.equal(missing.blocking, true);
  assert.match(missing.reports[0].problems[0].message, /不存在/);
});

/* ── 三、marmuse_validate_pool：图片库索引（迁移前的 Python 校验器的行为移植） ── */

function writePoolIndex(subject, text, files = {}) {
  const dir = path.join(subject.dir, 'assets', 'img', 'pool');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(subject.dir, 'assets', 'img', 'pool.md'), text);
  for (const [name, content] of Object.entries(files)) {
    // 数字 = 造那么多字节的占位文件；Buffer = 现造的真图片字节（`fixtures/images.mjs`）。
    fs.writeFileSync(path.join(dir, name),
      Buffer.isBuffer(content) ? content : Buffer.alloc(content, 0x61));
  }
  return dir;
}

const POOL_HEADER = '| 文件 | 主题标签 | 一句话说明 | 来源 URL | 许可 | 尺寸 | 抓取日期 |\n|---|---|---|---|---|---|---|';

test('图片库干净放行；空图片库（只有表头）也算合格', async (t) => {
  const f = withTools(t);
  // 反证：这一张是**真图片字节**（800×600 PNG），它必须一条问题都没有——否则这一套判据
  // 自己在空转（原来的夹具是 1024 个 'a'，按新判据会报「文件头认不出」，所以换掉）。
  writePoolIndex(f.subject, `${POOL_HEADER}\n| demo-变量-赋值-wiki-01.png | 变量 | 赋值 | https://example.com | CC0 | 800×600 | 2026-05-01 |\n`,
    { 'demo-变量-赋值-wiki-01.png': pngBytes(800, 600) });
  let value = await call(f.ctx, 'marmuse_validate_pool', { paths: ['demo'] });
  assert.equal(value.blocking, false, messages(value.reports[0]).join('\n'));
  assert.equal(value.reports[0].rows, 1);
  assert.deepEqual(value.reports[0].problems, [], '正常的图必须全绿（判据不空转）');

  writePoolIndex(f.subject, `${POOL_HEADER}\n`, {});
  value = await call(f.ctx, 'marmuse_validate_pool', { paths: ['demo'] });
  assert.equal(value.blocking, false, messages(value.reports[0]).join('\n'));
  assert.equal(value.reports[0].rows, 0);
});

test('图片完整性：文件头与扩展名、宽高与索引尺寸、认不出的头（新增判据全是提示）', async (t) => {
  const f = withTools(t);
  writePoolIndex(f.subject, [
    POOL_HEADER,
    '| demo-变量-赋值-wiki-01.png | 变量 | 正常 | https://example.com | CC0 | 800×600 | 2026-05-01 |',
    '| demo-变量-赋值-wiki-02.png | 变量 | GIF 存成 png | https://example.com | CC0 | 4×3 | 2026-05-01 |',
    '| demo-变量-赋值-wiki-03.jpg | 变量 | 尺寸对不上 | https://example.com | CC0 | 100×100 | 2026-05-01 |',
    '| demo-变量-赋值-wiki-04.png | 变量 | 错误页 | https://example.com | CC0 | 1×1 | 2026-05-01 |',
    '| demo-变量-赋值-wiki-05.webp | 变量 | 尺寸没写 | https://example.com | CC0 |  | 2026-05-01 |',
    '| demo-变量-赋值-wiki-06.png | 变量 | 大 | https://example.com | CC0 | 800×600 | 2026-05-01 |',
    '',
  ].join('\n'), {
    'demo-变量-赋值-wiki-01.png': pngBytes(800, 600),
    'demo-变量-赋值-wiki-02.png': gifBytes(4, 3),
    'demo-变量-赋值-wiki-03.jpg': jpegBytes(1024, 768),
    'demo-变量-赋值-wiki-04.png': htmlBytes(),
    'demo-变量-赋值-wiki-05.webp': webpBytes(640, 480),
    'demo-变量-赋值-wiki-06.png': Buffer.concat([pngBytes(800, 600), Buffer.alloc(500 * 1024)]),
  });
  const report = (await call(f.ctx, 'marmuse_validate_pool', { paths: ['demo'] })).reports[0];
  const index = path.join(f.subject.dir, 'assets', 'img', 'pool.md');
  const byFile = (await call(f.ctx, 'marmuse_validate_pool', { paths: [index] })).reports[0];
  assert.deepEqual(byFile, report);
  const all = messages(report).join('\n');

  // 第一行是真图：它一条都不该有。
  assert.equal(report.problems.filter((problem) => problem.line === 3).length, 0, all);

  const kindMismatch = find(report, '文件头与扩展名不符');
  assert.ok(kindMismatch, all);
  assert.equal(kindMismatch.line, 4);
  assert.equal(kindMismatch.blocking, false);
  assert.match(kindMismatch.message, /是 \.png，文件头是 gif/);

  const sizeMismatch = find(report, '尺寸与文件头不符');
  assert.ok(sizeMismatch, all);
  assert.equal(sizeMismatch.line, 5);
  assert.equal(sizeMismatch.blocking, false);
  assert.match(sizeMismatch.message, /索引写 100×100，文件头是 1024×768/);

  const unreadable = find(report, '文件头认不出');
  assert.ok(unreadable, all);
  assert.equal(unreadable.line, 6);
  assert.equal(unreadable.blocking, false);

  const noSize = find(report, '`尺寸` 认不出');
  assert.ok(noSize, all);
  assert.equal(noSize.line, 7);
  assert.equal(noSize.blocking, false);
  assert.match(noSize.message, /640×480/, '认不出尺寸时要把文件头算出来的那个数给它');

  // 体积那条是**既有**判据，照旧阻断。
  const tooBig = find(report, '超体积');
  assert.ok(tooBig, all);
  assert.equal(tooBig.line, 8);
  assert.equal(tooBig.blocking, true);
});

test('文件头解析（纯函数）：四种格式的宽高、三种 WebP 布局、认不出就是 null', () => {
  assert.deepEqual(parseImageHeader(pngBytes(800, 600)), { kind: 'png', width: 800, height: 600 });
  assert.deepEqual(parseImageHeader(gifBytes(4, 3)), { kind: 'gif', width: 4, height: 3 });
  assert.deepEqual(parseImageHeader(jpegBytes(1024, 768)), { kind: 'jpeg', width: 1024, height: 768 });
  assert.deepEqual(parseImageHeader(webpBytes(640, 480)), { kind: 'webp', width: 640, height: 480 });
  assert.deepEqual(parseImageHeader(webpLossyBytes(320, 200)), { kind: 'webp', width: 320, height: 200 });
  assert.deepEqual(parseImageHeader(webpExtendedBytes(1920, 1080)), { kind: 'webp', width: 1920, height: 1080 });
  for (const bytes of [htmlBytes(), truncatedBytes(), Buffer.alloc(0), Buffer.from('a'.repeat(64))]) {
    assert.equal(parseImageHeader(bytes), null, `${bytes.length} 字节的这份不该被认成图片`);
  }
  assert.equal(imageKindOfExtension('a.PNG'), 'png');
  assert.equal(imageKindOfExtension('a.jpeg'), 'jpeg');
  assert.equal(imageKindOfExtension('a.txt'), null);
  assert.equal(imageKindOfExtension('没有扩展名'), null);
  assert.deepEqual(parseSizeCell('800×600'), { width: 800, height: 600 });
  assert.deepEqual(parseSizeCell(' 800 x 600 '), { width: 800, height: 600 });
  assert.equal(parseSizeCell('大图'), null);
  assert.equal(parseSizeCell('0×600'), null);
});

test('索引缺失 / 索引写错地方 / 缺列 / 表头不一致 —— 逐条报且阻断', async (t) => {
  const f = withTools(t);
  let value = await call(f.ctx, 'marmuse_validate_pool', { paths: ['demo'] });
  assert.equal(value.blocking, true);
  assert.ok(find(value.reports[0], '索引不存在'), messages(value.reports[0]).join('\n'));

  // 索引写错地方：pool.md 落在图片库目录里
  const dir = writePoolIndex(f.subject, `${POOL_HEADER}\n`, {});
  removeFile(path.join(f.subject.dir, 'assets', 'img', 'pool.md'));
  fs.writeFileSync(path.join(dir, 'pool.md'), `${POOL_HEADER}\n`);
  value = await call(f.ctx, 'marmuse_validate_pool', { paths: ['demo'] });
  assert.ok(find(value.reports[0], '索引写错了地方'), messages(value.reports[0]).join('\n'));
  removeFile(path.join(dir, 'pool.md'));

  writePoolIndex(f.subject, '| 文件 | 主题标签 |\n|---|---|\n');
  value = await call(f.ctx, 'marmuse_validate_pool', { paths: ['demo'] });
  assert.ok(find(value.reports[0], '索引缺列'), messages(value.reports[0]).join('\n'));

  writePoolIndex(f.subject, '| 主题标签 | 文件 | 一句话说明 | 来源 URL | 许可 | 尺寸 | 抓取日期 |\n|---|---|---|---|---|---|---|\n');
  value = await call(f.ctx, 'marmuse_validate_pool', { paths: ['demo'] });
  assert.ok(find(value.reports[0], '表头与固定表头不一致'), messages(value.reports[0]).join('\n'));
});

test('逐行五条：文件缺失、命名不合规、三列空、日期坏、超体积', async (t) => {
  const f = withTools(t);
  writePoolIndex(f.subject, [
    POOL_HEADER,
    '| demo-变量-赋值-wiki-01.png | 变量 | 有 | https://example.com | CC0 | 1×1 | 2026-05-01 |',
    '| 不存在的文件.png | 变量 | 缺 | https://example.com | CC0 | 1×1 | 2026-05-01 |',
    '| 有空格 的名字.png | 变量 | 命名 | https://example.com | CC0 | 1×1 | 2026-05-01 |',
    '| demo-变量-赋值-wiki-02.png | 变量 | 空列 |  |  |  |  |',
    '| demo-变量-赋值-wiki-03.png | 变量 | 日期 | https://example.com | CC0 | 1×1 | 2026-02-30 |',
    '| demo-变量-赋值-wiki-04.png | 变量 | 大 | https://example.com | CC0 | 1×1 | 2026-05-01 |',
    '',
  ].join('\n'), {
    'demo-变量-赋值-wiki-01.png': 1024,
    'demo-变量-赋值-wiki-02.png': 1024,
    'demo-变量-赋值-wiki-03.png': 1024,
    'demo-变量-赋值-wiki-04.png': 500 * 1024 + 1,
  });
  const value = await call(f.ctx, 'marmuse_validate_pool', { paths: ['demo'] });
  const report = value.reports[0];
  assert.equal(value.blocking, true);
  assert.equal(report.rows, 6);
  const all = messages(report).join('\n');
  assert.ok(find(report, '文件缺失'), all);
  assert.equal(find(report, '文件缺失').line, 4);
  assert.ok(find(report, '文件名不合规'), all);
  assert.ok(find(report, '`来源 URL` 为空'), all);
  assert.ok(find(report, '`许可` 为空'), all);
  assert.ok(find(report, '`抓取日期` 为空'), all);
  assert.ok(find(report, '有效的 YYYY-MM-DD'), all);
  assert.ok(find(report, '超体积'), all);
  assert.equal(find(report, '超体积').line, 8);
  assert.ok(report.problems.every((problem) => problem.file.endsWith('pool.md')));
});

/* ── 四、marmuse_validate_handoff：明确的放行 / 阻断结论 ─────────────── */

function makeStage(root, { manifest, files = {}, ticket = {} }) {
  const { subject, role, node_id: node } = JSON.parse(manifest);
  fs.mkdirSync(path.join(root, 'deliver'), { recursive: true });
  fs.writeFileSync(path.join(root, 'task.json'), JSON.stringify({
    batch: path.basename(root), subject, role, node, task: node ? 'bundle' : 'subject',
    authorized: node ? [node] : [],
    phase: 'review', repairs: 0, ...ticket,
  }));
  fs.writeFileSync(path.join(root, 'handoff.json'), manifest);
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, 'deliver', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return root;
}

function manifestOf(overrides = {}) {
  return JSON.stringify({
    schema_version: 1,
    role: 'curriculum-designer',
    subject: 'demo',
    node_id: null,
    status: 'succeeded',
    outputs: [{ path: 'curriculum.yaml', kind: 'file' }],
    checks: [{ name: 'marmuse_validate_curriculum', status: 'passed' }],
    gaps: [],
    ...overrides,
  }, null, 2);
}

test('交接门禁：边界合法 → 明确放行', async (t) => {
  const home = useHome(t);
  const { dir } = writeSubject(home.workspace, 'demo');
  const stage = makeStage(path.join(dir, '.stage', 'curriculum-designer-demo-a'),
    { manifest: manifestOf(), files: { 'curriculum.yaml': fs.readFileSync(path.join(dir, 'curriculum.yaml')) } });
  const ctx = fakeContext();
  tools.registerValidatorTools(ctx.ctx);
  const value = await call(ctx, 'marmuse_validate_handoff',
    { stage, role: 'curriculum-designer' });
  assert.equal(value.verdict, 'pass');
  assert.equal(value.blocking, false);
  assert.match(value.summary, /放行/);
  assert.equal(value.outputs, 1);
});

test('交接门禁：角色错配 / 未声明产物 → 明确阻断，且说清不搬不删', async (t) => {
  const home = useHome(t);
  const { dir } = writeSubject(home.workspace, 'demo');
  const stage = makeStage(path.join(dir, '.stage', 'curriculum-designer-demo-a'), {
    manifest: manifestOf({ role: 'lesson-coach' }),
    files: { 'curriculum.yaml': 'nodes: []\n', '顺手文件.md': '多出来的' },
  });
  const ctx = fakeContext();
  tools.registerValidatorTools(ctx.ctx);
  const value = await call(ctx, 'marmuse_validate_handoff',
    { stage, role: 'curriculum-designer' });
  assert.equal(value.verdict, 'block');
  assert.equal(value.blocking, true);
  const all = messages(value).join('\n');
  assert.match(all, /角色错配/);
  assert.match(all, /未声明产物/);
  assert.match(value.summary, /阻断/);
  assert.match(value.summary, /不复制、不删 stage/);
});

/* ── 五、数据层校验器也读「资源清单」的覆盖率────────────────────── */

test('数据层校验器：清单在盘上就一并报覆盖率（提示），不在就不编空报告', async (t) => {
  const f = withTools(t);
  // 夹具默认没有 RESOURCES.md：既不报一条「缺文件」，也不多一份空报告。
  const before = await call(f.ctx, 'marmuse_validate_curriculum', { paths: ['demo'] });
  assert.equal(before.reports.some((report) => report.kind === 'resources'), false);
  assert.equal(before.blocking, false);

  fs.writeFileSync(path.join(f.subject.dir, 'RESOURCES.md'), [
    '## Knowledge',
    '- [A](https://a.example/one) · 服务 var',
  ].join('\n'));
  const after = await call(f.ctx, 'marmuse_validate_curriculum', { paths: ['demo'] });
  const report = after.reports.find((item) => item.kind === 'resources');
  assert.ok(report, JSON.stringify(after.reports.map((item) => item.kind)));
  assert.ok(report.problems.some((problem) => problem.message.includes('节点 fn 指不出一处来源')),
    JSON.stringify(messages(report)));
  assert.equal(report.blocking, false, '覆盖率是提示');
  assert.equal(report.blockingCount, 0);
  assert.equal(after.blocking, false, '提示不改整体结论');
  // 一条来源服务 var：var 不报，fn 报一条。
  assert.equal(report.problems.filter((problem) => problem.message.includes('节点 var 指不出一处来源')).length, 0);

  // 直接给清单文件也认（它要读同目录的 curriculum.yaml 拿节点 id）。
  const direct = await call(f.ctx, 'marmuse_validate_curriculum', { paths: ['demo/RESOURCES.md'] });
  assert.equal(direct.reports.length, 1);
  assert.equal(direct.reports[0].kind, 'resources');
  assert.ok(messages(direct.reports[0]).some((message) => message.includes('节点 fn 指不出一处来源')));
});

test('整课按正式大纲预验，阻断时保留暂存和原件，可原批次修复再交', async t => {
  const f = withTools(t);
  const role = 'practice-evaluator';
  const stage = path.join(f.subject.dir, '.stage', 'practice-evaluator-var-01');
  const lesson = 'lessons/0001-var.md';
  const pool = 'lessons/0001-var.quiz.json';
  const original = fs.readFileSync(path.join(f.subject.dir, pool), 'utf8');
  const files = {
    [lesson]: fs.readFileSync(path.join(f.subject.dir, lesson), 'utf8'),
    [pool]: JSON.stringify({ 什么是变量: [{ kind: '客观题', q: '哪一个？', opts: ['a', 'b'], ans: 0, why: 'w' }] }),
  };
  const check = (extra = {}) => call(f.ctx, 'marmuse_validate_handoff',
    { stage, role, subject: 'demo', node: 'var', ...extra });
  function submit(data, overrides = {}) {
    makeStage(stage, { files: data, manifest: manifestOf({ role, node_id: 'var', checks: [],
      outputs: Object.keys(data).map(path => ({ path, kind: 'file' })), ...overrides }) });
  }
  submit({ [lesson]: files[lesson] });
  assert.ok(find(await check(), '缺少本次交付文件'));
  submit(files, { status: 'blocked', gaps: ['缺少材料'] });
  assert.ok(find(await check(), '缺少材料'));
  submit(files, { subject: 'other' });
  assert.ok(find(await check(), '科目错配'));
  submit(files, { node_id: 'fn' });
  assert.ok(find(await check(), '节点错配'));
  assert.ok(find(await check({ node: 'fn' }), '0002-fn'));
  submit({ ...files, [pool]: files[pool].replace('什么是变量', '孤儿') });
  const bad = await check();
  assert.equal(bad.verdict, 'block');
  assert.deepEqual(bad.files, []);
  assert.match(messages(bad).join(' '), /孤儿/);
  assert.equal(fs.readFileSync(path.join(f.subject.dir, pool), 'utf8'), original);
  submit(files);
  const good = await check();
  assert.equal(good.verdict, 'pass', messages(good).join(' '));
  assert.deepEqual(good.files, [lesson, pool]);
  assert.equal((await check({ subject: ' ' })).verdict, 'block');
  const task = path.join(stage, 'task.json');
  const saved = JSON.parse(fs.readFileSync(task, 'utf8'));
  for (const wrong of [{ batch: 'old' }, { phase: 'writing' }, { phase: 'blocked' }, { repairs: 2 },
    { author: 'learning-coach' }, { role: 'learning-coach', mode: 'compact' }, { authorized: [] }, { task: 'quiz' }]) {
    fs.writeFileSync(task, JSON.stringify({ ...saved, ...wrong }));
    assert.equal((await check()).verdict, 'block', JSON.stringify(wrong));
  }
  fs.writeFileSync(task, JSON.stringify({ ...saved, phase: 'copying', repairs: 0 }));
  assert.equal((await check()).verdict, 'pass');
  fs.writeFileSync(task, JSON.stringify({ ...saved, phase: 'copying', repairs: 1 }));
  assert.equal((await check()).verdict, 'pass');
  fs.writeFileSync(task, '{');
  assert.equal((await check()).verdict, 'block');
  submit({ ...files, 'progress.yaml': 'nodes: {}' });
  assert.ok(find(await check(), '超出本次节点'));
});

test('加练以正式课件对账，只允许交付指定节点的题库', async t => {
  const first = { kind: '客观题', q: '哪一个？', opts: ['a', 'b'], ans: 0, why: 'w' };
  const second = { ...first, q: '哪一个不同？', ans: 1 };
  const questions = (...items) => JSON.stringify({ 什么是变量: items });
  const f = withTools(t, { pool: questions(first) });
  const role = 'practice-evaluator';
  const pool = 'lessons/0001-var.quiz.json';
  const stage = makeStage(path.join(f.subject.dir, '.stage', 'practice-evaluator-var-02'), {
    ticket: { task: 'quiz' },
    manifest: manifestOf({ role, node_id: 'var', checks: [], outputs: [{ path: pool, kind: 'file' }] }),
    files: { [pool]: questions(first, second) },
  });
  const args = { stage, subject: 'demo', role, node: 'var' };
  assert.equal((await call(f.ctx, 'marmuse_validate_handoff', args)).verdict, 'block');
  const check = () => call(f.ctx, 'marmuse_validate_handoff', { ...args, task: 'quiz' });
  const value = await check();
  assert.equal(value.verdict, 'pass', messages(value).join(' '));
  fs.writeFileSync(path.join(stage, 'deliver', pool), questions(second));
  assert.ok(find(await check(), '保留原题'));
  fs.writeFileSync(path.join(stage, 'deliver', pool), questions(first, second));
  fs.writeFileSync(path.join(f.subject.dir, pool), questions(first, second));
  assert.ok(find(await check(), '没有新增题目'));
  const task = path.join(stage, 'task.json');
  fs.writeFileSync(task, JSON.stringify({ ...JSON.parse(fs.readFileSync(task)), phase: 'copying' }));
  assert.equal((await check()).verdict, 'pass');
});

test('实操需要课件、题库、任务和答案，不接受别课的任务', async t => {
  const f = withTools(t, { nodes: [{ id: 'var', title: '变量' },
    { id: 'fn', title: '函数', kind: '实操', prerequisites: ['var'] }] });
  const role = 'practice-evaluator';
  const files = {
    'lessons/0002-fn.md': '---\ntitle: 函数\ngoal: 完成函数。\n---\n\n## 任务\n\n写一个函数。\n',
    'lab/README.md': '手动运行',
    'lab/0002-fn/任务单.md': '完成函数',
  };
  const stage = path.join(f.subject.dir, '.stage', 'practice-evaluator-fn-lab');
  const check = async () => {
    makeStage(stage, { files, manifest: manifestOf({ role, node_id: 'fn', checks: [],
      outputs: Object.keys(files).map(path => ({ path, kind: 'file' })) }) });
    return call(f.ctx, 'marmuse_validate_handoff', { role, stage, subject: 'demo', node: 'fn' });
  };
  assert.ok(find(await check(), '缺少本节点参考答案'));
  files['lab/solutions/0002-fn/答案.md'] = '参考函数';
  assert.equal((await check()).verdict, 'block');
  files['lessons/0002-fn.md'] += '\n::: quiz 理解 锚点：函数\n:::\n';
  files['lessons/0002-fn.quiz.json'] = JSON.stringify({ 函数: [{ kind: '客观题', q: '函数是什么', opts: ['a', 'b'], ans: 0, why: 'w' }] });
  const good = await check();
  assert.equal(good.verdict, 'pass', messages(good).join(' '));
  files['lab/0001-var/任务单.md'] = '不是本课';
  assert.equal((await check()).verdict, 'block');
});

test('单课按作者顺序接手，题库和正文齐全且由出题评估签署后才放行', async t => {
  const f = withTools(t);
  const role = 'practice-evaluator';
  const lesson = 'lessons/0001-var.md';
  const pool = 'lessons/0001-var.quiz.json';
  const files = {
    [lesson]: fs.readFileSync(path.join(f.subject.dir, lesson)),
    [pool]: JSON.stringify({ 什么是变量: [{ kind: '客观题', q: '选一个', opts: ['a', 'b'], ans: 0, why: 'w' }] }),
  };
  const stage = makeStage(path.join(f.subject.dir, '.stage', 'practice-evaluator-var-01'), {
    manifest: manifestOf({ role, node_id: 'var', checks: [],
      outputs: Object.keys(files).map(path => ({ path, kind: 'file' })) }), files,
    ticket: { phase: 'writing-quiz' },
  });
  const check = () => call(f.ctx, 'marmuse_validate_handoff', { stage, role, subject: 'demo', node: 'var' });
  assert.equal((await check()).verdict, 'block');
  const task = path.join(stage, 'task.json');
  fs.writeFileSync(task, JSON.stringify({ ...JSON.parse(fs.readFileSync(task)), phase: 'review' }));
  assert.deepEqual((await check()).files, [lesson, pool]);
  removeFile(task);
  assert.ok(find(await check(), 'task.json'));
});

test('准备资料可以先于大纲，空清单、空大纲和科目以外的批次不放行', async t => {
  const f = withTools(t);
  const dir = f.subject.dir;
  removeFile(path.join(dir, 'curriculum.yaml'));
  const submit = (role, file, content, parent = '.stage') => {
    const stage = makeStage(path.join(dir, parent, role + '-demo-01'), {
      manifest: manifestOf({ role, checks: [], outputs: [{ path: file, kind: 'file' }] }),
      files: { [file]: content },
    });
    return call(f.ctx, 'marmuse_validate_handoff', { stage, role, subject: 'demo' });
  };
  const resources = '## Knowledge\n- [A](https://a.example/one) · 服务 var';
  assert.equal((await submit('resource-scout', 'RESOURCES.md', resources)).verdict, 'pass');
  assert.equal((await submit('resource-scout', 'RESOURCES.md', ' ')).verdict, 'block');
  assert.equal((await submit('resource-scout', 'RESOURCES.md', resources, 'other')).verdict, 'block');
  assert.equal((await submit('curriculum-designer', 'curriculum.yaml', 'nodes: []\nedges: []')).verdict, 'block');
});

test('marmuse_validate_lesson：用随包 KaTeX 真校验正文与题库公式语法，坏公式带行号阻断', async t => {
  const f = withTools(t);
  const md = path.join(f.subject.lessonsDir, '0001-var.md');
  const pool = path.join(f.subject.lessonsDir, '0001-var.quiz.json');

  // 1. 连续两行合法单行块级公式放行
  fs.writeFileSync(md, [
    '---', 'title: 变量', 'goal: 理解变量', '---', '',
    '## 定义', '',
    '$$AC\\to 12,\\quad AD\\to 13,$$',
    '$$BC\\to 42,\\quad BD\\to 43.$$', '',
    '::: quiz 理解 锚点：什么是变量', ':::',
  ].join('\n'));
  const ok = await call(f.ctx, 'marmuse_validate_lesson', { paths: [md], subject: f.subject.dir });
  assert.equal(ok.blocking, false, JSON.stringify(ok.reports[0].problems));

  // 2. 正文坏 TeX 语法被 KaTeX 真校验带行号阻断
  fs.writeFileSync(md, [
    '---', 'title: 变量', 'goal: 理解变量', '---', '',
    '## 定义', '',
    '$$\\frac{1}{$$', '',
    '行内坏公式 $\\unknowncmd{x}$。', '',
    '::: quiz 理解 锚点：什么是变量', ':::',
  ].join('\n'));
  const badMd = await call(f.ctx, 'marmuse_validate_lesson', { paths: [md], subject: f.subject.dir });
  assert.equal(badMd.blocking, true);
  assert.ok(badMd.reports[0].problems.some(p => p.blocking && p.line === 8 && p.code === 'math-syntax'),
    JSON.stringify(badMd.reports[0].problems));
  assert.ok(badMd.reports[0].problems.some(p => p.blocking && p.line === 10 && p.code === 'math-syntax'),
    JSON.stringify(badMd.reports[0].problems));

  // 3. 题库中的坏 TeX 同样被 KaTeX 真校验阻断（带题库文件名）
  fs.writeFileSync(md, [
    '---', 'title: 变量', 'goal: 理解变量', '---', '',
    '## 定义', '', '正常正文。', '',
    '::: quiz 理解 锚点：什么是变量', ':::',
  ].join('\n'));
  fs.writeFileSync(pool, JSON.stringify({
    什么是变量: [{ kind: '客观题', q: '算一下 $\\frac{1}{$ 对吗？', opts: ['A', 'B'], ans: 0, why: '原因' }],
  }, null, 2));
  const badPool = await call(f.ctx, 'marmuse_validate_lesson', { paths: [md], subject: f.subject.dir });
  assert.equal(badPool.blocking, true);
  assert.ok(badPool.reports[0].problems.some(p => p.blocking && p.file.endsWith('.quiz.json') && p.code === 'math-syntax'),
    JSON.stringify(badPool.reports[0].problems));
});
