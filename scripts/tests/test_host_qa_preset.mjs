import { removeTree } from './fixtures/fs-rm.mjs';
/* 验证 「答疑模式」预设与只读取课件工具（`preset/qa/**`、`lib/tools/{qa-preset,lesson-read}.ts`）
   ────────────────────────────────────────────────────────────────────────
   使用模拟宿主上下文验证预设声明和工具范围。

     · 预设的形状：id/名/order 与「学习模式」并列且互不相同；插件行**只有五行**，工具面最小；
       技能目录只指包内真实存在的 `preset/skills/local-qa`；
     · 工具面行只把只读工具注册进**本作用域**——此后 Marmuse 的原生工具住在「学习模式」
       预设作用域里，这条会话继承不到，所以那半份 `restrict({ deny })` 已经拆了；
     · 只读工具的外部行为：正常节点给得出正文与这一节点的题；不存在的节点、越界的 id 给「没有」；
       跑一遍工作区文件清单逐字不变（`writes` 空）；
     · 占位符：`preset/qa/agent.cordis.yml` 少了 `__MARMUSE_SKILLS__` 时安装必须抛。

   数据按需创建并在测试后清理：夹具在 `fixtures/tools.mjs`（临时 HOME + 最小科目），跑完即删。 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

import { parseYaml } from '../../lib/core/yaml.ts';
import { useHome, writeSubject } from './fixtures/tools.mjs';
import { COPY_ALL } from './fixtures/copy.mjs';
import { removeFile } from './fixtures/fs-rm.mjs';
import { grantQaSubject, registerQaCapability } from '../../lib/workspace/qa-capability.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const QA_PRESET_FILE = path.join(ROOT, 'preset', 'qa', 'agent.cordis.yml');
const QA_METADATA_FILE = path.join(ROOT, 'preset', 'qa', 'preset.yml');
const LEARNING_PRESET_FILE = path.join(ROOT, 'preset', 'learning', 'agent.cordis.yml');

const { STUDY_TOOL_NAMES } = await import(pathToFileURL(
  path.join(ROOT, 'lib', 'tools', 'index.ts')).href);
const { LESSON_READ_TOOL_NAME } = await import(pathToFileURL(
  path.join(ROOT, 'lib', 'tools', 'lesson-read.ts')).href);

function pluginsOf(file) {
  const rows = parseYaml(fs.readFileSync(file, 'utf8'),
    { file, tags: 'expression', blockScalars: true });
  assert.ok(Array.isArray(rows), `${file} 必须是插件列表`);
  return rows;
}

function metadataOf(file) {
  return parseYaml(fs.readFileSync(file, 'utf8'), { file, blockScalars: true });
}

/* ── 假 ctx：收注册、抓 restrict 调用 ─────────────────────────────────── */

/** 一条 falsy 的「宿主服务」ctx：这条行只用得到 tools / effect / get。 */
function fakeQaContext() {
  const definitions = new Map();
  const restrictCalls = [];
  const warnings = [];
  const ctx = {
    tools: {
      register: (definition) => {
        definitions.set(definition.name, definition);
        return () => definitions.delete(definition.name);
      },
      restrict: (filter) => {
        restrictCalls.push(filter);
        return () => {};
      },
    },
    effect: (fn) => fn(),
    get: () => undefined,
  };
  return { ctx, definitions, restrictCalls, warnings };
}

async function loadQaRow() {
  return import(pathToFileURL(path.join(ROOT, 'lib', 'tools', 'qa-preset.ts')).href);
}

async function mountQa(options) {
  const row = await loadQaRow();
  const fake = fakeQaContext(options);
  const previousWarn = console.warn;
  console.warn = (message) => { fake.warnings.push(String(message)); };
  try {
    row.apply(fake.ctx);
  } finally {
    console.warn = previousWarn;
  }
  return { row, ...fake };
}

/* ── 一、预设形状 ─────────────────────────────────────────────────────── */

