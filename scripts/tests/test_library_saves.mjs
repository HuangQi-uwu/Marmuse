import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handleStorageRequest } from '../../lib/routes/storage.ts';

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-save-'));
const dir = path.join(workspace, '.learning', 'subjects', 'demo');
const course = path.join(dir, 'subject.yaml');
const base = path.join(workspace, '.marmuse-saves');
async function call(body, status = 200) {
  const request = new Request('http://localhost/storage?saves=1', body
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const result = await handleStorageRequest(request, workspace);
  const data = await result.json();
  assert.equal(result.status, status, JSON.stringify(data));
  return data;
}
async function params(action, index) {
  const { current, slots } = await call();
  assert.equal(slots.length, 3);
  return { workspace, action, index, current: current.digest, token: slots[index - 1].token, confirm: true };
}
try {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(course, 'name: first\nslug: demo\n');
  await call(await params('saves-save', 1));
  fs.writeFileSync(course, 'name: second\nslug: demo\n');
  await call(await params('saves-save', 2));
  fs.writeFileSync(path.join(workspace, '.learning', 'library.json'), '{"name":"改名后的书库"}');
  const stale = await params('saves-restore', 1);
  fs.writeFileSync(course, 'name: [\n');
  await call(stale, 409);
  await call(await params('saves-save', 1), 409);
  await call(await params('saves-restore', 1));
  assert.match(fs.readFileSync(course, 'utf8'), /first/);
  assert.equal((await call()).current.stats.name, '改名后的书库');
  await call(await params('saves-restore', 2));
  assert.match(fs.readFileSync(course, 'utf8'), /second/);
  assert.deepEqual(fs.readdirSync(base).sort(), ['id', 'slot-1', 'slot-2']);
  fs.appendFileSync(path.join(base, 'slot-1', path.relative(workspace, course)), '# changed');
  await call(await params('saves-restore', 1), 409);
  assert.match(fs.readFileSync(course, 'utf8'), /second/);
  await call(await params('saves-save', 1));
  assert.equal((await call()).slots[0].error, '');
  console.log('Library saves OK');
} finally {
  fs.rmSync(workspace, { recursive: true, force: true });
}
