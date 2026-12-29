import { RECORD_FIELDS, READER_ROUTES } from '../../lib/core/contracts.ts';
import * as lessonOutline from '../../lib/core/lesson-outline.ts';
import { prerequisiteTitles } from '../../client/src/lesson-contract.js';
import { clientErrors } from '../release/check-client.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { clientInternals } from './fixtures/client_harness.mjs';
import { parseFence, splitCells } from '../../lib/core/format.ts';
import { parseYaml } from '../../lib/core/yaml.ts';
import { indexYaml } from '../../lib/core/yamlpos.ts';
import { TIERS, QUESTION_KINDS } from '../../lib/core/rules.ts';
import { ATTEMPTS_PATH, ANNOTATIONS_PATH, PROGRESS_PATH } from '../../lib/routes/records.ts';
import { LIBRARY_PATH, ASSET_PATH, REFERENCE_PATH } from '../../lib/routes/library.ts';

const client = clientInternals();
test('大纲只共享类型，阅读端按前置顺序显示课名，缺失节点保留 id', () => {
  assert.deepEqual(Object.keys(lessonOutline), [], '前置关系契约应保持纯类型，阅读端无需加载引擎实现');
  const nodes = [
    { id: 'a', title: '变量', prerequisites: [] },
    { id: 'b', title: '函数', prerequisites: ['a'] },
    { id: 'c', title: '递归', prerequisites: ['b', 'missing', 'a'] },
  ];
  assert.equal(prerequisiteTitles(nodes[0], nodes), '无');
  assert.equal(prerequisiteTitles(nodes[2], nodes), '函数、missing、变量');
});

test('实际客户端构建与宿主的词表和记录路径相符', () => {
  assert.deepEqual(client.TIERS, TIERS);
  assert.deepEqual(client.QUESTION_KINDS, QUESTION_KINDS);
  assert.deepEqual([client.ATTEMPTS_ENDPOINT, client.ANNOTATION_ENDPOINT, client.PROGRESS_ENDPOINT,
    client.LIBRARY_ENDPOINT, client.ASSET_ENDPOINT, client.REFERENCE_ENDPOINT],
  [ATTEMPTS_PATH, ANNOTATIONS_PATH, PROGRESS_PATH, LIBRARY_PATH, ASSET_PATH, REFERENCE_PATH]);
});

test('旧作答不补空字段，含竖线的题号与中文、扩展字符保持可逆', () => {
  const before = { 时: '2024-01-01', 选: 0, 对: true };
  assert.deepEqual(client.attemptFromDisk(Object.freeze(before)), {
    at: before.时, chosen: 0, correct: true, self: undefined, reason: undefined, seq: 0, pending: 0,
  });
  assert.equal(client.attemptFromDisk({ 预测: '旧预测' }).prediction, '旧预测');
  assert.equal(client.attemptFromDisk({ 作答: '旧答案' }).text, '旧答案');
  assert.equal(client.attemptQuestionId('node|行列式|A|#1|2'), '行列式|A|#1#2');
  const full = '𠮷'.repeat(8192);
  assert.equal(client.capAnswerText(full + '尾'), full);
  assert.equal(client.routeMessage({ error: '旧宿主提示' }), '旧宿主提示');
  assert.equal(client.routeCode({ error: '旧宿主提示' }), '');
});

test('YAML 数据和行号对照，保留引号内的 #、冒号和流式集合', () => {
  for (const newline of ['\n', '\r\n', '\r']) {
    const text = ['# 说明', 'title: "A: #原文" # 注释', "tags: ['a#b', 'it''s']", 'next: 0'].join(newline);
    const doc = parseYaml(text);
    assert.equal(doc.title, 'A: #原文');
    assert.deepEqual(doc.tags, ['a#b', "it's"]);
    assert.equal(indexYaml(text).at(['next']).line, 4);
  }
});

test('表格切列保护转义、代码与公式中的竖线', () => {
  for (const row of ['| x | y |', '| x | a\\|b |', '| x | `a|b` |', '| x | $|A|$ |', '| x | $P(A|B)$ |', '| x | $\\|v\\|$ |', '| x | `$a|b$` |']) {
    const [table] = client.parseBlocks([row, '|---|---|', '| 1 | 2 |']);
    assert.equal(table.type, 'table');
    assert.deepEqual(table.head, splitCells(row));
  }
});

for (const start of ['```js', '``` js', '  ```js']) {
  test('围栏开头 ' + JSON.stringify(start) + ' 的语言、内容及行号一致', () => {
    const lines = [start, 'const x = 1;', '```'];
    const { block } = parseFence(lines, 0, lines.length, { problems: { add: assert.fail } });
    assert.deepEqual(client.parseBlocks(lines), [{ type: 'code', lang: block.lang, code: block.text, line: block.line }]);
  });
}

test('三类写入逐字段对照，旧记录不强加修订代号', async t => {
  const target = { workspace: 'w', subject: 's', node: 'n' };
  for (const extended of [false, true]) {
    const job = { ...target, lineKey: 's|n', operationId: 'op', expectedVersion: 'v',
      questionId: '题#0', patch: { 选: 0 }, items: [], status: TIERS[0],
      ...(extended ? { quizVersion: 'v1', recordEpoch: 'e1' } : {}) };
    function verify(name, payload) {
      const { request, optional } = RECORD_FIELDS[name];
      assert.deepEqual(Object.keys(payload).sort(), [...request, ...(extended ? optional : [])].sort());
      for (const key of Object.keys(payload)) {
        assert.deepEqual(payload[key], key === 'questions' ? { '题#0': job.patch } : job[key]);
      }
    }
    for (const [name, create] of [['attempts', client.createAttemptWriter], ['annotations', client.createAnnotationWriter]]) {
      let sent;
      create({
        async send(payload) {
          sent = JSON.parse(JSON.stringify(payload));
          return { status: 200, body: { ok: true, version: 'v2' } };
        },
        onApplied() {}, onRefused: assert.fail,
      }).push(job);
      verify(name, sent);
    }
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true, tier: job.status }));
    assert.deepEqual(await client.sendProgressStatus(job), { ok: true, tier: job.status });
    const [url, options] = fetch.mock.calls[0].arguments;
    assert.equal(url, READER_ROUTES.progress.path);
    assert.deepEqual(READER_ROUTES.progress.methods, [options.method]);
    verify('progress', JSON.parse(options.body));
    fetch.mock.restore();
  }
});

test('旧课件的正文锚点、章节和题号不受换行符和 BOM 影响', () => {
  const text = ['---', 'title: "测试"', '---', '## 第一节', '* 旧列表', '1. 编号', '',
    '::: tip 提示', '例子', ':::', '', '$$a+b$$', '::: quiz 练习', ':::'].join('\n');
  const expected = client.parseLesson(text);
  assert.equal(expected.meta.title, '测试');
  assert.deepEqual(expected.blocks.map(b => b.line), [1, 2, 3, 5, 9, 10]);
  assert.equal(expected.blocks.at(-1).quizIndex, 0);
  for (const newline of ['\r', '\r\n', '\n']) {
    assert.deepEqual(client.parseLesson('\ufeff' + text.replaceAll('\n', newline)), expected);
  }
});

test('名称、导入与语法门禁能辨别诊断类型', () => {
  const messages = [2304, 2305, 6133, 1005, 7006, 2339].map(code => 'entry.js(2,1): error TS' + code + ': message');
  assert.deepEqual(clientErrors(messages.join('\r\n')), messages.slice(0, 4));
});
