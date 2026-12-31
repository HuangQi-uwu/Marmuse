import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { addGenerationUsage, usageSampleOf } from '../../lib/workspace/course-generation.ts';
import { exportCourseBuffer, installCourseBuffer } from '../../lib/workspace/course-package.mjs';
import { buildSubject } from '../../lib/workspace/library.ts';
import { archiveCourse, cleanupStorage } from '../../lib/workspace/storage.ts';
import {
  inspectCourseUsage,
  inspectWorkspaceUsage,
  recordTaskUsage,
  summarizeCourseUsage,
} from '../../lib/workspace/usage.ts';
import { createWorkspaceScope, workspaceConfig } from '../../lib/workspace/configuration.ts';
import { productionLog } from '../../lib/workspace/production-log.ts';
import { handleUsageRequest } from '../../lib/routes/usage.ts';

function makeWorkspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-usage-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const subjectDir = path.join(root, '.learning', 'subjects', 'linear-alg');
  fs.mkdirSync(path.join(subjectDir, 'lessons'), { recursive: true });
  fs.writeFileSync(path.join(subjectDir, 'subject.yaml'), [
    'name: "线性代数"',
    'slug: "linear-alg"',
    'goal: "掌握矩阵与特征值"',
    'status: "进行中"',
    'created_at: "2026-12-20"',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(subjectDir, 'curriculum.yaml'), [
    'nodes:',
    '  - id: n1',
    '    title: "向量空间"',
    '    status: "已学完"',
    '  - id: n2',
    '    title: "特征值分解"',
    '    status: "学习中"',
    'edges: []',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(subjectDir, 'progress.yaml'), 'updated_at: "2026-12-25"\nnodes: {}\n');
  fs.writeFileSync(path.join(subjectDir, 'MISSION.md'), '# 线性代数\n');
  fs.writeFileSync(path.join(subjectDir, 'GLOSSARY.md'), '# 术语\n');
  fs.writeFileSync(path.join(subjectDir, 'RESOURCES.md'), '# 资源\n');
  fs.writeFileSync(path.join(subjectDir, 'MEMORY.yaml'), '积累: {}\n');
  return { root, subjectDir };
}

test('addGenerationUsage 的 skipSample 避免复用会话时重复计入上一轮用量', () => {
  const staleRaw = { inputTokens: 3000, outputTokens: 800, totalTokens: 3800, routes: [{ model: 'm-a' }] };
  const skip = usageSampleOf(staleRaw);
  assert.ok(skip);
  // 未发生新轮次时忽略旧样本
  assert.equal(addGenerationUsage(undefined, staleRaw, skip), undefined);
  // 发生新轮次后正常累加
  const nextRaw = { inputTokens: 1200, outputTokens: 400, totalTokens: 1600, routes: [{ model: 'm-a' }] };
  const first = addGenerationUsage(undefined, nextRaw, skip);
  assert.equal(first?.totalTokens, 1600);
  assert.equal(first?.turns, 1);
  // 同一轮次重复回调不重复计入
  assert.equal(addGenerationUsage(first, nextRaw, skip), first);
});

test('DSH 制作模型仅存于本端，按书库、科目和批次匹配', async t => {
  const { root, subjectDir } = makeWorkspace(t);
  const home = path.join(root, 'host-profile');
  const suffix = '?detail=linear-alg&workspace=' + encodeURIComponent(root);
  const read = async () => (await handleUsageRequest(new Request('http://local/usage' + suffix), root)).json();
  await createWorkspaceScope(home)(async () => {
    workspaceConfig().production = productionLog(home);
    recordTaskUsage(subjectDir, { key: 'main:batch', id: 'batch', kind: 'main', title: '课件',
      usage: { totalTokens: 18, inputTokens: 15, outputTokens: 3, turns: 1, models: ['only-local'], updatedAt: new Date().toISOString() } });
    assert.deepEqual((await read()).entries[0].production, [{ model: 'only-local', tokens: 18 }]);
    assert.equal(productionLog(home).read(root + '-other', 'linear-alg').size, 0);
    assert.equal(productionLog(home).read(root, 'other').size, 0);
  });
  assert.equal((await read()).entries[0].production, undefined);
  assert.ok(!fs.readFileSync(path.join(subjectDir, '.stage/usage-ledger.json'), 'utf8').includes('only-local'));
});

test('全工作区与单课模型用量汇总主线/补课/修订/答疑/总控，且不暴露模型类别字段', async (t) => {
  const { root, subjectDir } = makeWorkspace(t);

  // 空课程不附带 usage_summary
  assert.equal(buildSubject(subjectDir, 'linear-alg', root).usage_summary, undefined);

  // 1. 存量主线制课 .stage/generation.json
  const stageDir = path.join(subjectDir, '.stage');
  fs.mkdirSync(stageDir, { recursive: true });
  const lessonSession = 'marmuse-lesson-11111111-1111-4111-8111-111111111111';
  fs.writeFileSync(path.join(stageDir, 'generation.json'), JSON.stringify({
    format: 2,
    jobs: [{
      node: 'n1',
      role: 'practice-evaluator',
      session: lessonSession,
      version: 'a'.repeat(64),
      usage: {
        totalTokens: 24500,
        inputTokens: 18000,
        outputTokens: 6500,
        turns: 3,
        models: ['secret-model-x'],
        updatedAt: '2026-12-24T10:00:00.000Z',
      },
    }],
  }));

  // 2. 独立补课 .stage/supplement-*/request.json
  const suppStage = path.join(stageDir, 'supplement-22222222-2222-4222-8222-222222222222');
  fs.mkdirSync(suppStage, { recursive: true });
  fs.writeFileSync(path.join(suppStage, 'request.json'), JSON.stringify({
    id: 'extra-' + 'b'.repeat(32),
    stage: suppStage,
    request: '',
    recent: false,
    phase: 'complete',
    signer: 'practice-evaluator',
    plan: { title: '几何直觉补课', objective: '理解投影', outline: '示例', practice: '练习', version: 'v1' },
    tokenUsage: {
      totalTokens: 12000,
      inputTokens: 9000,
      outputTokens: 3000,
      turns: 2,
      models: ['secret-model-y'],
      updatedAt: '2026-12-24T12:00:00.000Z',
    },
  }));

  // 3. 课件修订 .revisions/n1/<uuid>/request.json
  const revId = '33333333-3333-4333-8333-333333333333';
  const revDir = path.join(subjectDir, '.revisions', 'n1', revId);
  fs.mkdirSync(revDir, { recursive: true });
  fs.writeFileSync(path.join(revDir, 'request.json'), JSON.stringify({
    format: 1,
    id: revId,
    node: 'n1',
    stem: '0001-n1',
    version: 'v1',
    settings: 's1',
    phase: 'complete',
    mode: 'repair',
    session: 'marmuse-revision-' + revId,
    authorSession: lessonSession,
    note: '修正公式',
    items: [],
    created: '2026-12-25T08:00:00.000Z',
    completed: '2026-12-25T08:05:00.000Z',
    message: '已修复',
    tokenUsage: {
      totalTokens: 5400,
      inputTokens: 4100,
      outputTokens: 1300,
      turns: 1,
      models: ['secret-model-z'],
      updatedAt: '2026-12-25T08:04:00.000Z',
    },
  }));

  // 4. 答疑与总控会话轮次通过 HTTP POST 幂等上报
  const qaSession = 'marmuse-qa-44444444-4444-4444-8444-444444444444';
  const postQa = () => handleUsageRequest(new Request('http://local/api/marmuse/usage', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      workspace: root,
      subject: 'linear-alg',
      kind: 'qa',
      sessionId: qaSession,
      node: 'n1',
      title: '向量空间',
      turns: [
        { turn: '1', inputTokens: 1500, outputTokens: 500, totalTokens: 2000 },
        { turn: '2', inputTokens: 1800, outputTokens: 700, totalTokens: 2500 },
      ],
    }),
  }), root);

  const qaRes1 = await postQa();
  assert.equal(qaRes1.status, 200);
  assert.equal((await qaRes1.json()).totalTokens, 4500);
  // 重复上报同一批轮次不重复累加
  const qaRes2 = await postQa();
  assert.equal(qaRes2.status, 200);
  assert.equal((await qaRes2.json()).totalTokens, 4500);

  const coachSession = 'marmuse-coach-' + 'c'.repeat(24) + '-55555555-5555-4555-8555-555555555555';
  const coachRes = await handleUsageRequest(new Request('http://local/api/marmuse/usage', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      workspace: root,
      subject: 'linear-alg',
      kind: 'coach',
      sessionId: coachSession,
      title: '建纲对话 · 线性代数',
      turns: [{ turn: '1', inputTokens: 3200, outputTokens: 1100, totalTokens: 4300 }],
    }),
  }), root);
  assert.equal(coachRes.status, 200);

  // 非法会话 ID 拒绝
  const badRes = await handleUsageRequest(new Request('http://local/api/marmuse/usage', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      workspace: root,
      subject: 'linear-alg',
      kind: 'qa',
      sessionId: 'random-user-session',
      turns: [{ turn: '1', inputTokens: 10, outputTokens: 5, totalTokens: 15 }],
    }),
  }), root);
  assert.equal(badRes.status, 400);

  // 核对总览与单课明细
  const overview = inspectWorkspaceUsage(root);
  assert.equal(overview.totals.main, 24500);
  assert.equal(overview.totals.supplement, 12000);
  assert.equal(overview.totals.revision, 5400);
  assert.equal(overview.totals.dialog, 8800);
  assert.equal(overview.totals.totalTokens, 24500 + 12000 + 5400 + 8800);
  assert.equal(overview.totals.turns, 3 + 2 + 1 + 2 + 1);

  const detail = inspectCourseUsage(root, 'linear-alg', 'active');
  assert.equal(detail.entries.length, 5);
  assert.equal(JSON.stringify(detail).includes('secret-model'), false, '统计结果不得携带或暴露模型类别');

  // SubjectPayload 附带轻量 usage_summary
  const subj = buildSubject(subjectDir, 'linear-alg', root);
  assert.equal(subj.usage_summary?.totalTokens, overview.totals.totalTokens);

  // 清理已完成暂存与修订历史后，账本消耗依然完整保留
  const cleaned = cleanupStorage(root, { targets: ['completed-stages', 'revisions'] });
  assert.ok(cleaned.removedCount >= 2);
  assert.equal(fs.existsSync(suppStage), false);
  assert.equal(fs.existsSync(revDir), false);
  assert.equal(fs.existsSync(path.join(stageDir, 'usage-ledger.json')), true);

  const afterCleanup = summarizeCourseUsage(subjectDir);
  assert.equal(afterCleanup?.totalTokens, overview.totals.totalTokens);
  assert.equal(afterCleanup?.supplement, 12000);
  assert.equal(afterCleanup?.revision, 5400);

  // 归档课程后仍可在总览与归档下钻中查到
  archiveCourse(root, 'linear-alg');
  const getOverview = await handleUsageRequest(
    new Request(`http://local/api/marmuse/usage?workspace=${encodeURIComponent(root)}`),
    root,
  );
  assert.equal(getOverview.status, 200);
  const overviewJson = await getOverview.json();
  assert.equal(overviewJson.activeCount, 0);
  assert.equal(overviewJson.archivedCount, 1);
  assert.equal(overviewJson.totals.totalTokens, overview.totals.totalTokens);

  const getDetail = await handleUsageRequest(
    new Request(`http://local/api/marmuse/usage?workspace=${encodeURIComponent(root)}&detail=linear-alg&scope=archive`),
    root,
  );
  assert.equal(getDetail.status, 200);
  const detailJson = await getDetail.json();
  assert.equal(detailJson.course.archived, true);
  assert.equal(detailJson.entries.length, 5);

  // 直接写入账本与原数据去重
  const archivedDir = path.join(root, '.learning', 'archive', 'linear-alg');
  recordTaskUsage(archivedDir, {
    key: `main:n1:${lessonSession}`,
    id: `n1:${lessonSession}`,
    kind: 'main',
    node: 'n1',
    title: '向量空间',
    usage: { totalTokens: 24500, inputTokens: 18000, outputTokens: 6500, turns: 3, models: [], updatedAt: '2026-12-24T10:00:00.000Z' },
  });
  assert.equal(summarizeCourseUsage(archivedDir)?.totalTokens, overview.totals.totalTokens);

  // 完整备份打包包含 .stage/usage-ledger.json，导入到新工作区后用量 100% 续上；分享包不夹带个人用量
  const backupPkg = exportCourseBuffer({ subjectDir: archivedDir, mode: 'backup' });
  assert.ok(backupPkg.manifest.files.some(f => f.path === '.stage/usage-ledger.json'));
  const sharePkg = exportCourseBuffer({ subjectDir: archivedDir, mode: 'share' });
  assert.equal(sharePkg.manifest.files.some(f => f.path === '.stage/usage-ledger.json'), false);

  const dstWorkspace = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-usage-dst-'));
  t.after(() => fs.rmSync(dstWorkspace, { recursive: true, force: true }));
  installCourseBuffer({ buffer: backupPkg.archive, workspace: dstWorkspace, slug: 'migrated-alg', mode: 'new' });
  const migratedUsage = inspectCourseUsage(dstWorkspace, 'migrated-alg', 'active');
  assert.equal(migratedUsage.course.totalTokens, overview.totals.totalTokens);
  assert.equal(migratedUsage.course.main, 24500);
  assert.equal(migratedUsage.course.supplement, 12000);
  assert.equal(migratedUsage.course.revision, 5400);
  assert.equal(migratedUsage.course.dialog, 8800);
  assert.equal(migratedUsage.entries.length, 5);

  installCourseBuffer({ buffer: sharePkg.archive, workspace: dstWorkspace, slug: 'shared-alg', mode: 'new' });
  const sharedUsage = inspectCourseUsage(dstWorkspace, 'shared-alg', 'active');
  assert.equal(sharedUsage.course.totalTokens, 0);
});
