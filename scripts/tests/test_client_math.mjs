/* 公式排版· **阅读端这一半**：题库字段接上同一个排版器、降级态可读、只接数学式
   ────────────────────────────────────────────────────────────────────────
   这一张套件在 Node 里跑**真的 .build/dsh/client.js**（`fixtures/client_harness.mjs`），React 是桩：
   没有 DOM、`useEffect` 不执行。所以这里断言的是「页面里会长成什么元素树」，不是排版结果——
   排版结果与按需加载在 `scripts/tests/browser/math_test.mjs`（真 Chrome）里验。

   三条判据（都对着一句规格）：
     · **题库字段走同一个排版器**：题干 / 选项 / 解析 / 参考答案 / 判分要点里的 `$…$` 出来的是
       `MathSpan`（同一个组件，正文那条路也是它）——不是把 TeX 原文塞进 <p>；
     · **只接数学式**：题库字段里的 `**粗体**`、`` `代码` ``、`[链接](…)` 保持字面量。
       这些输入保留原有解析行为；
     · **降级可读**：引擎没到位时元素里是 TeX 原文（不是空白），失败时多一句人话。
       「没收尾的 `$`」不在这里报——那是内容层的确定性错误（`lib/core/format.ts` 带行号拦下）。
   ──────────────────────────────────────────────────────────────────────── */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  clientInternals, findByProp, renderWithState, resetHookState, setHookState, viewText,
} from './fixtures/client_harness.mjs';
// 从 lib/workspace/math.ts 读取 KaTeX 资源清单，避免复制路径常量。
import {
  MATH_CSS, MATH_ENDPOINT as HOST_MATH_ENDPOINT, MATH_JS,
} from '../../lib/workspace/math.ts';


const internals = clientInternals();

