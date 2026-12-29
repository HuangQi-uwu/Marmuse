import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { removeTree } from './fixtures/fs-rm.mjs';
import { beginGeneration } from '../../lib/workspace/course-generation.ts';
import { buildLibrary } from '../../lib/workspace/library.ts';
import { handleStorageRequest } from '../../lib/routes/storage.ts';
import { handleCoursePackageRequest } from '../../lib/routes/course-package.ts';
import { handleSessionsRequest } from '../../lib/ask/sessions-manage.ts';
import { nodeObserver, startTreeWatch } from '../../lib/watch/tree.ts';

function makeWorkspace() {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-storage-'));
  fs.mkdirSync(path.join(ws, '.learning', 'subjects'), { recursive: true });
  fs.writeFileSync(path.join(ws, '.learning', 'profile.json'), JSON.stringify({ name: '测试学习者' }), 'utf8');
  return ws;
}

function writeSubject(ws, slug, opts = {}) {
  const dir = path.join(ws, '.learning', 'subjects', slug);
  fs.mkdirSync(path.join(dir, 'lessons'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'reference'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'sources'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets', 'img', 'pool'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.stage', 'practice-evaluator-n1-marmuse-lesson-11111111-1111-1111-1111-111111111111'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.revisions', 'n1', '22222222-2222-2222-2222-222222222222'), { recursive: true });

  const name = opts.name || '线性代数';
  fs.writeFileSync(path.join(dir, 'subject.yaml'), [
    `name: "${name}"`,
    `slug: "${slug}"`,
    'goal: "掌握矩阵几何直觉"',
    'created_at: "2026-12-01"',
    'status: "进行中"',
    'cover:',
    '  template: "ivory"',
    '  palette: "ivory"',
  ].join('\n') + '\n', 'utf8');

  const nodes = opts.planning ? [] : [{
    id: 'n1', title: '向量与空间', kind: '概念', objective: '理解基底', status: '学习中', chapter: 1,
  }];
  fs.writeFileSync(path.join(dir, 'curriculum.yaml'), nodes.length
    ? 'nodes:\n  - id: n1\n    title: "向量与空间"\n    kind: "概念"\n    objective: "理解基底"\n    status: "学习中"\n    chapter: 1\n'
    : 'nodes: []\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'progress.yaml'), 'updated_at: "2026-12-24"\nnodes: {}\n', 'utf8');

  if (!opts.planning) {
    fs.writeFileSync(path.join(dir, 'lessons', '0001-n1.md'), '# 向量与空间\n\n![示意图](../assets/img/pool/used.png)\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'lessons', '0001-n1.quiz.json'), '{}', 'utf8');
    fs.writeFileSync(path.join(dir, 'assets', 'img', 'pool', 'used.png'), Buffer.alloc(1024, 1));
    fs.writeFileSync(path.join(dir, 'assets', 'img', 'pool', 'orphan.png'), Buffer.alloc(4096, 2));
    fs.writeFileSync(path.join(dir, 'reference', 'notes.pdf'), Buffer.alloc(2048, 3));
    fs.writeFileSync(path.join(dir, 'reference', '.learner-manifest.json'), JSON.stringify({
      'notes.pdf': { added_at: '2026-12-20', note: '主教材摘录' },
    }), 'utf8');
    fs.writeFileSync(path.join(dir, 'reference', 'agent-doc.md'), '# Agent 整理\n内容\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'sources', 'raw.md'), '抓取原文内容'.repeat(200), 'utf8');
    fs.writeFileSync(
      path.join(dir, '.stage', 'practice-evaluator-n1-marmuse-lesson-11111111-1111-1111-1111-111111111111', 'draft.md'),
      '草稿'.repeat(300),
      'utf8',
    );
    fs.writeFileSync(path.join(dir, '.stage', 'generation.json'), JSON.stringify({
      format: 2,
      jobs: [{
        node: 'n1',
        role: 'practice-evaluator',
        session: 'marmuse-lesson-11111111-1111-1111-1111-111111111111',
        version: 'a'.repeat(64),
      }],
    }), 'utf8');
    fs.writeFileSync(
      path.join(dir, '.revisions', 'n1', '22222222-2222-2222-2222-222222222222', 'publish.json'),
      '{"snapshot":true}',
      'utf8',
    );
  }
  const coachId = `marmuse-coach-${'a'.repeat(24)}-33333333-3333-3333-3333-333333333333`;
  fs.writeFileSync(path.join(dir, '.stage', `marmuse-coach-${'a'.repeat(24)}-session.json`), JSON.stringify({ id: coachId }), 'utf8');
  return { dir, coachId };
}

test('storage GET 总览与单科明细准确统计空间、识别未引用配图与个人资料', async () => {
  const ws = makeWorkspace();
  try {
    writeSubject(ws, 'lin-alg', { name: '线性代数' });
    const res = await handleStorageRequest(new Request(`http://127.0.0.1/api/marmuse/storage?workspace=${encodeURIComponent(ws)}`), ws);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.activeCount, 1);
    assert.equal(data.archivedCount, 0);
    assert.ok(data.totals.total > 8000);
    assert.ok(data.totals.cleanable > 4000);
    assert.equal(data.shared.length, 1);
    assert.equal(data.shared[0].name, 'profile.json');

    const detailRes = await handleStorageRequest(
      new Request(`http://127.0.0.1/api/marmuse/storage?workspace=${encodeURIComponent(ws)}&detail=lin-alg&scope=active`),
      ws,
    );
    assert.equal(detailRes.status, 200);
    const detail = await detailRes.json();
    const orphan = detail.files.find((f) => f.path === 'assets/img/pool/orphan.png');
    const used = detail.files.find((f) => f.path === 'assets/img/pool/used.png');
    const learnerRef = detail.files.find((f) => f.path === 'reference/notes.pdf');
    const agentRef = detail.files.find((f) => f.path === 'reference/agent-doc.md');
    assert.equal(orphan?.unused, true);
    assert.equal(orphan?.deletable, true);
    assert.equal(used?.deletable, false);
    assert.match(used?.refBy || '', /第 1 课引用/);
    assert.equal(learnerRef?.source, 'learner');
    assert.equal(learnerRef?.note, '主教材摘录');
    assert.equal(learnerRef?.deletable, true);
    assert.equal(agentRef?.source, 'agent');
    assert.equal(agentRef?.deletable, false);
  } finally {
    removeTree(ws);
  }
});

test('课程归档与恢复上架原子移动、防忙碌归档、同步 library archived 摘要', async () => {
  const ws = makeWorkspace();
  try {
    const { dir } = writeSubject(ws, 'lin-alg', { name: '线性代数' });

    // 制课中禁止归档
    const release = beginGeneration(dir, 'n1', 'marmuse-lesson-11111111-1111-1111-1111-111111111111');
    const blocked = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'archive', subject: 'lin-alg' }),
    }), ws);
    assert.equal(blocked.status, 409);
    release();

    // 正常归档
    const archRes = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'archive', subject: 'lin-alg' }),
    }), ws);
    assert.equal(archRes.status, 200);
    assert.equal(fs.existsSync(path.join(ws, '.learning', 'subjects', 'lin-alg')), false);
    assert.equal(fs.existsSync(path.join(ws, '.learning', 'archive', 'lin-alg', 'subject.yaml')), true);

    const lib = buildLibrary({ workspace: ws, includePlanning: true, includeArchived: true });
    assert.equal(lib.subjects.length, 0);
    assert.equal(lib.archived?.length, 1);
    assert.equal(lib.archived?.[0].slug, 'lin-alg');

    // 恢复上架
    const restoreRes = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'restore', subject: 'lin-alg' }),
    }), ws);
    assert.equal(restoreRes.status, 200);
    assert.equal(fs.existsSync(path.join(ws, '.learning', 'subjects', 'lin-alg', 'subject.yaml')), true);
    assert.equal(fs.existsSync(path.join(ws, '.learning', 'archive', 'lin-alg')), false);
  } finally {
    removeTree(ws);
  }
});

