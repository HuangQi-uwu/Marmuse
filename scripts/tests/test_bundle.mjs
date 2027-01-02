import { removeTree } from './fixtures/fs-rm.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { parseYaml } from '../../lib/core/yaml.ts';
import { verifyProvenance } from '../release/provenance.mjs';
import { packEntry, validateDistribution } from '../release/release.mjs';
import { readTarGz } from '../release/tarball.mjs';
import { COPY_ALL } from './fixtures/copy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const plugin = pathToFileURL(path.join(root, 'hosts/dsh/server/dsh-plugin.ts')).href;
// 原生加载下引擎就是**已安装的包自身**——package.json 与 package.json 里 files 带的
// scripts/、templates/、schemas/、docs/、preset/skills 都在这个目录里。
const packageSkills = path.join(root, 'preset', 'skills').split(path.sep).join('/');

/**
 * 把宿主提供的 schemastery 连同它的依赖放进目标 node_modules。
 *
 * 插件入口是静态 `import z from '@deepseek-ai/schemastery'`（与 dsh-win-pwsh7 同一条：
 * 宿主的模块解析只在加载期生效，运行期 dynamic import 拿不到）。这两个边界夹具里没有
 * 宿主，所以按宿主的形状补出来；真实 profile 里这些包在宿主那一层。
 */
function provideHostSchema(target) {
  for (const name of ['@deepseek-ai/schemastery', '@deepseek-ai/cosmokit', '@standard-schema/spec']) {
    const from = path.join(root, 'node_modules', ...name.split('/'));
    const to = path.join(target, 'node_modules', ...name.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, COPY_ALL);
  }
}

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-bundle-'));
  t.after(() => removeTree(dir));
  const home = path.join(dir, "家 O'Brien #1");
  const dshHome = path.join(home, '.dsh');
  const workspace = path.join(home, '学习资料');
  const env = { ...process.env, HOME: home, USERPROFILE: home, DSH_HOME: dshHome, MARMUSE_WORKSPACE: workspace };
  const patch = path.join(dshHome, 'profiles', 'web', 'cordis.patch.yml');
  const config = path.join(dshHome, 'marmuse-config.yaml');
  const run = (code, overrides = {}) => spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    env: { ...env, ...overrides }, encoding: 'utf8', timeout: 30000,
  });
  function boot(overrides = {}, scenario = 'normal', url = plugin) {
    return run(`import { apply } from ${JSON.stringify(url)};
      const scenario = ${JSON.stringify(scenario)};
      const state = {registered: 0, disposed: 0, warnings: [], configs: []};
      console.warn = message => {state.warnings.push(String(message));};
      const effects = [];
      const ctx = {
        get: () => ({name: 'web', home: process.env.DSH_HOME}),
        agentPresets: {register: async config => {
          state.configs.push(config);
          // 这里注册两条（学习 + 答疑）：state.config 仍是**学习模式**那一条，
          // 答疑那条在 state.configs 里（既有断言因此一个字都不用改）。
          state.config = state.configs.find(item => item.id === 'marmuse-learning') ?? config;
          state.registered++;
          if (scenario === 'duplicate') throw new Error('Duplicate agent preset: learning');
          return async () => { state.disposed++; };
        }},
        effect: async fn => {effects.push(await fn());},
      };
      try {await apply(ctx); for (const dispose of effects) await dispose();}
      catch (error) {state.error = error.message; process.exitCode = 1;}
      console.log(JSON.stringify(state));`, overrides);
  }
  function yaml(file) {
    return parseYaml(fs.readFileSync(file, 'utf8'),
      { file, tags: 'scalar', blockScalars: true, documentMarkers: true });
  }
  // 原生加载下引擎 = 已安装的包自身，所以这份夹具里没有 <dshHome>/marmuse/engine
  return { dir, env, dshHome, workspace, patch, config, run, boot, yaml };
}

