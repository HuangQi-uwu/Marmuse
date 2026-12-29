import { removeTree } from './fixtures/fs-rm.mjs';
/* 特征化测试：服务端数据层 · lib/workspace/library.ts 读一份工作区得到什么 payload
   ────────────────────────────────────────────────────────────────────────
   测试对象是**行为**（输入 → 输出/抛错），不是实现：断言只碰 readLibrary() 的返回值，
   不碰文件扩展名、私有函数名或模块内部结构。后续把 .mjs 改写成 TypeScript 源时，
   这个套件应当原样通过。
   数据在 fs.mkdtemp 造的临时目录里按需创建并在测试后清理，仓库里不存样例数据。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

import { readLibrary, buildLibrary } from '../../lib/workspace/library.ts';
import { removeFile } from './fixtures/fs-rm.mjs';

/* ── 临时工作区：跑完即弃 ─────────────────────────────────────────────── */

const TEMPS = [];
after(() => {
  for (const dir of TEMPS) removeTree(dir);
});

function tmpRoot() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'marmuse-host-library-'));
  TEMPS.push(dir);
  return dir;
}

/** tree 的键是相对路径；值是字符串就原样写，否则当 JSON 写。 */
function writeTree(base, tree) {
  for (const [rel, content] of Object.entries(tree)) {
    const file = path.join(base, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
  }
}

/** 把一份「科目目录内的相对路径 → 内容」铺到 .learning/subjects/<dirName>/ 下。 */
function subjectTree(dirName, files) {
  const out = {};
  for (const [rel, content] of Object.entries(files)) out[`.learning/subjects/${dirName}/${rel}`] = content;
  return out;
}

/** 一份能读成 payload 的最小科目：两个节点、一份带锚点的课件与题库。 */
function minimalSubject() {
  return {
    'subject.yaml': [
      'slug: demo',
      'name: 演示科目',
      'goal: 把最小科目读成一份 payload',
      'status: 学习中',
      'created_at: "2026-01-02T03:04:05+08:00"',
      '',
    ].join('\n'),
    'curriculum.yaml': [
      'chapters:',
      '  - number: 1',
      '    title: 建立变量与函数模型',
      '    objective: 能用变量表示数据并组织可复用的计算',
      'nodes:',
      '  - id: 变量',
      '    title: 变量',
      '    kind: 概念',
      '    objective: 说清变量是什么',
      '    concepts: [绑定, 作用域]',
      '    pitfalls: [把赋值当成相等]',
      '    realworld: 记账时给每一笔起名字',
      '    practice: 给三个量起名',
      '    resources: [《入门》第 1 章]',
      '    status: 未开始',
      '  - id: 函数',
      '    title: 函数',
      '    status: 未开始',
      '    kind: 概念',
      '    prerequisites: [变量]',
      'edges:',
      '  - from: 变量',
      '    to: 函数',
      '    reason: 先有绑定再谈调用',
      '',
    ].join('\n'),
    'progress.yaml': [
      'updated_at: "2026-05-06T07:08:09+08:00"',
      'project:',
      '  current: 演示项目',
      'nodes:',
      '  变量:',
      '    status: 学习中',
      '    notes: 记住了绑定',
      '',
    ].join('\n'),
    'MISSION.md': ['# 演示使命', '', '## Why', '', '因为要演示。', '', '## 成功标准', '', '- 读出 payload', ''].join('\n'),
    'GLOSSARY.md': ['## 基础', '', '**绑定**: 名字指向值', '_Avoid_: 赋值', ''].join('\n'),
    'RESOURCES.md': '# 资源\n\n- 《入门》\n',
    'misconceptions.yaml': '[]\n',
    'learning-records/2026-05-06-第一次.md': ['# 第一次', '', '- 日期：2026-05-06', '', '读了变量。', ''].join('\n'),
    'lessons/1-变量.md': ['# 变量', '', '::: quiz 理解 锚点：精确命中', ':::', ''].join('\n'),
    'lessons/1-变量.quiz.json': { 精确命中: [{ kind: '开放题', q: '变量是什么', answer: '名字指向值', criteria: '说对即可' }] },
    'lessons/2-函数.md': '# 函数\n',
  };
}

const MEMORY_YAML = [
  '积累:',
  '  fish 脾气: 这台机器上 fish 不吃双横线。',
  '',
].join('\n');


const LEGACY_MEMORY_MD = [
  '## 我是谁',
  '- 现有技能：终端',
  '',
  '## 积累',
  '- fish 脾气：这台机器上 fish 不吃双横线。',
  '',
].join('\n');

/** 科目记忆：只对这门课成立的做法与事实（科目目录下那份 `MEMORY.yaml`）。用词在共享
    记忆里一次都不出现——否定断言不会因为共用词而假阳性。 */
const SUBJECT_MEMORY_YAML = [
  '# 科目记忆 —— 只对这门课成立的做法与事实。',
  '#',
  '积累:',
  '  演示环境: 这门课的 lab 要在 /tmp/lab-probe 下跑。',
  '',
].join('\n');

function makeWorkspace(tree = {}, { memory = MEMORY_YAML } = {}) {
  const root = tmpRoot();
  const workspace = path.join(root, 'ws');
  fs.mkdirSync(path.join(workspace, '.learning'), { recursive: true });
  if (memory !== null) writeTree(path.join(workspace, '.learning'), { 'MEMORY.yaml': memory });
  writeTree(workspace, tree);
  return { root, workspace };
}

function oneSubjectWorkspace() {
  return makeWorkspace(subjectTree('demo', minimalSubject()));
}

/* ── 顶层形状 ─────────────────────────────────────────────────────────── */

test('readLibrary 的顶层键含义各自钉住', () => {
  const { workspace } = oneSubjectWorkspace();
  const payload = readLibrary({ workspace });

  assert.deepEqual(Object.keys(payload).sort(),
    ['generated_at', 'library_name', 'memory_md', 'subjects', 'today', 'unreadable', 'workspace']);
  // workspace 是解析后的绝对路径：调用方靠它知道自己在读哪个库
  assert.equal(payload.workspace, workspace);
  assert.equal(payload.library_name, '栖白书库');
  // generated_at 是 ISO 时间戳（只钉形状，不钉具体时刻）
  assert.match(payload.generated_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  // 弃用字段固定为空串。
  assert.equal(payload.memory_md, '');
  for (const fragment of ['积累', 'fish 脾气', '不吃双横线']) {
    assert.equal(payload.memory_md.includes(fragment), false,
      `载荷里出现了「${fragment}」：${payload.memory_md}`);
  }
  // today 取各科目 updated_at 的字典序最大者的前 10 位
  assert.equal(payload.today, '2026-05-06');
  assert.equal(payload.subjects.length, 1);
});

test('工作区元数据：书库改名进入 payload，旧工作区缺元数据沿用默认名', () => {
  const { workspace } = oneSubjectWorkspace();
  assert.equal(readLibrary({ workspace }).library_name, '栖白书库');
  fs.writeFileSync(path.join(workspace, '.learning', 'library.json'), JSON.stringify({ version: 1, name: '我的数学库' }));
  assert.equal(readLibrary({ workspace }).library_name, '我的数学库');
});

test('载荷：不再兜底读取旧版 MEMORY.md，缺少 MEMORY.yaml 时返回空投影', () => {
  const { workspace } = oneSubjectWorkspace();
  removeFile(path.join(workspace, '.learning', 'MEMORY.yaml'));
  fs.writeFileSync(path.join(workspace, '.learning', 'MEMORY.md'), LEGACY_MEMORY_MD);

  const payload = readLibrary({ workspace });
  assert.equal(payload.memory_md, '');
});

test('载荷：科目记忆一个字都不进 payload（盘上那份带内容的科目记忆是活的）', () => {
  const tree = subjectTree('demo', { ...minimalSubject(), 'MEMORY.yaml': SUBJECT_MEMORY_YAML });
  const { workspace } = makeWorkspace(tree);
  // 正面：盘上真有一份**带内容**的科目记忆——不然这条否定断言只是「文件不存在」
  assert.match(fs.readFileSync(path.join(workspace, '.learning', 'subjects', 'demo', 'MEMORY.yaml'), 'utf8'),
    /lab-probe/, '夹具要真的把科目记忆写进科目目录');

  const payload = readLibrary({ workspace });

  // 载荷是给页面**展开**的：科目记忆既不在任何字段里，也不许从别的字段漏出来
  const dump = JSON.stringify(payload);
  for (const fragment of ['科目记忆', '演示环境', '/tmp/lab-probe']) {
    assert.equal(dump.includes(fragment), false, `载荷里出现了科目记忆的「${fragment}」：${dump}`);
  }
  assert.equal(payload.memory_md, '', '旧画像不再注入');
});

test('buildLibrary 与 readLibrary 是同一份实现，相对 workspace 按 root 解析', () => {
  const { root, workspace } = oneSubjectWorkspace();
  const relative = path.relative(root, workspace);
  assert.equal(buildLibrary({ workspace: relative, root }).workspace, workspace);
  // 两次调用的 generated_at 必然不同（毫秒级时间戳），其余部分逐字相同
  const { generated_at: first, ...fromBuild } = buildLibrary({ workspace: relative, root });
  const { generated_at: second, ...fromRead } = readLibrary({ workspace: relative, root });
  assert.match(first, /^\d{4}-\d{2}-\d{2}T/);
  assert.match(second, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(fromBuild, fromRead);
});

test('一个可用科目都没有时给空 payload（工作区在、课还没建），没有 workspace 才抛错', () => {
  const empty = makeWorkspace({});
  fs.mkdirSync(path.join(empty.workspace, '.learning', 'subjects'), { recursive: true });
  // 目录里躺着建课建到一半的科目目录（没有 curriculum.yaml）：那不算「读盘失败」，
  // 也不该变成页面上那张「读不到学习工作区」的错误卡——照实给空清单，页面自己说「还没有科目」
  fs.mkdirSync(path.join(empty.workspace, '.learning', 'subjects', '半成品'), { recursive: true });
  const blank = readLibrary({ workspace: empty.workspace });
  assert.deepEqual(blank.subjects, []);
  assert.equal(blank.workspace, empty.workspace);
  assert.equal(blank.today, '');
  assert.throws(() => readLibrary({}), /需要 workspace/);
  assert.throws(() => readLibrary({ workspace: path.join(empty.workspace, '不存在') }), /找不到学习工作区/);
});

/* ── 科目与节点形状 ───────────────────────────────────────────────────── */

test('科目与节点的键名是页面依赖的契约，逐个钉住', () => {
  const { workspace } = oneSubjectWorkspace();
  const [subject] = readLibrary({ workspace }).subjects;

  // 没有 `edges`：路线图不画连线了，大纲里那份 edges 不再投影进载荷。
  assert.deepEqual(Object.keys(subject).sort(), [
    'chapter_details', 'chapters', 'continue_node', 'created_at', 'generation', 'generations', 'glossary', 'glossary_version', 'goal',
    'misconception_library', 'misconceptions', 'mission', 'name', 'nodes',
    'order', 'project', 'qa_settings', 'records', 'reference', 'reference_version', 'resources_md', 'settings', 'slug',
    'stats', 'status', 'updated_at',
  ]);

  const [node] = subject.nodes;
  assert.deepEqual(Object.keys(node).sort(), [
    'anchors', 'annotations', 'attempts', 'chapter', 'concepts', 'id', 'kind', 'lab', 'lesson', 'lesson_md',
    'notes', 'number', 'objective', 'orphan_keys', 'orphans', 'pitfalls', 'pool', 'position_key', 'practice',
    'prerequisites', 'problem', 'question_kinds', 'quiz_version', 'raw_status', 'realworld', 'record_epoch', 'resources', 'revision_version', 'tier',
    'title',
  ]);
});

test('课件正文整段内联进 payload，页面不必再回主机取第二次', () => {
  const { workspace } = oneSubjectWorkspace();
  const [subject] = readLibrary({ workspace }).subjects;
  const [变量, 函数] = subject.nodes;

  assert.equal(变量.lesson_md, '# 变量\n\n::: quiz 理解 锚点：精确命中\n:::\n');
  assert.equal(函数.lesson_md, '# 函数\n');
  // lesson 是 <slug>/<文件名>，正文里的相对图片靠它拼基准路径
  assert.equal(变量.lesson, 'demo/1-变量.md');
  assert.equal(变量.number, '1');
  // 题库整段内联，键就是锚点文本
  assert.deepEqual(Object.keys(变量.pool), ['精确命中']);
  // 找不到课件的节点给空值，不抛错
  assert.equal(函数.number, '2');
});

test('零节点的科目直接跳过：建课先建目录，不该出现在阅读端', () => {
  const tree = {
    ...subjectTree('demo', minimalSubject()),
    ...subjectTree('空壳', { 'subject.yaml': 'slug: 空壳\nname: 空壳\n' }),
    ...subjectTree('planning', {
      'subject.yaml': 'slug: planning\nname: 筹备新课\ngoal: 学习测试\n',
      'curriculum.yaml': 'nodes: []\nedges: []\n',
      '.stage/marmuse-coach-abc-session.json': '{"id":"marmuse-coach-abc-1"}\n',
    }),
  };
  const { workspace } = makeWorkspace(tree);
  const payload = readLibrary({ workspace });
  assert.deepEqual(payload.subjects.map((subject) => subject.slug), ['demo']);
  assert.deepEqual(payload.unreadable, []);

  // 阅读端开启 includePlanning 后，只保留已绑定总控会话的筹备态空白课，无会话空壳依然跳过
  const readerPayload = readLibrary({ workspace, isolateBrokenSubjects: true, includePlanning: true });
  assert.deepEqual(readerPayload.subjects.map((subject) => subject.slug), ['demo', 'planning']);
  assert.equal(readerPayload.subjects[1].nodes.length, 0);
  assert.ok(readerPayload.subjects[1].settings.version);
});

test('一门科目读不了只坏那一门：其余照常，读不了的那门带原样错误（含文件:行:列）', () => {
  const tree = {
    ...subjectTree('demo', minimalSubject()),
    // 真机那份：缩进 7 个空格的裸 `&`，解析器按 YAML 语义拒（它是锚点）
    ...subjectTree('c-language', {
      'subject.yaml': 'slug: c-language\nname: C 语言\nstatus: 学习中\n',
      'curriculum.yaml': [
        'nodes:',
        '  - id: pointer',
        '    concepts:',
        '       &取地址、*引用、空指针、指针运算',
        '',
      ].join('\n'),
    }),
    // 形状不对也算「读不了」：一门坏不该把整份 payload 作废
    ...subjectTree('shape', {
      'subject.yaml': 'slug: shape\nname: 形状不对\n',
      'curriculum.yaml': 'nodes: {}\n',
    }),
  };
  const { workspace } = makeWorkspace(tree);
  // 默认仍是「坏数据当场抛错」（原生工具要完整快照）：同一个工作区，不开开关就抛
  assert.throws(() => readLibrary({ workspace }), /不支持锚点/);
  // 阅读端开开关：以前这里也抛，整页只剩「读不到学习工作区」
  const payload = readLibrary({ workspace, isolateBrokenSubjects: true });

  assert.deepEqual(payload.subjects.map((subject) => subject.slug), ['demo'], '好的那门照常读出来');
  assert.deepEqual(payload.unreadable.map((item) => item.dir), ['c-language', 'shape'], '坏的那几门要点名');
  assert.match(payload.unreadable[0].error, /curriculum\.yaml:4:8: 不支持锚点 &/);
  assert.match(payload.unreadable[0].error, /&取地址/, '错误里要带那行原文，学生照着能去修');
  assert.match(payload.unreadable[1].error, /curriculum\.yaml 的 nodes 不是列表/);
});

test('科目档案类附件按各自口径解析', () => {
  const { workspace } = oneSubjectWorkspace();
  const [subject] = readLibrary({ workspace }).subjects;

  assert.deepEqual(subject.mission, {
    title: '演示使命',
    sections: { Why: ['因为要演示。'], 成功标准: ['读出 payload'] },
  });
  assert.deepEqual(subject.glossary,
    [{ title: '基础', terms: [{ term: '绑定', def: '名字指向值' }] }]);
  assert.deepEqual(subject.records.map((record) => ({ file: record.file, title: record.title, date: record.date })),
    [{ file: '2026-05-06-第一次.md', title: '第一次', date: '2026-05-06' }]);
  assert.equal(subject.resources_md, '# 资源\n\n- 《入门》\n');
  assert.deepEqual(subject.misconceptions, []);
  assert.deepEqual(subject.misconception_library, []);
  assert.equal('misconception_issues' in subject, false);
  assert.deepEqual(subject.order, { 变量: 0, 函数: 1 });
  // 旧大纲的依赖不再产生新章节。
  assert.deepEqual(subject.nodes.map((node) => node.chapter), [1, 1]);
  assert.equal(subject.chapters, 1);
  assert.deepEqual(subject.chapter_details, [{
    number: 1, title: '建立变量与函数模型', objective: '能用变量表示数据并组织可复用的计算',
  }]);
});

function tierWorkspace() {
  const nodes = [...'甲乙丙丁戊己庚辛'].map((id, i) => ({
    id, title: id, status: ['未开始', '学习中', '学习中', '已学完', '已学完', '已学完', '未开始', '未开始'][i],
  }));
  return makeWorkspace(subjectTree('demo', {
    'subject.yaml': 'slug: demo\nname: 档位\n',
    'curriculum.yaml': JSON.stringify({ nodes }),
    'progress.yaml': 'nodes:\n  甲:\n    status: 学习中\n',
  }));
}

test('只在缺行时沿用大纲初始快照', () => {
  const { workspace } = tierWorkspace();
  const [subject] = readLibrary({ workspace }).subjects;
  assert.equal(subject.nodes[0].tier, '学习中');
  assert.equal(subject.nodes[3].tier, '已学完');
  for (const node of subject.nodes) assert.equal(node.raw_status, node.tier);
});

test('stats 只数三档，continue_node 按「学习中 → 未开始 → 最后一个」挑', () => {
  const { workspace } = tierWorkspace();
  const [subject] = readLibrary({ workspace }).subjects;

  assert.deepEqual(subject.stats, { 未开始: 2, 学习中: 3, 已学完: 3 });
  assert.deepEqual(Object.keys(subject.stats), ['未开始', '学习中', '已学完']);
  // 甲 是第一个「学习中」
  assert.equal(subject.continue_node, '甲');
});

test('没有学习中的节点就挑第一个未开始；全学完则回到最后一个', () => {
  const allNew = makeWorkspace(subjectTree('demo', {
    'subject.yaml': 'slug: demo\nname: 全新\n',
    'curriculum.yaml': ['nodes:', '  - id: 甲', '    title: 甲', '    status: 未开始', '  - id: 乙', '    title: 乙', '    status: 未开始', ''].join('\n'),
  }));
  assert.equal(readLibrary({ workspace: allNew.workspace }).subjects[0].continue_node, '甲');

  const allDone = makeWorkspace(subjectTree('demo', {
    'subject.yaml': 'slug: demo\nname: 学完\n',
    'curriculum.yaml': [
      'nodes:',
      '  - id: 甲',
      '    title: 甲',
      '    status: 已学完',
      '  - id: 乙',
      '    title: 乙',
      '    status: 已学完',
      '',
    ].join('\n'),
  }));
  const [subject] = readLibrary({ workspace: allDone.workspace }).subjects;
  assert.deepEqual(subject.stats, { 未开始: 0, 学习中: 0, 已学完: 2 });
  assert.equal(subject.continue_node, '乙');
});

/* ── 锚点四态 ─────────────────────────────────────────────────────────── */

const ANCHOR_MD = [
  '# 锚点',
  '',
  '::: quiz 理解 锚点：精确命中',
  ':::',
  '',
  '::: quiz 改造 锚点：只差  空白',
  ':::',
  '',
  '::: quiz 排错 锚点：多  匹配',
  ':::',
  '',
  '::: quiz 应用 锚点：查无此锚',
  ':::',
  '',
  '::: quiz 理解 锚点：多匹配',
  ':::',
  '',
  '::: quiz 理解 锚点：两边空白',
  ':::',
  '',
].join('\n');

const ANCHOR_POOL = {
  '精确命中': [{ kind: '开放题', q: '精确', answer: 'a', criteria: 'c' }],
  '只差 空白': [{ kind: '开放题', q: '只差', answer: 'a', criteria: 'c' }],
  '多 匹配': [{ kind: '开放题', q: '多', answer: 'a', criteria: 'c' }],
  多匹配: [{ kind: '开放题', q: '多2', answer: 'a', criteria: 'c' }],
  ' 两边空白 ': [{ kind: '开放题', q: '空白', answer: 'a', criteria: 'c' }],
  没人声明: [{ kind: '开放题', q: '孤儿', answer: 'a', criteria: 'c' }],
};

function anchorWorkspace() {
  return makeWorkspace(subjectTree('demo', {
    'subject.yaml': 'slug: demo\nname: 锚点\n',
    'curriculum.yaml': 'nodes:\n  - id: 变量\n    title: 变量\n    status: 未开始\n',
    'lessons/1-变量.md': ANCHOR_MD,
    'lessons/1-变量.quiz.json': ANCHOR_POOL,
  }));
}

test('锚点四态各有结论，多匹配绝不静默取第一个', () => {
  const { workspace } = anchorWorkspace();
  const [subject] = readLibrary({ workspace }).subjects;
  const anchors = subject.nodes[0].anchors;

  // 夹具写入缩进为两格的 JSON，每组题占八行。断言指向题库顶层键。
  assert.deepEqual(anchors, [
    // 逐字命中题库键 → resolved
    { text: '精确命中', level: '理解', line: 3, resolution: 'resolved', keys: ['精确命中'],
      candidates: [{ key: '精确命中', line: 2, count: 1 }] },
    // 只差空白、且题库里只有一个候选 → stale（题库改过词，正文还没跟上）
    { text: '只差  空白', level: '改造', line: 6, resolution: 'stale', keys: ['只差 空白'],
      candidates: [{ key: '只差 空白', line: 10, count: 1 }] },
    // 归一化后有两个候选 → ambiguous，两个都报出来，让界面去问人
    { text: '多  匹配', level: '排错', line: 9, resolution: 'ambiguous', keys: ['多 匹配', '多匹配'],
      candidates: [{ key: '多 匹配', line: 18, count: 1 }, { key: '多匹配', line: 26, count: 1 }] },
    // 题库里根本没有 → missing
    { text: '查无此锚', level: '应用', line: 12, resolution: 'missing', keys: [], candidates: [] },
    // 逐字命中优先于归一化：条文相同就是 resolved，即使归一化后会有歧义
    { text: '多匹配', level: '理解', line: 15, resolution: 'resolved', keys: ['多匹配'],
      candidates: [{ key: '多匹配', line: 26, count: 1 }] },
    // 题库键首尾的空白不算差异（两边都过 Python 的 strip）
    { text: '两边空白', level: '理解', line: 18, resolution: 'resolved', keys: [' 两边空白 '],
      candidates: [{ key: ' 两边空白 ', line: 34, count: 1 }] },
  ]);

  const ambiguous = anchors.find((anchor) => anchor.resolution === 'ambiguous');
  assert.equal(ambiguous.keys.length, 2, 'ambiguous 要把所有候选都报出来，不能只留第一个');
});

test('正文里没声明的题库键进 orphan_keys，顺序按码位', () => {
  const { workspace } = anchorWorkspace();
  const [subject] = readLibrary({ workspace }).subjects;
  assert.deepEqual(subject.nodes[0].orphan_keys, ['没人声明']);
  // orphans 与它同源，另带题数——这是收编前**没有任何消费方**的那份结论
  assert.deepEqual(subject.nodes[0].orphans, [{ key: '没人声明', line: 42, count: 1 }]);
});

/* ── 题型：未知或缺失题型带题库文件与行号 ─────────────────────── */

test('payload 里的 question_kinds：未知或缺失题型带题库文件与真实行号', () => {
  const clean = anchorWorkspace();
  assert.deepEqual(readLibrary({ workspace: clean.workspace }).subjects[0].nodes[0].question_kinds, []);

  const poolRaw = [
    '{',
    '  "精确命中": [',
    '    { "kind": "选择题", "q": "题" },',
    '    { "q": "旧格式题" }',
    '  ]',
    '}',
    '',
  ].join('\n');
  const bad = makeWorkspace(subjectTree('demo', {
    'subject.yaml': 'slug: demo\nname: 题型\n',
    'curriculum.yaml': 'nodes:\n  - id: 变量\n    title: 变量\n    status: 未开始\n',
    'lessons/1-变量.md': '# 变量\n\n::: quiz 理解 锚点：精确命中\n:::\n',
    'lessons/1-变量.quiz.json': poolRaw,
  }));
  assert.throws(() => readLibrary({ workspace: bad.workspace }), /1-变量\.quiz\.json:3 .*不在词表里/);
  const { subjects, unreadable } = readLibrary({ workspace: bad.workspace, isolateBrokenSubjects: true });
  assert.equal(subjects.length, 0);
  assert.equal(unreadable.length, 1);
  assert.match(unreadable[0].error, /1-变量\.quiz\.json:4 .*缺少题型 kind/);
  assert.equal(fs.readFileSync(path.join(bad.workspace, '.learning/subjects/demo/lessons/1-变量.quiz.json'), 'utf8'), poolRaw);
});

/* ── 坏数据当场抛错 ───────────────────────────────────────────────────── */

test('大纲与题库的坏数据当场抛错，不静默降级成空值', () => {
  const badNodes = makeWorkspace(subjectTree('demo', {
    'subject.yaml': 'slug: demo\nname: 坏大纲\n',
    'curriculum.yaml': 'nodes: 不是列表\n',
  }));
  assert.throws(() => readLibrary({ workspace: badNodes.workspace }), /nodes 不是列表/);

  const badPool = makeWorkspace(subjectTree('demo', {
    'subject.yaml': 'slug: demo\nname: 坏题库\n',
    'curriculum.yaml': 'nodes:\n  - id: 变量\n    title: 变量\n    status: 未开始\n',
    'lessons/1-变量.md': '# 变量\n',
    'lessons/1-变量.quiz.json': '{ 这不是 JSON',
  }));
  assert.throws(() => readLibrary({ workspace: badPool.workspace }), /题库不是合法 JSON/);

  const badEdge = makeWorkspace(subjectTree('demo', {
    'subject.yaml': 'slug: demo\nname: 坏边\n',
    'curriculum.yaml': [
      'nodes:',
      '  - id: 变量',
      '    title: 变量',
      '    status: 未开始',
      'edges:',
      '  - from: 变量',
      '',
    ].join('\n'),
  }));
  assert.throws(() => readLibrary({ workspace: badEdge.workspace }), /缺少 from\/to/);
});

test('misconceptions.yaml 顶层写成映射时当场说清形状，不再一路带到 .forEach', () => {
  const badShape = makeWorkspace(subjectTree('math-analysis-1', {
    ...minimalSubject(),
    'misconceptions.yaml': 'items: []\n',
  }));
  // 以前这里盲 cast 成数组，错被推迟到读取端的 `.forEach`，报错只说
  // 「misconceptionRaw.forEach is not a function」——看不出是哪个文件、该改成什么
  assert.throws(
    () => readLibrary({ workspace: badShape.workspace }),
    /misconceptions\.yaml 顶层必须是 YAML 列表，这里读到的是映射（顶层键：items）/,
  );
  assert.throws(() => readLibrary({ workspace: badShape.workspace }), /没有记录时写 \[\]/);

  // 开隔离时点名那一门，错误原样带出来
  const payload = readLibrary({ workspace: badShape.workspace, isolateBrokenSubjects: true });
  assert.deepEqual(payload.subjects, []);
  assert.deepEqual(payload.unreadable.map((item) => item.dir), ['math-analysis-1']);
  assert.match(payload.unreadable[0].error, /顶层必须是 YAML 列表/);

  // 空文件 / 只有注释不是坏形状：与「缺失」同义，给空清单
  const commentary = makeWorkspace(subjectTree('demo', {
    ...minimalSubject(),
    'misconceptions.yaml': '# 还没有记录\n',
  }));
  assert.deepEqual(readLibrary({ workspace: commentary.workspace }).subjects[0].misconceptions, []);
});

test('新科目术语表模板只生成一份中英双语术语清单，不含避讳项', () => {
  const template = fs.readFileSync(new URL('../../templates/GLOSSARY.md', import.meta.url), 'utf8');
  const { workspace } = makeWorkspace(subjectTree('demo', { ...minimalSubject(), 'GLOSSARY.md': template }));
  const [subject] = readLibrary({ workspace }).subjects;
  assert.deepEqual(subject.glossary.map(group => group.title), ['术语']);
  const terms = subject.glossary[0].terms;
  assert.ok(terms.length > 0 && terms.every(item => item.term && item.def && !('avoid' in item)));
});

test('缺失的可选文件一律给空值，不让整份 payload 崩掉', () => {
  const { workspace } = makeWorkspace(subjectTree('demo', {
    'subject.yaml': 'slug: demo\nname: 只有大纲\n',
    'curriculum.yaml': 'nodes:\n  - id: 变量\n    title: 变量\n    status: 未开始\n',
  }));
  const [subject] = readLibrary({ workspace }).subjects;

  assert.equal(subject.name, '只有大纲');
  assert.equal(subject.created_at, '');
  assert.equal(subject.updated_at, '');
  assert.equal(subject.project, '');
  assert.deepEqual(subject.mission, { title: '', sections: {} });
  assert.deepEqual(subject.glossary, []);
  assert.equal(subject.resources_md, '');
  assert.deepEqual(subject.reference, []);
  assert.match(subject.reference_version, /^[0-9a-f]{16}$/, '空目录也要有版本号，不能是空串');
  assert.deepEqual(subject.records, []);
  assert.equal(subject.nodes[0].lesson_md, '');
  assert.equal(subject.nodes[0].lesson, '');
  assert.equal(subject.nodes[0].number, '');
  assert.equal(subject.nodes[0].lab, null);
  assert.deepEqual(subject.nodes[0].anchors, []);
  assert.deepEqual(subject.nodes[0].orphan_keys, []);
  assert.deepEqual(subject.nodes[0].pool, {});
});
