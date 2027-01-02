/* 解析层核心 · 格式规则（lib/core/format.ts）

   钉的是 `docs/规范/课件内容格式.md` 的**每一条判定**在 JS 侧的落点：块语法、行内语法、
   围栏、11 个 `:::` 指令、front matter 两个字段。断言面是「块树 / 错误 / 标志」，
   不再输出静态 HTML（页面由阅读端实时渲染）。

   数据全部**现造**（内联字符串），不读仓库里任何文件、不落盘。 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COLORED_LANGS, DIRECTIVES, HTML_TAG_NAMES, PLAIN_LANGS, FormatProblems,
  checkBlock, checkBlocks, checkInline, makeCtx, parseBlocks, parseFrontMatter,
} from '../../lib/core/format.ts';
import { parseLesson as readLesson } from '../../client/src/markdown.js';
import { parseLesson } from '../../lib/core/lesson.ts';

/* ── 夹具 ──────────────────────────────────────────────────────────────── */

function lesson(body, front = ['title: 测试课', 'goal: 一句话。']) {
  const lines = ['---', ...front, '---', '', ...body];
  return `${lines.join('\n')}\n`;
}

/** 解析一段正文（自带合法 front matter），返回 { blocks, errors, flags }。
 *
 *  **不给题库**：这样 `parseLesson` 会为每条 `::: quiz` 报「没有题」（那条错归
 *  `test_core_lesson.mjs` 的对账套件管）。只想看格式规则时用 `run()`。 */
function parse(body) {
  const source = lesson(body);
  const result = parseLesson(source, 'a.md');
  return {
    blocks: result.blocks,
    errors: result.errors,
    flags: result.flags,
  };
}

/** 同上，但把「锚点没题」那类**对账**错误摘掉——只留格式规则的错误。
 *
 *  `parseLesson` 对每条 `::: quiz` 都会去题库里查（这里没给题库，所以必然报
 *  `anchor-missing`）；那条错归 `test_core_lesson.mjs` 的对账套件管，这里不重复断言。 */
function run(body) {
  const result = parse(body);
  return { ...result, errors: result.errors.filter((item) => !item.code.startsWith('anchor-')) };
}

function errorLines(result) {
  return result.errors.map((item) => `${item.line} ${item.message}`);
}

function inline(text) {
  const ctx = makeCtx('a.md');
  checkInline(text, 7, ctx);
  return { hasMath: ctx.math.value, errors: ctx.problems.errors };
}

/* ── 词汇表：11 个指令 ─────────────────────────────── */

test('交互块只允许课内唯一的组件名，不能直接混入 HTML', () => {
  const ref = ['::: interactive demo-1', ':::'];
  const valid = run(ref);
  assert.deepEqual(valid.errors, []);
  assert.equal(valid.blocks[0].id, 'demo-1');
  assert.match(run([...ref, '', ...ref]).errors[0].message, /重复引用/);
  assert.match(run([ref[0], '<div>内容</div>', ':::']).errors[0].message, /交互块只写/);
});

test('DIRECTIVES 是 11 个名字（包含 ::: code 解释槽）', () => {
  assert.deepEqual([...DIRECTIVES], [
    'practice', 'quiz', 'figure', 'svg', 'code', 'tip', 'warn', 'note', 'resources', 'related', 'interactive',
  ]);
  assert.equal(DIRECTIVES.length, 11);
});

test('语言标签两张表：会着色 13 个、不上色 14 个，互不重叠', () => {
  assert.deepEqual([...COLORED_LANGS], [
    'cpp', 'sh', 'bash', 'shell', 'term', 'html', 'js', 'javascript',
    'ts', 'typescript', 'json', 'python', 'py',
  ]);
  assert.deepEqual([...PLAIN_LANGS], [
    'text', 'plain', 'markdown', 'md', 'http', 'yaml', 'yml', 'toml',
    'sql', 'ini', 'diff', 'mermaid', 'powershell', 'java',
  ]);
  for (const lang of COLORED_LANGS) assert.ok(!PLAIN_LANGS.includes(lang));
});

test('真标签名单一律小写，且每个名字都能被形状正则捕获', () => {
  for (const name of HTML_TAG_NAMES) {
    assert.equal(name, name.toLowerCase());
    assert.match(name, /^[a-zA-Z][a-zA-Z0-9]*$/);   // 连字符名（<syo-editor>）本来就不在名单里
  }
  // 范围是**完整**标准 HTML 元素表 + SVG 元素名（不是「常用子集」）
  for (const name of ['iframe', 'video', 'form', 'main', 'button', 'canvas', 'center', 'font',
    'marquee', 'clippath', 'lineargradient', 'fegaussianblur', 'foreignobject']) {
    assert.ok(HTML_TAG_NAMES.has(name), `名单少了 ${name}`);
  }
});

/* ── front matter ──────────────────────────────────────────────────────── */

test('阅读端与校验端共用头部边界和首个冒号，保留字段缩进后的内容', () => {
  const source = lesson(['## 讲解', '内容'], ['  title: 示例', '  goal: 看懂 a:b']).replaceAll('\n', '\r\n');
  const checked = parseLesson(source, 'demo.md');
  assert.deepEqual(checked.errors, []);
  const reader = readLesson(source);
  assert.equal(reader.meta.title, checked.frontMatter.title);
  assert.equal(reader.meta.goal, checked.frontMatter.goal);
  assert.equal(reader.blocks[0].text, '讲解');
});

test('front matter 只认 title 与 goal；多一个字段带行号报错', () => {
  const source = lesson(['## 一节', ''], ['title: 测试课', 'goal: 一句话。', 'kind: 概念']);
  const result = parseLesson(source, 'a.md');
  assert.deepEqual(errorLines(result), ['4 front matter 不认识的字段 kind（只有 title 与 goal）']);
  assert.equal(result.errors[0].code, 'front-matter-unknown-field');
  assert.deepEqual(result.frontMatter, { title: '测试课', goal: '一句话。', titleLine: 2, goalLine: 3 });
});

