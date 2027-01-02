import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { inspectCourseFiles, cleanupStorage, deleteSafeFile, archiveCourse, restoreCourse } from '../../lib/workspace/storage.ts';
import { exportCourseBuffer, installCourseBuffer, inspectCourseBuffer } from '../../lib/workspace/course-package.mjs';
import { resetCoverPreference } from '../../lib/workspace/cover.ts';
import { beginGeneration } from '../../lib/workspace/course-generation.ts';
import { COURSE_PACKAGE_PATH, handleCoursePackageRequest } from '../../lib/routes/course-package.ts';

test('覆盖等待期间启动制作，拒绝换入并保留原课，结束后可以重试', async t => {
  const { workspace, subjectDir, put } = fixture(t);
  put('curriculum.yaml', 'nodes:\n  - id: intro\n    title: Intro\n    status: "未开始"\nedges: []\n');
  const buffer = exportCourseBuffer({ subjectDir }).archive;
  const note = put('annotations/intro.json', 'original');
  const install = hooks => {
    const form = new FormData();
    form.set('action', 'install');
    form.set('workspace', workspace);
    form.set('mode', 'replace');
    form.set('file', new Blob([buffer]), 'demo.marmuse.tgz');
    return handleCoursePackageRequest(new Request('http://local' + COURSE_PACKAGE_PATH,
      { method: 'POST', body: form }), workspace, hooks);
  };
  const response = await install({
    async withDirLock(dir, run) {
      const release = beginGeneration(dir, 'intro', 'test');
      try { return await run(); } finally { release(); }
    },
  });
  assert.equal(response.status, 409, await response.text());
  assert.equal(fs.readFileSync(note, 'utf8'), 'original');
  assert.equal((await install()).status, 200);
  assert.equal(fs.existsSync(note), false);
});

test('空大纲不能覆盖已有课节，原大纲与标注均保留', t => {
  const { workspace, subjectDir, put } = fixture(t);
  const buffer = exportCourseBuffer({ subjectDir }).archive;
  const original = 'nodes:\n  - id: intro\n    title: Intro\n    status: "未开始"\nedges: []\n';
  const outline = put('curriculum.yaml', original);
  const note = put('annotations/intro.json', 'original');
  assert.throws(() => installCourseBuffer({ workspace, buffer, mode: 'replace' }), /空大纲/);
  assert.equal(fs.readFileSync(outline, 'utf8'), original);
  assert.equal(fs.readFileSync(note, 'utf8'), 'original');
});

test('坏大纲覆盖在移动原课程前失败，保留学习记录', t => {
  const { workspace, subjectDir, put } = fixture(t);
  put('curriculum.yaml', 'nodes: false');
  const buffer = exportCourseBuffer({ subjectDir }).archive;
  put('curriculum.yaml', 'nodes: []');
  const note = put('annotations/n.json', 'original');
  assert.throws(() => installCourseBuffer({ buffer, workspace, mode: 'replace' }), /无法读取/);
  assert.equal(fs.readFileSync(note, 'utf8'), 'original');
  assert.equal(fs.readFileSync(path.join(subjectDir, 'curriculum.yaml'), 'utf8'), 'nodes: []');
});

test('规划中空课不会导出，包含退役字段的课程包拒绝预览', t => {
  const { subjectDir, put } = fixture(t);
  put('subject.yaml', 'slug: demo\nname: Demo\ncourse_mode: legacy\n');
  const legacy = exportCourseBuffer({ subjectDir }).archive;
  assert.throws(() => inspectCourseBuffer(legacy), /已退役/);
  put('subject.yaml', 'slug: demo\nname: Demo\n');
  put('curriculum.yaml', 'nodes:\n  - id: n1\n    kind: 概念\n');
  assert.throws(() => inspectCourseBuffer(exportCourseBuffer({ subjectDir }).archive), /已退役的课型/);
  put('curriculum.yaml', 'nodes: []\n');
  put('.stage/marmuse-coach-x-session.json', '{}');
  assert.throws(() => exportCourseBuffer({ subjectDir }), /规划/);
});

const supplement = 'extra-' + '1'.repeat(32);
function fixture(t) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-audit-'));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const subjectDir = path.join(workspace, '.learning', 'subjects', 'demo');
  const put = (name, value = 'data') => {
    const file = path.join(subjectDir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, value);
    return file;
  };
  put('subject.yaml', 'slug: demo\nname: Demo');
  put('curriculum.yaml', 'nodes: []');
  return { workspace, subjectDir, put };
}