test('安全清理与单文件删除只释放白名单目标，严格保护核心课纲与总控绑定', async () => {
  const ws = makeWorkspace();
  try {
    const { dir } = writeSubject(ws, 'lin-alg', { name: '线性代数' });

    // 拒绝删除受保护骨架文件与 Agent 资料
    for (const protectedPath of ['subject.yaml', 'lessons/0001-n1.md', 'reference/agent-doc.md', 'assets/img/pool/used.png']) {
      const deny = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
        method: 'POST',
        body: JSON.stringify({ workspace: ws, action: 'delete-file', subject: 'lin-alg', scope: 'active', path: protectedPath }),
      }), ws);
      assert.equal(deny.status, 403, `应拒绝删除受保护文件：${protectedPath}`);
    }

    // 允许删除学习者个人资料并清理 manifest
    const delLearner = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'delete-file', subject: 'lin-alg', scope: 'active', path: 'reference/notes.pdf' }),
    }), ws);
    assert.equal(delLearner.status, 200);
    assert.equal(fs.existsSync(path.join(dir, 'reference', 'notes.pdf')), false);

    // 批量安全清理
    const cleanRes = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'cleanup', targets: ['completed-stages', 'revisions', 'unused-images', 'sources'] }),
    }), ws);
    assert.equal(cleanRes.status, 200);
    const cleanBody = await cleanRes.json();
    assert.ok(cleanBody.removedCount >= 4);
    assert.ok(cleanBody.freedBytes > 4000);
    // 总控绑定、generation.json、已引用图片与课件必须完整保留
    assert.equal(fs.existsSync(path.join(dir, '.stage', `marmuse-coach-${'a'.repeat(24)}-session.json`)), true);
    assert.equal(fs.existsSync(path.join(dir, '.stage', 'generation.json')), true);
    assert.equal(fs.existsSync(path.join(dir, 'assets', 'img', 'pool', 'used.png')), true);
    assert.equal(fs.existsSync(path.join(dir, 'assets', 'img', 'pool', 'orphan.png')), false);
    assert.equal(fs.existsSync(path.join(dir, 'lessons', '0001-n1.md')), true);
  } finally {
    removeTree(ws);
  }
});