test('front matter 的边界：首行不是 ---、没有收尾、空值、缺字段', () => {
  const missingOpen = parseLesson('## 一节\n', 'a.md');
  assert.match(missingOpen.errors[0].message, /内容文件要以 front matter 开头/);
  assert.equal(missingOpen.errors[0].line, 1);

  const noEnd = parseLesson('---\ntitle: x\ngoal: y\n', 'a.md');
  assert.equal(noEnd.errors[0].message, 'front matter 没有结束的 --- 行');
  assert.equal(noEnd.errors[0].line, 1);

  const emptyValue = parseLesson(lesson(['## 一节'], ['title: ', 'goal: y']), 'a.md');
  assert.equal(emptyValue.errors[0].message, 'front matter 的 title 不能为空');
  assert.equal(emptyValue.errors[0].line, 2);

  // 缺字段报在**结束行**（与迁移前的 Python 渲染器同一口径）
  const missingField = parseLesson(lesson(['## 一节'], ['title: x']), 'a.md');
  assert.equal(missingField.errors[0].message, 'front matter 缺 goal');
  assert.equal(missingField.errors[0].line, 3);

  const badLine = parseLesson(lesson(['## 一节'], ['title: x', '这不是字段']), 'a.md');
  assert.match(badLine.errors[0].message, /front matter 的字段写成 key: value/);
  assert.equal(badLine.errors[0].line, 3);
});

test('front matter 的 title 也是散文：真标签照拦；超 16 字只提示不算错', () => {
  const tagged = parseLesson(lesson(['## 一节'], ['title: <b>粗</b>标题', 'goal: y']), 'a.md');
  assert.ok(tagged.errors.some((item) => item.code === 'html-inline'));
  assert.equal(tagged.errors.find((item) => item.code === 'html-inline').line, 2);

  const long = parseLesson(lesson(['## 一节'], [`title: ${'字'.repeat(17)}`, 'goal: y']), 'a.md');
  assert.deepEqual(long.errors, []);
  assert.equal(long.notes.length, 1);
  assert.match(long.notes[0].message, /标题 17 字 > 16/);
});

/* ── 块语法 ────────────────────────────────────────────────────────────── */

test('只有 ## 与 ###：一级标题与四级标题都带行号报错', () => {
  const h1 = run(['# 一级标题']);
  assert.match(h1.errors[0].message, /这一行被当成一级标题（# 一级标题…）/);
  assert.match(h1.errors[0].message, /#include \/ #define 这类/);
  assert.equal(h1.errors[0].line, 6);

  const h4 = run(['#### 四级标题']);
  assert.equal(h4.errors[0].message, '标题只支持 ## 与 ###（四级及以下没有组件）');
  assert.equal(h4.errors[0].line, 6);

  const empty = run(['## ']);
  assert.equal(empty.errors[0].message, '## 后面要写标题文字');
});

test('段落续行按 CJK 判是否补空格；缩进的块级内容报错', () => {
  const cjk = run(['第一行', '第二行']);
  assert.equal(cjk.blocks[0].text, '第一行第二行');

  const ascii = run(['first', 'second']);
  assert.equal(ascii.blocks[0].text, 'first second');

  const indented = run(['正文一段。', ' 缩进了一格']);
  assert.equal(indented.errors[0].message, '块级内容顶格写（只有列表嵌套才缩进 2 空格）');
  assert.equal(indented.errors[0].line, 7);
});

test('列表：只有 - 与 1.；* 与 + 报错，嵌套只准 2 格', () => {
  const ul = run(['- 项一', '- 项二']);
  assert.equal(ul.blocks.length, 1);
  assert.equal(ul.blocks[0].kind, 'ul');
  assert.deepEqual(ul.blocks[0].items.map((item) => item.text), ['项一', '项二']);

  const ol = run(['1. 第一步', '2. 第二步']);
  assert.equal(ol.blocks[0].kind, 'ol');

  const star = run(['* 项一']);
  assert.equal(star.errors[0].message, '认不出的块语法：无序列表写 `- 项`，引用块本格式不支持');

  const deep = run(['- 项一', '    - 缩进 4 格']);
  assert.equal(deep.errors[0].message, '列表嵌套只缩进 2 空格（这一行缩进了 4 格）');
  assert.equal(deep.errors[0].line, 7);

  const nested = run(['- 项一', '  - 子项']);
  assert.equal(nested.errors.length, 0);
  assert.deepEqual(nested.blocks[0].items[0].children.kind, 'ul');
  assert.equal(nested.blocks[0].items[0].children.items[0].text, '子项');
  // 子列表条目里违规 HTML 也递归校验
  const nestedBad = run(['- 项一', '  - 子项 <b>粗</b>']);
  assert.equal(nestedBad.errors[0].code, 'html-inline');
});

test('认不出的块语法：引用块、分隔线、HTML、HTML 注释', () => {
  assert.match(run(['> 引用']).errors[0].message, /认不出的块语法/);
  assert.equal(run(['---']).errors[0].message, '内容格式没有分隔线：要分节就写 ## 标题');
  assert.equal(run(['***']).errors[0].message, '内容格式没有分隔线：要分节就写 ## 标题');
  assert.equal(run(['___']).errors[0].message, '内容格式没有分隔线：要分节就写 ## 标题');
  assert.equal(run(['<div>x</div>']).errors[0].message,
    '内容文件不写 HTML（读到 <div>）：用内容格式的块与行内语法，HTML 由渲染器产出');
  assert.match(run(['<!-- 题目位置：L1 ×2 -->']).errors[0].message, /内容文件不写 HTML 注释/);
});

/* ── 围栏 ──────────────────────────────────────────────────────────────── */

test('围栏：语言白名单、原文逐字保留、收尾按 strip() 判', () => {
  const ok = run(['```python', 'print(1)', '```']);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.blocks[0].lang, 'python');
  assert.equal(ok.blocks[0].text, 'print(1)');

  const noLang = run(['```', '原文', '```']);
  assert.deepEqual(noLang.errors, []);
  assert.equal(noLang.blocks[0].lang, '');
  assert.equal(noLang.blocks[0].text, '原文');

  for (const bad of ['rust', '`text', 'python extra', 'c++']) {
    const result = run(['```' + bad, 'x', '```']);
    assert.ok(result.errors.some((item) => item.message.includes(`不认识的语言标签 \`${bad}\``)),
      `${bad} 应该报未知标签`);
    assert.equal(result.errors.find((item) => item.code === 'fence-unknown-lang').line, 6);
  }

  const unterminated = run(['```text', '没有收尾']);
  assert.equal(unterminated.errors[0].message, '代码围栏没有闭合（块尾补一行 ```）');
  assert.equal(unterminated.errors[0].line, 6);

  // 收尾按 strip() 判：块内缩进的 ``` 会**提前**收尾（照抄 Python 的坑）
  const early = run(['```text', 'a', '  ```', 'b 还在围栏外']);
  assert.deepEqual(early.errors, []);
  assert.equal(early.blocks[0].text, 'a');
  assert.equal(early.blocks[1].kind, 'p');
});

test('围栏里的 # 与 ::: 都是原文，不当标题/指令', () => {
  const result = run(['```text', '#include <cstdio>', '::: quiz 理解 锚点：假的', '```']);
  assert.deepEqual(result.errors, []);
  assert.equal(result.blocks.length, 1);
  assert.equal(result.blocks[0].kind, 'code');
  assert.equal(result.blocks[0].text, '#include <cstdio>\n::: quiz 理解 锚点：假的');
});

/* ── 管道表 ────────────────────────────────────────────────────────────── */

test('管道表：分隔行、格子数、`\\|` 转义', () => {
  const ok = run(['| a | b |', '| --- | --- |', '| 1 | 2 |']);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.blocks[0].header, ['a', 'b']);
  assert.deepEqual(ok.blocks[0].rows, [['1', '2']]);

  const oneRow = run(['| 只有表头 |']);
  assert.equal(oneRow.errors[0].message,
    '表格第二行必须是分隔行（| --- | --- |），第一行是表头');
  assert.equal(oneRow.errors[0].line, 6);

  const shortSep = run(['| a | b |', '| --- |']);
  assert.equal(shortSep.errors[0].message,
    '表格分隔行有 1 格，表头是 2 格——两行的格子数必须一样（如 `| --- | --- |`）');
  assert.equal(shortSep.errors[0].line, 7);

  const emptyCell = run(['| a | b |', '| --- | |']);
  assert.equal(emptyCell.errors[0].message,
    '表格分隔行的每一格都要写成 ---（现在是 空的一格）——这一行只标明哪几列，不写内容');

  const shortRow = run(['| a | b |', '| --- | --- |', '| 少一格 |']);
  assert.equal(shortRow.errors[0].message,
    '表格这一行有 1 格，表头是 2 格（单元格里的竖线写成 \\|）');
  assert.equal(shortRow.errors[0].line, 8);

  const escaped = run(['| a | b |', '| --- | --- |', '| x \\| y | 2 |']);
  assert.deepEqual(escaped.blocks[0].rows, [['x | y', '2']]);

  // `|:---|` 也认
  assert.deepEqual(run(['| a |', '|:---:|', '| 1 |']).errors, []);
});