test('SVG 课件用图片显示，兼容省略命名空间和自闭合写法', () => {
  for (const source of ['<svg viewBox="0 0 4 2"/>', '<svg><text>中文 &amp; #1</text></svg>']) {
    const block = internals.makeDirective('svg', '', ['alt: 示意图', source]);
    const figure = internals.Block({ block, ctx: {} });
    const [img] = findByProp(figure, 'className', 'mm-figure__svg');
    assert.equal(img.type, 'img');
    assert.equal(img.props.alt, '示意图');
    assert.match(img.props.src, /^data:image\/svg\+xml;charset=utf-8,/);
    assert.equal(decodeURIComponent(img.props.src.split(',')[1]),
      source.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'));
  }
});

const { MathSpan, mathNodes, mathParagraphs, mathSource, MATH_ENDPOINT, Question, SubjectiveBody } = internals;

/** 元素树里所有 `type === MathSpan` 的节点（连同它们的 props）。 */
function mathSpans(node, found = []) {
  if (node === null || node === undefined || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    for (const item of node) mathSpans(item, found);
    return found;
  }
  if (node.type === MathSpan) found.push(node);
  if ('children' in node) mathSpans(node.children, found);
  if (node.props && node.props.children !== undefined) mathSpans(node.props.children, found);
  return found;
}

/** 一次 `MathSpan` 渲染（桩里 useEffect 不跑，所以能单独驱动 state）。 */
function renderMath(props, state = []) {
  setHookState(state);
  try {
    return MathSpan(props);
  } finally {
    resetHookState();
  }
}

test('降级态：引擎没到位时元素里是 TeX 原文，不是空白', () => {
  const inline = renderMath({ tex: 'a^2 + b^2 = c^2' });
  assert.equal(inline.type, 'span');
  assert.equal(inline.props.className, 'mm-math');
  assert.equal(viewText(inline).trim(), 'a^2 + b^2 = c^2');

  const block = renderMath({ tex: 'E = mc^2', block: true });
  assert.equal(block.type, 'div');
  assert.equal(block.props.className, 'mm-math-block', '块级的类名是契约（CSS 与套件都按它找）');
  assert.equal(viewText(block).trim(), 'E = mc^2');

  const longInline = renderMath({ tex: 'T(\\beta_j) = a_{1j}\\beta_1 + \\cdots + a_{nj}\\beta_n' });
  assert.equal(longInline.type, 'span');
  assert.equal(longInline.props.className, 'mm-math mm-math--wrap', '较长行内公式应带折行修饰类，避免撑宽窄栏或拉断两端对齐');
});

test('排版成功：KaTeX 的输出原样进容器，TeX 原文让位', () => {
  const html = '<span class="katex"><span class="katex-mathml">…</span></span>';
  const node = renderMath({ tex: 'E = mc^2', block: true }, [{ html, error: null }]);
  assert.equal(node.type, 'div');
  assert.equal(node.props.className, 'mm-math-block');
  assert.deepEqual(node.props.dangerouslySetInnerHTML, { __html: html });
  assert.equal(node.children, undefined, '排版结果在容器里，TeX 原文不该同时留着');
});

test('排版失败：TeX 原文还在，后面跟一句能照着排查的错', () => {
  const node = renderMath({ tex: '\\frac{1}', block: false }, [{ html: null, error: "KaTeX parse error: Expected '}', got 'EOF'" }]);
  assert.equal(node.props.className, 'mm-math');
  const text = viewText(node);
  assert.ok(text.startsWith('\\frac{1}'), `TeX 原文要留着（读到的一半也比空白强）：${text}`);
  assert.match(text, /公式没排出来：KaTeX parse error/);
  const bad = findByProp(node, 'className', 'mm-math__bad');
  assert.equal(bad.length, 1, '那句错要有自己的类名（样式与套件都按它找）');
  assert.equal(bad[0].props.role, 'status', '它是给学生看的状态，不是纯装饰');
});

test('同步排版缓存：引擎已就绪时同公式复用渲染结果，不重复调用 renderToString', () => {
  let calls = 0;
  const engine = {
    renderToString(src, opts) {
      calls += 1;
      return `<span class="katex" data-display="${opts.displayMode ? '1' : '0'}">${src}</span>`;
    },
    render() {},
  };
  const first = internals.renderMathWith(engine, 'x^2', false);
  const second = internals.renderMathWith(engine, 'x^2', false);
  const block = internals.renderMathWith(engine, 'x^2', true);
  assert.equal(calls, 2, '同源码同模式命中缓存，块级与行内分开缓存');
  assert.equal(first.html, second.html);
  assert.match(first.html, /data-display="0"/);
  assert.match(block.html, /data-display="1"/);
});

test('题库字段只接数学式：粗体 / 反引号 / 链接保持字面量', () => {
  const source = '解 **这个** `x` 见 [文档](https://example.com)，公式 $x^2 = 4$ 在这里';
  const nodes = mathNodes(source, 'k');
  const spans = mathSpans(nodes);
  assert.equal(spans.length, 1, '只有数学式那一段该变成元素');
  assert.equal(spans[0].props.tex, 'x^2 = 4');
  assert.equal(spans[0].props.block, undefined);
  // 剩下的都是**字面量**：粗体、反引号、链接一个都没被解析
  const text = nodes.filter((node) => typeof node === 'string').join('');
  assert.ok(text.includes('**这个**'), '粗体不该被解析（那是行为变化）');
  assert.ok(text.includes('`x`'), '反引号不该被解析');
  assert.ok(text.includes('[文档](https://example.com)'), '链接不该被解析');
  assert.equal(nodes.some((node) => node && node.type === 'strong'), false);
});

test('题库字段也认块级 $$…$$（同一个排版器，不是第二套判据）', () => {
  const nodes = mathNodes('推导如下 $$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$ 完', 'k');
  const spans = mathSpans(nodes);
  assert.equal(spans.length, 1);
  assert.equal(spans[0].props.block, true);
  assert.equal(spans[0].props.tex, '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}');
});

test('题干、选项、解析里的公式都走 MathSpan', () => {
  const item = {
    kind: '客观题',
    q: '方程 $x^2 = 4$ 有几个实根？',
    opts: ['$x = 2$ 一个', '$x = \\pm 2$ 两个', '一个都没有'],
    ans: 1,
    why: '因为 $x^2 = 4$ 有两个根。',
  };
  const node = Question({
    item, index: 0, node: { id: 'n' }, subject: 'demo', stateKey: 'demo|n|0',
    attempts: new Map([['demo|n|0', { chosen: 1, correct: true }]]), record: () => {},
  });
  const spans = mathSpans(node);
  const tex = spans.map((span) => span.props.tex).sort();
  assert.deepEqual(tex, ['x = 2', 'x = \\pm 2', 'x^2 = 4', 'x^2 = 4'],
    `题干/选项/解析里的四处数学式都要排版，实际 ${JSON.stringify(tex)}`);
  // 题干那一段必须在题目文本里，解析那一段在判分块里（两块各一处，不重复）
  const ask = findByProp(node, 'className', 'mm-q__text');
  assert.equal(ask.length, 1);
  assert.equal(mathSpans(ask[0]).length, 1, '题干一处');
  const why = findByProp(node, 'className', 'mm-why');
  assert.equal(why.length, 1);
  assert.equal(mathSpans(why[0]).length, 1, '解析一处');
});

test('参考答案与判分要点（主观题）里的公式同样排版', () => {
  const node = SubjectiveBody({
    item: { answer: '先写成 $Ax = b$，再消元。', criteria: '能写出 $Ax = b$ 就算对' },
    kind: '开放题', open: true, setOpen: () => {}, self: null, onSelf: () => {}, lab: null,
  });
  const spans = mathSpans(node);
  assert.deepEqual(spans.map((span) => span.props.tex), ['Ax = b', 'Ax = b']);
  const refs = findByProp(node, 'className', 'mm-ref');
  assert.equal(refs.length, 2, '参考答案与判分要点两块都要在');
});

test('资源位置：默认使用服务端资源路由', () => {
  // 三个期望值全部来自 `lib/workspace/math.ts`：前缀、样式表名、引擎名。
  // 这套件是「阅读端拼出来的地址 = 服务端真的投送的那几个」这条契约的 Node 侧判据，
  // 所以它必须在**改真源时变红**——两边各写一份字面量就不是断言，是复读。
  const source = mathSource();
  assert.equal(source.css, `${HOST_MATH_ENDPOINT}/${MATH_CSS}`);
  assert.equal(source.js, `${HOST_MATH_ENDPOINT}/${MATH_JS}`);
  assert.equal(MATH_ENDPOINT, HOST_MATH_ENDPOINT,
    '这个常量必须与 lib/workspace/math.ts 的 MATH_ENDPOINT 逐字一致');
});

test('按需加载的判据在组件里：没有数学式就没有 MathSpan（也就没有请求）', () => {
  // 正文里没有 `$…$`：inlineNodes 一个 MathSpan 都不产（这里是它的同一条判据在多行文本上的样子）
  for (const text of ['这一段一个公式都没有。', '价格写成 \\$5 不算公式。', '代码 `$HOME` 不算公式。']) {
    assert.equal(mathSpans(mathNodes(text, 'k')).length, 0, text);
  }
  // 有公式：一个（无论它出现在正文还是题面——两条路都走同一个组件）
  assert.equal(mathSpans(mathNodes('这里 $x$ 有一个', 'k')).length, 1);
});

test('渲染整份文本时不会把渲染函数当纯文本用（viewText 走一遍不炸）', () => {
  const node = renderMath({ tex: 'x^2' });
  assert.equal(typeof viewText(node), 'string');
  assert.equal(viewText(null), '');
});

test('题库字段：围栏里的 $ 不配对，\\$ 是字面美元号', () => {
  // 题面里贴 shell：一行两个以上 $，围栏内一律逐字保留（与正文 format.ts:693 同口径）
  const fenced = [
    '跑这一段：',
    '',
    '```sh',
    'for f in $(ls); do if [ -f "$f"]; then echo "处理 $f"; fi; done',
    '```',
    '',
    '它处理了几份？',
  ].join('\n');
  const nodes = mathParagraphs(fenced, 'q');
  assert.equal(mathSpans(nodes).length, 0, '围栏里的 $ 不许配对成公式');
  const rendered = nodes.map((node) => String(
    Array.isArray(node.children) ? node.children.join('') : node.children,
  )).join('|');
  assert.ok(rendered.includes('for f in $(ls); do if [ -f "$f"]; then echo "处理 $f"; fi; done'),
    '围栏内的代码行原样保留');

  // 围栏外仍是同一条判据：公式照排
  assert.equal(mathSpans(mathParagraphs('方程 $x^2 = 4$ 有几个根？', 't')).length, 1);

  // `\$` 与正文同口径：字面美元号，不参与配对
  const escaped = mathNodes(String.raw`价格是 \$5 与 \$10。`, 'p');
  assert.equal(mathSpans(escaped).length, 0);
  assert.equal(escaped.join(''), '价格是 $5 与 $10。');
});

test('连续两行单行块级公式 $$…$$ 各自解析为独立 math 块，不合并吞入中间 $$', () => {
  const blocks = internals.parseBlocks([
    '前面一段说明：',
    '$$AC\\to 12,\\quad AD\\to 13,$$',
    '$$BC\\to 42,\\quad BD\\to 43.$$',
    '后面一段结论。',
  ], 0);
  assert.equal(blocks.length, 4);
  assert.equal(blocks[0].type, 'para');
  assert.equal(blocks[1].type, 'math');
  assert.equal(blocks[1].tex, 'AC\\to 12,\\quad AD\\to 13,');
  assert.equal(blocks[2].type, 'math');
  assert.equal(blocks[2].tex, 'BC\\to 42,\\quad BD\\to 43.');
  assert.equal(blocks[3].type, 'para');

  // 多行紧凑块级公式 `$$\begin{aligned}...\end{aligned}$$` 紧接在正文后同样独立成 math 块
  const multi = internals.parseBlocks([
    '原式变成',
    '$$\\begin{aligned}',
    'x_1^2 + 2x_1x_2 &= (x_1+x_2)^2 - x_2^2',
    '\\end{aligned}$$',
    '下面继续。',
  ], 0);
  assert.equal(multi.length, 3);
  assert.equal(multi[0].type, 'para');
  assert.equal(multi[0].text, '原式变成');
  assert.equal(multi[1].type, 'math');
  assert.equal(multi[1].tex, '\\begin{aligned}\nx_1^2 + 2x_1x_2 &= (x_1+x_2)^2 - x_2^2\n\\end{aligned}');
  assert.equal(multi[2].type, 'para');
  assert.equal(multi[2].text, '下面继续。');

  // 以 `##` 开头的课件不生成空壳同名 sec-0；首个 `##` 前真有导语段落时才保留前置节
  const directH2 = internals.parseLesson('---\ntitle: 管理与修复\ngoal: g\n---\n\n## 管理\n\n正文一。\n\n## 修复\n\n正文二。');
  assert.deepEqual(directH2.sections.map((s) => [s.id, s.title]), [['sec-0', '管理'], ['sec-1', '修复']]);

  const withLead = internals.parseLesson('---\ntitle: 导语课\ngoal: g\n---\n\n导语一段。\n\n## 小节\n\n正文。');
  assert.deepEqual(withLead.sections.map((s) => [s.id, s.title]), [['sec-0', '导语课'], ['sec-1', '小节']]);
});

test('粗体与链接内的行内公式递归渲染为 MathSpan（不再原样露出 $）', () => {
  const bold = internals.inlineNodes('**基例 $n=1$。** 单顶点的树没有边。', 'b');
  const boldSpans = mathSpans(bold);
  assert.equal(boldSpans.length, 1);
  assert.equal(boldSpans[0].props.tex, 'n=1');

  const linked = internals.inlineNodes('参见 [性质 $P(k)$](https://example.com)', 'l');
  const linkSpans = mathSpans(linked);
  assert.equal(linkSpans.length, 1);
  assert.equal(linkSpans[0].props.tex, 'P(k)');
});

test('正文 inlineNodes 正确处理字面 \\$ 转义、*斜体*（含嵌套公式）且行内代码内原样保留', () => {
  const escaped = internals.inlineNodes('花了 \\$5 和 \\$10，代码 `\\$HOME` 不变。', 'esc');
  assert.equal(mathSpans(escaped).length, 0, '两个 \\$ 不得误配成行内公式');
  assert.equal(escaped.filter((n) => typeof n === 'string').join(''), '花了 $5 和 $10，代码  不变。');
  const codes = escaped.filter((n) => n && typeof n === 'object' && n.type === 'code');
  assert.equal(codes.length, 1);
  assert.equal(viewText(codes[0]), '\\$HOME');

  const italic = internals.inlineNodes('注意 *斜体* 与 *$x$*，而 10 * 20 不应斜体。', 'em');
  const ems = italic.filter((n) => n && typeof n === 'object' && n.type === 'em');
  assert.equal(ems.length, 2);
  assert.equal(viewText(ems[0]), '斜体');
  assert.equal(mathSpans(ems[1]).length, 1);
  assert.equal(mathSpans(ems[1])[0].props.tex, 'x');
});

test('阅读端表格切分保护行内公式与反引号内的竖线（$|x|$、$\\|v\\|$、`a | b` 不劈列）', () => {
  const lines = [
    '| 含义 | 写法 | 说明 |',
    '| --- | --- | --- |',
    '| 绝对值 | $|x|$ 与 $\\|v\\|$ | 条件概率 $P(A|B)$ |',
    '| 管道 | `a | b` | 字面竖线 \\| |',
  ];
  const blocks = internals.parseBlocks(lines);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'table');
  assert.deepEqual(blocks[0].head, ['含义', '写法', '说明']);
  assert.deepEqual(blocks[0].rows[0], ['绝对值', '$|x|$ 与 $\\|v\\|$', '条件概率 $P(A|B)$']);
  assert.deepEqual(blocks[0].rows[1], ['管道', '`a | b`', '字面竖线 |']);
});

