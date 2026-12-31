import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir, writeSubject } from './fixtures/tools.mjs';
import { createWorkspaceScope, workspaceConfig, enableLibraryLogin, trackWorkspaceTask } from '../../lib/workspace/configuration.ts';
import { LibraryLogin } from '../../lib/workspace/login.ts';
import { setRuntimeWorkspace, resolveWorkspace } from '../../lib/workspace/workspace.ts';
import { registerWorkspaceRoutes } from '../../lib/routes/workspace.ts';
import { registerLibraryRoutes } from '../../lib/routes/library.ts';
import { openCoach, promptCoach } from '../../lib/ask/course-session.ts';
import { collectManagedSessions, resetCourseCoach } from '../../lib/ask/sessions-manage.ts';
import { buildStatus } from '../../lib/workspace/status.ts';
import { defineStudyTool } from '../../lib/tools/define.ts';
import { workspaceContextTool } from '../../lib/tools/context.ts';
import { readLessonAuthors, saveLessonAuthor } from '../../lib/workspace/lesson-authors.ts';

function reader(t, home, workspace, host, pluginVersion) {
  const run = createWorkspaceScope(home, host);
  const routes = new Map();
  run(() => {
    setRuntimeWorkspace(workspace);
    t.after(enableLibraryLogin());
    const ctx = { inject: (_, mount) => mount({
      connection: { fetch: { register: route => routes.set(route.path, route.fetch) } },
      effect: fn => fn(),
    }) };
    registerLibraryRoutes(ctx);
    registerWorkspaceRoutes(ctx, { pluginVersion });
  });
  const call = (name, body) => run(() => {
    const url = new URL('/api/marmuse/' + name, 'http://localhost');
    return routes.get(url.pathname)(new Request(url, body && { method: 'POST', body: JSON.stringify(body) }));
  });
  return { run, read: () => call('library'), act: body => call('workspace', body) };
}

test('不同版本交替使用旧库，查看不写入，首次持锁进入补齐编号，后续进入不重写', async t => {
  const root = tempDir(t, 'mm-version-');
  const lib = path.join(root, 'library');
  writeSubject(lib, 'demo', { current: 'var' });
  const file = path.join(lib, '.learning/library.json');
  const original = { version: 9, name: '旧库', custom: 12 };
  fs.writeFileSync(file, JSON.stringify(original));
  const dsh = reader(t, path.join(root, 'dsh'), lib, undefined, '0.2.1');
  const agy = reader(t, path.join(root, 'agy'), lib, 'antigravity', '0.3.5');
  assert.equal((await (await dsh.act()).json()).pluginVersion, '0.2.1');
  assert.equal((await agy.act({ action: 'inspect', path: lib })).status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), original);
  assert.equal((await dsh.read()).status, 200);
  const completed = { ...original, libraryProtocol: 1, lockProtocol: 1 };
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), completed);
  const compact = JSON.stringify(completed);
  fs.writeFileSync(file, compact);
  assert.equal((await agy.read()).status, 409);
  assert.equal((await (await agy.act()).json()).occupied, true);
  assert.equal((await dsh.act({ action: 'register-protocol', workspace: lib, confirm: true })).status, 400);
  const leave = await (await dsh.act({ action: 'leave', workspace: lib })).json();
  assert.equal(leave.connected, false);
  assert.equal(leave.occupied, false);
  assert.equal((await agy.act({ action: 'enter', workspace: lib })).status, 200);
  assert.equal((await agy.read()).status, 200);
  assert.equal(fs.readFileSync(file, 'utf8'), compact);
  const meta = await (await agy.act({ action: 'rename', workspace: lib, name: '新名称' })).json();
  assert.equal(meta.pluginVersion, '0.3.5');
  const saved = JSON.parse(fs.readFileSync(file));
  assert.deepEqual([saved.version, saved.libraryProtocol, saved.lockProtocol, saved.custom, saved.name], [9, 1, 1, 12, '新名称']);
});