test('彻底删除课程校验名称确认，空白筹备课可直接删除', async () => {
  const ws = makeWorkspace();
  try {
    writeSubject(ws, 'lin-alg', { name: '线性代数' });
    writeSubject(ws, 'blank-draft', { name: '量子计算', planning: true });

    const wrongName = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'delete-course', subject: 'lin-alg', scope: 'active', confirmName: '写错了' }),
    }), ws);
    assert.equal(wrongName.status, 400);

    const rightName = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'delete-course', subject: 'lin-alg', scope: 'active', confirmName: '线性代数' }),
    }), ws);
    assert.equal(rightName.status, 200);
    assert.equal(fs.existsSync(path.join(ws, '.learning', 'subjects', 'lin-alg')), false);

    // 空白筹备课无需输入名称
    const blankDel = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'delete-course', subject: 'blank-draft', scope: 'active', confirmName: '' }),
    }), ws);
    assert.equal(blankDel.status, 200);
    assert.equal(fs.existsSync(path.join(ws, '.learning', 'subjects', 'blank-draft')), false);
  } finally {
    removeTree(ws);
  }
});

test('会话治理汇总栖白会话、拦截非栖白 id、跳过运行中会话并支持重置总控', async () => {
  const ws = makeWorkspace();
  try {
    const { dir, coachId } = writeSubject(ws, 'lin-alg', { name: '线性代数' });
    const archivedCalls = [];
    const deletedCalls = [];
    const registry = {
      archivedSessionIds: [],
      archiveSession: async (id) => { archivedCalls.push(id); },
      deleteSession: async (id) => { deletedCalls.push(id); },
    };

    const getRes = await handleSessionsRequest(
      new Request(`http://127.0.0.1/api/marmuse/sessions?workspace=${encodeURIComponent(ws)}`),
      { workspace: ws, registry },
    );
    assert.equal(getRes.status, 200);
    const list = await getRes.json();
    assert.deepEqual(list.capabilities, { canArchive: true, canDelete: true });
    assert.ok(list.sessions.some((s) => s.id === coachId && s.kind === 'coach'));
    assert.ok(list.sessions.some((s) => s.id === 'marmuse-lesson-11111111-1111-1111-1111-111111111111' && s.kind === 'build'));

    // 拒绝非栖白前缀的普通会话 id
    const rejectUser = await handleSessionsRequest(new Request('http://127.0.0.1/api/marmuse/sessions', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'delete', sessionIds: ['user-personal-chat-123'] }),
    }), { workspace: ws, registry });
    assert.equal(rejectUser.status, 400);

    // 跳过运行中的制课会话
    const release = beginGeneration(dir, 'n1', 'marmuse-lesson-11111111-1111-1111-1111-111111111111');
    const skipRes = await handleSessionsRequest(new Request('http://127.0.0.1/api/marmuse/sessions', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'delete', sessionIds: ['marmuse-lesson-11111111-1111-1111-1111-111111111111'] }),
    }), { workspace: ws, registry });
    const skipBody = await skipRes.json();
    assert.deepEqual(skipBody.skippedRunning, ['marmuse-lesson-11111111-1111-1111-1111-111111111111']);
    assert.deepEqual(deletedCalls, []);
    release();

    // 重置总控：删除绑定文件并归档旧总控
    const resetRes = await handleSessionsRequest(new Request('http://127.0.0.1/api/marmuse/sessions', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'reset-coach', subject: 'lin-alg' }),
    }), { workspace: ws, registry });
    assert.equal(resetRes.status, 200);
    assert.deepEqual(archivedCalls, [coachId]);
    assert.equal(fs.existsSync(path.join(dir, '.stage', `marmuse-coach-${'a'.repeat(24)}-session.json`)), false);
  } finally {
    removeTree(ws);
  }
});

