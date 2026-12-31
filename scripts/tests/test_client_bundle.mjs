import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { unusedExports, moduleReport } from '../release/audit-client.mjs';
import { buildClientSource, collectModules } from '../build-client.mjs';
import { installReaderHost } from '../../client/src/reader-host.js';
import { requestJson, sendRecord } from '../../client/src/http.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

test('请求保留取消信号，按接口约定处理无效 JSON 和 HTTP 错误', async (t) => {
  t.after(installReaderHost({ request: (url, options) => fetch(url, options) }));
  const { signal } = new AbortController();
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.signal, signal);
    return { ok: false, status: 503, async json() { reads++; throw new SyntaxError(); } };
  });
  const result = await requestJson('/status', { signal });
  assert.equal(result.response.status, 503);
  assert.equal(result.body, null);
  await assert.rejects(requestJson('/status', { signal }, { strict: true }), SyntaxError);
  await assert.rejects(requestJson('/status', { signal }, { requireOk: true }), /HTTP 503/);
  assert.equal(reads, 2);
});

test('记录写入保留冲突回执，断网时返回写队列约定的状态 0', async (t) => {
  t.after(installReaderHost({ request: (url, options) => fetch(url, options) }));
  const body = { ok: false, error: { code: 'conflict' } };
  const payload = { expectedVersion: 'v1', text: '草稿' };
  const fetch = t.mock.method(globalThis, 'fetch', async () => ({ status: 409, json: async () => body }));
  assert.deepEqual(await sendRecord('/attempts', payload), { status: 409, body });
  assert.deepEqual(fetch.mock.calls[0].arguments, ['/attempts', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  }]);
  fetch.mock.mockImplementation(async () => { throw new Error('offline'); });
  assert.deepEqual(await sendRecord('/annotations', payload), {
    status: 0, body: { ok: false, error: { code: 'network', message: 'offline' } },
  });
});

function materialize(source) {
  const registrations = [], elements = [], effects = [];
  const loader = { load: value => registrations.push(value) };
  const sandbox = {
    window: { __ModuleLoader__: loader },
    document: {
      querySelector: () => null,
      createElement: () => ({ dataset: {}, textContent: '', remove() { elements.splice(elements.indexOf(this), 1); } }),
      head: { appendChild: element => elements.push(element) },
    },
  };
  new vm.Script(source).runInNewContext(sandbox);
  const react = { shared: true, Component: class {}, createElement: (type, props, ...children) => ({ type, props, children }) }, requested = [];
  const require = name => { requested.push(name); return react; };
  const plugin = registrations[0].factory(require);
  const ctx = { calls: [], react: [], effect(fn) { effects.push(fn()); } };
  return { registrations, loader, sandbox, plugin, ctx, elements, requested, effects };
}

test('正式包只交付一个客户端入口，不引入 Host 运行时依赖', () => {
  const info = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(info.exports['./client'], './.build/dsh/client.js');
  assert.deepEqual(Object.keys(info.exports).filter(key => key.startsWith('./client/')), []);
  assert.deepEqual(info.files.filter(item => item.startsWith('.build/')).sort(), ['.build/dsh/client.js']);
  assert.deepEqual(Object.keys(info.dependencies || {}), []);
  assert.deepEqual(Object.keys(info.optionalDependencies || {}), []);
});

test('真实入口产物是单次正式登记的普通脚本，未夹带构建机器路径', () => {
  const source = fs.readFileSync(path.join(root, '.build/dsh/client.js'), 'utf8');
  assert.equal(source, buildClientSource());
  assert.equal(buildClientSource(), source, "重复构建逐字节一致");
  assert.doesNotMatch(source, /__marmuse_client_internals|\bTEST_HOOK\b|\bmdAttrs\b|reading-position/);
  const registrations = [];
  new vm.Script(source).runInNewContext({ window: { __ModuleLoader__: { load: value => registrations.push(value) } } });
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].id, 'marmuse-local');
  assert.equal(registrations[0].chunk, undefined);
  assert.equal(typeof registrations[0].factory, 'function');
  assert.ok(!source.includes(root));
  assert.ok(!source.includes(root.replaceAll('\\', '/')));
});