function snapshot(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory()
      ? [[entry.name, 'directory'], ...snapshot(file).map(([name, hash]) => [path.join(entry.name, name), hash])]
      : [[entry.name, createHash('sha256').update(fs.readFileSync(file)).digest('hex')]];
  });
}

test('原生预设可按 ID 挂载，不出现在 DSH 选择器，卸载后恢复原列表方法', t => {
  const f = fixture(t);
  const result = f.run(`
    import assert from 'node:assert/strict';
    import { apply } from ${JSON.stringify(plugin)};
    class Registry {
      definitions = new Map([['standard', {id:'standard'}], ['marmuse-other', {id:'marmuse-other'}]]);
      async list() { return [...this.definitions.values()]; }
      async remoteExportList() { return { presets: (await this.list()).map(row => row.id) }; }
      async register(config) {
        this.definitions.set(config.id, config);
        assert.deepEqual((await this.remoteExportList()).presets, ['standard','marmuse-other']);
        return () => this.definitions.delete(config.id);
      }
      resolve(id) { return this.definitions.get(id); }
      mount(id) { return this.resolve(id).plugins; }
    }
    const registry = new Registry(), effects = [];
    await apply({
      get: () => ({ name:'web', home:process.env.DSH_HOME }),
      agentPresets: registry,
      effect: async fn => { effects.push(await fn()); },
    });
    assert.deepEqual((await registry.remoteExportList()).presets, ['standard','marmuse-other']);
    assert.ok(registry.mount('marmuse-learning').some(row => row.id === 'marmuse-tools'));
    assert.ok(registry.mount('marmuse-qa').some(row => row.id === 'marmuse-qa-tools'));
    for (const dispose of effects.reverse()) await dispose();
    assert.equal(Object.hasOwn(registry, 'list'), false);
    assert.equal(registry.definitions.size, 2);
  `);
  assert.equal(result.status, 0, result.stderr + result.stdout);
});

test('native loading initializes portable skills and owns the preset lifetime without a dsh subprocess', t => {
  const f = fixture(t);
  // 原生启动不允许改写包内技能。
  const skills = path.join(root, 'preset', 'skills');
  const skillsBefore = snapshot(skills);
  const result = f.boot();
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const state = JSON.parse(result.stdout);
  // 两条预设各注册一次（学习模式 + 答疑模式），各有自己的 disposer。
  assert.equal(state.registered, 2);
  assert.equal(state.disposed, 2);
  assert.deepEqual(state.warnings, []);
  assert.equal(state.config.id, 'marmuse-learning');
  assert.deepEqual(state.config.plugins.find(row => row.id === 'tool-bash').disabled,
    { __jsExpr: "process.platform === 'win32'" });
  assert.deepEqual(state.config.plugins.find(row => row.id === 'skill-filesystem').config.customSkillDirs,
    [packageSkills]);
  // 第二条是答疑模式：名字/顺序与学习并列，技能目录只指包内的 local-qa，工具面含只读课件与联网工具。
  const qa = state.configs.find(item => item.id === 'marmuse-qa');
  assert.ok(qa, '答疑模式必须与学习模式一起注册');
  assert.equal(qa.name, '答疑模式');
  assert.notEqual(qa.order, state.config.order);
  assert.deepEqual(qa.plugins.find(row => row.id === 'skill-filesystem').config.customSkillDirs,
    [`${packageSkills}/local-qa`]);
  assert.ok(qa.plugins.some(row => row.id === 'tool-web' && row.name === '@deepseek-ai/dsh-tool-web'));
  assert.ok(qa.plugins.some(row => row.id === 'marmuse-qa-tools'
    && row.name === 'marmuse/qa-preset'));
  // 原生加载的引擎 = 已安装的包自身：<root> 是包目录，技能随包发布，摆在包里的 preset/skills
  // （不是 `.dsh/skills`——那是宿主默认项目根扫描会命中的位置，见 test_skill_visibility.mjs）
  assert.ok(fs.statSync(path.join(root, 'preset/skills/learning-system/SKILL.md')).isFile());
  assert.equal(fs.existsSync(f.patch), false);
  assert.equal(fs.existsSync(path.join(f.dshHome, '.agent-presets')), false);
  // ~/.dsh/marmuse/ 里不再有源码树副本——连空壳目录都不留
  assert.equal(fs.existsSync(path.join(f.dshHome, 'marmuse')), false);
  assert.equal(f.yaml(f.config).root, root);
  assert.equal(f.yaml(f.config).workspace, fs.realpathSync(f.workspace));
  const data = path.join(f.workspace, '.learning', 'subjects', 'keep.txt');
  fs.writeFileSync(data, 'my learning data');
  const config = { ...f.yaml(f.config), custom: 'keep' };
  fs.writeFileSync(f.config, JSON.stringify(config));
  const again = f.boot({ MARMUSE_WORKSPACE: '' });
  assert.equal(again.status, 0, again.stderr + again.stdout);
  assert.equal(f.yaml(f.config).custom, 'keep');
  assert.equal(fs.readFileSync(data, 'utf8'), 'my learning data');
  assert.deepEqual(snapshot(skills), skillsBefore, '原生加载不许往包目录里写');
  assert.equal(fs.existsSync(path.join(f.dshHome, 'marmuse')), false);
});