test('真文件监听（nodeObserver）运行中归档、恢复与彻底删除课程不撞 Windows EPERM 句柄锁', async () => {
  const ws = makeWorkspace();
  let watch = null;
  try {
    writeSubject(ws, 'watched-course', { name: '监听实测课' });
    watch = await startTreeWatch({
      workspace: ws,
      observe: nodeObserver(),
      backend: 'node-fs',
      onChanged: () => {},
    });
    assert.ok(watch.directories().some((d) => d.includes('watched-course')), '应已挂载该课程及其子目录的真实监听');
    const hooks = {
      beforeDirMutate: (dir) => watch.releasePrefix(dir),
      withDirLock: (dir, fn) => watch.withPausedPrefix(dir, fn),
    };

    const archRes = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'archive', subject: 'watched-course' }),
    }), ws, hooks);
    assert.equal(archRes.status, 200);
    assert.equal(fs.existsSync(path.join(ws, '.learning', 'archive', 'watched-course', 'subject.yaml')), true);

    const restRes = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'restore', subject: 'watched-course' }),
    }), ws, hooks);
    assert.equal(restRes.status, 200);
    assert.equal(fs.existsSync(path.join(ws, '.learning', 'subjects', 'watched-course', 'subject.yaml')), true);

    const delRes = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'delete-course', subject: 'watched-course', scope: 'active', confirmName: '监听实测课' }),
    }), ws, hooks);
    assert.equal(delRes.status, 200);
    assert.equal(fs.existsSync(path.join(ws, '.learning', 'subjects', 'watched-course')), false);
  } finally {
    if (watch) await watch.close();
    removeTree(ws);
  }
});