/* ── 行内语法 ──────────────────────────────────────────────────────────── */

test('行内：code、粗体、斜体、链接、上下标、运算符均合法通过', () => {
  for (const sample of [
    '`code`', '**粗**', '*斜*', '10 * 20', '[文字](a.html)', '2^31^', 'a~n~',
    '10 ~ 20', 'a ^ b', '`int **p`', '`10^10^`', 'a<b>c', '`vector<int>`',
  ]) {
    assert.deepEqual(inline(sample).errors, [], sample);
  }
  // 粗体/斜体/链接/上下标内部的公式同样被识别
  assert.equal(inline('**$x$**').hasMath, true);
  assert.equal(inline('*$y$*').hasMath, true);
  assert.equal(inline('[$z$](a.md)').hasMath, true);
  assert.equal(inline('^$w$^').hasMath, true);
});

test('落单的反引号不是 code 区，遮不住后面的标签', () => {
  const result = inline('见 ` 这里 <b>粗</b> 结束');
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].message, /不写 HTML（正文）：读到 '<b>'/);
});

test('真标签两条判据缺一不可；一段只报第一处 + 总数', () => {
  assert.deepEqual(inline('n<m 且 m>0').errors, []);
  assert.deepEqual(inline('<T>').errors, []);
  assert.deepEqual(inline('`~a & ~b`').errors, []);

  const result = inline('<b>粗</b> 与 <script>x</script>');
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].message, /读到 '<b>'（这一段还有 2 处）/);

  const single = inline('只有 <b>一处</b>');
  assert.match(single.errors[0].message, /读到 '<b>'（这一段还有 1 处）/);
});

test('HTML 注释在行内也拦，并指出第几个字符处', () => {
  const result = inline('前面 <!-- 题目位置 --> 后面');
  assert.match(result.errors[0].message, /第 4 个字符处读到 <!--/);
});

/* ── 数学式（文档 L178-179 与实现的冲突点） ───────────────────────────── */

test('行内公式：判据是「开 $ 后非空白、收 $ 前非空白、中间非空不跨行」', () => {
  const valid = inline('$Ax = b$');
  assert.deepEqual(valid.errors, []);
  assert.equal(valid.hasMath, true);
  assert.deepEqual(inline('$ x$').errors, []);         // 开 $ 后是空白 → 不是公式也不算错
  assert.equal(inline('$5').errors.length, 1);         // 开 $ 后紧跟 5 → 报「没有收尾」
  const escaped = inline('\\$5');
  assert.deepEqual(escaped.errors, []);                // `\$` 是字面美元号
  assert.equal(escaped.hasMath, false);
});