test('injectStyles：同名 <style> 已存在时覆盖更新内容，避免热更后旧 CSS 残留', async () => {
  const { injectStyles } = await import('../../client/src/styles.js');
  const existing = { textContent: '.old {}' };
  const prevDoc = globalThis.document;
  globalThis.document = {
    querySelector: (sel) => (sel === 'style[data-plugin-css="test-css"]' ? existing : null),
    createElement: () => { throw new Error('不应新建重复 style 标签'); },
    head: { appendChild: () => {} },
  };
  try {
    injectStyles('.new {}', 'test-css');
    assert.equal(existing.textContent, '.new {}');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('行内上下标、含乘号的粗体与链接协议', () => {
  const nodes = internals.inlineNodes('O(n^2^) a~n~ **O(n * m)** [无效](custom:example)', 'mixed');
  assert.deepEqual(nodes.filter(n => n?.type).map(n => n.type), ['sup', 'sub', 'strong']);
  assert.equal(viewText(nodes.find(n => n.type === 'strong')), 'O(n * m)');
});

test('题库解答富文本 quizRichBlocks：支持多段、无序/有序列表、加粗、行内代码、围栏代码与块级公式', () => {
  const sample = [
    '**结论**：发送上限取 `min(cwnd, rwnd)`。',
    '',
    '- 错选 `rwnd`：忽略链路拥塞。',
    '- 错选两者之和：两个上限不能相加，见 $c + r$。',
    '',
    '1. 先算 $x = 2$',
    '2. 再验证边界',
    '',
    '```sh',
    'echo "$HOME" "$USER"',
    '```',
    '',
    '$$a^2 + b^2 = c^2$$',
  ].join('\n');
  const blocks = internals.quizRichBlocks(sample, 'why');
  assert.deepEqual(blocks.map(b => b.type), ['p', 'ul', 'ol', 'pre', MathSpan]);
  assert.equal(blocks[1].props.className, 'mm-q-list');
  assert.equal(blocks[1].children.length, 2);
  assert.equal(blocks[2].children.length, 2);
  assert.equal(blocks[3].props.className, 'mm-q-code');
  assert.equal(mathSpans(blocks[3]).length, 0, '代码块内的 $ 不应被解析成公式');
  assert.equal(viewText(blocks[3]), 'echo "$HOME" "$USER"');
  assert.equal(blocks[4].props.block, true);
  assert.equal(blocks[4].props.tex, 'a^2 + b^2 = c^2');
  assert.equal(mathSpans(blocks).length, 3, '列表两处行内公式 + 末尾一处块级公式');

  // Question 解析区直接挂多段 + 列表，不再把整段塞进单 <p>
  const qNode = Question({
    item: {
      kind: '客观题',
      q: '运行 `f()` 返回什么？',
      opts: ['返回 `1`', '返回 `2`'],
      ans: 0,
      why: '**结论**：返回 `1`。\n\n- 错选 `2`：忽略了初始值。',
    },
    index: 0, node: { id: 'n' }, subject: 'demo', stateKey: 'demo|n|0',
    attempts: new Map([['demo|n|0', { chosen: 0, correct: true }]]), record: () => {},
  });
  const [whyBox] = findByProp(qNode, 'className', 'mm-why');
  const whyLists = findByProp(whyBox, 'className', 'mm-q-list');
  assert.equal(whyLists.length, 1, '客观题解析里的列表应渲染为 .mm-q-list');
  const whyText = viewText(whyBox);
  assert.ok(!whyText.includes('`'), `反引号应转为 <code> 而不是原样露出：${whyText}`);
  assert.ok(whyText.includes('返回') && whyText.includes('1'), `行内代码文本应保留：${whyText}`);
});
