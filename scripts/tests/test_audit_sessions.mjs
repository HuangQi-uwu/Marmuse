import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { removeTree } from './fixtures/fs-rm.mjs';
import { setWorkspaceOverride } from '../../lib/workspace/workspace.ts';
import { writeSubject } from './fixtures/tools.mjs';
import { openRepairSession, registerRepairSessionRoute } from '../../lib/ask/repair.ts';
import { classifySessionId, collectManagedSessions, handleSessionsRequest, resetCourseCoach } from '../../lib/ask/sessions-manage.ts';

function setup(t) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-sessions-'));
  t.after(() => removeTree(workspace));
  fs.mkdirSync(path.join(workspace, '.learning', 'subjects'), { recursive: true });
  return {
    workspace, llm: { listProviders: () => ['local'] },
    agentDefaultModel: { currentSelection: () => ({ provider: 'local', model: 'test' }) },
    agentPresets: { resolve: async () => undefined, mount: async () => {} },
  };
}

test('原生修复与 AGY 共用预检、确认、备份和过期拦截', async t => {
  const deps = setup(t);
  const { workspace } = deps;
  writeSubject(workspace, 'demo', { current: 'var' });
  t.after(setWorkspaceOverride(() => workspace));
  const file = path.join(workspace, '.learning/subjects/demo/subject.yaml');
  const original = fs.readFileSync(file, 'utf8');
  const before = 'status: 非法', after = 'status: 进行中';
  const broken = original.replace(after, before);
  assert.notEqual(broken, original);
  fs.writeFileSync(file, broken);
  deps.agents = { create: async ({ sessionId }) => ({ agent: {
    followup(message) {
      assert.match(message.content[0].text, /proposal.json/);
      fs.writeFileSync(path.join(workspace, '.stage/repair-' + sessionId, 'proposal.json'), JSON.stringify({ before, after }));
    },
    async whenIdle() {},
  } }) };
  let route;
  registerRepairSessionRoute({ get: id => deps[id], inject: (_, cb) => cb({
    effect: fn => fn(), connection: { fetch: { register(r) { route = r; } } },
  }) });
  const call = async (body, status = 200) => {
    const res = await route.fetch(new Request('http://localhost/', { method: 'POST', body: JSON.stringify({ workspace, ...body }) }));
    const data = await res.json();
    assert.equal(res.status, status, JSON.stringify(data));
    return data;
  };
  const { sessionId } = await call({ report: '修复', target: { subject: 'demo', file: 'subject.yaml' } });
  await new Promise(resolve => setImmediate(resolve));
  const { patch } = await call({ action: 'preview', sessionId });
  assert.equal(patch.before, before);
  const apply = { action: 'apply', sessionId, patchId: patch.id };
  await call(apply, 409);
  const state = path.join(workspace, '.stage/repair-' + sessionId, 'preview.json');
  const preview = fs.readFileSync(state, 'utf8');
  const changed = JSON.parse(preview);
  changed.patch.after += ' # 预览后变化';
  fs.writeFileSync(state, JSON.stringify(changed));
  await call({ ...apply, confirm: true }, 409);
  fs.writeFileSync(state, preview);
  assert.equal(fs.readFileSync(file, 'utf8'), broken);
  fs.writeFileSync(file, broken + '\n');
  await call({ ...apply, confirm: true }, 409);
  fs.writeFileSync(file, broken);
  const result = await call({ ...apply, confirm: true });
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.equal(fs.readFileSync(result.message.split('原件备份在 ')[1], 'utf8'), broken);
  await call({ ...apply, confirm: true }, 409);
});

