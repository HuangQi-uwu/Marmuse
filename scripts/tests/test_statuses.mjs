/* 进度词表与大纲、阅读端、进度文件保持一致。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { TIERS as readerTiers, QUESTION_KINDS as readerKinds } from '../../client/src/contract.js';
import { TIERS, toTier, isTier, QUESTION_KINDS } from '../../lib/core/rules.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const schema = name => JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', name), 'utf8'));

test('三档词表就是 schemas/progress.schema.json 的 enum，顺序也逐字相同', () => {
  const progress = schema('progress.schema.json');
  const statuses = progress.properties.nodes.additionalProperties.properties.status.enum;
  assert.deepEqual(statuses, [...TIERS]);
  assert.deepEqual([...TIERS], ['未开始', '学习中', '已学完'], '规格 §5.2 的写侧只有三档');
});

test('大纲和进度共用三档，旧状态拒绝读取', () => {
  assert.deepEqual(schema('curriculum.schema.json').properties.nodes.items.properties.status.enum, TIERS);
  for (const stale of ['初步理解', '能独立应用', '需要复习', '已通过项目验证']) {
    assert.equal(isTier(stale), false);
    assert.throws(() => toTier(stale), /status/);
  }
});

test('每个写侧取值都被接住（schema 加词而代码没跟上，这里就红）', () => {
  const progress = schema('progress.schema.json');
  for (const value of progress.properties.nodes.additionalProperties.properties.status.enum) {
    assert.equal(isTier(value), true, `${value} 是 schema 认的写侧取值，代码侧却不当它是三档`);
    assert.equal(toTier(value), value);
  }
});

test('课型与题型词表也与 schema 逐字对齐', () => {
  const curriculum = schema('curriculum.schema.json');
  const kinds = curriculum.properties.nodes.items.properties.kind.enum;
  assert.deepEqual([...new Set(kinds)].sort(), [...kinds].sort(), '课型词表不该有重复');
  const question = schema('question.schema.json');
  assert.deepEqual(question.properties.kind.enum, [...QUESTION_KINDS],
    '题型的唯一写侧词表是 rules.ts 的 QUESTION_KINDS，schema 的 enum 必须与它相同');
});

test('阅读端的三档与规则层一致', () => {
  assert.deepEqual(readerTiers, [...TIERS]);
  assert.deepEqual(readerKinds, [...QUESTION_KINDS]);
});
