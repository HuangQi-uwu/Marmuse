import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { parseGlossary, parseGlossaryDelta, mergeGlossaryEntries } from '../../lib/core/glossary.ts';
import { glossaryHash, mergeSubjectGlossary, mutateSubjectGlossary } from '../../lib/workspace/glossary.ts';
import { fileURLToPath } from 'node:url';
import { ACCUMULATION_SECTION, MEMORY_SECTIONS, readMemory, readMemoryFile } from '../../lib/core/memory.ts';
import { parseYaml } from '../../lib/core/yaml.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

test('共享记忆只接受积累节，保留键、内容和行号', () => {
  const text = ['# 说明', '积累:', '  shell: 先检查路径。', '  - 复验散列。', ''].join('\n');
  const view = readMemoryFile('shared', text);
  assert.deepEqual(view.sections.map(section => section.heading), [ACCUMULATION_SECTION]);
  assert.deepEqual(view.missing, []);
  assert.deepEqual(view.unknown, []);
  assert.equal(view.empty, false);
  assert.deepEqual(view.accumulations.map(({ key, content, line }) => [key, content, line]), [
    ['shell', '先检查路径。', 3], ['', '复验散列。', 4],
  ]);
  assert.equal(readMemory({ shared: text }).accumulations.length, 2);
});

test('画像节明确拒绝，原文不做投影或转换', () => {
  const text = '我是谁:\n  现有技能: 终端\n\n积累:\n  shell: 先检查路径。\n';
  assert.throws(() => readMemoryFile('shared', text), /MEMORY\.yaml:1 画像节「我是谁」已退役/);
});

test('科目记忆只有积累，空骨架和缺节状态可识别', () => {
  const template = fs.readFileSync(path.join(ROOT, 'templates', 'subject-MEMORY.yaml'), 'utf8');
  const view = readMemoryFile('subject', template);
  assert.deepEqual(view.sections.map(section => section.heading), [...MEMORY_SECTIONS.subject]);
  assert.equal(view.empty, true);
  assert.deepEqual(view.accumulations, []);
  assert.deepEqual(readMemory({ subject: template }).accumulations, []);
  const missing = readMemoryFile('subject', '# empty\n');
  assert.deepEqual(missing.missing, [ACCUMULATION_SECTION]);
});

test('YAML 解析仍拒绝未加引号的指示符积累值', () => {
  assert.deepEqual(parseYaml('积累:\n  习惯: "**先动手**再补理论"\n'), { 积累: { 习惯: '**先动手**再补理论' } });
  assert.throws(() => parseYaml('积累:\n  习惯: **先动手**再补理论\n'), /别名/);
});

test('缺文件、扩展节、引号键、注释和多行积累分开处理', () => {
  const empty = readMemory();
  assert.equal(empty.empty, true);
  assert.equal(empty.shared.present, false);
  assert.deepEqual(empty.shared.missing, ['积累']);
  assert.equal('injectable' in empty, false);
  const shared = ['\uFEFF"积累":', '  "命令":', '    - 先读配置', '    - 核对路径', '  空: null',
    '  备注: |-', '    第一行', '    第二行', '# 注释', '其他:', '  扩展: 事实'].join('\r\n');
  const report = readMemory({ shared, subject: '积累:\n  先看例题。\n' });
  assert.deepEqual(report.shared.unknown, ['其他']);
  assert.deepEqual(report.accumulations.map(e => [e.from, e.key, e.content]), [
    ['shared', '命令', '先读配置\n核对路径'], ['shared', '备注', '第一行\n第二行'], ['subject', '', '先看例题。'],
  ]);
  assert.equal(report.shared.sections[0].text.includes('# 注释'), false);
  assert.equal(readMemoryFile('shared', '积累:\n  # 注释').empty, true);
  for (const name of ['我是谁', '教学偏好', '学习习惯']) {
    assert.throws(() => readMemoryFile('subject', '积累:\n"' + name + '": {}\n'), /yaml:2.*已退役/);
  }
});

test('术语表支持中英双语、_From_ 与 _Source_ 解析、静默忽略历史 _Avoid_ 及阅读端增删改', (t) => {
  const initial = [
    '# 线性代数 Glossary',
    '',
    '## 术语',
    '',
    '**特征值**:',
    '满足 $Av=\\lambda v$ 且 $v\\neq 0$ 的标量 $\\lambda$。',
    '_Avoid_: 旧避讳项应静默忽略',
    '',
  ].join('\n');
  const delta = parseGlossaryDelta(JSON.stringify([
    { term: '特征值（Eigenvalue）', def: '另一句定义不应覆盖原定义', avoid: '历史兼容字段应忽略', source: '同济线代' },
    { term: '秩一矩阵（Rank-One Matrix）', def: '秩为 1 的矩阵，可写为外积 $uv^T$。', source: '本课正文' },
  ]));
  assert.equal(delta.ok, true);
  const merged = mergeGlossaryEntries(initial, '线性代数', delta.terms, 'eig.intro');
  assert.equal(merged.added, 1);
  assert.equal(merged.enriched, 1);
  assert.doesNotMatch(merged.markdown, /_Avoid_:/, '写回的术语表不再输出 _Avoid_ 行');
  const groups = parseGlossary(merged.markdown);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].terms.length, 2);
  assert.equal(groups[0].terms[0].term, '特征值（Eigenvalue）', '开课纯中文词头可温和补全中英对照');
  assert.match(groups[0].terms[0].def, /满足 \$Av=\\lambda v\$/, '已有定义不得被覆盖');
  assert.equal('avoid' in groups[0].terms[0], false);
  assert.equal(groups[0].terms[0].node, 'eig.intro');
  assert.equal(groups[0].terms[0].source, '同济线代');
  assert.equal(groups[0].terms[1].term, '秩一矩阵（Rank-One Matrix）');
  assert.equal(groups[0].terms[1].node, 'eig.intro');

  // 盘上安全合并 + 阅读端增删改乐观锁校验
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-glossary-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const subjectDir = path.join(root, '.learning', 'subjects', 'la');
  fs.mkdirSync(subjectDir, { recursive: true });
  const initRes = mergeSubjectGlossary(subjectDir, '线性代数', 'eig.intro', JSON.stringify([
    { term: '特征多项式', def: '矩阵 $\\lambda E - A$ 的行列式。', source: '本课正文' },
  ]));
  assert.equal(initRes.added, 1);
  const v1 = glossaryHash(fs.readFileSync(path.join(subjectDir, 'GLOSSARY.md'), 'utf8'));
  assert.throws(() => mutateSubjectGlossary(root, 'la', {
    action: 'save', term: '新词', def: '定义', expectedVersion: 'stale',
  }), /术语表已变化/);
  const saved = mutateSubjectGlossary(root, 'la', {
    action: 'save',
    originalTerm: '特征多项式',
    term: '特征多项式（Characteristic Polynomial）',
    def: '定义为 $p(\\lambda)=\\det(\\lambda E - A)$。',
    source: '手改校验',
    expectedVersion: v1,
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.glossary[0].terms[0].node, 'eig.intro', '编辑术语保留原有出处节点');
  const deleted = mutateSubjectGlossary(root, 'la', {
    action: 'delete',
    term: '特征多项式（Characteristic Polynomial）',
    expectedVersion: saved.version,
  });
  assert.equal(deleted.ok, true);
  assert.equal(deleted.glossary[0].terms.length, 0);
});