test('修复会话按任务登记，结束释放运行状态，任何状态均不进入通用清理', async t => {
  const deps = setup(t);
  const idle = Promise.withResolvers();
  const online = [];
  deps.agents = {
    list: () => online,
    create: async ({ sessionId, meta }) => {
      const agent = { session: { id: sessionId, meta }, followup() {}, whenIdle: () => idle.promise };
      online.push(agent);
      return { agent };
    },
  };
  const { sessionId } = await openRepairSession(deps, { report: '核对' });
  assert.equal(classifySessionId(sessionId), 'repair');
  const list = () => collectManagedSessions(deps.workspace, deps).sessions;
  assert.equal(list()[0].running, true);
  assert.equal(list()[0].kind, 'repair');
  idle.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(list()[0].running, false);
  const saved = online.pop();
  assert.deepEqual(list(), []);
  online.push(saved);
  assert.equal(list()[0].kind, 'repair');
  const done = 'marmuse-lesson-12345678', denied = 'marmuse-lesson-12345679';
  const calls = [];
  deps.registry = { deleteSession: async id => { calls.push(id); if (id === denied) throw Error('EBUSY'); } };
  const response = await handleSessionsRequest(new Request('http://localhost/', {
    method: 'POST', body: JSON.stringify({ workspace: deps.workspace, action: 'delete', sessionIds: [sessionId, done, denied] }),
  }), deps);
  const result = await response.json();
  assert.deepEqual(calls, [done, denied]);
  assert.deepEqual(result.processed, [done]);
  assert.deepEqual(result.skippedProtected, [sessionId]);
  assert.equal(result.failed[0].id, denied);
});

test('总控解绑失败保留原件，不触发宿主归档，解绑成功的宿主失败单列', async t => {
  const { workspace } = setup(t);
  const dir = path.join(workspace, '.learning', 'subjects', 'demo', '.stage');
  fs.mkdirSync(dir, { recursive: true });
  const base = 'marmuse-coach-' + 'a'.repeat(24);
  const id = base + '-12345678', file = path.join(dir, base + '-session.json');
  fs.writeFileSync(file, JSON.stringify({ id }));
  const called = [];
  const registry = { archiveSession: async sid => { called.push(sid); throw Error('busy'); } };
  const unlink = fs.unlinkSync;
  const mock = t.mock.method(fs, 'unlinkSync', target => {
    if (target === file) throw Object.assign(Error('busy'), { code: 'EBUSY' });
    return unlink(target);
  });
  const blocked = await resetCourseCoach(workspace, 'demo', registry);
  mock.mock.restore();
  assert.equal(blocked.ok, false);
  assert.deepEqual(blocked.oldSessionIds, []);
  assert.equal(blocked.failed.length, 1);
  assert.deepEqual(called, []);
  assert.ok(fs.existsSync(file));
  const partial = await resetCourseCoach(workspace, 'demo', registry);
  assert.deepEqual(partial.oldSessionIds, [id]);
  assert.deepEqual(partial.hostArchived, []);
  assert.equal(partial.failed[0].stage, 'archive');
  assert.deepEqual(called, [id]);
});

test('修复附件在整批验证、建会话及确认发送能力后才落盘', async t => {
  const deps = setup(t);
  const log = { name: 'log.txt', data: 'b2s=' };
  const stage = path.join(deps.workspace, '.stage');
  let created = 0;
  deps.agents = { create: async () => { created++; throw Error('busy'); } };
  assert.equal((await openRepairSession(deps, { attachments: [log, {}] })).ok, false);
  assert.equal(created, 0);
  assert.equal(fs.existsSync(stage), false);
  assert.equal((await openRepairSession(deps, { attachments: [log] })).ok, false);
  assert.equal(fs.existsSync(stage), false);
  deps.agents.create = async () => ({ agent: {} });
  assert.equal((await openRepairSession(deps, { attachments: [log] })).ok, false);
  assert.equal(fs.existsSync(stage), false);
});

test('已确认空闲时只清理上传的附件，结果未知时保留供核对', async t => {
  const deps = setup(t);
  const input = { attachments: [{ name: 'log.txt', data: 'b2s=' }] };
  let dir;
  const idle = Promise.withResolvers();
  let reject = false;
  deps.agents = { create: async ({ sessionId }) => {
    dir = path.join(deps.workspace, '.stage', 'repair-' + sessionId);
    return { agent: {
      followup() {
        if (reject) throw Error('timeout');
        fs.mkdirSync(path.join(dir, 'backup'));
        fs.writeFileSync(path.join(dir, 'backup', 'important'), 'keep');
      }, whenIdle: () => idle.promise,
    } };
  } };
  assert.equal((await openRepairSession(deps, input)).ok, true);
  const attachment = () => path.join(dir, 'attachments', '01-log.txt');
  assert.ok(fs.existsSync(attachment()));
  idle.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fs.existsSync(attachment()), false);
  assert.equal(fs.readFileSync(path.join(dir, 'backup', 'important'), 'utf8'), 'keep');
  reject = true;
  assert.equal((await openRepairSession(deps, input)).ok, false);
  assert.ok(fs.existsSync(attachment()));
});
