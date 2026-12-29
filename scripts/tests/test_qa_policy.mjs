import test from 'node:test';
import assert from 'node:assert/strict';
import { useHome } from './fixtures/tools.mjs';
import { lessonReadTool } from '../../lib/tools/lesson-read.ts';
import { setRuntimeWorkspace, createWorkspaceScope } from '../../lib/workspace/workspace.ts';
import { setQaOriginResolver, resolveQaCapability, registerQaCapability, grantQaSubject, clearQaCapability } from '../../lib/workspace/qa-capability.ts';

test('答疑先核对会话来源、书库和科目，再加载数据', async t => {
  const { workspace } = useHome(t, { withWorkspace: true });
  const id = 'marmuse-qa-policy';
  t.after(() => clearQaCapability(id));
  const tool = lessonReadTool();
  async function check(agent, subject, allowed) {
    const reads = [];
    const access = { read(domain) { reads.push(domain); return []; } };
    await tool.execute({ node: 'math.one', subject }, { agent, access });
    assert.deepEqual(reads, allowed ? ['lessons', 'pool'] : []);
  }

  await check(undefined, 'demo', false);
  await check(id, 'demo', false);
  registerQaCapability(id, workspace, 'demo');
  await check(id, undefined, true);
  await check(id, 'demo', true);
  await check(id, 'other', false);
  grantQaSubject(id, workspace, 'other');
  await check(id, 'other', true);
  registerQaCapability(id, workspace + '-other', 'demo');
  await check(id, 'demo', false);
  clearQaCapability(id);
  await check(id, 'other', false);
});

test('切库后延迟返回的会话历史不能恢复旧授权', async t => {
  const { workspace } = useHome(t, { withWorkspace: true });
  await createWorkspaceScope(workspace)(async () => {
    const id = 'marmuse-qa-' + crypto.randomUUID();
    const { promise, resolve } = Promise.withResolvers();
    const dispose = setQaOriginResolver(() => promise);
    setRuntimeWorkspace(workspace);
    const pending = resolveQaCapability(id);
    setRuntimeWorkspace(workspace + '-other');
    setRuntimeWorkspace(workspace);
    resolve({ workspace, subject: 'demo' });
    assert.equal(await pending, null);
    assert.equal(grantQaSubject(id, workspace, 'other'), null);
    dispose();
  });
});