test('`花了 $5 和 $10` 报错——按实现，不按文档原来的「按字面量处理」', () => {
  const result = parse(['花了 $5 和 $10。']);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].message, /行内公式 `\$…\$` 没有收尾/);
  assert.equal(result.errors[0].line, 6);
});

test('独占行 $$…$$ 放行；段中夹带 $$…$$ 报 math-block-inline；未收尾报 math-block-unterminated', () => {
  const inlineBlock = run(['前面 $$x$$ 后面']);
  assert.equal(inlineBlock.errors.length, 1);
  assert.equal(inlineBlock.errors[0].code, 'math-block-inline');
  assert.equal(inlineBlock.flags.hasMath, true);

  const broken = parse(['$$x']);
  assert.match(broken.errors[0].message, /块级公式 `\$\$…\$\$` 没有收尾/);

  const wholeLine = run(['$$y$$']);
  assert.deepEqual(wholeLine.errors, []);
  assert.equal(wholeLine.flags.hasMath, true);

  // 连续两行单行块级公式（中间无空行）各自成块，绝不合并吞掉中间的 $$
  const consecutive = run([
    '$$AC\\to 12,\\quad AD\\to 13$$',
    '$$BC\\to 42,\\quad BD\\to 43$$',
  ]);
  assert.deepEqual(consecutive.errors, []);
  assert.equal(consecutive.blocks.length, 2);
  assert.equal(consecutive.blocks[0].text, '$$AC\\to 12,\\quad AD\\to 13$$');
  assert.equal(consecutive.blocks[1].text, '$$BC\\to 42,\\quad BD\\to 43$$');

  // 多行块级公式：起手 `$$\begin{aligned}` 与收尾 `\end{aligned}$$`（含紧接在正文后无空行）放行
  const tightMulti = run([
    '原式变成',
    '$$\\begin{aligned}',
    'a &= 1 \\\\',
    'b &= 2',
    '\\end{aligned}$$',
    '下面继续。',
  ]);
  assert.deepEqual(tightMulti.errors, []);
  assert.equal(tightMulti.flags.hasMath, true);
  assert.equal(tightMulti.blocks.length, 3);
  assert.equal(tightMulti.blocks[0].text, '原式变成');
  assert.match(tightMulti.blocks[1].text, /^\$\$\n\\begin\{aligned\}[\s\S]*\\end\{aligned\}\n\$\$$/);
  assert.equal(tightMulti.blocks[2].text, '下面继续。');

  // 混合起收（起手带首行 + 单独 `$$` 收尾；单独 `$$` 起手 + 尾行带 `$$` 收尾）同样放行
  const mixed = run([
    '$$\\begin{aligned}',
    'x &= 1',
    '\\end{aligned}',
    '$$',
    '',
    '$$',
    '\\begin{aligned}',
    'y &= 2',
    '\\end{aligned}$$',
  ]);
  assert.deepEqual(mixed.errors, []);
  assert.equal(mixed.blocks.length, 2);

  // 负例保持阻断：起手同行 `$$x$$ 后面`、多行收尾后跟正文、以及未闭合多行块级公式
  const trailingSingle = run(['$$x$$ 后面还有字']);
  assert.equal(trailingSingle.errors.length, 1);
  assert.equal(trailingSingle.errors[0].code, 'math-block-inline');

  const trailingClose = run([
    '$$\\begin{aligned}',
    'a &= 1',
    '\\end{aligned}$$ 后面还有字',
  ]);
  assert.equal(trailingClose.errors.length, 1);
  assert.equal(trailingClose.errors[0].code, 'math-block-inline');

  const unclosedMulti = run([
    '$$\\begin{aligned}',
    'a &= 1',
  ]);
  assert.equal(unclosedMulti.errors.length, 1);
  assert.equal(unclosedMulti.errors[0].code, 'math-block-unterminated');
});

test('禁止 LaTeX 原生定界符 \\[…\\] 与 \\(…\\)（正文与题库均阻断，且不误报合法文本与 \\\\[6pt]）', () => {
  // 1. 单行块级、多行块级、行内成对公式均以 math-legacy-delimiter 阻断
  const single = run(['\\[ \\int_a^b f(x)\\,dx \\]']);
  assert.equal(single.errors.length, 1);
  assert.equal(single.errors[0].code, 'math-legacy-delimiter');

  const multi = run(['\\[', '\\int_a^b f(x)\\,dx', '\\]']);
  assert.equal(multi.errors.length, 1);
  assert.equal(multi.errors[0].code, 'math-legacy-delimiter');

  const inlinePair = run(['函数 \\( f(x) = x^2 \\) 连续。']);
  assert.equal(inlinePair.errors.length, 1);
  assert.equal(inlinePair.errors[0].code, 'math-legacy-delimiter');

  // 2. 题库 JSON 文本字段里的 \\[…\\] / \\(…\\) 同样阻断（即使不传 KaTeX 钩子）
  const poolHit = parseLesson(
    lesson(['## 一节', '', '::: quiz 理解 锚点：测试', ':::']),
    'a.md',
    { pool: { 测试: [{ kind: '客观题', q: '求 \\( x^2 \\) 的导数', opts: ['2x', 'x'], ans: 0, why: '幂函数求导' }] }, poolPresent: true },
  );
  assert.ok(poolHit.errors.some((e) => e.code === 'math-legacy-delimiter'), '题库中的 \\(…\\) 必须阻断');

  // 3. 零误报：aligned 里的 \\[6pt]、代码围栏与行内代码、中文/数字转义 \\[注\\] / \\(1\\) 全部放行
  const aligned = run([
    '$$',
    '\\begin{aligned}',
    'a &= 1 \\\\[6pt]',
    'b &= 2',
    '\\end{aligned}',
    '$$',
  ]);
  assert.deepEqual(aligned.errors, []);

  const codeAndProse = run([
    '```text',
    '\\[ \\int_a^b f(x)\\,dx \\]',
    '```',
    '',
    '正则 `\\[a-z\\]` 与注释 \\[注\\] 和编号 \\(1\\) 以及 \\[1\\] 均合法。',
  ]);
  assert.deepEqual(codeAndProse.errors, []);
});