test('答疑模式与学习模式并列：id/名/order 各自独立，插件行只保留最小只读五项', () => {
  const rows = pluginsOf(QA_PRESET_FILE);
  assert.deepEqual(rows.map(row => row.id),
    ['persona', 'skill-filesystem', 'tool-skill', 'marmuse-qa-tools', 'tool-web'],
    '答疑预设只保留最小只读面（人设 + local-qa + 只读课件/术语/目录 + 按需只读联网）');
  // 逐条点名「一个都不在」：bash / 文件读写 / 搜索 / jobs / 子 agent / workflow / plan / todo。
  const forbiddenIds = ['tool-bash', 'tool-pwsh', 'tool-fs', 'tool-fs-search', 'tool-jobs',
    'delegation', 'tool-subagent', 'tool-subagent-control', 'tool-subagent-list-agents',
    'workflow-ptc', 'tool-workflow', 'tool-ralph', 'planning', 'plan-mode', 'tool-todo',
    'tool-goal', 'command-goal', 'tool-ask-user', 'present', 'compaction'];
  for (const id of forbiddenIds) {
    assert.ok(!rows.some(row => row.id === id), `答疑预设里不该有 ${id}`);
  }
  // 名字模式再兜一遍：换一个 id 也不许把这类能力带进来。
  for (const row of rows) {
    assert.doesNotMatch(String(row.name),
      /bash|pwsh|tool-fs|subagent|workflow|tool-jobs|plan-mode|tool-todo|ralph|compaction|present/,
      `${row.id} 不是答疑会话该有的能力行`);
  }

  const persona = rows.find(row => row.id === 'persona');
  assert.equal(persona.name, '@deepseek-ai/dsh-persona');
  assert.equal(persona.config.suffix, '',
    '答疑 persona 不写工作目录：DSH 0.2.1 只注册 provider / model，cwd 走 runtime context');
  assert.ok(persona.config.prefix.includes('就地答疑'), 'persona 要写明它是阅读端的就地答疑');
  assert.ok(persona.config.prefix.includes('__MARMUSE_SKILLS__/local-qa'),
    'persona 要写明按这一份规范答');
  // 技能正文要经工具加载，首轮人设本身应覆盖这些边界。
  for (const boundary of [/只读/, /未作答原题.*严格提示/, /重新提交.*再次调用/,
    /默认只读本科目/, /未获授权.*停止跨科读取/, /不得将.*作答记录.*发给外部服务/]) {
    assert.match(persona.config.prefix, boundary);
  }
  // 验收第 3 条：越界那一步点名写在 **persona** 上（不只写在 local-qa 的 SKILL.md 里）
  assert.ok(persona.config.prefix.includes('这值得单独讲') && persona.config.prefix.includes('总控'),
    'persona 要写明「问题超出这一段时明说这值得单独讲、让他回会话找总控」');

  const skills = rows.find(row => row.id === 'skill-filesystem');
  assert.equal(skills.config.includeDefaultRoots, false);
  assert.deepEqual(skills.config.customSkillDirs, ['__MARMUSE_SKILLS__/local-qa'],
    '技能目录只含 local-qa 一个：指到 preset/skills 会给出全部 12 个');
  const qaRoot = path.join(ROOT, 'preset', 'skills', 'local-qa');
  assert.equal(fs.existsSync(path.join(qaRoot, 'SKILL.md')), true,
    '声明的那个目录必须真在包里（宿主只扫一层：根下那个 .md 就是一份技能）');

  // 与学习模式并列：metadata 各自独立
  const learning = metadataOf(path.join(ROOT, 'preset', 'learning', 'preset.yml'));
  const qa = metadataOf(QA_METADATA_FILE);
  assert.equal(typeof qa.name, 'string');
  assert.notEqual(qa.name, learning.name);
  assert.equal(qa.order, 20);
  assert.notEqual(qa.order, learning.order);

  // 那条工具面行必须解析得到：npm 先经 JS 入口初始化包内 TS 加载。
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(manifest.exports['./qa-preset'], './bin/qa-preset.mjs');
  assert.ok(manifest.files.includes('preset/qa/**'), '发出去的包里必须带 preset/qa/**');
  assert.ok(rows.some(row => row.id === 'marmuse-qa-tools'
    && row.name === 'marmuse-local/qa-preset'));
});