test('课程包导出与导入（含长中文文件名 PAX、封面徽记、参考资料开关、另存重命名与真监听覆盖）', async () => {
  const ws = makeWorkspace();
  let watch = null;
  try {
    const { dir } = writeSubject(ws, 'lin-alg', { name: '线性代数' });
    // 添加超长中文文件名（>100 UTF-8 字节）、封面徽记与补充课、批注记录
    const longChineseName = '线性代数期末复习全套讲义与典型例题解析合集附带空间几何直观图解补充材料二零二六版.md';
    assert.ok(Buffer.byteLength('reference/' + longChineseName, 'utf8') > 100);
    fs.writeFileSync(path.join(dir, 'reference', longChineseName), '# 超长中文文件名测试\n内容完整保留。\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'assets', 'cover-motif.svg'), '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="30"/></svg>', 'utf8');
    fs.mkdirSync(path.join(dir, 'supplements'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'supplements', 'extra-01.md'), '# 补充课\n', 'utf8');
    fs.mkdirSync(path.join(dir, 'annotations'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'annotations', 'n1.json'), JSON.stringify({ items: [{ id: 'a1' }] }), 'utf8');

    // 1. share 导出（不带参考资料）：应不含 annotations/ 和 reference/，但保留 cover-motif.svg 与 supplements/
    const shareNoRef = await handleCoursePackageRequest(
      new Request(`http://127.0.0.1/api/marmuse/course/package?workspace=${encodeURIComponent(ws)}&subject=lin-alg&scope=active&mode=share&includeReferences=0`),
      ws,
    );
    assert.equal(shareNoRef.status, 200);
    assert.match(shareNoRef.headers.get('content-disposition') || '', /lin-alg\.marmuse\.tgz/);
    const shareBuf = Buffer.from(await shareNoRef.arrayBuffer());

    // inspect 应识别已存在冲突并给出 suggestedSlug
    const inspectForm = new FormData();
    inspectForm.append('workspace', ws);
    inspectForm.append('action', 'inspect');
    inspectForm.append('file', new Blob([shareBuf], { type: 'application/gzip' }), 'lin-alg.marmuse.tgz');
    const inspectRes = await handleCoursePackageRequest(
      new Request('http://127.0.0.1/api/marmuse/course/package', { method: 'POST', body: inspectForm }),
      ws,
    );
    assert.equal(inspectRes.status, 200);
    const preview = await inspectRes.json();
    assert.equal(preview.slug, 'lin-alg');
    assert.equal(preview.name, '线性代数');
    assert.equal(preview.mode, 'share');
    assert.equal(preview.lessonsCount, 1);
    assert.equal(preview.refCount, 0);
    assert.equal(preview.existsInWorkspace, true);
    assert.equal(preview.suggestedSlug, 'lin-alg-2');

    // 2. backup 导出（带超长中文文件名参考资料）
    const backupRes = await handleCoursePackageRequest(
      new Request(`http://127.0.0.1/api/marmuse/course/package?workspace=${encodeURIComponent(ws)}&subject=lin-alg&scope=active&mode=backup&includeReferences=1`),
      ws,
    );
    assert.equal(backupRes.status, 200);
    assert.match(backupRes.headers.get('content-disposition') || '', /lin-alg-backup\.marmuse\.tgz/);
    const backupBuf = Buffer.from(await backupRes.arrayBuffer());

    // 作为新课程另存（自定义 slug）
    const installNewForm = new FormData();
    installNewForm.append('workspace', ws);
    installNewForm.append('action', 'install');
    installNewForm.append('mode', 'new');
    installNewForm.append('slug', 'lin-alg-copy');
    installNewForm.append('file', new Blob([backupBuf], { type: 'application/gzip' }), 'lin-alg-backup.marmuse.tgz');
    const installNewRes = await handleCoursePackageRequest(
      new Request('http://127.0.0.1/api/marmuse/course/package', { method: 'POST', body: installNewForm }),
      ws,
    );
    assert.equal(installNewRes.status, 200);
    const installedNew = await installNewRes.json();
    assert.equal(installedNew.slug, 'lin-alg-copy');
    const copyDir = path.join(ws, '.learning', 'subjects', 'lin-alg-copy');
    assert.equal(fs.existsSync(path.join(copyDir, 'reference', longChineseName)), true, '超长中文文件名应无损还原');
    assert.equal(fs.existsSync(path.join(copyDir, 'assets', 'cover-motif.svg')), true, '封面徽记应完整还原');
    assert.equal(fs.existsSync(path.join(copyDir, 'supplements', 'extra-01.md')), true, '补充课应完整还原');
    assert.equal(fs.existsSync(path.join(copyDir, 'annotations', 'n1.json')), true, 'backup 模式应保留批注');
    assert.match(fs.readFileSync(path.join(copyDir, 'subject.yaml'), 'utf8'), /slug:\s*"?lin-alg-copy"?/);

    // 3. 制课中覆盖导入应返回 409
    const release = beginGeneration(dir, 'n1', 'marmuse-lesson-11111111-1111-1111-1111-111111111111');
    const busyForm = new FormData();
    busyForm.append('workspace', ws);
    busyForm.append('action', 'install');
    busyForm.append('mode', 'replace');
    busyForm.append('slug', 'lin-alg');
    busyForm.append('file', new Blob([shareBuf], { type: 'application/gzip' }), 'lin-alg.marmuse.tgz');
    const busyRes = await handleCoursePackageRequest(
      new Request('http://127.0.0.1/api/marmuse/course/package', { method: 'POST', body: busyForm }),
      ws,
    );
    assert.equal(busyRes.status, 409);
    release();

    // 4. 在真文件监听（nodeObserver）下覆盖替换现有课程（防 Windows EPERM）
    watch = await startTreeWatch({
      workspace: ws,
      observe: nodeObserver(),
      backend: 'node-fs',
      onChanged: () => {},
    });
    const hooks = {
      beforeDirMutate: (d) => watch.releasePrefix(d),
      withDirLock: (d, fn) => watch.withPausedPrefix(d, fn),
    };
    const replaceForm = new FormData();
    replaceForm.append('workspace', ws);
    replaceForm.append('action', 'install');
    replaceForm.append('mode', 'replace');
    replaceForm.append('slug', 'lin-alg');
    replaceForm.append('file', new Blob([shareBuf], { type: 'application/gzip' }), 'lin-alg.marmuse.tgz');
    const replaceRes = await handleCoursePackageRequest(
      new Request('http://127.0.0.1/api/marmuse/course/package', { method: 'POST', body: replaceForm }),
      ws,
      hooks,
    );
    assert.equal(replaceRes.status, 200);
    assert.equal(fs.existsSync(path.join(dir, 'annotations', 'n1.json')), false, 'share 包覆盖后不应残留旧批注');
    assert.equal(fs.existsSync(path.join(dir, 'progress.yaml')), true, 'share 包覆盖后应自动补齐 progress.yaml 骨架');

    // 5. 已归档课程同样可导出
    const archRes = await handleStorageRequest(new Request('http://127.0.0.1/api/marmuse/storage', {
      method: 'POST',
      body: JSON.stringify({ workspace: ws, action: 'archive', subject: 'lin-alg-copy' }),
    }), ws, hooks);
    assert.equal(archRes.status, 200);
    const archExport = await handleCoursePackageRequest(
      new Request(`http://127.0.0.1/api/marmuse/course/package?workspace=${encodeURIComponent(ws)}&subject=lin-alg-copy&scope=archive&mode=backup&includeReferences=1`),
      ws,
    );
    assert.equal(archExport.status, 200);
  } finally {
    if (watch) await watch.close();
    removeTree(ws);
  }
});