test('旧版托管块不会被覆盖或重复注册，其他档位和书库不变', t => {
  const f = fixture(t);
  fs.mkdirSync(path.dirname(f.patch), {recursive:true});
  fs.writeFileSync(f.patch, '# BEGIN MARMUSE LEARNING PRESET\n[]\n# END MARMUSE LEARNING PRESET\n');
  const before = snapshot(f.dshHome);
  const state = JSON.parse(f.boot().stdout);
  assert.equal(state.registered, 0);
  assert.match(state.warnings.join(' '), /旧版托管块/);
  assert.deepEqual(snapshot(f.dshHome), before);
});
test('native startup warns about manual learning declarations without replacing data', t => {
  const f = fixture(t);
  assert.equal(f.boot().status, 0);
  fs.mkdirSync(path.dirname(f.patch), { recursive: true });
  const manual = '- insert:\n  - id: custom-learning\n    name: "@deepseek-ai/dsh-agent-preset"\n    config: {id: marmuse-learning, plugins: []}\n';
  fs.writeFileSync(f.patch, manual);
  const before = snapshot(f.dshHome);
  const failed = f.boot();
  assert.equal(failed.status, 0, failed.stdout + failed.stderr);
  const state = JSON.parse(failed.stdout);
  assert.equal(state.registered, 0);
  assert.match(state.warnings.join('\n'), /learning/);
  assert.deepEqual(snapshot(f.dshHome), before);
});

test('registry failures are reported without stopping the host or deleting learning data', t => {
  const f = fixture(t);
  assert.equal(f.boot().status, 0);
  const data = path.join(f.workspace, '.learning', 'subjects', 'keep.txt');
  fs.writeFileSync(data, 'my learning data');
  const result = f.boot({}, 'duplicate');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const state = JSON.parse(result.stdout);
  assert.equal(state.registered, 1);
  assert.equal(state.disposed, 0);
  assert.match(state.warnings.join('\n'), /Duplicate agent preset: learning/);
  assert.equal(fs.readFileSync(data, 'utf8'), 'my learning data');
});

test('public entry re-exports the plugin contract (inject / apply / Config)', async () => {
  // 宿主读的是 package.json exports["."] 那个 `.mjs`，不是 `hosts/dsh/server/dsh-plugin.ts`：
  // Config 只写在 TS 里、入口忘了转出去，schema 就永远读不到（Config provider 报 absent）。
  const entry = await import(pathToFileURL(path.join(root, 'bin', 'dsh-plugin.mjs')).href);
  assert.deepEqual(entry.inject, ['agentPresets']);
  assert.equal(typeof entry.apply, 'function');
  assert.equal(typeof entry.Config, 'function', '入口没有转出 Config：插件页的配置表单不会出现');
});

