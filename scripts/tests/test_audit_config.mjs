import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { readGlobalQaDefaults, saveGlobalQaDefaults, saveCourseQaSettings } from '../../lib/workspace/qa-settings.ts';
import { buildLibrary } from '../../lib/workspace/library.ts';
import { rememberWorkspace, configFile, persistWorkspace, clearRuntimeWorkspace, readConfigObject } from '../../lib/workspace/workspace.ts';
import { handleQaSettingsRequest } from '../../lib/routes/qa-settings.ts';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-config-'));
  fs.mkdirSync(path.join(root, '.learning/subjects/demo'), { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('配置损坏时停止切换及历史写入，保留有效配置的其它字段', async t => {
  const root = fixture(t);
  const old = process.env.DSH_HOME;
  process.env.DSH_HOME = root;
  t.after(() => {
    clearRuntimeWorkspace();
    if (old === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = old;
  });
  for (const broken of ['{', '[]', '', '{"workspace":42}']) {
    fs.writeFileSync(configFile(), broken);
    await assert.rejects(() => persistWorkspace(root));
    assert.equal(fs.readFileSync(configFile(), 'utf8'), broken);
  }
  const registry = path.join(root, 'registry.json');
  fs.writeFileSync(registry, '{');
  assert.throws(() => rememberWorkspace(root, registry));
  assert.equal(fs.readFileSync(registry, 'utf8'), '{');
  for (const text of ['# conf\n{"other":"keep"}', 'other: keep\n']) {
    fs.writeFileSync(configFile(), text);
    await persistWorkspace(root);
    assert.equal(readConfigObject(configFile()).other, 'keep');
  }
});

test('配置异常不能被默认值覆盖，浏览器迁移仅可创建缺失文件', async t => {
  const root = fixture(t);
  const course = path.join(root, '.learning/subjects/demo');
  const file = path.join(root, '.learning/qa-defaults.json');
  const cf = path.join(course, 'qa-settings.json');
  assert.equal(readGlobalQaDefaults(root).saved, false);
  for (const broken of ['', '{', '[]', '{}', '{"format":1,"values":{"hintMode":"bad"}}']) {
    fs.writeFileSync(file, broken);
    fs.writeFileSync(cf, broken);
    assert.throws(() => readGlobalQaDefaults(root));
    assert.throws(() => saveGlobalQaDefaults(root, {}));
    assert.throws(() => saveCourseQaSettings(course, {}));
    assert.equal(fs.readFileSync(file, 'utf8'), broken);
    assert.equal(fs.readFileSync(cf, 'utf8'), broken);
  }
  const read = fs.readFileSync;
  for (const code of ['EBUSY','EACCES']) {
    fs.readFileSync = (filename, ...args) => {
      if (filename === file) throw Object.assign(new Error('test'), {code});
      return read(filename, ...args);
    };
    try {
      assert.throws(() => saveGlobalQaDefaults(root, {}), /读取失败/);
    } finally { fs.readFileSync = read; }
    assert.equal(fs.readFileSync(file, 'utf8'), '{"format":1,"values":{"hintMode":"bad"}}');
  }
  fs.unlinkSync(file);
  function migrate(name) {
    return handleQaSettingsRequest(new Request('http://localhost/', { method:'POST',
      body:JSON.stringify({ workspace:root, action:'migrate-global', values:{name} }) }), root);
  }
  assert.equal((await migrate('甲')).status, 200);
  assert.equal((await migrate('乙')).status, 409);
  assert.equal(readGlobalQaDefaults(root).values.name,'甲');
});

test('无法读取的课程不再静默消失', t => {
  const root = fixture(t);
  fs.mkdirSync(path.join(root,'.learning/subjects/demo/curriculum.yaml'));
  const result = buildLibrary({ workspace:root, isolateBrokenSubjects:true });
  assert.equal(result.unreadable[0]?.dir, 'demo');
  assert.match(result.unreadable[0].error, /curriculum.yaml/);
});

test('异常错误不向页面发送本机路径，注册失败报告状态', async () => {
  const { routeFailure, registerExactRoute, routeStates } = await import('../../lib/routes/http.ts');
  const error = Object.assign(new Error('test/path'), { code: 'EBUSY' });
  const response = routeFailure(error);
  assert.equal(response.status, 500);
  assert.doesNotMatch(await response.text(), /test\/path/);
  const ctx = { inject: (_, f) => f({}) };
  registerExactRoute(ctx, { warnName:'测试路由', path:'/test' });
  assert.equal(routeStates(ctx)['测试路由'], 'degraded');
});

test('大纲前置节点和边在进入阅读端之前校验', t => {
  const workspace = fixture(t);
  const file = path.join(workspace,'.learning/subjects/demo/curriculum.yaml');
  for (const invalid of ['abc','null','[abc, 12]']) {
    fs.writeFileSync(file, 'nodes:\n  - id: intro\n    status: 未开始\n    prerequisites: ' + invalid + '\n');
    const result = buildLibrary({workspace,isolateBrokenSubjects:true});
    assert.match(result.unreadable[0]?.error || '', /curriculum.yaml.*nodes\[0\].prerequisites/);
  }
  fs.writeFileSync(file, 'nodes: []\nedges: invalid\n');
  assert.match(buildLibrary({workspace,isolateBrokenSubjects:true}).unreadable[0]?.error || '', /edges/);
});