test('管道表保护行内公式与行内代码内的竖线（$|x|$、$\\|v\\|$、`a | b` 不劈列）', () => {
  const res = run([
    '| 含义 | 写法 | 说明 |',
    '| --- | --- | --- |',
    '| 绝对值与范数 | $|x|$ 与 $\\|v\\|$ | 条件概率 $P(A|B)$ |',
    '| 管道命令 | `a | b` | 字面竖线 \\| 也保留 |',
  ]);
  assert.deepEqual(res.errors, []);
  const table = res.blocks.find((b) => b.kind === 'table');
  assert.ok(table);
  assert.equal(table.rows.length, 2);
  assert.deepEqual(table.rows[0], ['绝对值与范数', '$|x|$ 与 $\\|v\\|$', '条件概率 $P(A|B)$']);
  assert.deepEqual(table.rows[1], ['管道命令', '`a | b`', '字面竖线 | 也保留']);
});

test('代码围栏与行内代码里的 $ 不受影响', () => {
  assert.deepEqual(run(['```sh', 'echo $HOME', '```']).errors, []);
  assert.deepEqual(inline('`$HOME`').errors, []);
  assert.equal(inline('`$HOME`').hasMath, false);
});

/* ── `:::` 指令的通用边界 ──────────────────────────────────────────────── */

test('未知指令带行号报错，未知指令块内的内容不再二次报错', () => {
  const result = run(['::: fancy 标题', '块里的东西 <b>粗</b>', ':::']);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].message,
    '未知指令 ::: fancy（可用：practice、quiz、figure、svg、code、tip、warn、note、resources、related、interactive）');
  assert.equal(result.errors[0].line, 6);
  assert.deepEqual(result.blocks, []);
});

test('指令通用边界：多出来的 :::、四个冒号、没有闭合、不能嵌套', () => {
  assert.equal(run([':::']).errors[0].message, '多出来的 :::（没有对应的指令开始）');

  // `:::: tip` 形状正则不认 → 开与收各报一次
  const four = run([':::: tip', '::::']);
  assert.equal(four.errors.length, 2);
  assert.ok(four.errors.every((item) => item.message === '指令写法是 ::: <名字> [参数]（这一行认不出）'));

  const unclosed = run(['  ::: tip 忘了闭合'.trim()]);
  assert.equal(unclosed.errors[0].message, '指令 ::: tip 没有闭合（块尾补一行 :::）');
  assert.equal(unclosed.errors[0].line, 6);

  const nested = run(['::: tip 外', '::: note 内', ':::', ':::']);
  assert.ok(nested.errors.some((item) => item.code === 'directive-nested'));
  assert.equal(nested.errors.find((item) => item.code === 'directive-nested').line, 7);
});

test('指令名区分大小写；带连字符的名字白名单不认', () => {
  assert.match(run(['::: TIP 标题', ':::']).errors[0].message, /未知指令 ::: TIP/);
  assert.match(run(['::: syo-editor', ':::']).errors[0].message, /未知指令 ::: syo-editor/);
});

test('缩进的 ::: 先报「块级内容顶格写」', () => {
  const result = run(['  ::: quiz 理解 锚点：x', '  :::']);
  assert.equal(result.errors.length, 2);
  assert.ok(result.errors.every((item) => item.code === 'indented-block'));
});

test('`empty_reason:` 只能出现在 ::: quiz 的块里；围栏里的同名串不算', () => {
  const stray = run(['::: tip 提示', 'empty_reason: 不该在这里', ':::']);
  assert.equal(stray.errors.length, 1);
  assert.equal(stray.errors[0].code, 'stray-empty-reason');
  assert.equal(stray.errors[0].line, 7);

  const inFence = run(['::: tip 提示', '```text', 'empty_reason: 代码原文', '```', ':::']);
  assert.deepEqual(inFence.errors, []);
});

/* ── 九个指令各自的判定 ───────────────────────────────────────────────── */

test('::: practice —— 参数是「层级 | 标题」，正好一个竖线', () => {
  const ok = run(['::: practice 练习 | 第 1 步 · 跑三遍', '', '正文。', '', ':::']);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.blocks[0].level, '练习');
  assert.equal(ok.blocks[0].title, '第 1 步 · 跑三遍');

  assert.equal(run(['::: practice 练习', ':::']).errors[0].message,
    '写法是 ::: practice <层级> | <标题>（中间一个竖线）');
  assert.equal(run(['::: practice 练习 | ', ':::']).errors[0].message,
    'practice 的层级与标题都要写（如 ::: practice 练习 | 第 1 步 · 跑三遍）');
  assert.equal(run(['::: practice 练习 | 标题 | 多一个', ':::']).errors[0].message,
    '写法是 ::: practice <层级> | <标题>（中间一个竖线）');
});

test('::: quiz —— 全角 `：` 与半角 `:` 都认，层级与锚点都不能空', () => {
  const full = run(['::: quiz 理解 锚点：悬垂 else 的归属', ':::']);
  assert.deepEqual(full.errors, []);
  assert.equal(full.blocks[0].anchor, '悬垂 else 的归属');

  const half = run(['::: quiz 理解 锚点:悬垂 else 的归属', ':::']);
  assert.deepEqual(half.errors, []);
  assert.equal(half.blocks[0].anchor, '悬垂 else 的归属');   // 半角原来会被静默丢掉

  // 不接受自由编写的层级。
  const spaced = run(['::: quiz 理解 加深 锚点：x', ':::']);
  assert.equal(spaced.errors[0].code, 'quiz-level');
  assert.equal(spaced.blocks[0].anchor, 'x', '旧课不因非法层级丢失锚点');

  assert.equal(parse(['::: quiz 理解 没有锚点字样', ':::']).errors[0].message,
    '写法是 ::: quiz <层级> 锚点：<锚点文本>（锚点要和题库的键逐字一致）');
  assert.equal(parse(['::: quiz 锚点：有的锚点', ':::']).errors[0].message,
    'quiz 要写层级（读懂/改对/查错/造出，见 layered-practice）');
  assert.equal(parse(['::: quiz 理解 锚点：', ':::']).errors[0].message,
    '写法是 ::: quiz <层级> 锚点：<锚点文本>（锚点要和题库的键逐字一致）');

  const body = parse(['::: quiz 理解 锚点：x', '别的东西', ':::']);
  assert.equal(body.errors[0].code, 'quiz-body');
  assert.equal(body.errors[0].line, 7);

  const reason = run(['::: quiz 应用 锚点：x', 'empty_reason: lab 里验', ':::']);
  assert.deepEqual(reason.errors, []);
  assert.equal(reason.blocks[0].empty_reason, 'lab 里验');
});