test('正式构建仅在右栏服务可用时注册原生开始项，与旧全宽入口共用阅读端', () => {
  const source = fs.readFileSync(path.join(root, '.build/dsh/client.js'), 'utf8');
  const { plugin, ctx, effects, requested } = materialize(source);
  assert.deepEqual(requested, ['react']);
  const slots = new Map();
  const childOwners = new Map();
  const pending = [];
  const dictionaries = new Map();
  const kinds = new Map();
  let lang = 'zh';
  const services = {
    slots: {
      inject(name, task) { return task(); },
      register(spec, component) {
        const key = spec.key || spec.id;
        const seat = `${spec.name}:${key}`;
        assert.ok(!slots.has(seat), seat);
        for (const [child, shape] of Object.entries(spec.children ?? {})) {
          assert.ok(!childOwners.has(child), `${child} has two owners`);
          assert.equal(shape.kind, 'single');
          assert.equal(shape.scope, 'session');
          childOwners.set(child, seat);
        }
        slots.set(seat, { spec, component });
        return () => { slots.delete(seat); for (const child of Object.keys(spec.children ?? {})) childOwners.delete(child); };
      },
    },
    locale: {
      register(ns, copy) { dictionaries.set(ns, copy); return () => dictionaries.delete(ns); },
      bind(ns) { return key => dictionaries.get(ns)[lang][key]; },
    },
    sidebarRightTabs: {
      register(tab) { kinds.set(tab.kind, tab); return () => kinds.delete(tab.kind); },
    },
  };
  Object.assign(ctx, {
    get: name => services[name],
    slots: services.slots,
    inject: (names, start) => pending.push({ names, start }),
  });
  assert.ok(!plugin.inject.includes('sidebarRightTabs'), '旧宿主不能被挡在 apply 外');
  const cleanup = plugin.apply(ctx);
  assert.deepEqual([...slots.keys()], ['main:marmuse', 'sidebar.panellist:marmuse']);
  assert.deepEqual([...childOwners.keys()], ['marmuse.ask.session']);
  assert.equal(kinds.size, 0, '未注入右栏服务时不注册');

  const rightbar = pending.find(({ names }) => names.includes('sidebarRightTabs'));
  assert.deepEqual([...rightbar.names].sort(), ['locale', 'sidebarRightTabs']);
  rightbar.start(ctx);
  assert.equal(kinds.size, 1);
  const tab = kinds.get('marmuse');
  const main = slots.get('main:marmuse');
  const body = slots.get(`sidebar.right.pane.tab:${tab.id}`);
  assert.equal(body.component({}).children[0].type, main.component, '右栏不能重做一份阅读端');
  assert.equal(body.component({}).children[0].props.inRightbar, true);
  assert.deepEqual(Object.keys(body.spec.children), ['marmuse.ask.session.rightbar']);
  assert.deepEqual([...slots.keys()], ['main:marmuse', 'sidebar.panellist:marmuse', `sidebar.right.pane.tab:${tab.id}`]);
  assert.equal(tab.guide.length, 1);
  assert.equal(tab.guide[0].title(), '栖白');
  assert.match(tab.guide[0].description(), /学习工作区/);
  lang = 'en';
  assert.equal(tab.guide[0].title(), 'Marmuse');
  assert.equal(tab.title(), 'Marmuse');
  cleanup?.();
  for (const dispose of effects.reverse()) dispose?.();
  assert.equal(kinds.size, 0);
  assert.ok(!slots.has(`sidebar.right.pane.tab:${tab.id}`));
  assert.equal(dictionaries.size, 0);
});

test('模块图覆盖正式入口，禁止无消费者的导出和测试钩子发货', () => {
  const modules = collectModules();
  assert.deepEqual(unusedExports(modules), []);
  assert.doesNotMatch(buildClientSource(), /__MARMUSE_(?:TEST|PURE)__|buildDocModelFromBlocks/);
  const sample = [
    { name: 'leaf.js', source: 'export const { kept, orphan } = value;', deps: [] },
    { name: 'entry.js', source: "import { kept } from './leaf.js';\nexport function createPlugin() {}", deps: ['leaf.js'] },
  ];
  assert.deepEqual(unusedExports(sample), ['leaf.js:orphan']);
  assert.deepEqual(moduleReport(sample).find(item => item.name === 'leaf.js').consumers, ['entry.js']);
});
