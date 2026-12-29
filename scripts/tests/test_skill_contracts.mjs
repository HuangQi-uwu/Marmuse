/* 技能正文 ↔ 代码对账：调用面与词表
   ────────────────────────────────────────────────────────────────────────
   校对 DSH 技能点名的原生工具与注册表，以及技能正文与引擎词表。
*/
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { orderNewQuiz } from '../../lib/workspace/quiz-order.ts';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SKILLS_DIR = path.join(ROOT, 'preset', 'skills');
const { STUDY_TOOL_NAMES, QA_TOOL_NAMES } = await import(pathToFileURL(path.join(ROOT, 'lib/tools/index.ts')).href);
const {
  LAYERS, LAYER_RULES, QUESTION_KINDS, QUESTION_KIND_SHAPES, QUESTION_RULES,
} = await import(pathToFileURL(path.join(ROOT, 'lib/core/rules.ts')).href);

const sources = new Map(fs.readdirSync(SKILLS_DIR, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => [entry.name, fs.readFileSync(path.join(SKILLS_DIR, entry.name, 'SKILL.md'), 'utf8')]));

/** 管的五份：教学协议 + 四个角色（evidence-check 与 image-scout 已退役）。 */
const OWNED = ['layered-practice', 'resource-scout',
  'curriculum-designer', 'learning-coach', 'practice-evaluator'];

/** 技能正文里点名的原生工具：**反引号包起来的** `marmuse_*` 才算调用面。 */
function referencedTools(text) {
  return [...new Set([...text.matchAll(/`(marmuse_[a-z_]+)`/g)].map(match => match[1]))];
}

const referenced = new Map([...sources].map(([name, text]) => [name, referencedTools(text)]));
const allReferenced = [...new Set([...referenced.values()].flat())].sort();

test('技能点名的原生工具都在 lib/tools 的注册表里（没有悬空引用）', () => {
  // 两张名字表的**并集**：学习面八条（`STUDY_TOOL_NAMES`）+ 答疑面那条只读工具
  // （`QA_TOOL_NAMES`，只挂答疑预设）。local-qa 那条链上点名它时不该莫名其妙变红——
  // 它确实是注册过的工具，只是不在学习会话的工具面上。
  const registered = new Set([...STUDY_TOOL_NAMES, ...QA_TOOL_NAMES]);
  const unknown = allReferenced.filter(name => !registered.has(name));
  assert.deepEqual(unknown, [],
    `技能里点名了没注册的工具：${unknown}；注册表里只有 ${[...STUDY_TOOL_NAMES, ...QA_TOOL_NAMES].join('、')}`);
  // 两张表各管一摊、不重叠：答疑面那条不许混进学习面那八条
  assert.deepEqual(STUDY_TOOL_NAMES.filter(name => QA_TOOL_NAMES.includes(name)), [],
    '学习面与答疑面的名字表重叠了');
});

test('调用面守卫自身不空转：至少四份技能点名了原生工具', () => {
  const owners = [...referenced].filter(([, names]) => names.length > 0).map(([name]) => name);
  assert.ok(owners.length >= 4, `点名原生工具的技能只有 ${owners.length} 份：${owners}`);
  assert.ok(allReferenced.length >= 3, `点名的工具种类只有 ${allReferenced.length} 种：${allReferenced}`);
});

test('全部技能里都没有引擎脚本命令（调用面统一成原生工具名）', () => {
  const offenders = [];
  for (const [name, text] of sources) {
    for (const match of text.matchAll(/python3[^\n]*/g)) offenders.push(`${name}: ${match[0].trim()}`);
    for (const match of text.matchAll(/<root>\/scripts\/[\w-]+/g)) offenders.push(`${name}: ${match[0]}`);
  }
  assert.deepEqual(offenders, [],
    `技能里还写着引擎脚本命令/路径，应改成原生工具名：\n${offenders.join('\n')}`);
});

test('好样本中的单选题可实际换序，换序后解析与正确选项仍一致', () => {
  const reference = fs.readFileSync(path.join(SKILLS_DIR, 'layered-practice/references/exemplars.md'), 'utf8');
  const examples = [...reference.matchAll(/^### ✅ [^\n]+\s+```json\s+([\s\S]*?)```/gm)]
    .map(match => JSON.parse(match[1])).filter(item => item.kind === '客观题');
  assert.ok(examples.length, '未找到客观题好样本');
  for (const example of examples) {
    const bytes = Buffer.from(JSON.stringify({ example: [example] }));
    const orders = new Set();
    for (let n = 0; n < 8; n++) {
      const { example: [item] } = JSON.parse(orderNewQuiz(bytes, 'sample-' + n).toString('utf8'));
      assert.equal(item.opts[item.ans], example.opts[example.ans]);
      assert.equal(item.why, example.why);
      orders.add(JSON.stringify(item.opts));
    }
    assert.ok(orders.size > 1, '解析或选项可能引用了字母、序号，导致插件跳过换序');
  }
});

test('管的六份技能不再出现旧档位与旧层级词', () => {
  // 旧六档（收成三档）与旧四层名（改成 读懂/改对/查错/造出）都不该再出现在
  // 这些技能里：角色照旧词写，模型就会写出 schema 不认的进度、或在页面里挂 L 标。
  const stale = ['初步理解', '能独立应用', '需要复习', '已通过项目验证',
    'L1 理解', 'L2 改造', 'L3 排错', 'L4 应用', '评估题', '课型限层级'];
  const offenders = [];
  for (const name of OWNED) {
    for (const word of stale) {
      if (sources.get(name).includes(word)) offenders.push(`${name}: ${word}`);
    }
  }
  assert.deepEqual(offenders, [], `旧词表残留在技能里：${offenders.join('、')}`);
});

test('layered-practice 的四层与三种题型与代码词表逐字对齐', () => {
  const text = sources.get('layered-practice');
  assert.ok(text, '技能目录里没有 layered-practice');
  for (const layer of LAYERS) {
    assert.ok(text.includes(`**${layer}**`), `layered-practice 少了四层里的「${layer}」`);
    assert.ok(text.includes(LAYER_RULES[layer].display),
      `layered-practice 的「${layer}」通过标准与 LAYER_RULES 不一致：${LAYER_RULES[layer].display}`);
  }
  for (const kind of QUESTION_KINDS) {
    assert.ok(text.includes(`**${kind}**`), `layered-practice 少了三种题型里的「${kind}」`);
    for (const field of QUESTION_KIND_SHAPES[kind].required) {
      assert.ok(text.includes(field), `「${kind}」的必备字段 ${field} 没写进 layered-practice`);
    }
    for (const layer of QUESTION_RULES[kind].layers) {
      assert.ok(new RegExp(`\\*\\*${kind}\\*\\*[^\\n]*${layer}`).test(text),
        `layered-practice 里「${kind}」没有标出它服务「${layer}」`);
    }
  }
  const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'question.schema.json'), 'utf8'));
  assert.deepEqual(schema.properties.kind.enum, [...QUESTION_KINDS],
    'schema 的 kind.enum 与 rules.ts 的 QUESTION_KINDS 分叉了');
});