test('交互资源随课程包往返，缺失、语法错误或高风险脚本阻断导出', t => {
  const { workspace, subjectDir, put } = fixture(t);
  const base = 'lessons/0001-intro';
  put(base + '.md', '## 实验\n\n::: interactive graph\n:::\n');
  assert.throws(() => exportCourseBuffer({ subjectDir }), /交互资源/);
  const bundle = graph => JSON.stringify({ version: 1, components: { graph } });
  put(base + '.interactive.json', bundle('<script>const = ;</script>'));
  assert.throws(() => exportCourseBuffer({ subjectDir }), /语法错误/);
  put(base + '.interactive.json', bundle('<script>window["eval"]("1")</script>'));
  assert.throws(() => exportCourseBuffer({ subjectDir }), /graph\.html.*不允许使用 eval/);
  put(base + '.interactive.json', bundle('<button onclick="f&#101;tch(this.value)">按钮</button>'));
  assert.throws(() => exportCourseBuffer({ subjectDir }), /不允许使用 fetch/);
  const source = bundle('<canvas></canvas><button onclick="return false">fetch 示例</button>');
  put(base + '.interactive.json', source);
  const { archive } = exportCourseBuffer({ subjectDir });
  const { target } = installCourseBuffer({ workspace, buffer: archive, slug: 'copy' });
  assert.equal(fs.readFileSync(path.join(target, base + '.interactive.json'), 'utf8'), source);
});

test('主课、补课、资料与修订按相对路径保护配图，删除前复核', t => {
  const { workspace, put } = fixture(t);
  const pool = 'assets/img/pool/';
  for (const [i, prefix] of ['', 'supplements/' + supplement + '/'].entries()) {
    const base = (i ? '../../../' : '../') + pool;
    put(prefix + 'lessons/0001-n1.md', [
      '::: figure ' + base + i + '%20fig.png?size=1#abc', 'alt: 图', ':::',
      '![图](' + base + i + '.png)', '<img src = "' + base + i + '.jpg">',
    ].join('\n'));
    for (const name of [' fig.png', '.png', '.jpg']) put(pool + i + name);
  }
  put('.revisions/n1/old/publish.json', JSON.stringify({before:{markdown:'![x](../assets/img/pool/old.png)'}}));
  put(pool + 'old.png');
  put('reference/sub/a.html', '<img src="../../assets/img/pool/ref.png">');
  put(pool + 'ref.png');
  const orphan = put(pool + 'sub/0.png');
  put(pool + 'late.png');
  const images = inspectCourseFiles(workspace, 'demo', 'active').files.filter(f => f.group === 'assets');
  assert.deepEqual(images.filter(i => i.deletable).map(i => i.name).sort(), ['0.png', 'late.png']);
  put('lessons/0002-n2.md', '::: figure ../assets/img/pool/late.png');
  assert.throws(() => deleteSafeFile(workspace, 'demo', 'active', pool + 'late.png'));
  assert.equal(cleanupStorage(workspace, { targets: ['unused-images'] }).removedCount, 1);
  assert.equal(fs.existsSync(orphan), false);
});

test('分享清单仅输出补课教学文件，备份保留快照', t => {
  const { subjectDir, put } = fixture(t);
  const dir = 'supplements/' + supplement + '/';
  put(dir + 'lesson.json', JSON.stringify({id:supplement, title:'测试', objective:'单元', created:123, notes:'private_marker'}));
  put(dir + 'lessons/0001-' + supplement + '.md', '# Lesson');
  for (const name of ['progress.yaml','.revisions/old/publish.json','attempts/x.json','misc.txt']) put(dir + name, 'private_marker');
  put('qa-settings.json', 'private_marker');
  const share = exportCourseBuffer({ subjectDir });
  assert.ok(share.manifest.files.some(f => f.path === dir + 'lesson.json'));
  assert.ok(share.manifest.files.some(f => f.path.endsWith('.md')));
  assert.equal(zlib.gunzipSync(share.archive).includes('private_marker'), false);
  const backup = exportCourseBuffer({ subjectDir, mode: 'backup' });
  assert.ok(backup.manifest.files.some(f => f.path.endsWith('publish.json')));
});

test('扫描不完整不删图，占用错误不得当成功', t => {
  const { workspace, subjectDir, put } = fixture(t);
  const img = put('assets/img/pool/keep.png');
  const lesson = put('lessons/0001-a.md', '# 课');
  const pref = put('cover-preference.json','{}');
  const read = fs.readFileSync;
  const unlink = fs.unlinkSync;
  const hook = t.mock.method(fs, 'readFileSync', (file, ...args) => {
    if (file === lesson) throw Object.assign(new Error(), { code:'EACCES' });
    return read(file, ...args);
  });
  const clean = () => cleanupStorage(workspace, { targets:['unused-images'] });
  assert.throws(clean);
  assert.ok(fs.existsSync(img));
  hook.mock.restore();
  const failing = t.mock.method(fs, 'unlinkSync', file => {
    if (file === img || file === pref) throw Object.assign(new Error(), { code:'EBUSY' });
    return unlink(file);
  });
  assert.throws(clean);
  assert.throws(() => resetCoverPreference(subjectDir));
  failing.mock.restore();
});

