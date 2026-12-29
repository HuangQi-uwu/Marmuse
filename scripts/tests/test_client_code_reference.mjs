import test from 'node:test';
import assert from 'node:assert/strict';
import { clientInternals } from './fixtures/client_harness.mjs';
const { codeTermRanges, codeReferenceFor, parseLesson } = clientInternals();

test('阅读端切 `::: code` 的原文与应用侧同一条：围栏里的 ::: 不算收尾', () => {
  // 这一条钉的是**两套解析器的口径一致**：代码块贴的正文本身就常是一段围栏（Markdown 例子），
  // 里面出现单独的 `:::` 时，应用侧的 parseDirective 会跳过去（围栏态里不判收尾）。
  // 阅读端不跟着跳的话，同一条内容校验器放行、课件页却被切短——静默丢内容。
  const lesson = parseLesson([
    '## 一节', '',
    '::: code markdown',
    'caption: 把指令块本身当例子贴出来',
    '',
    '```markdown', '::: tip 提示', ':::', '```',
    ':::', '',
  ].join('\n'));
  const block = lesson.sections.flatMap((section) => section.blocks)
    .find((one) => one.type === 'code' && one.caption);
  assert.ok(block, '::: code 块没有解析出来');
  assert.equal(block.code, '```markdown\n::: tip 提示\n:::\n```', JSON.stringify(block.code));
  assert.equal(block.caption, '把指令块本身当例子贴出来');
});

test('代码解释只匹配完整名称，保留多次出现的位置', () => {
  assert.deepEqual(codeTermRanges('models models2 my_models models', 'models'), [[0, 6], [25, 31]]);
  assert.deepEqual(codeTermRanges('模型 模型库', '模型'), [[0, 2]]);
  assert.deepEqual(codeTermRanges('anything', ''), []);
});
test('支持带括号的方法名、点号路径与带符号的参数', () => {
  assert.deepEqual(codeTermRanges('client.query_points(q)', 'query_points()'), [[7, 19]]);
  assert.deepEqual(codeTermRanges('result.points[0]', 'result.points'), [[0, 13]]);
  assert.deepEqual(codeTermRanges('limit=2, limit=20', 'limit=2'), [[0, 7]]);
});
test('从同小节的已有示例中选最近的匹配，跳过终端与 Shell 命令块', () => {
  const old = { type: 'code', line: 2, lang: 'py', code: 'models.VectorParams()' };
  const near = { type: 'code', line: 8, lang: 'py', code: 'models.PointStruct()\nmodels.PointStruct()' };
  const output = { type: 'code', line: 12, lang: 'term', code: 'models output' };
  const found = codeReferenceFor([old, near, output], 'models');
  assert.equal(found.block, near);
  for (const lang of ['sh', 'bash', 'shell', 'powershell', 'BASH']) {
    assert.equal(codeReferenceFor([{ ...output, lang }], 'models'), null);
  }
  assert.deepEqual(found.hits, [0, 1]);
  assert.equal(codeReferenceFor([old], 'model'), null);
  assert.equal(codeReferenceFor([], 'models'), null);
});