test('学习模式那一侧的插件行没被这次改动碰到（两条预设各自独立）', () => {
  const learning = pluginsOf(LEARNING_PRESET_FILE).map(row => row.id);
  assert.ok(learning.includes('tool-bash') && learning.includes('delegation'),
    '学习模式照旧带着它的完整面');
  assert.ok(!learning.includes('marmuse-qa-tools'), '学习模式不挂答疑那条工具面行');
  const qa = pluginsOf(QA_PRESET_FILE).map(row => row.id);
  assert.ok(!qa.includes('agent-instructions'), '答疑模式不留 agent-instructions（最小面）');
});

/* ── 二、工具面：只读工具进本作用域，原生工具不再需要 deny──────── */

test('答疑预设的工具面行只把只读工具注册进本作用域，不再调 restrict', async () => {
  const { definitions, restrictCalls, warnings } = await mountQa();
  assert.deepEqual(warnings, [], '正常路径不该有警告');
  // 原生工具搬进「学习模式」预设作用域之后，这条会话继承不到它们——deny 那一半拆了
  assert.deepEqual(restrictCalls, [], '不再需要 restrict({ deny })');

  assert.deepEqual([...definitions.keys()], [LESSON_READ_TOOL_NAME]);
  const definition = definitions.get(LESSON_READ_TOOL_NAME);
  assert.deepEqual(definition.declaration.writes, {}, '只读：一个写域都不声明');
  assert.deepEqual([...definition.declaration.reads], ['lessons', 'pool', 'attempts', 'subjects']);
  assert.equal(definition.parameters.required.includes('node'), true);
  assert.equal(Object.hasOwn(definition.parameters.properties, 'subject'), true);
  const guide = fs.readFileSync(path.join(ROOT, 'preset/skills/learning-system/references/tools.md'), 'utf8');
  const row = guide.split('\n').find(line => line.startsWith('| `' + LESSON_READ_TOOL_NAME + '` |'));
  assert.ok(row, '工具速查缺少答疑工具参数行');
  const params = [...row.split('|')[2].matchAll(/`(\w+)(\??)`/g)].map(m => m[1] + m[2]);
  const expected = Object.keys(definition.parameters.properties)
    .map(key => definition.parameters.required.includes(key) ? key : key + '?');
  assert.deepEqual(params.sort(), expected.sort(), '答疑工具参数与可选标记须和注册信息一致');

  // 它**不**进学习面那八个原生工具的名字表（两张表并列、不混）
  assert.equal(STUDY_TOOL_NAMES.length, 8);
  assert.ok(!STUDY_TOOL_NAMES.includes(LESSON_READ_TOOL_NAME));
});

/* ── 三、只读工具的外部行为（按需创建并在测试后清理的工作区）────────────────────────── */