test('an install-boundary failure is reported without stopping the host or creating installation files', t => {
  const f = fixture(t);
  const pluginDir = path.join(f.dir, 'hosts/dsh/server');
  const workspaceDir = path.join(f.dir, 'lib/workspace');
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.mkdirSync(workspaceDir, { recursive: true });
  const copied = path.join(pluginDir, 'dsh-plugin.ts');
  fs.copyFileSync(path.join(root, 'hosts/dsh/server/dsh-plugin.ts'), copied);
  // schemastery 由宿主提供：放进临时目录，模拟「宿主在，但插件安装边界失败」。
  provideHostSchema(f.dir);
  fs.writeFileSync(path.join(workspaceDir, 'install.mjs'),
    'export function installPayload() { throw new Error("安装器边界失败：宿主不支持原生加载"); }');
  const result = f.boot({}, 'normal', pathToFileURL(copied).href);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const state = JSON.parse(result.stdout);
  assert.equal(state.registered, 0);
  assert.match(state.warnings.join('\n'), /安装器边界失败/);
  assert.equal(fs.existsSync(f.dshHome), false);
});

test('启动失败的原因交给插件页状态卡，而不是只留一行 console.warn', t => {
  const f = fixture(t);
  // 连折行也救不回来的补丁：`- {` 一直没闭合。真实 installPayload 在解析这一步就失败，
  // 与此前那条 Windows 上报是同一个 catch——区别只是这里错误照旧可见。
  fs.mkdirSync(path.dirname(f.patch), { recursive: true });
  fs.writeFileSync(f.patch, 'plugins:\n  - {\n    id: broken\n', 'utf8');
  const result = f.run(`import { apply } from ${JSON.stringify(plugin)};
    const state = {warnings: [], handlers: {}};
    console.warn = message => state.warnings.push(String(message));
    const ctx = {
      get: () => ({name: 'web', home: process.env.DSH_HOME}),
      agentPresets: {register: async () => {}},
      effect: async fn => {await fn();},
      inject: (names, handler) => handler({
        connection: {fetch: {register: route => {state.handlers[route.path] = route.fetch; return () => {};}}},
        effect: fn => fn(),
      }),
    };
    await apply(ctx);
    // 状态路由是浮动 Promise 挂上去的（lib/ 动态 import），等它落位再问。
    for (let i = 0; i < 100 && !state.handlers['/api/marmuse/status']; i++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const response = await state.handlers['/api/marmuse/status'](new Request('http://x/api/marmuse/status'));
    state.status = await response.json();
    console.log(JSON.stringify(state));`);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const state = JSON.parse(result.stdout);
  assert.ok(state.warnings.some(warning => /已跳过原生加载/.test(warning)), JSON.stringify(state.warnings));
  assert.equal(state.status.ok, true);
  assert.equal(state.status.registration.ok, false);
  assert.match(state.status.registration.error, /cordis\.patch\.yml/);
  assert.match(state.status.registration.error, /缺少闭合/);
});

test('a host missing preset services skips unsupported native loading without blocking startup', async () => {
  const { apply } = await import(plugin);
  const warnings = [];
  const previousWarn = console.warn;
  console.warn = message => warnings.push(String(message));
  try {
    await apply({});
    await apply({ get: () => ({ name: 'web', home: '/unused' }) });
  } finally {
    console.warn = previousWarn;
  }
  assert.equal(warnings.length, 2);
  for (const warning of warnings) {
    assert.match(warning, /0\.1\.7-alpha\.1/);
    assert.doesNotMatch(warning, /npx/);
  }
});