test('旧库缺少元数据文件或只缺一个协议时，两端均能补齐，未拿到锁的一端不写入', async t => {
  const root = tempDir(t, 'mm-legacy-');
  const lib = path.join(root, 'library');
  writeSubject(lib, 'demo', { current: 'var' });
  const file = path.join(lib, '.learning/library.json');
  const owner = new LibraryLogin(), other = new LibraryLogin();
  t.after(() => { owner.dispose(); other.dispose(); });
  await owner.enter(lib);
  const saved = JSON.parse(fs.readFileSync(file));
  assert.equal(saved.name, '栖白书库');
  assert.deepEqual([saved.libraryProtocol, saved.lockProtocol], [1, 1]);
  const partial = '{"lockProtocol":1,"starterSeeded":true}';
  fs.writeFileSync(file, partial);
  await assert.rejects(other.enter(lib), { code: 'workspace-locked' });
  assert.equal(fs.readFileSync(file, 'utf8'), partial);
  owner.leave();
  await other.enter(lib, true);
  const updated = JSON.parse(fs.readFileSync(file));
  assert.deepEqual([updated.libraryProtocol, updated.lockProtocol, updated.starterSeeded], [1, 1, true]);
});

test('只读旧库可持锁进入，恢复写权限后在下次进入时补齐编号', async t => {
  const lib = tempDir(t, 'mm-readonly-');
  writeSubject(lib, 'demo', { current: 'var' });
  const file = path.join(lib, '.learning/library.json');
  const login = new LibraryLogin();
  t.after(() => login.dispose());
  const readonly = t.mock.method(fs, 'writeFileSync', () => {
    throw Object.assign(new Error('只读'), { code: 'EROFS' });
  });
  await login.enter(lib);
  assert.ok(login.owns(lib));
  assert.equal(fs.existsSync(file), false);
  readonly.mock.restore();
  login.leave();
  await login.enter(lib, true);
  assert.equal(JSON.parse(fs.readFileSync(file)).lockProtocol, 1);
});

test('不兼容协议拦截读取、工具与切库，释放候选锁并保留原库', async t => {
  const root = tempDir(t, 'mm-future-');
  const a = path.join(root, 'a'), b = path.join(root, 'b');
  for (const lib of [a, b]) writeSubject(lib, 'demo', { current: 'var' });
  const file = path.join(b, '.learning/library.json');
  const dsh = reader(t, path.join(root, 'dsh'), a);
  const agy = reader(t, path.join(root, 'agy'), b, 'antigravity');
  await dsh.read();
  for (const raw of ['{"libraryProtocol":2}', '{"lockProtocol":3}', '{"lockProtocol":null}', '{']) {
    fs.writeFileSync(file, raw);
    const denied = await dsh.act({ action: 'switch', path: b });
    assert.equal(denied.status, 409);
    assert.equal((await denied.json()).error.code, 'workspace-protocol');
    assert.equal((await (await agy.read()).json()).error.code, 'workspace-protocol');
    const tool = defineStudyTool({}, workspaceContextTool({}));
    await assert.rejects(agy.run(() => tool.execute({}, {})), { code: 'workspace-protocol' });
    assert.equal(dsh.run(() => workspaceConfig().login.owns(a)), true);
    assert.equal(fs.readFileSync(file, 'utf8'), raw);
  }
  fs.writeFileSync(file, '{"name":"正常","libraryProtocol":1,"lockProtocol":1}');
  assert.equal((await agy.read()).status, 200);
});

test('只在用户进入后占用同一物理书库，目标冲突保留原库，退出后不因刷新重新进入', async t => {
  const root = tempDir(t, 'mm-login-');
  const a = path.join(root, 'A'), b = path.join(root, 'B'), alias = path.join(root, 'alias');
  for (const dir of [a, b]) writeSubject(dir, 'demo', { current: 'var' });
  fs.symlinkSync(a, alias, 'junction');
  const ag = reader(t, path.join(root, 'ag'), alias, 'antigravity');
  const dsh = reader(t, path.join(root, 'dsh'), a);
  assert.equal((await ag.act()).status, 200);
  assert.deepEqual(ag.run(() => buildStatus().subjects), []);
  const reads = await Promise.all([dsh.read(), dsh.read()]);
  assert.deepEqual(reads.map(r => r.status), [200, 200]);
  assert.equal((await (await ag.read()).json()).error.code, 'workspace-locked');
  assert.equal((await ag.act({ action: 'switch', path: b })).status, 200);
  assert.equal((await ag.read()).status, 200);
  assert.equal((await ag.act({ action: 'leave', workspace: alias })).status, 409);
  assert.equal((await ag.act({ action: 'rename', workspace: alias, name: '旧页面' })).status, 409);
  assert.equal((await dsh.act({ action: 'switch', path: b })).status, 409);
  assert.equal(dsh.run(() => resolveWorkspace()), a);
  assert.equal(dsh.run(() => workspaceConfig().login.owns(a)), true);
  const pending = Promise.withResolvers();
  const busy = dsh.run(() => trackWorkspaceTask(pending.promise));
  assert.equal((await dsh.act({ action: 'leave', workspace: a })).status, 409);
  pending.resolve();
  await busy;
  assert.equal((await dsh.act({ action: 'leave', workspace: a })).status, 200);
  assert.equal((await dsh.read()).status, 409);
  assert.equal((await ag.act({ action: 'switch', path: a })).status, 200);
  assert.equal((await dsh.act({ action: 'enter', workspace: a })).status, 409);
  assert.equal((await ag.act({ action: 'leave', workspace: a })).status, 200);
  assert.equal((await dsh.act({ action: 'enter', workspace: a })).status, 200);
});