test('::: figure —— 路径必须有、alt: 必填、块里只写两行', () => {
  const ok = run(['::: figure ../assets/img/pool/a.png', 'alt: 说明', 'caption: 图注', ':::']);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.blocks[0].src, '../assets/img/pool/a.png');
  assert.equal(ok.blocks[0].alt_line, 7);
  assert.equal(ok.blocks[0].caption_line, 8);
  assert.equal(run(['::: figure a.png', 'alt: <b>粗</b>', ':::']).errors[0].code, 'html-inline');

  assert.equal(run(['::: figure', ':::']).errors[0].message,
    '写法是 ::: figure <相对路径>（图从科目图片库 assets/img/pool/ 挑）');
  assert.equal(run(['::: figure a.png', ':::']).errors[0].message,
    '::: figure 缺 alt:（裂图时读屏软件与学生都只剩空白）');
  assert.equal(run(['::: figure a.png', 'alt: x', '别的行', ':::']).errors[0].message,
    '::: figure 的块里只写 alt: 与 caption: 两行');
});

test('::: figure —— 外链与绝对路径在解析层拦下（存在性由调用方钩子）', () => {
  const remote = parse(['::: figure https://x.example/a.png', 'alt: x', ':::']);
  assert.equal(remote.errors[0].code, 'figure-src');
  assert.match(remote.errors[0].message, /只接受本地相对路径/);

  const absolute = parse(['::: figure /tmp/a.png', 'alt: x', ':::']);
  assert.match(absolute.errors[0].message, /只接受本地相对路径/);

  const hook = parseLesson(lesson(['::: figure a.png', 'alt: x', ':::']), 'a.md', {
    checkFigureSrc: () => '图片文件不存在：a.png（解析到 /tmp/a.png）——从科目图片库 assets/img/pool/ 挑一张，或先采图',
  });
  assert.equal(hook.errors[0].code, 'figure-src');
  assert.equal(hook.errors[0].line, 6);
});

test('::: svg —— 原样透传、必须有 <svg> 与收尾、字段行必须在原文之前', () => {
  const ok = run(['::: svg', 'alt: 收拢', 'caption: 过程', '',
    '<svg viewBox="0 0 4 2" role="img"><path d="M0 0h4"/></svg>', ':::']);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.blocks[0].raw, '<svg viewBox="0 0 4 2" role="img"><path d="M0 0h4"/></svg>');
  assert.equal(ok.blocks[0].alt, '收拢');
  assert.equal(run(['::: svg', 'alt: <b>粗</b>', '<svg/>', ':::']).errors[0].code, 'html-inline');

  assert.deepEqual(run(['::: svg', '<svg viewBox="0 0 4 2"/>', ':::']).errors, []);   // 自闭合也算收尾

  assert.equal(run(['::: svg', ':::']).errors[0].message,
    '::: svg 块里没有 <svg>…</svg> 原文（内联图直接贴进来）');
  assert.equal(run(['::: svg', '<svg viewBox="0 0 4 2">', ':::']).errors[0].message,
    '::: svg 块里的 <svg> 没有 </svg> 收尾（原样透传前先补全，'
    + '否则页面结构会从这里断掉；自闭合的 <svg/> 也算收尾）');
  assert.equal(run(['::: svg 多写了参数', '<svg/>', ':::']).errors[0].message,
    '::: svg 不带参数：说明写在块里的 alt: / caption: 两行');
  assert.equal(run(['::: svg', '不是标签的一行', ':::']).errors[0].message,
    '::: svg 的块里先写 alt:/caption:，接着是 <svg>…</svg> 原文（这一行都不是）');

  // 收尾按**行**拼后判：`</sv` + `g>` 拆成两行不算收尾
  const split = run(['::: svg', '<svg viewBox="0 0 4 2">', '</sv', 'g>', ':::']);
  assert.ok(split.errors.some((item) => item.code === 'svg-no-close'));
});

test('::: svg —— alt: 写两遍后者覆盖、写在原文之后整行进 raw（照抄 Python 的静默点）', () => {
  const twice = run(['::: svg', 'alt: 第一个', 'alt: 第二个', '<svg/>', ':::']);
  assert.deepEqual(twice.errors, []);
  assert.equal(twice.blocks[0].alt, '第二个');

  const after = run(['::: svg', '<svg/>', 'alt: 写在后面', ':::']);
  assert.deepEqual(after.errors, []);
  assert.equal(after.blocks[0].alt, '');
  assert.equal(after.blocks[0].raw, '<svg/>\nalt: 写在后面');
});

/* ── `::: code`（解释槽写在框内） ────────────────────────────────── */

