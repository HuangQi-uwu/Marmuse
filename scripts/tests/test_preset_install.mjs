import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { installPreset } from '../../lib/workspace/preset.ts';
import { parseYaml } from '../../lib/core/yaml.ts';
import { COPY_ALL } from './fixtures/copy.mjs';
import { removeFile, removeTree } from './fixtures/fs-rm.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PLUGIN = '@deepseek-ai/dsh-agent-preset';
const BEGIN = '# BEGIN MARMUSE LEARNING PRESET';
const BUNDLE = 'marmuse-local';

/** 解析一份补丁文件。`!!js` 与 CordisLoader 同口径：读成它的标量原文。
    生产代码（`PATCH_PARSE_OPTIONS`）还开了多行 plain / 引号标量 / 跨行流式集合：DSH 设置页与宿主写盘
   都会把长文本和模型清单折行。 */
function parsed(file) {
  return parseYaml(fs.readFileSync(file, 'utf8'), {
    file, tags: 'scalar', blockScalars: true, documentMarkers: true, plainScalarContinuation: true,
    quotedScalarContinuation: true, flowCollectionContinuation: true,
  });
}

/** 展开托管行进 insert/group 的嵌套（与安装器内部的 rows() 同一口径）。 */
function rows(data) {
  const found = [];
  for (const row of Array.isArray(data) ? data : []) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    found.push(row);
    if (Array.isArray(row.insert)) found.push(...rows(row.insert));
    if (row.group === true && Array.isArray(row.config)) found.push(...rows(row.config));
  }
  return found;
}

/** 在临时 HOME 里摆一份可安装的预设目录（真预设的副本：学习 + 答疑）。 */
function fixture(t) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-preset-'));
  // 临时 HOME 里有一层中文目录（`dsh O'Brien 中文/`）：递归 rmSync 在非 ASCII 上会崩，
  // 清理走 fs-rm.mjs 的安全写法。
  t.after(() => removeTree(temporary));
  const home = path.join(temporary, "dsh O'Brien 中文");
  const staged = path.join(home, 'staged-learning');
  const stagedQa = path.join(home, 'staged-qa');
  fs.mkdirSync(home, { recursive: true });
  fs.cpSync(path.join(ROOT, 'preset', 'learning'), staged, COPY_ALL);
  fs.cpSync(path.join(ROOT, 'preset', 'qa'), stagedQa, COPY_ALL);
  const patch = path.join(home, 'profiles', 'web', 'cordis.patch.yml');
  fs.mkdirSync(path.dirname(patch), { recursive: true });
  return { temporary, home, staged, stagedQa, patch };
}

function invoke(f, {profile, qa} = {}) {
  return installPreset({ presetDir:f.staged, dshHome:f.home, profile,
    ...(qa ? {extraPresets:[{id:'marmuse-qa',dir:f.stagedQa}]} : {}) });
}
function withoutDsh(t) {
  const previous = process.env.PATH;
  process.env.PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-nodsh-')), 'no-programs');
  t.after(() => { process.env.PATH = previous; });
}

test('profile 名不能越界，也不能指向保留位置', (t) => {
  const f = fixture(t);
  for (const profile of ['../web', 'a/b', 'a\\b', '.', '..', '', 'node_modules']) {
    assert.throws(() => invoke(f, { profile }), /--profile/, `profile=${JSON.stringify(profile)}`);
    assert.equal(fs.existsSync(f.patch), false, `profile=${JSON.stringify(profile)}`);
  }
  const custom = 'study.local 中文';
  invoke(f, { profile: custom });
  assert.ok(!fs.existsSync(path.join(f.home, 'profiles', custom, 'cordis.patch.yml')));
  assert.equal(fs.existsSync(f.patch), false);
});
test('预设让角色能派一层：maxDepth 显式写 2，fork 保持关闭', (t) => {
  const f = fixture(t);
  invoke(f);
  const rows = [];
  const walk = (value) => {
    if (Array.isArray(value)) { for (const item of value) walk(item); return; }
    if (value && typeof value === 'object') { rows.push(value); for (const item of Object.values(value)) walk(item); }
  };
  walk(parsed(path.join(f.staged, 'agent.cordis.yml')));
  const byId = new Map(rows.filter(row => row.id).map(row => [row.id, row]));
  assert.equal(byId.get('tool-subagent').config.maxDepth, 2,
    'tool-subagent 必须显式写 maxDepth（省略=1，角色派不动）');
  assert.equal(byId.get('tool-subagent-fork').disabled, true, 'fork 必须保持关闭');
});