test('学习工具和总控共用书库占用，总控停笔前不能退出', async t => {
  const root = tempDir(t, 'mm-tools-login-');
  writeSubject(root, 'demo', { current: 'var' });
  const dsh = reader(t, path.join(root, 'dsh'), root);
  const ag = reader(t, path.join(root, 'ag'), root, 'antigravity');
  const tool = defineStudyTool({}, workspaceContextTool({}));
  const invoke = () => dsh.run(() => tool.execute({}, {}));
  await invoke();
  assert.equal((await ag.read()).status, 409);
  const pending = Promise.withResolvers();
  await dsh.run(() => promptCoach({ followup() {}, whenIdle: () => pending.promise }, '建课'));
  assert.equal((await dsh.act({ action: 'leave', workspace: root })).status, 409);
  pending.resolve();
  await pending.promise;
  assert.equal((await dsh.act({ action: 'leave', workspace: root })).status, 200);
  assert.equal((await ag.act({ action: 'enter', workspace: root })).status, 200);
  await assert.rejects(invoke(), /已退出/);
});

test('配置写入失败时释放候选书库，保留原持有者', async t => {
  const root = tempDir(t, 'mm-switch-');
  const a = path.join(root, 'A'), b = path.join(root, 'B');
  for (const dir of [a, b]) writeSubject(dir, 'demo', { current: 'var' });
  const owner = new LibraryLogin(), other = new LibraryLogin();
  t.after(() => { owner.dispose(); other.dispose(); });
  await owner.enter(a);
  await assert.rejects(owner.switchTo(b, async () => { throw new Error('保存失败'); }), /保存失败/);
  assert.equal(fs.existsSync(path.join(b, '.learning/library.json')), false);
  await assert.rejects(other.enter(a), /另一端/);
  await other.enter(b, true);
  assert.ok(owner.owns(a) && other.owns(b));
});

test('同库的总控与作者按宿主分开，重置不影响另一端的旧索引', async t => {
  const root = tempDir(t, 'mm-sessions-');
  writeSubject(root, 'demo', { current: 'var' });
  const dir = path.join(root, '.learning', 'subjects', 'demo');
  const dsh = createWorkspaceScope(path.join(root, 'dsh'));
  const ag = createWorkspaceScope(path.join(root, 'ag'), 'antigravity');
  const create = async run => run(async () => {
    const teachingHost = { open: async ({ id, workspace }) => ({
      session: { id, identity: { workspace, mode: 'learning' } }, inject() {},
    }) };
    const coach = await openCoach({ teachingHost }, undefined, root, 'demo', 'demo', dir, {});
    saveLessonAuthor(dir, 'var', coach.session.id, {});
    return coach.session.id;
  });
  const [first, second] = await Promise.all([create(dsh), create(ag)]);
  assert.notEqual(first, second);
  for (const [run, id] of [[dsh, first], [ag, second]]) run(() => {
    assert.equal(readLessonAuthors(dir).var.session, id);
    assert.deepEqual(collectManagedSessions(root).sessions.map(row => row.id), [id]);
  });
  assert.deepEqual((await ag(() => resetCourseCoach(root, 'demo'))).oldSessionIds, [second]);
  assert.equal(dsh(() => collectManagedSessions(root).sessions[0].id), first);
});