test('::: code —— 语言可选、字段行只在原文之前、原文逐字保留', () => {
  const ok = run(['::: code term', 'alt: 终端回放', 'caption: 先看当前目录，再列文件', '',
    '> pwd', '/Users/marmuse/demo', '> ls -l', '  drwxr-xr-x  2 marmuse', ':::']);
  assert.deepEqual(ok.errors, []);
  const block = ok.blocks[0];
  assert.equal(block.kind, 'directive');
  assert.equal(block.name, 'code');
  assert.equal(block.lang, 'term');
  assert.equal(block.text, '> pwd\n/Users/marmuse/demo\n> ls -l\n  drwxr-xr-x  2 marmuse');
  assert.equal(block.alt, '终端回放');
  assert.equal(block.caption, '先看当前目录，再列文件');
  // 字段行号是独立字段（照 alt_line / caption_line 那一套：指到字段那一行）
  assert.equal(block.line, 6);
  assert.equal(block.alt_line, 7);
  assert.equal(block.caption_line, 8);

  // 不写语言与不写字段都可以
  const bare = run(['::: code', '原文一行', ':::']);
  assert.deepEqual(bare.errors, []);
  assert.equal(bare.blocks[0].lang, '');
  assert.equal(bare.blocks[0].text, '原文一行');
  assert.equal(bare.blocks[0].alt, '');
  assert.equal(bare.blocks[0].caption, '');

  // 字段行只在原文之前认：原文一开始，`caption:` 那一行就是原文本身（照 `::: svg` 的先例）
  const after = run(['::: code term', '> pwd', 'caption: 写在原文之后就是原文', ':::']);
  assert.deepEqual(after.errors, []);
  assert.equal(after.blocks[0].caption, '');
  assert.equal(after.blocks[0].text, '> pwd\ncaption: 写在原文之后就是原文');

  // caption 走行内语法（含公式/行内代码校验），alt 是纯文本属性
  const inlineCaption = run(['::: code js', 'caption: 看 `pwd` 与 $x$ 的输出', 'console.log(1)', ':::']);
  assert.deepEqual(inlineCaption.errors, []);
  assert.equal(inlineCaption.flags.hasMath, true);
});

test('::: code —— 块里能贴一段带 ::: 的围栏（围栏里的 ::: 不算收尾）', () => {
  const result = run(['::: code markdown', 'caption: 把指令块本身当例子贴出来', '',
    '```markdown', '::: tip 提示', ':::', '```', ':::']);
  assert.deepEqual(result.errors, []);
  assert.equal(result.blocks[0].text, '```markdown\n::: tip 提示\n:::\n```');
  assert.equal(result.blocks[0].caption, '把指令块本身当例子贴出来');
});

test('::: code —— 坏写法带行号：语言标签、只有字段没有原文、字段没值', () => {
  // 把字段写到指令头（槽写在块外的一种）：指令头只当一个语言标签用
  const onHeader = run(['::: code term caption: 说明', '> pwd', ':::']);
  assert.equal(onHeader.errors[0].code, 'code-lang');
  assert.equal(onHeader.errors[0].line, 6);
  assert.match(onHeader.errors[0].message, /alt: \/ caption: 写在块里的单独两行/);

  // 不认识的语言标签（与围栏同一条白名单）
  const unknown = run(['::: code python extra', 'x', ':::']);
  assert.equal(unknown.errors[0].code, 'code-lang');
  assert.equal(unknown.errors[0].line, 6);
  assert.match(unknown.errors[0].message, /不认识的语言标签/);

  // 只写了字段、没有原文
  const noBody = run(['::: code term', 'caption: 只写了字段', ':::']);
  assert.equal(noBody.errors[0].code, 'code-body');
  assert.equal(noBody.errors[0].line, 6);

  // 槽缺值
  const empty = run(['::: code term', 'alt:', '> pwd', ':::']);
  assert.equal(empty.errors.length, 1);
  assert.equal(empty.errors[0].code, 'code-field');
  assert.equal(empty.errors[0].line, 7);
  assert.match(empty.errors[0].message, /alt: 后面没写内容/);

  const emptyCaption = run(['::: code term', 'caption:   ', '> pwd', ':::']);
  assert.equal(emptyCaption.errors[0].code, 'code-field');
  assert.equal(emptyCaption.errors[0].line, 7);
});

test('::: code —— alt 与 caption 拦截违规行内 HTML', () => {
  const ok = run(['::: code term', 'alt: 终端回放', '> pwd', ':::']);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.blocks[0].alt, '终端回放');

  const bad = run(['::: code term', 'alt: <b>粗</b>', '> pwd', ':::']);
  assert.equal(bad.errors[0].code, 'html-inline');
  assert.equal(bad.errors[0].line, 7);
  assert.match(bad.errors[0].message, /::: code 的 alt:/);

  const badCaption = run(['::: code term', 'caption: <b>粗</b>', '> pwd', ':::']);
  assert.equal(badCaption.errors[0].code, 'html-inline');
  assert.equal(badCaption.errors[0].line, 7);
});

test('::: tip / warn / note —— 标题可省，块里是普通块', () => {
  for (const name of ['tip', 'warn', 'note']) {
    const result = run([`::: ${name} 标题`, '正文。', ':::']);
    assert.deepEqual(result.errors, []);
    assert.equal(result.blocks[0].name, name);
    assert.equal(result.blocks[0].title, '标题');
  }
  assert.deepEqual(run(['::: tip', '没有标题。', ':::']).errors, []);
});

test('::: resources / related —— 两种条目写法、空块报错', () => {
  const resources = run(['::: resources',
    '- [OI Wiki · 分支](https://oi-wiki.org/lang/branch/) | 官方文档 · 写法',
    '- Competitive Programming 4（Halim 等，第 4 版） | 书 · 当参考书查',
    ':::']);
  assert.deepEqual(resources.errors, []);
  assert.equal(resources.blocks[0].items.length, 2);
  assert.equal(resources.blocks[0].items[1].href, '');
  assert.equal(resources.blocks[0].items[1].title, 'Competitive Programming 4（Halim 等，第 4 版）');

  const related = run(['::: related', '- [上节课：浮点与精度](0004-cpp.float.md)', ':::']);
  assert.deepEqual(related.errors, []);
  assert.equal(related.blocks[0].items.length, 1);

  const meta = run(['::: related', '- [标题](a.md) | 说明', ':::']);
  assert.ok(meta.errors.some((item) => item.message
    === '::: related 的条目只写 `- [标题](链接)`（说明是 resources 才有的）'));
  assert.ok(meta.errors.some((item) => item.code === 'links-empty'));

  const empty = run(['::: resources', ':::']);
  assert.equal(empty.errors[0].message, '::: resources 块里没有条目（写 `- [标题](链接)`）');

  const plain = run(['::: related', '- 纯文字条目 | 说明', ':::']);
  assert.ok(plain.errors.some((item) => item.message === '::: related 的条目写成 `- [标题](链接)`'));
});