test('bundle 模式：不读 dsh、不写 profile，直接给 DSH 一份可用 config', (t) => {
  const f = fixture(t);
  withoutDsh(t);
  const result = invoke(f);
  assert.equal(result.mode, 'bundle');
  assert.equal(result.patchChanged, false);
  assert.equal(fs.existsSync(f.patch), false);
  const config = result.config;
  assert.equal(config.id, 'marmuse-learning');
  assert.equal(config.name, '学习模式');
  const bash = config.plugins.find(row => row.id === 'tool-bash');
  assert.deepEqual(bash.disabled, { __jsExpr: "process.platform === 'win32'" });
  const delegation = config.plugins.find(row => row.id === 'delegation');
  const engine = '@deepseek-ai/dsh-workflow-ptc';
  for (const name of [engine, '@deepseek-ai/dsh-tool-workflow', '@deepseek-ai/dsh-tool-ralph']) {
    const row = delegation.config.find(item => item.name === name);
    const disabled = new Function('process', 'ctx', 'return ' + row.disabled.__jsExpr);
    const check = missing => disabled({ getBuiltinModule: () => ({
      createRequire: () => ({ resolve(id) { if (id === missing) throw new Error('absent'); return id; } }),
    }) }, { baseUrl: f.staged });
    assert.equal(check(null), false);
    assert.equal(check(name), true);
    assert.equal(check(engine), true);
  }
  assert.ok(fs.readFileSync(path.join(f.staged, 'agent.cordis.yml'), 'utf8').includes('dsh-workflow-ptc'));
});

test('profile 补丁里的多行 plain 标量不挡注册（DSH 0.2.1 设置页的真实形态）', (t) => {
  const f = fixture(t);
  // DSH 设置页把长 description 折到下一行：合法 YAML，旧解析器读不了就会让插件整条跳过。
  fs.writeFileSync(f.patch, [
    '- id: llm-deepseek-account',
    '  name: "@deepseek-ai/dsh-llm-deepseek-account"',
    '  config:',
    '    models:',
    '      - id: deepseek-v4-pro',
    '        description: Stronger agentic coding, knowledge, and difficult reasoning; suited',
    '          to complex or quality-critical tasks at higher cost.',
    '',
  ].join('\n'), 'utf8');
  // 原生 bundle：不写 profile，但启动时必须读得动它。
  const bundled = invoke(f);
  assert.equal(bundled.mode, 'bundle');
  assert.equal(bundled.config.id, 'marmuse-learning');
  const rows = parsed(f.patch);
  assert.equal(rows[0].config.models[0].description,
    'Stronger agentic coding, knowledge, and difficult reasoning; suited to complex or quality-critical tasks at higher cost.');
  assert.ok(!rows.some((row) => row.insert?.[0]?.config?.id === 'marmuse-learning'));
});

test('profile 补丁里的跨行双引号标量不挡注册（宿主按 80 列重排写盘的真实形态）', (t) => {
  const f = fixture(t);
  // 宿主用 yaml 库默认的 lineWidth 80 写盘：长的双引号字符串被折到下一行，仍是合法 YAML。
  fs.writeFileSync(f.patch, [
    '- id: some-plugin',
    '  config:',
    '    hover:',
    '      textZh: "Nov 4–15: Receive a daily free allowance. Subscribers enjoy higher',
    '        quotas."',
    '',
  ].join('\n'), 'utf8');
  const bundled = invoke(f);
  assert.equal(bundled.mode, 'bundle');
  assert.equal(bundled.config.id, 'marmuse-learning');
  const rows = parsed(f.patch);
  assert.equal(rows[0].config.hover.textZh,
    'Nov 4–15: Receive a daily free allowance. Subscribers enjoy higher quotas.');
  assert.ok(!rows.some((row) => row.insert?.[0]?.config?.id === 'marmuse-learning'));
});

