/* 技能与提示词结构与契约守卫
   ────────────────────────────────────────────────────────────────────────
   替代旧版锁死具体中文短语的脆弱断言，聚焦四类关键的结构与工程契约：
     1. 运行时零注释与文档归档：preset/skills/** 全部 Markdown 不含 HTML 注释，
        设计背景统一归档于 docs/设计/技能体系设计说明.md；
     2. 统一骨架与渐进披露：协议/规范型与子代理角色型技能各自遵守统一分节骨架，
        总控学习模式顶层保持精简并显式路由全部插件触发协议；
     3. 全量引用可解析：所有相对链接与 <root>/(docs|templates|schemas)/... 引用均指向真实文件，
        且运行时引用的 <root>/docs/... 均在随包分发清单 RUNTIME_DOC_MARKDOWN 内，无孤儿参考文件；
     4. 契约自洽与防回流：rule-owners.json 自洽、全技能（含 references）无退役说法、
        旧课程迁移器、.py 扩展名或 python3 命令，资源清单与七入口参考结构完整。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { RUNTIME_DOC_MARKDOWN } from '../../lib/workspace/docs-payload.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SKILLS_DIR = path.join(ROOT, 'preset', 'skills');

const PROTOCOL_SKILLS = [
  'learning-system',
  'lesson-design',
  'layered-practice',
  'record-keeping',
  'local-qa',
];

const ROLE_SKILLS = [
  'curriculum-designer',
  'learning-coach',
  'practice-evaluator',
  'resource-scout',
  'repair-agent',
];

const SKILL_TEXT = new Map(fs.readdirSync(SKILLS_DIR, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => [entry.name, fs.readFileSync(path.join(SKILLS_DIR, entry.name, 'SKILL.md'), 'utf8')]));

/** 递归列出 preset/skills/ 下全部 Markdown 文件（返回相对仓库根的 posix 路径）。 */
function allSkillMarkdownFiles() {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.md')) {
        found.push(path.relative(ROOT, full).split(path.sep).join('/'));
      }
    }
  };
  walk(SKILLS_DIR);
  return found.sort();
}

const ALL_SKILL_DOCS = new Map(
  allSkillMarkdownFiles().map(rel => [rel, fs.readFileSync(path.join(ROOT, rel), 'utf8')]),
);

const owners = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'tests', 'rule-owners.json'), 'utf8'));
const REACHES = owners.reaches;

function withoutFences(text) {
  return text.replace(/^```[\s\S]*?^```/gm, '');
}