test('packed npm package loads version information and both plugins inside node_modules', t => {
  const f = fixture(t);
  const consumer = path.join(f.dir, "npm 用户 O'Brien #1");
  const packs = path.join(f.dir, 'packs');
  fs.mkdirSync(consumer, { recursive: true });
  fs.mkdirSync(packs);
  fs.writeFileSync(path.join(consumer, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  const env = { ...f.env, NODE_OPTIONS: '', npm_config_cache: path.join(f.dir, 'npm-cache') };
  const npmCli = process.env.npm_execpath || (process.platform === 'win32'
    ? path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js') : null);
  const npm = (args, cwd) => spawnSync(npmCli ? process.execPath : 'npm', npmCli ? [npmCli, ...args] : args,
    { cwd, env, encoding: 'utf8', timeout: 60000, windowsHide: true });
  const passed = result => {
    assert.equal(result.status, 0, String(result.error || '') + result.stderr + result.stdout);
    return result;
  };
  const packed = passed(npm(['pack', '--ignore-scripts', '--offline', '--json', '--pack-destination', packs], root));
  // 校验实际发布文件，包含 npm 自动加入的根目录文件。
  // 取哪一项交给 packEntry：npm 12 起 `pack --json` 是对象而不是数组。
  const pack = packEntry(packed.stdout);
  validateDistribution(pack);
  const archive = path.join(packs, pack.filename);
  const contents = readTarGz(archive);
  assert.deepEqual([...contents.keys()].sort(), pack.files.map(file => 'package/' + file.path).sort());
  const guide = 'docs/规范/课件内容格式.md';
  assert.deepEqual(contents.get('package/' + guide), fs.readFileSync(path.join(root, guide)));

  // 只改变 PAX 路径，保留普通文件头，验证优先级及无效路径拦截。
  const tar = gunzipSync(fs.readFileSync(archive));
  const field = ' path=package/';
  const at = tar.indexOf(field + guide + '\n');
  assert.notEqual(at, -1, '中文文件应包含 PAX 路径');
  const altered = path.join(packs, 'pax.tgz');
  tar.write('文档', at + Buffer.byteLength(field + 'docs/'));
  fs.writeFileSync(altered, gzipSync(tar));
  const renamed = readTarGz(altered);
  assert.ok(!renamed.has('package/' + guide));
  assert.deepEqual(renamed.get('package/docs/文档/课件内容格式.md'), contents.get('package/' + guide));
  tar.write('../', at + field.length);
  fs.writeFileSync(altered, gzipSync(tar));
  assert.throws(() => readTarGz(altered), /路径无效/);
  passed(npm(['install', archive, '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--package-lock=false'], consumer));
  const installed = path.join(consumer, 'node_modules', 'marmuse');
  assert.deepEqual(fs.readFileSync(path.join(installed, 'PROVENANCE.md')), fs.readFileSync(path.join(root, 'PROVENANCE.md')),
    '安装后的来源清单必须与打包时一致');
  verifyProvenance(installed, pack.files.map(file => file.path));
  // 只检查安装副本中的实际入口，防止链接指向仅在源码仓中存在的文档。
  for (const file of ['README.md', ...pack.files.map(f => f.path).filter(p => p.startsWith('docs/使用/'))]) {
    const doc = fs.readFileSync(path.join(installed, file), 'utf8');
    for (const match of doc.matchAll(/\]\(([^)]+)\)|<img\s+src="([^"]+)"/g)) {
      const target = (match[1] ?? match[2]).split('#')[0];
      if (!target || /^(?:https?:|mailto:)/i.test(target)) continue;
      const relative = path.posix.join(path.posix.dirname(file), decodeURIComponent(target));
      assert.ok(pack.files.some(f => f.path === relative), file + ' 引用未随包分发的文件 ' + target);
      assert.ok(fs.statSync(path.join(installed, relative)).isFile(), relative);
    }
  }
  const lessonRefs = 'preset/skills/lesson-design/references';
  assert.deepEqual(snapshot(path.join(installed, lessonRefs)), snapshot(path.join(root, lessonRefs)),
    '安装后的课件参考资料必须完整保留选型表和各图型模板');
  // 同样的道理：schemastery 由宿主提供，消费者目录里补一份（真实 profile 里它在宿主那一层）。
  provideHostSchema(consumer);
  // 必须是 npm 解出来的真实 node_modules 路径；源码检出与 npm link 都复现不了这次故障。
  assert.equal(fs.lstatSync(installed).isSymbolicLink(), false);
  const version = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8')).version;
  const run = (args) => passed(spawnSync(process.execPath, args,
    { cwd: consumer, env, encoding: 'utf8', timeout: 30000, windowsHide: true }));

  // 每条公开入口都在全新的 Node 进程里启动，不能借前一条入口已经注册的加载钩子过关。
  assert.equal(run([path.join(installed, 'bin', 'marmuse.mjs'), '--version']).stdout.trim(), version);
  const foreign = path.join(consumer, 'node_modules', 'foreign');
  fs.mkdirSync(foreign);
  fs.writeFileSync(path.join(foreign, 'package.json'), JSON.stringify({ type: 'module', exports: './index.ts' }));
  fs.writeFileSync(path.join(foreign, 'index.ts'), 'export const marker: number = 1;\n');
  run(['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { inject, apply, Config } from 'marmuse';
    assert.deepEqual(inject, ['agentPresets']);
    assert.equal(typeof Config, 'function', '打包件的入口没有转出 Config');
    const configs = [], effects = [], warnings = [];
    console.warn = message => warnings.push(String(message));
    let disposed = 0;
    await apply({
      get: () => ({ name: 'web', home: process.env.DSH_HOME }),
      agentPresets: { register: config => {
        configs.push(config);
        return () => { disposed++; };
      } },
      effect: async fn => { effects.push(await fn()); },
    });
    assert.deepEqual(configs.map(config => config.id), ['marmuse-learning', 'marmuse-qa']);
    assert.deepEqual(warnings, []);
    for (const dispose of effects) await dispose();
    assert.equal(disposed, 2);
    await assert.rejects(import('foreign'), { code: 'ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING' });
  `]);
  assert.equal(f.yaml(f.config).root, installed);
  run(['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { inject, apply } from 'marmuse/qa-preset';
    assert.deepEqual(inject, ['tools']);
    const definitions = [], restrictions = [];
    apply({
      tools: {
        register: definition => { definitions.push(definition); return () => {}; },
        restrict: filter => { restrictions.push(filter); },
      },
      effect: fn => fn(),
    });
    assert.deepEqual(definitions.map(definition => definition.name), ['marmuse_lesson_read']);
    assert.deepEqual(definitions[0].declaration.writes, {});
    // 原生工具搬进「学习模式」预设作用域之后，答疑这条不再需要 deny 那一半
    assert.deepEqual(restrictions, []);

    // 学习模式那条插件行把全部原生工具注册进**预设作用域**
    const learning = await import('marmuse/learning-preset');
    assert.deepEqual(learning.inject, ['tools']);
    const learningDefinitions = [];
    learning.apply({
      tools: { register: definition => { learningDefinitions.push(definition); return () => {}; } },
      effect: fn => fn(),
    });
    const learningNames = learningDefinitions.map(definition => definition.name);
    assert.equal(learningNames.length, 8);
    for (const name of ['marmuse_workspace_context', 'marmuse_validate_handoff',
      'marmuse_validate_lesson', 'marmuse_apply_empty_reasons', 'marmuse_learning_memory']) {
      assert.ok(learningNames.includes(name), name + ' 要由学习预设那条插件行注册');
    }
    // 答疑那条自己一个都不注册（工具面只有只读的取课件工具）
    assert.deepEqual(learningNames.filter(name => definitions.some(item => item.name === name)), []);
  `]);

  // 校验使用实际安装路径，缺少许可时在注册模式或加载工作区前停止。
  fs.renameSync(path.join(installed, 'LICENSES/DeepSeek-Harness.txt'), path.join(consumer, 'held-license.txt'));
  run(['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { apply } from 'marmuse';
    await assert.rejects(apply({
      get: () => ({ name: 'web', home: process.env.DSH_HOME }),
      agentPresets: { register: () => assert.fail('不应注册预设') },
      effect: fn => fn(),
    }), {code: 'MARMUSE_NOTICE_INVALID'});
  `]);
});
