/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 插件详情页边界与仓库元信息契约

   插件详情页交由 DSH 原生渲染（图标、名称、版本、开关及 README 概述），
   不再通过 `plugins.detail.section` 或 `plugins.row.config` 注册旧版单目录配置与状态卡；
   阅读端仍注入 `uiWorkspace` 供「设置 → 书库」使用宿主目录选择器。
   ───────────────────────────────────────────────────────────────────────── */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { clientInternals, loadClient } from './fixtures/client_harness.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

test('插件入口不再注册 plugins.detail.section 或 plugins.row.config，并保留 uiWorkspace 注入', () => {
  const { hostServices } = clientInternals();
  const { plugin } = loadClient();
  const registeredSlots = [];
  const fakeUiWorkspace = { pickDirectory: async () => 'C:/workspace' };
  const locale = {
    current: () => 'zh',
    subscribe: () => () => {},
    register: () => () => {},
    bind: () => key => key,
  };
  const slots = {
    inject(_name, fn) { return fn(); },
    register(spec) {
      registeredSlots.push(spec);
      return () => {};
    },
  };
  const ctx = {
    slots,
    locale,
    uiWorkspace: fakeUiWorkspace,
    effect(fn) { return fn(); },
    get(name) { return ctx[name] || null; },
    inject(names, fn) {
      if (names.every(name => ctx[name])) fn(ctx);
    },
  };

  plugin.apply(ctx);

  assert.equal(registeredSlots.some(s => s.name === 'plugins.detail.section'), false, '不应注册 plugins.detail.section');
  assert.equal(registeredSlots.some(s => s.name === 'plugins.row.config'), false, '不应注册 plugins.row.config');
  assert.equal(registeredSlots.some(s => s.name === 'main'), true, '阅读端主面板槽位必须保留');
  assert.equal(registeredSlots.some(s => s.name === 'sidebar.panellist'), true, '左侧边栏入口必须保留');
  assert.equal(hostServices.uiWorkspace, fakeUiWorkspace, '阅读端目录选择器所需的 uiWorkspace 必须继续注入');
  assert.equal(fs.existsSync(ROOT + 'client/src/plugin-page.js'), false, '旧 plugin-page.js 应已移除');
});

test('package.json 声明了仓库地址、主页与问题反馈链接', () => {
  const pkg = JSON.parse(fs.readFileSync(ROOT + 'package.json', 'utf8'));
  assert.equal(pkg.repository?.type, 'git');
  assert.match(pkg.repository?.url || '', /^https:\/\/github\.com\/HuangQi-uwu\/Marmuse\.git$/);
  assert.match(pkg.homepage || '', /^https:\/\/github\.com\/HuangQi-uwu\/Marmuse/);
  assert.match(pkg.bugs?.url || '', /^https:\/\/github\.com\/HuangQi-uwu\/Marmuse\/issues$/);
});
