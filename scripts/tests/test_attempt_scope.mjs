import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createScopedLedger } from '../../lib/workspace/record-scope.ts';
import { createWorkspaceScope, setRuntimeWorkspace, clearRuntimeWorkspace } from '../../lib/workspace/workspace.ts';
import { handleAttempts } from '../../lib/routes/records.ts';

const fixtureRoot = (...parts) => path.resolve('/__marmuse_virtual_fixtures__', ...parts);

async function inWorkspaceScope(directory, fn) {
  const scope = createWorkspaceScope(directory);
  const run = typeof scope === 'function' ? scope : scope.run.bind(scope);
  return await run(fn);
}

const ledgerFor = createScopedLedger();

test('setRuntimeWorkspace invalidates the generation and reopens the same path with a new instance', async () => {
  const baseDir = fixtureRoot('runtime-workspace');
  await inWorkspaceScope(baseDir, async () => {
    const rootA = path.resolve(baseDir, 'workspace-a');
    const rootB = path.resolve(baseDir, 'workspace-b');

    setRuntimeWorkspace(rootA);
    const initialA = ledgerFor(rootA);
    assert.ok(initialA);

    setRuntimeWorkspace(rootB);
    const initialB = ledgerFor(rootB);
    assert.ok(initialB);
    assert.notStrictEqual(initialB, initialA);
    assert.strictEqual(ledgerFor(rootB), initialB);

    setRuntimeWorkspace(rootA);
    const reopenedA = ledgerFor(rootA);
    assert.ok(reopenedA);
    assert.notStrictEqual(reopenedA, initialA);
    assert.notStrictEqual(reopenedA, initialB);
    assert.strictEqual(ledgerFor(rootA), reopenedA);
  });
});

test('clearRuntimeWorkspace invalidates the generation for the same path', async () => {
  const baseDir = fixtureRoot('clear-workspace');
  await inWorkspaceScope(baseDir, async () => {
    const root = path.resolve(baseDir, 'plugin', 'workspace');
    setRuntimeWorkspace(root);
    const before = ledgerFor(root);
    assert.ok(before);
    assert.strictEqual(ledgerFor(root), before);

    clearRuntimeWorkspace();
    const afterClear = ledgerFor(root);
    assert.ok(afterClear);
    assert.notStrictEqual(afterClear, before);
    assert.strictEqual(ledgerFor(root), afterClear);

    setRuntimeWorkspace(root);
    const reopened = ledgerFor(root);
    assert.ok(reopened);
    assert.notStrictEqual(reopened, afterClear);
    assert.notStrictEqual(reopened, before);
    assert.strictEqual(ledgerFor(root), reopened);
  });
});

test('different plugins in the same directory do not share attempt scopes', async () => {
  const sharedDir = fixtureRoot('shared-directory');
  await inWorkspaceScope(sharedDir, async () => {
    setRuntimeWorkspace(sharedDir);
    const pluginAScope = ledgerFor(sharedDir);
    assert.ok(pluginAScope);
    assert.strictEqual(ledgerFor(sharedDir), pluginAScope);

    await inWorkspaceScope(sharedDir, async () => {
      setRuntimeWorkspace(sharedDir);
      const pluginBScope = ledgerFor(sharedDir);
      assert.ok(pluginBScope);
      assert.notStrictEqual(pluginBScope, pluginAScope);
      assert.strictEqual(ledgerFor(sharedDir), pluginBScope);
    });
  });
});

test('handleAttempts rejects a delayed body with 409 when the workspace switches A to B to A', async () => {
  const baseDir = fixtureRoot('route-attempts');
  const workspaceA = path.resolve(baseDir, 'workspace-a');
  const workspaceB = path.resolve(baseDir, 'workspace-b');

  await inWorkspaceScope(workspaceA, async () => {
    setRuntimeWorkspace(workspaceA);

    let controller;
    const bodyStream = new ReadableStream({
      start(streamController) {
        controller = streamController;
      },
    });

    const request = new Request('http://localhost/attempts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: bodyStream,
      duplex: 'half',
    });

    const responsePromise = Promise.resolve(handleAttempts(request));
    await new Promise((resolve) => setImmediate(resolve));

    setRuntimeWorkspace(workspaceB);
    setRuntimeWorkspace(workspaceA);

    controller.enqueue(new TextEncoder().encode(JSON.stringify({ workspace: workspaceA })));
    controller.close();

    const response = await responsePromise;
    assert.ok(response);
    assert.strictEqual(response.status, 409);
    const payload = await response.json();
    assert.strictEqual(payload?.error?.code, 'body-invalid');
  });
});