function h2Headings(text) {
  return [...withoutFences(text).matchAll(/^##\s+(.+?)\s*$/gm)].map(m => m[1].trim());
}

test('运行时技能与参考文件不含 HTML 设计说明注释，设计说明已归档至 docs/设计/', () => {
  const offenders = [];
  for (const [rel, text] of ALL_SKILL_DOCS) {
    if (/<!--[\s\S]*?-->/.test(text)) offenders.push(rel);
  }
  assert.deepEqual(offenders, [], `运行时技能文件不应包含 HTML 注释：${offenders.join('、')}`);

  const archive = path.join(ROOT, 'docs', '设计', '技能体系设计说明.md');
  assert.ok(fs.existsSync(archive) && fs.statSync(archive).isFile(), '缺少设计说明归档文档：docs/设计/技能体系设计说明.md');
});

test('协议/规范型与子代理角色型技能遵守统一骨架', () => {
  const allNames = [...SKILL_TEXT.keys()].sort();
  assert.deepEqual(allNames, [...PROTOCOL_SKILLS, ...ROLE_SKILLS].sort(), '技能分类必须覆盖全部技能');

  for (const name of PROTOCOL_SKILLS) {
    const text = SKILL_TEXT.get(name);
    assert.match(text, /^#\s+\S+/m, `${name}: 缺少一级标题`);
    const h2 = h2Headings(text);
    assert.ok(h2.includes('适用范围与模式路由'), `${name}: 缺少「## 适用范围与模式路由」`);
    assert.ok(h2.includes('核心流程') || h2.includes('核心规范'),
      `${name}: 缺少「## 核心流程」或「## 核心规范」`);
    assert.ok(h2.includes('边界与停止条件'), `${name}: 缺少「## 边界与停止条件」`);
  }

  for (const name of ROLE_SKILLS) {
    const text = SKILL_TEXT.get(name);
    assert.match(text, /^#\s+\S+/m, `${name}: 缺少一级标题`);
    const h2 = h2Headings(text);
    assert.ok(h2.includes('输入'), `${name}: 缺少「## 输入」`);
    assert.ok(h2.includes('执行流程'), `${name}: 缺少「## 执行流程」`);
    assert.ok(h2.includes('交付与边界'), `${name}: 缺少「## 交付与边界」`);
  }
});

test('learning-system 保持精简并完整路由插件触发入口与专项参考文件', () => {
  const main = SKILL_TEXT.get('learning-system');
  assert.ok(Buffer.byteLength(main, 'utf8') < 14000,
    `learning-system/SKILL.md 体积过大（${Buffer.byteLength(main, 'utf8')} 字节），专项协议应保持在 references/ 中按需加载`);

  for (const trigger of [
    '【Marmuse 单课制作】',
    '【Marmuse 课程修复】',
    '【Marmuse 问题修复任务】',
    '【Marmuse 新课创建】',
    '【Marmuse 补课申请】',
    '【Marmuse 独立补课制作】',
  ]) {
    assert.ok(main.includes(trigger), `learning-system/SKILL.md 缺少插件入口路由：${trigger}`);
  }

  for (const ref of [
    'references/tools.md',
    'references/lesson-production.md',
    'references/course-revision.md',
    '../repair-agent/SKILL.md',
    'references/supplement-protocol.md',
  ]) {
    assert.ok(main.includes(ref), `learning-system/SKILL.md 未指向参考文件：${ref}`);
  }
});

test('问题修复与课件修订各走自己的入口，建课两档共用最终确认', () => {
  const main = SKILL_TEXT.get('learning-system');
  assert.match(main, /【Marmuse 问题修复任务】.*\.\.\/repair-agent\/SKILL\.md/);
  assert.match(main, /【Marmuse 课程修复】.*references\/course-revision\.md/);
  const guide = ALL_SKILL_DOCS.get('preset/skills/learning-system/references/onboarding.md');
  const sections = guide.split(/^## /m);
  const quick = sections.find(s => /^[^\n]*快速建课/.test(s));
  const deep = sections.find(s => /^[^\n]*深度定制/.test(s));
  const shared = sections.find(s => /^[^\n]*两种模式共用/.test(s));
  assert.match(quick, /2–3 行.*最多 2 轮/);
  assert.doesNotMatch(quick, /3–5 行/);
  assert.match(deep, /3–5 行/);
  assert.match(shared, /补充意见（选填）.*省略 `options`.*明确同意/);
});

test('技能与参考文件中的相对链接与 <root> 引用全部可解析，且无孤儿参考文件', () => {
  const brokenLinks = [];
  const brokenRootRefs = [];
  const unpackagedDocs = [];
  const referencedFiles = new Set();
  const packagedDocs = new Set(RUNTIME_DOC_MARKDOWN);

  for (const [rel, raw] of ALL_SKILL_DOCS) {
    const text = withoutFences(raw);
    const dir = path.dirname(path.join(ROOT, rel));

    // 1. 相对 Markdown 链接
    for (const match of text.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const target = match[1].split('#')[0].split('?')[0];
      if (!target || /^(?:https?:|mailto:|#|<)/i.test(target)) continue;
      if (/[<>…]/.test(target) || target === '原址' || target === 'url') continue;
      if (!target.includes('/') && !target.includes('.')) continue;
      const resolved = path.resolve(dir, target);
      if (!fs.existsSync(resolved)) {
        brokenLinks.push(`${rel} → ${target}`);
      } else {
        referencedFiles.add(path.relative(ROOT, resolved).split(path.sep).join('/'));
      }
    }

    // 2. <root>/(docs|templates|schemas)/... 引用
    for (const match of text.matchAll(/<root>\/((?:docs|templates|schemas)\/[^\s`'"），。；：)）]+)/g)) {
      const repoRel = match[1].replace(/[，。；：、）)]+$/, '');
      if (/[<>{}*…]/.test(repoRel)) continue;
      const resolved = path.join(ROOT, repoRel);
      if (!fs.existsSync(resolved)) {
        brokenRootRefs.push(`${rel} → <root>/${repoRel}`);
        continue;
      }
      if (repoRel.startsWith('docs/')) {
        const docRel = repoRel.slice('docs/'.length);
        if (!packagedDocs.has(docRel)) {
          unpackagedDocs.push(`${rel} → <root>/${repoRel}（未在 RUNTIME_DOC_MARKDOWN 中随包分发）`);
        }
      }
    }
  }

  assert.deepEqual(brokenLinks, [], `技能中存在断链：\n${brokenLinks.join('\n')}`);
  assert.deepEqual(brokenRootRefs, [], `技能中存在悬空 <root>/ 引用：\n${brokenRootRefs.join('\n')}`);
  assert.deepEqual(unpackagedDocs, [], `技能引用了未随包分发的文档：\n${unpackagedDocs.join('\n')}`);

  // 3. 每个 references/*.md 必须被至少一个技能文档链接引用
  const allRefs = [...ALL_SKILL_DOCS.keys()].filter(rel => rel.includes('/references/'));
  const orphans = allRefs.filter(rel => !referencedFiles.has(rel));
  assert.deepEqual(orphans, [], `存在未被任何技能引用的孤儿参考文件：${orphans.join('、')}`);
});

test('课末总结图按图型选读，索引只列入口，每个模板只含一个完整图块', () => {
  const refs = 'preset/skills/lesson-design/references';
  const index = ALL_SKILL_DOCS.get(refs + '/summary-svg-exemplars.md');
  assert.doesNotMatch(index, /<svg\b|::: svg/, '选型表不应内嵌模板');
  const links = [...index.matchAll(/\]\(summary-svg\/([\w-]+\.md)\)/g)].map(m => m[1]);
  assert.deepEqual(links.sort(), ['comparison.md', 'cycle.md', 'decision-tree.md', 'fork-join.md', 'pipeline.md']);
  for (const file of links) {
    const template = ALL_SKILL_DOCS.get(refs + '/summary-svg/' + file);
    assert.ok(template, file + ' 缺少模板');
    assert.doesNotMatch(template, /\]\([^)]*\.md\)/, file + ' 不应再引入其他参考文件');
    assert.equal(template.match(/<svg\b/g)?.length, 1, file + ' 应只含一张图');
    const block = template.match(/^::: svg\r?\nalt: .+\r?\ncaption: .+\r?\n(<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[\s\S]*?<\/svg>)\r?\n:::$/m);
    assert.ok(block, file + ' 须包含完整 SVG 图块、替代文本与图注');
    const svg = block[1];
    assert.match(svg, /viewBox="0 0 720 \d+"/, `${file} 须使用统一 720 宽 viewBox`);
    assert.doesNotMatch(svg, /var\(--|currentColor|<style|<foreignObject|<!--/, `${file} 含不兼容沙箱写法`);
    for (const m of svg.matchAll(/font-size="(\d+(?:\.\d+)?)"/g)) {
      const size = Number(m[1]);
      assert.ok(size >= 12, `${file} 存在过小字号（< 12px）：${size}`);
      assert.ok(size === 12 || size >= 14.4, `${file} 正文/标签字号须 ≥ 14.4px（2% viewBox 宽），当前：${size}`);
    }
  }
});

test('渐进披露参考文件结构完整（视觉设计参考、难度分化与双门验题参考、资源清单模板）', () => {
  const visual = fs.readFileSync(path.join(ROOT, 'preset/skills/lesson-design/references/visual-design.md'), 'utf8');
  assert.ok(visual.includes('配图取舍与画法准则'), 'visual-design.md 缺少配图取舍与画法准则');
  assert.ok(visual.includes('就近标注'), 'visual-design.md 缺少就近标注要求');
  assert.ok(visual.includes('marmuse_validate_pool'), 'visual-design.md 缺少图片库校验工具约定');
  assert.ok(visual.includes('summary-svg-exemplars.md'), 'visual-design.md 缺少总结图 SVG 范例链接');

  const diffVerify = fs.readFileSync(
    path.join(ROOT, 'preset/skills/layered-practice/references/difficulty-and-verification.md'),
    'utf8',
  );
  assert.ok(diffVerify.includes('三档难度分化'), 'difficulty-and-verification.md 缺少三档难度分化');
  assert.ok(diffVerify.includes('出题之前的反思'), 'difficulty-and-verification.md 缺少出题之前的反思');
  assert.ok(diffVerify.includes('严苛验证'), 'difficulty-and-verification.md 缺少严苛验证');

  const template = fs.readFileSync(path.join(ROOT, 'templates', 'RESOURCES.md'), 'utf8');
  assert.ok(template.includes('- [Source: 标题](原址 url) · 已落盘 `sources/文件名.md`'));
  assert.ok(template.includes('## Knowledge'));
  assert.ok(template.includes('## 易变内容的官方核对来源'));
  assert.ok(template.includes('### 抓不动的站点'));
  assert.ok(template.includes('### 找不到权威来源的领域'));
  assert.ok(template.includes('· 服务 <节点 id>'));
});

test('rule-owners 表自洽：所有声明的技能与可达引用真实存在', () => {
  for (const [skill, targets] of Object.entries(REACHES)) {
    assert.ok(SKILL_TEXT.has(skill), `未知技能：${skill}`);
    for (const target of targets) {
      assert.ok(SKILL_TEXT.has(target), `${skill} 引用了不存在的技能：${target}`);
    }
  }
});

test('不再引导旧课程迁移器，且全技能与参考文件无退役说法', () => {
  for (const skill of SKILL_TEXT.values()) {
    const text = skill;
    assert.doesNotMatch(text, /课程字段迁移|旧课程字段清理|独立迁移工具|course-mode\.mjs/);
  }
  assert.equal(fs.existsSync(path.join(ROOT, 'bin', 'course-mode.mjs')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'lib', 'workspace', 'course-migration.ts')), false);

  const forbiddenPatterns = [
    ['已退役的长短课与兼任出题说法', /短课|长课|标准课|兼任出题|三课以内|mode:\s*(compact|standard)/],
    ['已退役的 memory_updates 确认门', /memory_updates/],
    ['已退役的机械下一步口令模板', /\*\*下一步\*\*：<谁做什么> —— <怎么触发>/],
    ['已退役的整篇重写改法', /整篇重写一遍/],
    ['已退役的预期报错说法', /报错此时是预期的/],
    ['已退役的手写下节课指针说法', /「下节课」指针逐字一致/],
  ];

  const hits = [];
  for (const [rel, body] of ALL_SKILL_DOCS) {
    for (const [label, pattern] of forbiddenPatterns) {
      if (pattern.test(body)) hits.push(`· ${label}（${rel}）`);
    }
  }
  assert.deepEqual(hits, [], `技能或参考文件中出现退役说法：\n${hits.join('\n')}`);
});

test('全技能与参考文件调用面正常且无 .py 扩展名或 python3 命令', () => {
  let native = 0;
  const offenders = [];
  for (const [rel, text] of ALL_SKILL_DOCS) {
    native += [...text.matchAll(/`marmuse_[a-z_]+`/g)].length;
    if (/python3\s/.test(text)) offenders.push(`${rel}: python3`);
    for (const match of text.matchAll(/[\w./<>-]*\.py\b/g)) offenders.push(`${rel} → ${match[0]}`);
  }
  assert.ok(native >= 5, `点名原生工具过少：${native}`);
  assert.deepEqual(offenders, [], `技能或参考文件正文中残留脚本或 .py：\n${offenders.join('\n')}`);
});