/** 工作区文件清单（相对路径 + 字节 sha256），逐字比对「跑一遍不写盘」用。 */
function snapshotTree(dir, prefix = '') {
  const entries = [];
  for (const dirent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = prefix ? `${prefix}/${dirent.name}` : dirent.name;
    const full = path.join(dir, dirent.name);
    if (dirent.isDirectory()) entries.push(...snapshotTree(full, relative));
    else entries.push([relative, crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')]);
  }
  return entries;
}

async function callLessonRead(spec, args, agent) {
  const definition = spec.definitions.get(LESSON_READ_TOOL_NAME);
  const context = { signal: new AbortController().signal };
  if (agent !== undefined) context.agent = { id: agent };
  return definition.execute(args, context);
}

test('只读工具：正常节点给得出正文与这一节点的题，且跑一遍工作区文件清单逐字不变', async (t) => {
  const { workspace } = useHome(t, { withWorkspace: true });
  writeSubject(workspace, 'demo');
  const spec = await mountQa();
  const before = snapshotTree(workspace);
  const id = 'marmuse-qa-read';
  registerQaCapability(id, workspace, 'demo');
  const value = await callLessonRead(spec, { node: 'var' }, id);
  assert.equal(value.found, true, JSON.stringify(value));
  assert.equal(value.subject, 'demo');
  assert.equal(value.file, '0001-var.md');
  assert.match(value.markdown, /正文一段/);
  assert.deepEqual(value.questions.map(group => group.anchor), ['什么是变量']);
  assert.deepEqual(value.questions[0].questions, [{ kind: '开放题', q: '题面', answer: '参考答案', criteria: '判分要点' }]);
  assert.deepEqual(value.attempts, {});
  assert.deepEqual(value.glossary, []);
  assert.deepEqual(value.outline, []);
  assert.deepEqual(value.alsoIn, []);
  assert.deepEqual(snapshotTree(workspace), before, '只读工具跑一遍不许动工作区里任何一个字节');

  // 写入一条学生作答与术语表后，只读工具能同时读回题库、作答、同科术语表与目录，且不改盘面
  const attemptsDir = path.join(workspace, '.learning', 'subjects', 'demo', 'attempts');
  fs.mkdirSync(attemptsDir, { recursive: true });
  fs.writeFileSync(path.join(attemptsDir, '0001-var.json'), JSON.stringify({
    节点: 'var',
    课件: '0001-var.md',
    题: {
      '什么是变量#0': {
        上次结果: { 选: 0, 对: false, 时: '2026-10-01T00:00:00.000Z' },
        历史: [{ 选: 0, 对: false, 时: '2026-10-01T00:00:00.000Z' }],
      },
    },
  }));
  fs.writeFileSync(path.join(workspace, '.learning', 'subjects', 'demo', 'GLOSSARY.md'),
    '# 术语表\n\n## 术语\n\n**变量**: 给值贴上的可变名字标签。\n_Avoid_: 盒子\n');
  const withAttempts = await callLessonRead(spec, { node: 'var', subject: 'demo', includeSubjectContext: true }, id);
  assert.equal(withAttempts.found, true);
  assert.equal(withAttempts.attempts['什么是变量#0']['上次结果']['选'], 0);
  assert.deepEqual(withAttempts.glossary, [{ term: '变量', def: '给值贴上的可变名字标签。' }]);
  assert.ok(withAttempts.outline.some((item) => item.id === 'var'), '应返回同科目大纲目录供回查前置课');
  const rendered = spec.definitions.get(LESSON_READ_TOOL_NAME).output.render({ node: 'var' }, withAttempts)[0].text;
  assert.match(rendered, /## 这一节点的题/);
  assert.match(rendered, /Q1:/);
  // 多锚点分组下，marmuse_lesson_read 的题号与阅读端一致连续递增（Q1、Q2、Q3）
  const multiRendered = spec.definitions.get(LESSON_READ_TOOL_NAME).output.render({ node: 'var' }, {
    ...withAttempts,
    questions: [
      { anchor: '锚点一', questions: [{ q: '一' }, { q: '二' }] },
      { anchor: '锚点二', questions: [{ q: '三' }] },
    ],
  })[0].text;
  assert.match(multiRendered, /锚点：锚点一[\s\S]*Q1:[\s\S]*Q2:[\s\S]*锚点：锚点二[\s\S]*Q3:/);
  assert.equal((multiRendered.match(/Q1:/g) || []).length, 1, '第二锚点组不应重回 Q1');
  assert.match(rendered, /## 学生在本节点的作答/);
  assert.match(rendered, /## 本科目术语表/);
  assert.match(rendered, /\*\*变量\*\*：给值贴上的可变名字标签。/);
  assert.doesNotMatch(rendered, /别叫：/);
  assert.match(rendered, /## 本科目目录（仅同科回查用）/);

  // 节点在别的科目里也有时如实列出来（节点 id 只在科目内唯一）；传 subject 可精确消歧
  writeSubject(workspace, 'other', {
    nodes: [{ id: 'var', title: '变量（另一门课）' }],
    secondLesson: false,
  });
  const beforeSecond = snapshotTree(workspace);
  grantQaSubject(id, workspace, 'other');
  const ambiguous = await callLessonRead(spec, { node: 'var' }, id);
  assert.equal(ambiguous.found, true);
  assert.equal(ambiguous.subject, 'demo', '默认选会话原科目');
  assert.deepEqual(ambiguous.alsoIn, ['other']);
  const disambiguated = await callLessonRead(spec, { node: 'var', subject: 'other' }, id);
  assert.equal(disambiguated.found, true);
  assert.equal(disambiguated.subject, 'other');
  assert.deepEqual(disambiguated.alsoIn, ['demo']);
  assert.deepEqual(snapshotTree(workspace), beforeSecond);
});

test('只读工具：不存在的节点、越界的 id、没有正文的节点都给「没有」', async (t) => {
  const { workspace } = useHome(t, { withWorkspace: true });
  writeSubject(workspace, 'demo', { pool: null, secondLesson: false });
  const spec = await mountQa();
  const before = snapshotTree(workspace);
  const id = 'marmuse-qa-missing';
  registerQaCapability(id, workspace, 'demo');
  for (const node of ['nope', '../subject', 'a/b', '..', '']) {
    const value = await callLessonRead(spec, { node }, id);
    assert.equal(value.found, false, `${JSON.stringify(node)} 应给「没有」：${JSON.stringify(value)}`);
    assert.equal(typeof value.reason, 'string');
    assert.ok(value.reason.length > 0, '「没有」也要给一句能读的理由');
  }
  // 节点在大纲里、但正文文件还没落盘：同样是「拿不到正文」
  const { workspace: empty } = useHome(t, { withWorkspace: true });
  writeSubject(empty, 'demo', { secondLesson: true });
  removeFile(path.join(empty, '.learning', 'subjects', 'demo', 'lessons', '0002-fn.md'));
  registerQaCapability(id, empty, 'demo');
  const missingFile = await callLessonRead(spec, { node: 'fn' }, id);
  assert.equal(missingFile.found, false);
  assert.match(missingFile.reason, /fn/);
  assert.deepEqual(snapshotTree(workspace), before);
});

test('答疑 capability：默认锁在同科，跨科读取必须授权', async (t) => {
  const { workspace } = useHome(t, { withWorkspace: true });
  writeSubject(workspace, 'demo');
  writeSubject(workspace, 'other', { nodes: [{ id: 'var', title: '另一课' }], secondLesson: false });
  const spec = await mountQa();
  const sessionId = 'marmuse-qa-capability-test';
  registerQaCapability(sessionId, workspace, 'demo');

  // 其他科目的题库损坏，也不应干扰当前答疑或暴露其文件名。
  writeSubject(workspace, 'unrelated');
  fs.writeFileSync(path.join(workspace, '.learning', 'subjects', 'unrelated', 'lessons', '0001-var.quiz.json'), '{');
  const same = await callLessonRead(spec, { node: 'var', subject: 'demo' }, sessionId);
  assert.equal(same.found, true);
  assert.deepEqual(same.alsoIn, [], '未授权时不透露其他科目的同名节点');
  for (const options of [{}, { includeSubjectContext: true }]) {
    const denied = await callLessonRead(spec, { node: 'var', subject: 'other', ...options }, sessionId);
    assert.equal(denied.found, false);
    assert.match(denied.reason, /授权/);
  }

  assert.ok(grantQaSubject(sessionId, workspace, 'other'));
  const later = Date.now() + 365 * 86400000;
  t.mock.method(Date, 'now', () => later);
  assert.equal((await callLessonRead(spec, { node: 'var' }, sessionId)).found, true);
  const granted = await callLessonRead(spec, { node: 'var', subject: 'other' }, sessionId);
  assert.equal(granted.found, true);
  assert.equal(granted.subject, 'other');
  assert.deepEqual(granted.alsoIn, ['demo']);
});

test('答疑 capability：重启后仅从同书库的开场指针恢复本科目', async (t) => {
  const { workspace } = useHome(t, { withWorkspace: true });
  writeSubject(workspace, 'demo');
  const { registerAskSessionRoute, lessonPointer, memoryMessage } = await import('../../lib/ask/session.ts');
  const spec = await mountQa();
  const id = 'marmuse-qa-' + crypto.randomUUID();
  const header = { id, cwd: workspace + '-other', agentPreset: 'marmuse-qa' };
  const pointer = lessonPointer({ nodeId: 'var', subjectSlug: 'demo', lesson: 'demo/var.md' });
  const events = [{ type: 'user/message', data: memoryMessage(pointer) }];
  const query = { async observeSession() { return { header, events, [Symbol.dispose]() {} }; } };
  registerAskSessionRoute({ inject() {}, get: name => name === 'sessionQuery' ? query : undefined });
  const read = subject => callLessonRead(spec, { node: 'var', subject }, id);
  assert.equal((await read('demo')).found, false);
  header.cwd = workspace;
  events.unshift({ type: 'turn/start' });
  assert.equal((await read('demo')).found, false);
  events.shift();
  assert.match((await read('other')).reason, /授权/);
  assert.equal((await read('demo')).found, true);
});

test('只读工具：没有工作区也给「没有」，不抛', async (t) => {
  useHome(t, { withWorkspace: false });
  const spec = await mountQa();
  const id = 'marmuse-qa-no-library';
  registerQaCapability(id, 'missing', 'demo');
  const value = await callLessonRead(spec, { node: 'var' }, id);
  assert.equal(value.found, false);
  assert.match(value.reason, /工作区|读不到/);
});

/* ── 四、占位符：答疑预设少了它就装不上 ────────────────────────────────── */

test('preset/qa/agent.cordis.yml 带 __MARMUSE_SKILLS__；缺了安装必须抛', async (t) => {
  const qaText = fs.readFileSync(QA_PRESET_FILE, 'utf8');
  assert.ok(qaText.includes('__MARMUSE_SKILLS__'), '占位符由安装器换成引擎侧绝对路径');
  // 把「包」缩成 bin/ + package.json + 两份预设，其中答疑那份被动过手脚——不动仓库里的真件。
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-qa-placeholder-'));
  t.after(() => removeTree(base));
  const packageDir = path.join(base, '包');
  fs.cpSync(path.join(ROOT, 'bin'), path.join(packageDir, 'bin'), COPY_ALL);
  // 测试包自含源码，避免沙箱清理目录联接时递归到源码目录。
  fs.cpSync(path.join(ROOT, 'lib'), path.join(packageDir, 'lib'), COPY_ALL);
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(packageDir, 'package.json'));
  fs.cpSync(path.join(ROOT, 'preset', 'learning'), path.join(packageDir, 'preset', 'learning'), COPY_ALL);
  fs.cpSync(path.join(ROOT, 'preset', 'qa'), path.join(packageDir, 'preset', 'qa'), COPY_ALL);
  const agentFile = path.join(packageDir, 'preset', 'qa', 'agent.cordis.yml');
  fs.writeFileSync(agentFile, fs.readFileSync(agentFile, 'utf8')
    .replaceAll('__MARMUSE_SKILLS__', 'preset/skills'));
  const { requiredNotices } = await import('../../lib/workspace/notices.mjs');
  for (const file of requiredNotices) {
    fs.mkdirSync(path.dirname(path.join(packageDir, file)), { recursive: true });
    fs.copyFileSync(path.join(ROOT,file),path.join(packageDir,file));
  }
  const { installPayload } = await import('../../lib/workspace/install.mjs');
  assert.throws(() => installPayload({ packageRoot: packageDir,
    native: true, profile: 'web', dshHome: path.join(base, 'home', '.dsh'),
    workspaceArg: path.join(base, 'home', '学习资料'),
  }), /__MARMUSE_SKILLS__/);
});