test('checkBlock / checkBlocks 对未知块与未知指令显式报错', () => {
  const ctx = makeCtx('a.md');
  checkBlocks([
    { kind: 'mystery', line: 3 },
    { kind: 'directive', name: 'mystery', line: 5 },
  ], ctx);
  assert.deepEqual(ctx.problems.errors.map((e) => e.code), ['unknown-block', 'unknown-directive']);
  const ctx2 = makeCtx('a.md');
  checkBlock({ kind: 'h2', text: '标题', line: 2 }, ctx2);
  assert.deepEqual(ctx2.problems.errors, []);
});

/* ── 与文档的两源一致 ───────────────────────────────────────────────── */

test('真标签名单：代码 = 格式文档 §2 的名单（渲染器退役后只剩这两处）', async () => {
  // Python 渲染器已退役，这条从「三源一致」收成「两源一致」：名单的唯一实现是
  // lib/core/format.ts 的 HTML_TAG_NAMES，人读的那份在格式文档 §2——文档一改漏了，
  // 或者实现里加了标签没写进文档，这里都会红。
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');

  const repo = fileURLToPath(new URL('../../', import.meta.url));
  const doc = readFileSync(`${repo}docs/规范/课件内容格式.md`, 'utf8');
  const anchor = doc.indexOf('加上 SVG 元素名');
  assert.ok(anchor > 0, '没在格式文档里找到名单的引言');
  const open = doc.indexOf('`', anchor);
  const close = doc.indexOf('`', open + 1);
  assert.ok(open > 0 && close > open, '没在格式文档里找到名单的反引号块');
  const docNames = new Set(doc.slice(open + 1, close).split(/\s+/).filter(Boolean));

  assert.deepEqual([...docNames].filter((name) => !HTML_TAG_NAMES.has(name)).sort(), [],
    '文档里的名字代码没有');
  assert.deepEqual([...HTML_TAG_NAMES].filter((name) => !docNames.has(name)).sort(), [],
    '代码的名字文档里没有');
});

test('解析层的 import 里没有 node:*（零宿主依赖）', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const coreDir = fileURLToPath(new URL('../../lib/core/', import.meta.url));
  for (const name of readdirSync(coreDir, { recursive: true })) {
    if (!/\.(?:m?js|m?ts)$/.test(name)) continue;
    const source = readFileSync(`${coreDir}${name}`, 'utf8');
    assert.ok(!/from\s+['"]node:/.test(source), `${name} 里出现了 node: import`);
    assert.ok(!/require\(/.test(source), `${name} 里出现了 require`);
    for (const match of source.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      assert.ok(match[1].startsWith('./'), `${name} import 了 core 域之外的东西：${match[1]}`);
    }
  }
});

test('FormatProblems 同一条只报一次', () => {
  const problems = new FormatProblems();
  problems.add('a.md', 3, '重复的话', 'unknown-block');
  problems.add('a.md', 3, '重复的话', 'unknown-block');
  assert.equal(problems.errors.length, 1);
  problems.note('a.md', 3, '提示不算错');
  assert.equal(problems.errors.length, 1);
  assert.equal(problems.notes.length, 1);
  assert.deepEqual(problems.report(), ['a.md:3 重复的话']);
});

test('parseFrontMatter 单独可用（回 bodyStart 与字段行号）', () => {
  const lines = ['---', 'title: x', 'goal: y', '---', '', '## 一节'];
  const ctx = makeCtx('a.md');
  const { front, bodyStart } = parseFrontMatter(lines, ctx);
  assert.equal(bodyStart, 4);
  assert.deepEqual(front, { title: 'x', goal: 'y', titleLine: 2, goalLine: 3 });
  assert.deepEqual(ctx.problems.errors, []);
});

test('parseBlocks 单独可用（回块与下一个未消费的行下标）', () => {
  const lines = ['## 一节', '', '正文。', '', '```text', '代码', '```', '', '尾巴'];
  const ctx = makeCtx('a.md');
  const { blocks, next } = parseBlocks(lines, 0, lines.length, ctx);
  assert.deepEqual(blocks.map((block) => block.kind), ['h2', 'p', 'code', 'p']);
  assert.equal(next, lines.length);
  assert.deepEqual(ctx.problems.errors, []);
});

test('现行层级、斜线属性、非本地配图与不支持的链接协议', () => {
  for (const level of ['读懂', '改对', '查错', '造出']) {
    assert.deepEqual(run(['::: quiz ' + level + ' 锚点：例', ':::']).errors, []);
  }
  assert.ok(run(['<img/src=example>']).errors.length);
  assert.ok(run(['[示例](custom:example)']).errors.some(e => e.code === 'link-scheme'));
  assert.ok(parse(['::: figure \\root\\x.png', ':::']).errors.length);
});

test('行内代码之后仍检查标签、注释和未闭合的公式', async () => {
  const { checkInline } = await import('../../lib/core/format-inline.ts');
  const { makeCtx } = await import('../../lib/core/format-types.ts');
  for (const [text, expected] of [
    ['`a`<b>`x`', 'html-inline'],
    ['`a`$x`b`', 'math-unterminated'],
    ['<a title="<!--">', 'html-comment'],
  ]) {
    const ctx = makeCtx('demo.md');
    checkInline(text, 7, ctx);
    assert.ok(ctx.problems.errors.some(e => e.line === 7 && e.code === expected), text);
  }
});
