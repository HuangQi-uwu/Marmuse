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

function reader(t, home, workspace, host) {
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
    registerWorkspaceRoutes(ctx);
  });
  const call = (name, body) => run(() => {
    const url = new URL('/api/marmuse/' + name, 'http://localhost');
    return routes.get(url.pathname)(new Request(url, body && { method: 'POST', body: JSON.stringify(body) }));
  });
  return { run, read: () => call('library'), act: body => call('workspace', body) };
}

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