test('profile 补丁里的跨行流式集合不挡注册（模型清单写成 `- {` 换行）', (t) => {
  const f = fixture(t);
  // 标准 YAML 的跨行 flow mapping；旧解析器在 `- {` 那一行就炸，插件于是整条跳过（预设不注册、
  // config 不落盘），用户只看到一句 console.warn。
  fs.writeFileSync(f.patch, [
    '- id: llm-deepseek-account',
    '  name: "@deepseek-ai/dsh-llm-deepseek-account"',
    '  config:',
    '    models:',
    '      - {',
    '          id: "openai/gpt-6-luna",',
    '          name: "GPT-6 Luna",',
    '          contextWindow: 1050000',
    '        }',
    '    enabled: true',
    '',
  ].join('\n'), 'utf8');
  // 原生 bundle：不写 profile，但启动时必须读得动它。
  const bundled = invoke(f);
  assert.equal(bundled.mode, 'bundle');
  assert.equal(bundled.config.id, 'marmuse-learning');
  const rows = parsed(f.patch);
  assert.deepEqual(rows[0].config.models[0],
    { id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', contextWindow: 1050000 });
  assert.equal(rows[0].config.enabled, true);
  assert.ok(!rows.some((row) => row.insert?.[0]?.config?.id === 'marmuse-learning'));
});

test('bundle 拒绝手动声明（profile 或全局），且不写盘', (t) => {
  const f = fixture(t);
  const declaration = `- insert:\n  - id: user-learning\n    name: "${PLUGIN}"\n`
    + '    config: {id: marmuse-learning, name: Custom, plugins: []}\n';
  for (const globalPatch of [false, true]) {
    for (const id of ['marmuse-learning', 'marmuse-qa']) {
      fs.writeFileSync(f.patch, '[]\n', 'utf8');
      const homePatch = path.join(f.home, 'cordis.patch.yml');
      fs.writeFileSync(homePatch, '[]\n', 'utf8');
      const conflict = globalPatch ? homePatch : f.patch;
      const text = declaration.replace('marmuse-learning', id);
      fs.writeFileSync(conflict, text, 'utf8');
      fs.writeFileSync(path.join(path.dirname(f.patch), 'package.json'),
        JSON.stringify({ dsh: { profile: { bundles: [BUNDLE] } } }), 'utf8');
      const before = fs.readFileSync(path.join(f.staged, 'agent.cordis.yml'));
      const output = path.join(f.home, 'blocked.patch.yml');
      assert.throws(() => invoke(f, { qa: true }), new RegExp(id));
      assert.equal(fs.readFileSync(conflict, 'utf8'), text);
      assert.deepEqual(fs.readFileSync(path.join(f.staged, 'agent.cordis.yml')), before);
      assert.equal(fs.existsSync(output), false);
    }
  }
});

test('坏的 bundle 清单或坏补丁失败且不写盘', (t) => {
  const f = fixture(t);
  const manifest = path.join(path.dirname(f.patch), 'package.json');
  fs.writeFileSync(f.patch, '[]\n', 'utf8');
  for (const value of ['{broken', '[]', '{"dsh": null}',
    '{"dsh":{"profile":{"bundles":"marmuse-local"}}}', '{"dsh":{"profile":{"bundles":[null]}}}']) {
    fs.writeFileSync(manifest, value, 'utf8');
    const before = fs.readFileSync(path.join(f.staged, 'agent.cordis.yml'));
    assert.throws(() => invoke(f), /package\.json/, value);
    assert.equal(fs.readFileSync(f.patch, 'utf8'), '[]\n');
    assert.deepEqual(fs.readFileSync(path.join(f.staged, 'agent.cordis.yml')), before);
  }
  // `f.home` 里带中文（`dsh O'Brien 中文/`）：Node 24 的 rmSync 在这个路径上删文件会
  // **静默不删**，于是下一个用例读到的还是上一轮那份 `bundles: [null]`，报出来的是
  // 「必须是包名列表」而不是「补丁缺标记」——换成 unlinkSync 才有「清单已删」这个前提。
  removeFile(manifest);
  fs.writeFileSync(f.patch, `${BEGIN}\n- id: incomplete\n`, 'utf8');
  assert.throws(() => invoke(f, { bundle: true }), /标记/);
});
test('bundle 模式给两条 config：学习的字段名一字不改，答疑的另给 qaConfig', (t) => {
  const f = fixture(t);
  withoutDsh(t);
  const result = invoke(f, { qa: true });
  assert.equal(result.mode, 'bundle');
  assert.equal(result.patchChanged, false);
  assert.equal(fs.existsSync(f.patch), false);
  assert.equal(result.config.id, 'marmuse-learning');
  assert.equal(result.config.name, '学习模式');
  assert.equal(result.qaConfig.id, 'marmuse-qa');
  assert.equal(result.qaConfig.name, '答疑模式');
  assert.equal(result.qaConfig.description.includes('答疑'), true);
  assert.deepEqual(result.qaConfig.plugins.find(row => row.id === 'skill-filesystem')
    .config.customSkillDirs, ['__MARMUSE_SKILLS__/local-qa']);
  // 最小面：那条插件行只有五行，没有 shell / 文件 / 子 agent / workflow
  assert.deepEqual(result.qaConfig.plugins.map(row => row.id),
    ['persona', 'skill-filesystem', 'tool-skill', 'marmuse-qa-tools', 'tool-web']);
  // 不带 qa 时旧形状仍然只有 config、没有 qaConfig
  const alone = invoke(f);
  assert.equal('qaConfig' in alone, false);
});

/* DSH 0.2.1 起 prompt loop 只注册 provider / model 两个提示变量；工作目录由
   working-directory 服务作为 required runtime context 投递，不是 `{{cwd}}`。persona 的
   prefix/suffix 是严格模板：出现未注册的 `{{…}}` 会在渲染 `deployment:persona-suffix`
   时整轮抛错。两条预设都会发货，所以两条都钉住。 */
test('两条预设的 persona 模板只引用 DSH 注册的提示变量', () => {
  const registered = new Set(['provider', 'model']);
  const files = [
    ['学习模式', path.join(ROOT, 'preset', 'learning', 'agent.cordis.yml')],
    ['答疑模式', path.join(ROOT, 'preset', 'qa', 'agent.cordis.yml')],
  ];
  for (const [label, file] of files) {
    const plugins = parseYaml(fs.readFileSync(file, 'utf8'),
      { file, tags: 'expression', blockScalars: true });
    const persona = plugins.find(row => row.id === 'persona');
    assert.ok(persona, `${label} 必须有 persona 行`);
    assert.equal(persona.config.suffix ?? '', '',
      `${label} 的 persona suffix 必须为空：工作目录由 runtime context 提供，不是提示变量`);
    const walk = (value, where) => {
      if (typeof value === 'string') {
        for (const [, name] of value.matchAll(/\{\{([^{}]*)\}\}/g)) {
          assert.ok(registered.has(name),
            `${label} 的 persona.${where} 引用了未注册的提示变量 {{${name}}}（DSH 0.2.1 只注册 provider / model）`);
        }
        return;
      }
      if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) walk(child, `${where}.${key}`);
      }
    };
    walk(persona.config, 'config');
  }
});

test('栖白安装及重复更新保留另一插件的预设和托管块', t => {
  const f = fixture(t);
  const previous = [
    '# BEGIN STUDYMATE LEARNING PRESET',
    '- insert:',
    '  - id: studymate-learning-preset',
    '    name: "' + PLUGIN + '"',
    '    config: {id: learning, name: 旧学习模式, plugins: []}',
    '  - id: studymate-qa-preset',
    '    name: "' + PLUGIN + '"',
    '    config: {id: qa, name: 旧答疑模式, plugins: []}',
    '# END STUDYMATE LEARNING PRESET',
  ].join('\n');
  fs.writeFileSync(f.patch, previous + '\n');
  invoke(f, { qa: true });
  invoke(f, { qa: true });
  assert.ok(fs.readFileSync(f.patch, 'utf8').includes(previous));

  assert.deepEqual(rows(parsed(f.patch)).filter(r=>r.name===PLUGIN).map(r=>r.config.id), ['learning','qa']);
});