test('归档标识也算占用，安装前复核；空进度符合正式校验', async t => {
  const { workspace, subjectDir, put } = fixture(t);
  const target = path.join(workspace, 'destination');
  const buffer = exportCourseBuffer({ subjectDir }).archive;
  assert.equal(inspectCourseBuffer(buffer, target).existsInWorkspace, false);
  fs.mkdirSync(path.join(target, '.learning/archive/demo'), {recursive:true});
  const info = inspectCourseBuffer(buffer, target);
  assert.equal(info.archivedConflict, true);
  assert.equal(info.suggestedSlug, 'demo-2');
  for (const mode of ['replace','new']) assert.throws(() => installCourseBuffer({buffer, workspace:target, mode}), /归档/);
  const result = installCourseBuffer({buffer, workspace:target, slug: info.suggestedSlug});
  const { validateProgress } = await import('../../lib/core/validate-progress.ts');
  const { readYaml } = await import('../../lib/workspace/library-files.ts');
  const file = path.join(result.target, 'progress.yaml');
  const schema = JSON.parse(fs.readFileSync(new URL('../../schemas/progress.schema.json', import.meta.url), 'utf8'));
  const report = validateProgress({text:fs.readFileSync(file,'utf8'), file, value:readYaml(file), schema});
  assert.deepEqual(report.problems.filter(p => p.blocking), []);
  const original = 'updated_at: "2026-01-01T00:00:00Z"\nnodes: {}\nproject:\n  current: "test"\n';
  put('progress.yaml', original);
  const backup = exportCourseBuffer({ subjectDir, mode: 'backup' }).archive;
  installCourseBuffer({buffer:backup, workspace:target, slug: info.suggestedSlug, mode:'replace'});
  assert.equal(fs.readFileSync(file,'utf8'), original);
});

test('读取、发布和课程包导入一致拒绝非法题目，不改变原始顺序', async t => {
  const { workspace, subjectDir, put } = fixture(t);
  const { checkPoolKinds } = await import('../../lib/core/questions.ts');
  const { orderNewQuiz } = await import('../../lib/workspace/quiz-order.ts');
  const good = {kind:'客观题', q:'测试', opts:['甲','乙'], ans:1, why:'说明'};
  const quiz = 'lessons/0001-n1.quiz.json';
  for (const patch of [{ans:-1},{ans:2},{shuffle:'true'},{opts:['甲','']}]) {
    const pool = {问:[{...good,...patch}]};
    const raw = JSON.stringify(pool);
    put(quiz, raw);
    assert.ok(checkPoolKinds(pool).length);
    assert.throws(() => orderNewQuiz(Buffer.from(raw),'x'));
    const buffer = exportCourseBuffer({subjectDir}).archive;
    assert.throws(() => installCourseBuffer({buffer,workspace,slug:'copy'}), /题/);
    assert.ok(!fs.existsSync(path.join(subjectDir,'../copy')));
  }
  const raw = JSON.stringify({问:[good]});
  put(quiz, raw);
  const result = installCourseBuffer({buffer:exportCourseBuffer({subjectDir}).archive,workspace,slug:'copy'});
  assert.equal(fs.readFileSync(path.join(result.target, quiz),'utf8'),raw);
});

test('归档清单提交失败时，课程目录回到原处，重试可正常归档与恢复', t => {
  const { workspace, subjectDir, put } = fixture(t);
  const original = put('annotations/n1.json', '保留标注');
  const rename = fs.renameSync;
  const fault = t.mock.method(fs, 'renameSync', (from, to) => {
    if (path.basename(to) === '.archive-manifest.json') throw Object.assign(new Error('模拟索引写入失败'), { code: 'EIO' });
    return rename(from, to);
  });
  assert.throws(() => archiveCourse(workspace, 'demo'), /模拟索引写入失败/);
  assert.equal(fs.readFileSync(original, 'utf8'), '保留标注');
  fault.mock.restore();
  archiveCourse(workspace, 'demo');
  assert.equal(fs.existsSync(subjectDir), false);
  restoreCourse(workspace, 'demo');
  assert.equal(fs.readFileSync(original, 'utf8'), '保留标注');
});

test('批量清理和单文件删除都先归集修订用量，写入失败时保留唯一原件', t => {
  const { workspace, subjectDir, put } = fixture(t);
  const id = '11111111-1111-4111-8111-111111111111';
  const rel = '.revisions/n1/' + id + '/request.json';
  const original = put(rel, JSON.stringify({ id, node: 'n1', tokenUsage: { totalTokens: 123, turns: 1 } }));
  const rename = fs.renameSync;
  const fault = t.mock.method(fs, 'renameSync', (from, to) => {
    if (path.basename(to) === 'usage-ledger.json') throw new Error('模拟账本故障');
    return rename(from, to);
  });
  assert.throws(() => cleanupStorage(workspace, { targets: ['revisions'] }), /用量归集失败/);
  assert.throws(() => deleteSafeFile(workspace, 'demo', 'active', rel), /模拟账本故障/);
  assert.ok(fs.existsSync(original));
  fault.mock.restore();
  deleteSafeFile(workspace, 'demo', 'active', rel);
  const ledger = JSON.parse(fs.readFileSync(path.join(subjectDir, '.stage', 'usage-ledger.json'), 'utf8'));
  assert.equal(ledger.tasks['revision:' + id].totalTokens, 123);
});
