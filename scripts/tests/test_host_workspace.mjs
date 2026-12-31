import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

import { registerWorkspaceRoutes } from '../../lib/routes/workspace.ts';
import { clearRuntimeWorkspace } from '../../lib/workspace/workspace.ts';
import { removeTree } from './fixtures/fs-rm.mjs';

const tempRoots = [];
after(() => { for (const root of tempRoots) removeTree(root); clearRuntimeWorkspace(); });

function setup() {
  clearRuntimeWorkspace();
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'marmuse-workspace-route-'));
  tempRoots.push(root);
  process.env.DSH_HOME = path.join(root, '.dsh');
  fs.mkdirSync(process.env.DSH_HOME, { recursive: true });
  const routes = [];
  const ctx = {
    inject(names, handler) {
      handler({
        connection: { fetch: { register(route) { routes.push(route); return () => {}; } } },
        effect(fn) { return fn(); },
      });
    },
  };
  registerWorkspaceRoutes(ctx);
  return { root, route: routes[0] };
}

async function post(route, body) {
  return route.fetch(new Request('http://localhost/api/marmuse/workspace', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }));
}

test('书库路由：新建空书库、改名和读取元数据', async () => {
  const { root, route } = setup();
  const target = path.join(root, 'new-library');
  const created = await post(route, { action: 'create', path: target, name: '数学书库' });
  assert.equal(created.status, 201);
  assert.deepEqual((await created.json()).name, '数学书库');
  assert.equal(fs.existsSync(path.join(target, '.learning', 'subjects')), true);
  assert.equal(fs.readdirSync(path.join(target, '.learning', 'subjects')).length, 0);

  const before = JSON.parse(fs.readFileSync(path.join(target, '.learning', 'library.json'), 'utf8')).createdAt;
  const renamed = await post(route, { action: 'rename', name: '代数书库' });
  assert.equal(renamed.status, 200);
  assert.equal((await renamed.json()).name, '代数书库');
  const metadata = JSON.parse(fs.readFileSync(path.join(target, '.learning', 'library.json'), 'utf8'));
  assert.equal(metadata.name, '代数书库');
  assert.equal(metadata.createdAt, before);
  assert.equal(metadata.libraryProtocol, 1);
  assert.equal(metadata.lockProtocol, 1);
});

test('书库路由：拒绝非空目录和不存在的切换目标', async () => {
  const { root, route } = setup();
  const occupied = path.join(root, 'occupied');
  fs.mkdirSync(occupied);
  fs.writeFileSync(path.join(occupied, 'keep.txt'), 'keep');
  const created = await post(route, { action: 'create', path: occupied, name: '不应创建' });
  assert.equal(created.status, 409);
  assert.equal((await created.json()).error.code, 'name-conflict');

  const switched = await post(route, { action: 'switch', path: path.join(root, 'missing') });
  assert.equal(switched.status, 409);
  assert.equal((await switched.json()).error.code, 'workspace-missing');
});

test('书库路由：支持最近书库列表、实时目录探测与从列表移除', async () => {
  const { root, route } = setup();
  const libA = path.join(root, 'lib-a');
  const libB = path.join(root, 'lib-b');
  const plainDir = path.join(root, 'plain');
  fs.mkdirSync(plainDir);

  const resA = await post(route, { action: 'create', path: libA, name: '书房甲' });
  assert.equal(resA.status, 201);
  const resB = await post(route, { action: 'create', path: libB, name: '书房乙' });
  assert.equal(resB.status, 201);
  const dataB = await resB.json();
  assert.equal(dataB.libraries.length, 2);
  assert.equal(dataB.libraries[0].name, '书房乙');
  assert.equal(dataB.libraries[0].current, true);
  assert.equal(dataB.libraries[1].name, '书房甲');
  assert.equal(dataB.libraries[1].current, false);

  const probedValid = await post(route, { action: 'inspect', path: libA });
  assert.equal(probedValid.status, 200);
  const validProbe = (await probedValid.json()).probe;
  assert.equal(validProbe.initialized, true);
  assert.equal(validProbe.current, false);
  assert.equal(validProbe.name, '书房甲');

  const probedPlain = await post(route, { action: 'inspect', path: plainDir });
  assert.equal(probedPlain.status, 200);
  assert.equal((await probedPlain.json()).probe.initialized, false);

  const forgotSelf = await post(route, { action: 'forget', path: libB });
  assert.equal(forgotSelf.status, 409);

  const forgotA = await post(route, { action: 'forget', path: libA });
  assert.equal(forgotA.status, 200);
  const afterForget = await forgotA.json();
  assert.equal(afterForget.libraries.length, 1);
  assert.equal(fs.existsSync(path.join(libA, '.learning', 'subjects')), true);
});
