import { migrate } from '../migrate-lesson-kinds.mjs';
import { removeTree } from './fixtures/fs-rm.mjs';
import { interactiveGrant } from '../../lib/workspace/interactive-trust.ts';
import { writeAttempts } from '../../lib/workspace/attempts.ts';
import { writeProgressStatus } from '../../lib/workspace/progress.ts';
import { openAskSession } from '../../lib/ask/session.ts';
import { productionStages } from '../../lib/ask/production-controls.ts';
import { emptyLearnerProfile } from '../../lib/core/personalization.ts';
import { readLearnerProfile, readLearningObservations, saveLearnerProfile, updateLearningObservation } from '../../lib/workspace/personalization.ts';
import { orderNewQuiz } from '../../lib/workspace/quiz-order.ts';
import { questionMapping, nextRecords, revisionScale } from '../../lib/core/revision-impact.ts';
import { writeAnnotations } from '../../lib/workspace/annotations.ts';
import { revisionAction, registerRevisionRoutes } from '../../lib/ask/revision.ts';
import { historySource, publishRevision, revisionHash, rollbackRevision, revisionRead, revisionWork, revisionPreview, lessonBaseline } from '../../lib/workspace/revisions.ts';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { readGenerations, running } from '../../lib/workspace/course-generation.ts';
import { readSupplementRequest, saveSupplementRequest } from '../../lib/workspace/supplements.ts';
import { courseAction, registerCourseRoutes } from '../../lib/ask/course.ts';
import { acceptLesson } from '../../lib/plugin/course-delivery.ts';
import { setWorkspaceOverride } from '../../lib/workspace/workspace.ts';
import { buildSubject } from '../../lib/workspace/library.ts';


test('等待超时后迟到的交稿仍可复验，不能自动发布或重复派工', async t => {
  const f = fixture(t);
  f.control.later = true;
  f.control.timeout = 80;
  await f.act('next');
  const state = await settled(f);
  assert.match(state.message, /超时/);
  assert.equal(state.recoverable, false);
  f.control.submit();
  assert.equal(f.read().generation.recoverable, true);
  assert.equal(f.read().nodes[0].lesson, '');
  await f.act('next', { recover: true });
  assert.equal(await settled(f), null);
  assert.equal(f.calls.length, 1);
});

test('制作会话抛错后落盘显示原因，原批次不删除', async t => {
  const f = fixture(t);
  f.agents.create = async () => { throw new Error('服务暂不可用'); };
  await f.act('next');
  assert.match((await settled(f)).message, /服务暂不可用/);
  assert.equal(fs.readdirSync(path.join(f.dir, '.stage')).filter(n => n !== 'generation.json').length, 1);
});

test('复制中断先续办再改预设，复验时等待原制作会话停笔', async t => {
  const f = fixture(t);
  f.control.accept = async ({ stage }) => {
    const file = path.join(stage, 'task.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file)), phase: 'copying' }));
    throw new Error('中断');
  };
  const response = await f.act('next');
  const { sessionId } = await response.json();
  await settled(f);
  assert.equal((await f.act('settings', { values: f.read().settings.values })).status, 409);
  let stop;
  f.agents.list = () => [{ session: { id: sessionId }, whenIdle: () => new Promise(resolve => { stop = resolve; }) }];
  f.control.accept = acceptLesson;
  await f.act('next', { recover: true });
  await delay(25);
  assert.equal(f.read().generation.active, true);
  assert.equal(f.read().nodes[0].lesson, '');
  stop();
  assert.equal(await settled(f), null);
});

function fixture(t, size = 2) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'study-course-'));
  t.after(() => removeTree(workspace));
  t.after(setWorkspaceOverride(() => workspace));
  const dir = path.join(workspace, '.learning', 'subjects', 'demo');
  fs.mkdirSync(path.join(dir, 'lessons'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'subject.yaml'), 'slug: demo\nname: 示范\ngoal: 学会函数\n');
  fs.writeFileSync(path.join(dir, 'MISSION.md'), '## Why\n写程序\n');
  const nodes = Array.from({ length: size }, (_, i) => ({
    id: 'n' + i, title: '课' + i, objective: '目标', prerequisites: [], status: '未开始', chapter: i ? 2 : 1,
  }));
  fs.writeFileSync(path.join(dir, 'curriculum.yaml'), JSON.stringify({ nodes, edges: [] }));
  const read = () => buildSubject(dir, 'demo', workspace);
  const body = { subject: 'demo', node: 'n0', expectedVersion: read().settings.version };
  const calls = [];
  const control = {};
  const agents = {
    list: () => ['marmuse-learning', 'marmuse-qa'].map(agentPreset => ({
      session: { id: agentPreset, meta: { cwd: workspace, agentPreset } },
      inject: message => calls.push([agentPreset, message]),
    })),
    async create(options) {
      await options.setup({});
      let submitted = false;
      return { agent: {
        usage: control.usage,
        followup(message) { calls.push([options.sessionId, message]); },
        async whenIdle() {
          if (submitted) return;
          submitted = true;
          const request = calls.find(([sessionId]) => sessionId === options.sessionId)[1].content[0].text;
          const { stage, node, stem } = JSON.parse(request.slice(request.indexOf('{'), request.lastIndexOf('}') + 1));
          const ticket = JSON.parse(fs.readFileSync(path.join(stage, 'task.json')));
          const files = {
            ['lessons/' + stem + '.md']: '---\ntitle: 课' + node[1] + '\ngoal: 目标\n---\n\n## 讲解\n\n写一个函数。\n\n::: quiz 理解 锚点：函数\n:::\n',
            ['lessons/' + stem + '.quiz.json']: JSON.stringify({ 函数: [
              { kind: '客观题', q: '什么是函数', opts: ['a','b'], ans: 0, why: 'w' },
            ] }),
          };
          control.stage = stage;
          if (control.block) {
            fs.writeFileSync(path.join(stage, 'task.json'), JSON.stringify({ ...ticket, phase: 'blocked' }));
            return;
          }
          const submit = (phase = 'review') => {
            control.beforeReview?.(files, ticket);
            for (const [name, content] of Object.entries(files)) {
              const dest = path.join(stage, 'deliver', name);
              fs.mkdirSync(path.dirname(dest), { recursive: true });
              fs.writeFileSync(dest, content);
            }
            fs.writeFileSync(path.join(stage, 'task.json'), JSON.stringify({ ...ticket, author: 'practice-evaluator', phase }));
            fs.writeFileSync(path.join(stage, 'handoff.json'), JSON.stringify({
              schema_version: 1, subject: 'demo', node_id: node, role: ticket.role, status: 'succeeded',
              checks: [], gaps: [], outputs: Object.keys(files).map(path => ({ path, kind: 'file' })),
            }));
          };
          if (control.writingQuiz) submit('writing-quiz');
          else if (control.later) control.submit = submit;
          else submit();
        },
      } };
    },
  };
  const ctx = { agentPresets: { resolve: async id => ({ id }), mount: async () => {} },
    get: key => ({ agents, agentDefaultModel: { currentSelection: () => ({ provider: 'demo', model: 'demo' }) } })[key] };
  return { workspace, ctx, read, control, dir, calls, agents, body, act: (action, extra = {}) => courseAction(ctx, workspace, action, { ...body, ...extra }, control.accept ?? acceptLesson, control.timeout ?? 5000) };
}

test('停止制作只能取消本书库对应在制任务，停笔前保留任务锁，取消后不交付', async t => {
  const f = fixture(t);
  const idle = Promise.withResolvers(), started = Promise.withResolvers();
  let cancelled = 0;
  let report;
  f.agents.create = async () => ({ agent: {
    dispatchTeachingTask(task) { report = task.onProgress; report('正在出题'); },
    followup() {}, whenIdle() { started.resolve(); return idle.promise; },
    cancel(reason) { assert.equal(reason.kind, 'user'); cancelled++; },
  } });
  const { sessionId: id } = await (await f.act('next')).json();
  await started.promise;
  const stop = extra => f.act('stop', { workspace: f.workspace, id, ...extra });
  assert.deepEqual(productionStages(f.workspace), [{ id, subject: 'demo', node: 'n0', message: '正在出题' }]);
  assert.deepEqual(productionStages('other'), []);
  assert.equal((await stop({ workspace: 'other' })).status, 409);
  assert.equal((await stop({ id: 'wrong' })).status, 409);
  assert.equal(cancelled, 0);
  assert.equal((await stop()).status, 200);
  report('迟到的进度');
  assert.equal(productionStages(f.workspace)[0].message, '正在停止制作…');
  assert.equal((await stop()).status, 200);
  assert.equal(cancelled, 1);
  assert.equal(f.read().generation.active, true);
  idle.resolve();
  assert.match((await settled(f)).message, /已停止制作/);
  assert.deepEqual(productionStages(f.workspace), []);
  assert.equal((await stop()).status, 409);
  assert.ok(!f.read().nodes[0].lesson);
});

test('有用量的课件在清理交接目录后仍为完成状态', async t => {
  const f = fixture(t);
  f.control.usage = { inputTokens: 5, outputTokens: 8, totalTokens: 13 };
  await f.act('next');
  const state = await settled(f);
  assert.equal(state?.phase, 'complete');
  assert.equal(state.usage.totalTokens, 13);
  assert.ok(f.read().nodes[0].lesson);
  assert.equal(fs.existsSync(f.control.stage), false);
});

test('补课请求只保存批次目录名，搬移书库后仍可按当前路径读取', t => {
  const f = fixture(t);
  const id = 'extra-' + 'a'.repeat(32);
  const stage = path.join(f.dir, '.stage', 'supplement-' + id);
  fs.mkdirSync(stage, { recursive: true });
  saveSupplementRequest({ id, stage, phase: 'planning', revision: 1, request: '补讲前置概念' });
  const raw = JSON.parse(fs.readFileSync(path.join(stage, 'request.json'), 'utf8'));
  assert.equal(raw.stage, 'supplement-' + id);
  const movedRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'marmuse-moved-'));
  t.after(() => removeTree(movedRoot));
  const movedStage = path.join(movedRoot, 'supplement-' + id);
  fs.cpSync(stage, movedStage, { recursive: true });
  const loaded = readSupplementRequest(movedStage);
  assert.equal(loaded?.job.id, id);
  assert.equal(loaded?.job.stage, movedStage);
});

async function settled(f) {
  for (let n = 0; n < 500; n++) {
    const state = f.read().generation;
    if (!state?.active) return state;
    await delay(15);
  }
  assert.fail('等待制作状态超时');
}

test('迁移保留节点、原大纲和学生文件，预览与重复执行不产生新备份', t => {
  const f = fixture(t);
  const file = path.join(f.dir, 'curriculum.yaml');
  const original = JSON.parse(fs.readFileSync(file, 'utf8'));
  const old = structuredClone(original);
  old.nodes[0].kind = '实操';
  const task = 'lab/作答.txt';
  fs.mkdirSync(path.join(f.dir, 'lab'));
  fs.writeFileSync(path.join(f.dir, task), '原作答');
  fs.writeFileSync(file, JSON.stringify(old));
  const backups = () => fs.readdirSync(f.workspace).filter(n => n.startsWith('.marmuse-before-kinds-'));
  migrate([f.workspace]);
  assert.equal(backups().length, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), old);
  migrate([f.workspace], true);
  migrate([f.workspace], true);
  assert.equal(backups().length, 1);
  const saved = path.join(f.workspace, backups()[0], '.learning/subjects/demo');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(saved, 'curriculum.yaml'))), old);
  assert.equal(fs.readFileSync(path.join(saved, task), 'utf8'), '原作答');
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), original);
  assert.ok(!fs.existsSync(path.join(f.dir, 'lab')));
});

test('大纲按章节顺序读取，两课也可分章，不暴露课型', t => {
  assert.deepEqual(fixture(t, 4).read().nodes.map(n => n.chapter), [1, 2, 2, 2]);
  const subject = fixture(t).read();
  assert.equal(subject.chapters, 2);
  assert.equal(fixture(t, 1).read().chapters, 1);
  assert.ok(!('kind' in subject.nodes[1]));
});

test('旧课程字段仅拦截顶层，拒读时保留原件', t => {
  for (const [name, field] of [['subject.yaml', 'course_mode'], ['curriculum.yaml', 'mode']]) {
    const f = fixture(t, 1);
    const file = path.join(f.dir, name);
    const data = name === 'subject.yaml' ? { slug: 'demo' } : JSON.parse(fs.readFileSync(file, 'utf8'));
    const ext = { ...data, extension: { [field]: 'compact' } };
    fs.writeFileSync(file, JSON.stringify(ext));
    const version = f.read().settings.version;
    assert.ok(version);
    const old = JSON.stringify({ ...ext, [field]: 'compact' });
    fs.writeFileSync(file, old);
    assert.throws(f.read, new RegExp(name + '.*' + field));
    assert.equal(fs.readFileSync(file, 'utf8'), old);
  }
});

test('编辑预设不改档案，新任务始终由出题角色签署', async t => {
  for (const other of ['compact', 'standard']) {
    const f = fixture(t, 1);
    const profile = path.join(f.dir, 'subject.yaml');
    const before = fs.readFileSync(profile, 'utf8');
    const expectedVersion = f.read().settings.version;
    const values = { ...f.read().settings.values, goal: '学会闭包' };
    assert.equal((await f.act('settings', { expectedVersion, mode: other, values })).status, 400);
    assert.equal((await f.act('settings', { expectedVersion, values: { ...values, mode: other } })).status, 400);
    assert.equal((await f.act('settings', { expectedVersion, values })).status, 200);
    assert.equal('mode' in f.read(), false);
    assert.equal('conflict' in f.read().settings, false);
    assert.equal(fs.readFileSync(profile, 'utf8'), before);
    let role;
    f.control.beforeReview = (_, ticket) => {
      assert.equal('mode' in ticket, false);
      assert.equal(ticket.author, 'learning-coach');
      role = ticket.role;
    };
    await f.act('next', { expectedVersion: f.read().settings.version });
    assert.equal(await settled(f), null);
    assert.equal(role, 'practice-evaluator');
  }
});

test('课数不阻断生成，单章结构保留', async t => {
  for (const size of [1, 4]) {
    const f = fixture(t, size);
    const outline = path.join(f.dir, 'curriculum.yaml');
    const data = JSON.parse(fs.readFileSync(outline, 'utf8'));
    data.nodes.forEach(node => { node.chapter = 1; });
    const original = JSON.stringify(data);
    fs.writeFileSync(outline, original);
    assert.equal(f.read().chapters, 1);
    assert.equal((await f.act('next', { expectedVersion: f.read().settings.version })).status, 202);
    assert.equal(await settled(f), null);
    assert.equal(fs.readFileSync(outline, 'utf8'), original);
  }
});

test('预设从使命初始化，保存后通知总控，陈旧版本和非法字段不可覆盖', async t => {
  const f = fixture(t);
  const values = { ...f.read().settings.values, goal: '写函数', style: '图解' };
  assert.equal(values.why, '写程序');
  assert.equal((await f.act('settings', { values: { ...values, extra: true } })).status, 400);
  assert.equal((await f.act('settings', { values })).status, 200);
  assert.equal(f.read().goal, values.goal);
  assert.equal(f.read().mission.sections['Teaching style'][0], '图解');
  assert.deepEqual(f.calls.map(c => c[0]), ['marmuse-learning']);
  assert.equal((await f.act('settings', { values })).status, 409);
});

test('按钮每次只启动指定课件，阻止同课并发与重复提交', async t => {
  const f = fixture(t);
  assert.equal((await f.act('next', { node: 'unknown' })).status, 409);
  const first = f.act('next');
  assert.equal((await f.act('next')).status, 409);
  const result = await first;
  assert.equal(result.status, 202, await result.text());
  assert.equal(await settled(f), null);
  assert.equal((await f.act('next')).status, 409);
  assert.equal(f.calls.length, 1);
  assert.match(f.calls[0][0], /^marmuse-lesson-/);
  assert.match(f.calls[0][1].content[0].text, /0001-n0/);
  assert.equal(f.read().nodes[1].lesson, '');
});

test('会话空转时不报告成功，释放科目后可重试', async t => {
  const f = fixture(t);
  const create = f.agents.create;
  f.control.timeout = 60;
  f.agents.create = async () => ({ agent: { followup() {}, whenIdle() { return new Promise(() => {}); } } });
  assert.equal((await f.act('next')).status, 202);
  assert.match((await settled(f)).message, /超时/);
  f.control.timeout = 5000;
  f.agents.create = create;
  assert.equal((await f.act('next')).status, 202);
  assert.equal(await settled(f), null);
});

test('拒绝旧任务文件，移除后可交付，保留原来的作答', async t => {
  const f = fixture(t);
  assert.equal((await f.act('next')).status, 202);
  assert.equal(await settled(f), null);
  f.control.beforeReview = files => Object.assign(files, { 'lab/0002-n1/任务单.md': '任务' });
  const next = () => f.act('next', { node: 'n1' });
  assert.equal((await next()).status, 202);
  assert.equal((await settled(f)).recoverable, true);
  assert.equal(f.read().nodes[1].lesson, '');
  f.control.beforeReview = undefined;
  const task = path.join(f.dir, 'lab/0002-n1/作答/代码');
  fs.mkdirSync(path.dirname(task), { recursive: true });
  fs.writeFileSync(task, '我的作答');
  const result = await f.act('next', { node: 'n1', restart: true });
  assert.equal(result.status, 202, await result.text());
  assert.equal(await settled(f), null);
  assert.equal(fs.readFileSync(task, 'utf8'), '我的作答');
  assert.ok(f.read().nodes[1].lesson);
  assert.ok(!('lab' in f.read().nodes[1]));
});

test('大纲变动或出现已有题库时拒绝合盘', async t => {
  for (const file of ['curriculum.yaml', 'lessons/0001-n0.quiz.json']) {
    const f = fixture(t);
    const target = path.join(f.dir, file);
    f.control.beforeReview = () => fs.writeFileSync(target, file.endsWith('yaml')
      ? fs.readFileSync(target, 'utf8').replace('目标', '新目标') : '{}');
    assert.equal((await f.act('next')).status, 202);
    assert.equal((await settled(f)).phase, 'failed');
    assert.equal(f.read().nodes[0].lesson, '');
    assert.match(fs.readFileSync(target, 'utf8'), /新目标|^\{\}$/);
  }
});

test('首轮结束后继续等子任务，签署后自动交付且只派一次', async t => {
  const f = fixture(t);
  f.control.later = true;
  assert.equal((await f.act('next')).status, 202);
  await delay(30);
  assert.equal(f.read().generation.phase, 'writing');
  assert.equal((await f.act('settings', { values: f.read().settings.values })).status, 409);
  assert.equal((await f.act('next')).status, 409);
  f.control.submit();
  assert.equal(f.read().generation.phase, 'review');
  assert.equal(await settled(f), null);
  assert.ok(f.read().nodes[0].lesson_md);
  assert.equal(f.calls.length, 1);
});

test('出题子会话交稿后由宿主推进 writing-quiz 到 review', async t => {
  const f = fixture(t);
  f.control.writingQuiz = true;
  assert.equal((await f.act('next')).status, 202);
  assert.equal(await settled(f), null);
  assert.ok(f.read().nodes[0].lesson_md);
  assert.equal(f.calls.length, 1);
});

test('原生制作先验讲解再派出题，自动修复证明和列表缩进，保留公式与代码', async t => {
  const f = fixture(t, 1);
  const calls = [];
  f.agents.create = async () => ({ agent: {
    followup(message) { calls.push(message.content[0].text); },
    async whenIdle() {
      const { stage, stem } = JSON.parse(calls[0].slice(calls[0].indexOf('{'), calls[0].lastIndexOf('}') + 1));
      const file = path.join(stage, 'task.json'), ticket = JSON.parse(fs.readFileSync(file));
      const root = path.join(stage, 'deliver/lessons');
      const body = path.join(root, stem + '.md');
      if (calls.length === 1) {
        fs.mkdirSync(root);
        fs.writeFileSync(body, ['---','title: 课0','goal: 目标','---','','## 示例','',
          '1. 证明：','','   设两个数。','   - 第一步','   - 第二步','','     $$','     x + y','     $$','','     可以交换。','',
          '- 性质','  由此推知。','- 例子','','1. 逐项比较','   - 甲','   - 乙','','```js','   const x = 1','```',
          '','::: quiz 读懂 锚点：计算',':::',''].join('\n'));
        fs.writeFileSync(file, JSON.stringify({ ...ticket, phase: 'draft-ready', authors: { 'learning-coach': 'writer' } }));
      } else {
        assert.match(calls.at(-1), /单课继续出题/);
        assert.equal(ticket.phase, 'writing-quiz');
        const text = fs.readFileSync(body, 'utf8');
        assert.match(text, /\n设两个数。\n- 第一步\n- 第二步\n\n\$\$\nx \+ y\n\$\$/);
        assert.match(text, /- 性质 由此推知。/);
        assert.match(text, /比较\n  - 甲\n  - 乙/);
        assert.match(text, /\n   const x = 1/);
        fs.writeFileSync(path.join(root, stem + '.quiz.json'), JSON.stringify({ 计算: [
          { kind: '客观题', q: '一加一', opts: ['2','3'], ans: 0, why: '计数' }] }));
        fs.writeFileSync(path.join(stage, 'handoff.json'), JSON.stringify({
          schema_version: 1, subject: 'demo', node_id: 'n0', role: ticket.role, status: 'succeeded', checks: [], gaps: [],
          outputs: ['.md','.quiz.json'].map(ext => ({ path: 'lessons/' + stem + ext, kind: 'file' })),
        }));
      }
    },
  } });
  await f.act('next');
  assert.equal(await settled(f), null);
  assert.equal(calls.length, 2);
  assert.ok(f.read().nodes[0].lesson);
});

function repairFixture(t, suggest) {
  const f = fixture(t, 1);
  f.control.beforeReview = (files, ticket) => {
    ticket.authors = { 'practice-evaluator': 'original' };
    const name = 'lessons/0001-n0.quiz.json';
    files[name] = files[name].replace('"客观题"', '"未知题型"');
  };
  const create = f.agents.create;
  const patch = message => {
    const { session, output, prompt } = JSON.parse(message.content[0].text.split('\n').at(-1));
    assert.equal(session, 'original');
    const { context: [{ line, text: before }] } = JSON.parse(prompt.split('\n').at(-1));
    const after = suggest(before, f.control.stage);
    fs.writeFileSync(output, JSON.stringify({ ready: true, edits: [{ line, before, after }] }));
  };
  f.agents.create = async options => {
    const live = await create(options);
    const send = live.agent.followup;
    live.agent.followup = msg => msg.content[0].text.includes('【单课局部返修】') ? patch(msg) : send(msg);
    return live;
  };
  f.agents.resume = async () => ({ agent: { followup: patch, async whenIdle() {} } });
  return f;
}

test('原生返修无改善立即停，免费复验不派工，继续修复只召回原出题人', async t => {
  let attempts = 0;
  const f = repairFixture(t, before => ++attempts === 1 ? before : before.replace('未知题型', '客观题'));
  await f.act('next');
  const failed = await settled(f);
  assert.match(failed.message, /未改善/);
  assert.equal(failed.repairable, true);
  assert.equal(attempts, 1);
  await f.act('next', { recover: true });
  assert.equal((await settled(f)).repairable, true);
  assert.equal(attempts, 1);
  assert.equal((await f.act('next', { repair: true })).status, 202);
  assert.equal(await settled(f), null);
  assert.equal(attempts, 2);
  assert.ok(f.read().nodes[0].lesson);
});

test('原生返修每阶段最多两次，等待建议时稿件有变不写回', async t => {
  for (const concurrent of [false, true]) {
    let attempts = 0;
    const f = repairFixture(t, (before, stage) => {
      attempts++;
      if (concurrent) fs.appendFileSync(path.join(stage, 'deliver/lessons/0001-n0.md'), '\n另行修改\n');
      return before.replace(/未知题型\d*/, concurrent ? '客观题' : '未知题型' + attempts);
    });
    await f.act('next');
    const state = await settled(f);
    assert.match(state.message, concurrent ? /原稿.*变化/ : /未知题型2/);
    assert.equal(attempts, concurrent ? 1 : 2);
    assert.equal(f.read().nodes[0].lesson, '');
    assert.match(fs.readFileSync(path.join(f.control.stage, 'deliver/lessons/0001-n0.quiz.json'), 'utf8'), /"未知题型"/);
  }
});

test('明确阻断不自动重开，允许主动重试', async t => {
  const f = fixture(t);
  f.control.block = true;
  await f.act('next');
  const state = await settled(f);
  assert.equal(state.recoverable, false);
  assert.match(state.message, /阻断/);
  assert.equal((await f.act('next', { recover: true })).status, 409);
  f.control.block = false;
  await f.act('next');
  assert.equal(await settled(f), null);
  assert.equal(f.calls.length, 2);
});

test('发布中断后复验同一份原稿，保留冲突，逐字一致的文件可以续办', async t => {
  for (const phase of ['review', 'copying']) {
    const f = fixture(t);
    f.control.accept = async ({ stage }) => {
      const file = path.join(stage, 'task.json');
      fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file)), phase }));
      throw new Error('发布中断');
    };
    await f.act('next');
    assert.equal((await settled(f)).recoverable, true);
    f.control.accept = acceptLesson;
    if (phase === 'copying') {
      const quiz = path.join(f.dir, 'lessons/0001-n0.quiz.json');
      fs.writeFileSync(quiz, '{}');
      await f.act('next', { recover: true });
      assert.match((await settled(f)).message, /核对/);
      assert.equal(fs.readFileSync(quiz, 'utf8'), '{}');
      for (const name of ['0001-n0.quiz.json', '0001-n0.md']) {
        const raw = fs.readFileSync(path.join(f.control.stage, 'deliver/lessons', name));
        fs.writeFileSync(path.join(f.dir, 'lessons', name), name.endsWith('.json') ? orderNewQuiz(raw, path.basename(f.control.stage)) : raw);
      }
      assert.equal(f.read().nodes[0].lesson, '');
    }
    await f.act('next', { recover: true });
    assert.equal(await settled(f), null);
    assert.ok(f.read().nodes[0].lesson_md);
    assert.equal(f.calls.length, 1);
  }
});

test('原稿版本变化后拒绝复验且不悄悄重新派工', async t => {
  const f = fixture(t);
  f.control.accept = async () => { throw new Error('尚未发布'); };
  await f.act('next');
  assert.equal((await settled(f)).recoverable, true);
  await f.act('settings', { values: { ...f.read().settings.values, goal: '新目标' } });
  assert.equal(f.read().generation.recoverable, false);
  assert.equal((await f.act('next', { recover: true, expectedVersion: f.read().settings.version })).status, 409);
  assert.equal(f.calls.length, 2); // 一次制作、一次通知总控
});

test('单课制作切断全局档案直通，只采用本课预设与本课作用域观察，排除旧画像与积累', async t => {
  const f = fixture(t);
  saveLearnerProfile(f.workspace, { ...emptyLearnerProfile(), name: '小林', teaching: '全局多讲推导', constraints: '全局偏爱Rust' }, readLearnerProfile(f.workspace).version);
  updateLearningObservation(f.workspace, 'demo', {
    action: 'upsert',
    expectedVersion: readLearningObservations(f.workspace, 'demo').version,
    topic: '本课边界提醒',
    text: '本课推导时补齐矩阵维度标注',
    kind: 'preference',
    evidence: [{ subject: 'demo', source: '对话', quote: '维度总容易看混' }],
  }, 'learning-system');
  const learningDir = path.dirname(path.dirname(f.dir));
  fs.writeFileSync(path.join(learningDir, 'MEMORY.yaml'), [
    '我是谁:',
    '  现有技能: [熟悉线性代数]',
    '',
    '教学偏好:',
    '  节奏: 偏快、直接进证明',
    '',
    '积累:',
    '  私有笔记: 这条绝不进注入',
    '',
  ].join('\n'));
  await f.act('settings', { values: { ...f.read().settings.values, style: '少生活故事，快节奏', amount: '加强', mix: '偏选择' } });
  await f.act('next', { expectedVersion: f.read().settings.version });
  assert.equal(await settled(f), null);
  const reqText = f.calls.at(-1)[1].content[0].text;
  const payload = JSON.parse(reqText.slice(reqText.indexOf('{'), reqText.lastIndexOf('}') + 1));
  assert.equal(payload.settings?.style, '少生活故事，快节奏');
  assert.equal(payload.settings.amount, '加强');
  assert.match(payload.learner_profile ?? '', /本课推导时补齐矩阵维度标注/);
  assert.doesNotMatch(payload.learner_profile ?? '', /全局多讲推导|全局偏爱Rust|小林/);
  assert.doesNotMatch(payload.learner_profile ?? '', /熟悉线性代数|偏快、直接进证明/);
  assert.doesNotMatch(payload.learner_profile ?? '', /这条绝不进注入/);
});

test('新课排列可重放，正确选项一致且保留指定顺序', () => {
  const q = { kind: '客观题', q: '结果是多少', opts: ['一', '二', '三', '四'], ans: 1, why: '二' };
  const raw = Buffer.from(JSON.stringify({ 结果: [q, { ...q, shuffle: false }] }));
  const legacy = Buffer.from(JSON.stringify({ 结果: [{ ...q, kind: undefined }] }, null, 2));
  const original = Buffer.from(legacy);
  assert.throws(() => orderNewQuiz(legacy, 'legacy'), /第 3 行.*缺少题型 kind/);
  assert.deepEqual(legacy, original);
  assert.throws(() => orderNewQuiz(Buffer.from(JSON.stringify({ 结果: [{ ...q, ans: 4 }] })), 'bad'), /下标/);
  const positions = new Set();
  for (let batch = 0; batch < 24; batch++) {
    const output = orderNewQuiz(raw, String(batch));
    assert.deepEqual(orderNewQuiz(raw, String(batch)), output);
    const [first, fixed] = JSON.parse(output).结果;
    assert.equal(first.opts[first.ans], '二');
    assert.deepEqual(fixed.opts, q.opts);
    positions.add(first.ans);
  }
  assert.ok(positions.size > 1);
});

test('修复优先复用原会话，确认前不触碰正式稿，发布后归档旧作答', async t => {
  const f = fixture(t);
  const { sessionId } = await (await f.act('next')).json();
  assert.equal(await settled(f), null);
  const course = f.read(), node = course.nodes[0];
  const attempts = path.join(f.dir, 'attempts', '0001-n0.json');
  fs.mkdirSync(path.dirname(attempts), { recursive: true });
  fs.writeFileSync(attempts, JSON.stringify({ 题: { '函数#0': { 作答历史: [] } } }));
  let reused = false;
  f.agents.list = () => [{ session: { id: sessionId, meta: { cwd: f.workspace, agentPreset: 'marmuse-learning' } },
    async whenIdle() {}, followup(message) {
      reused = true;
      const text = message.content[0].text;
      const { revision, stem } = JSON.parse(text.slice(text.indexOf('{'), text.indexOf('。先读当前正式稿')));
      const quiz = path.join(revision, 'deliver', stem + '.quiz.json');
      const pool = JSON.parse(fs.readFileSync(quiz));
      pool.函数[0].why = '修正后的解析';
      fs.writeFileSync(quiz, JSON.stringify(pool));
      fs.writeFileSync(path.join(revision, 'review.json'), JSON.stringify({ ready: true, summary: '更新解析' }));
    } }];
  const act = extra => revisionAction(f.ctx, f.workspace, { workspace: f.workspace, subject: 'demo', node: node.id,
    expectedVersion: node.revision_version, settings: course.settings.version, ...extra });
  assert.equal((await act({ action: 'start', items: [{ kind: 'question', anchor: '函数', index: 0 }], note: '核对解析' })).status, 202);
  for (let i = 0; i < 100 && revisionWork.has(f.dir); i++) await delay(10);
  const job = revisionRead(f.dir, node.id);
  assert.equal(reused, true);
  assert.equal(job.phase, 'review', job.message);
  assert.equal(f.read().nodes[0].revision_version, node.revision_version);
  assert.equal((await act({ action: 'publish', id: job.id, proposal: '过期' })).status, 409);
  const baseline = lessonBaseline(f.dir, job.stem);
  const raw = fs.readFileSync(path.join(f.dir, '.revisions', node.id, job.id, 'deliver', job.stem + '.quiz.json'), 'utf8');
  const { token } = revisionPreview(f.dir, job, baseline, { ...baseline, quiz: raw });
  const published = await (await act({ action: 'publish', id: job.id, proposal: job.proposal, token })).json();
  assert.equal(published.job.phase, 'complete');
  assert.match(published.archived, /函数#0/);
  assert.deepEqual(JSON.parse(fs.readFileSync(attempts)).题, {});
  assert.equal(f.read().nodes[0].pool.函数[0].why, '修正后的解析');
});

test('目录补课按科目复用在线总控，打开不发起制作或改动大纲', async t => {
  const f = fixture(t);
  const { workspace } = f;
  const online = f.agents.list();
  f.agents.list = () => online;
  const calls = [];
  f.agents.create = async options => {
    await options.setup({});
    assert.deepEqual(options.meta, { cwd: workspace, agentPreset: 'marmuse-learning' });
    const agent = { session: { id: options.sessionId, meta: options.meta },
      inject: message => calls.push(message.content[0].text) };
    online.push(agent);
    return { agent };
  };
  const open = async () => (await f.act('supplement', { workspace })).json();
  assert.equal((await f.act('supplement', { workspace: 'other' })).status, 409);
  assert.equal((await f.act('supplement', { workspace, expectedVersion: 'stale' })).status, 409);
  const [a, b] = await Promise.all([open(), open()]);
  assert.match(a.sessionId, /^marmuse-coach-/);
  assert.equal(a.sessionId, b.sessionId);
  assert.equal((await open()).sessionId, a.sessionId);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /学习总控.*demo.*补充课程独立于主线/);
  assert.equal(f.calls.length, 0);
  assert.equal(f.read().generation, null);
  assert.equal(f.read().settings.version, f.body.expectedVersion);
  const other = path.join(path.dirname(f.dir), 'other');
  fs.cpSync(f.dir, other, { recursive: true });
  fs.writeFileSync(path.join(other, 'subject.yaml'), 'slug: other\nname: 另一门课\n');
  const expectedVersion = buildSubject(other, 'other', workspace).settings.version;
  const c = await (await f.act('supplement', { workspace, subject: 'other', expectedVersion })).json();
  assert.match(c.sessionId, /^marmuse-coach-/);
  assert.notEqual(c.sessionId, a.sessionId);
  assert.equal((await f.act('settings', { values: f.read().settings.values })).status, 200);
  assert.equal(calls.length, 3);
  assert.match(calls[2], /demo/);
});

test('成功与失败均在释放制作锁之后通知阅读端', async t => {
  for (const fail of [false, true]) {
    const f = fixture(t);
    if (fail) f.agents.create = async () => { throw new Error('模拟失败'); };
    const notices = [];
    await courseAction(f.ctx, f.workspace, 'next', f.body, acceptLesson, 5000,
      () => notices.push([running.has(f.dir), f.read().generation?.phase ?? 'done']));
    await settled(f);
    await delay(0);
    assert.deepEqual(notices, [[true, 'writing'], [false, fail ? 'failed' : 'done']]);
  }
});

test('制作状态路由只投影当前工作区的在制批次，禁止缓存', async t => {
  const f = fixture(t);
  f.control.later = true;
  const routes = new Map();
  registerCourseRoutes({ ...f.ctx, inject(_names, callback) {
    callback({ connection: { fetch: { register: route => routes.set(route.path, route) } },
      effect: fn => fn() });
  } }, acceptLesson);
  const read = async () => routes.get('/api/marmuse/course/status').fetch();
  const empty = await read();
  assert.deepEqual(await empty.json(), { active: [], stages: [] });
  await f.act('next');
  const response = await read();
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { active: [['demo', 'n0', 'writing']], stages: [] });
  for (let i = 0; i < 50 && !f.control.submit; i++) await delay(1);
  f.control.submit();
  await settled(f);
  assert.deepEqual(await (await read()).json(), { active: [], stages: [] });
});

test('可独立补一课，核对申请、方案和生成范围，主线保持不变', async t => {
  const f = fixture(t, 3);
  t.mock.method(os, 'homedir', () => f.workspace);
  f.body.expectedVersion = f.read().settings.version;
  const before = f.read();
  const online = [], prompts = [], observed = [], history = new Map();
  const get = f.ctx.get;
  const archived = 'marmuse-qa-00000000-0000-4000-8000-000000000003';
  const query = { async observeSession(id) {
    observed.push(id);
    const snapshot = history.get(id);
    if (!snapshot) throw new Error('已删除');
    return { ...snapshot, [Symbol.dispose]() { observed.push('released'); } };
  } };
  f.ctx.get = key => ({ sessionQuery: query, workspaceRegistry: { archivedSessionIds: [archived] } })[key] ?? get(key);

  f.agents.list = () => online;
  f.agents.create = async options => {
    await options.setup({});
    const events = [];
    const session = { id: options.sessionId, header: options.meta, snapshotEvents: () => events };
    const agent = { session, inject(data) { events.push({ type: 'user/message', data, time: 1 }); },
      followup(message) {
        const text = message.content[0].text;
        const payload = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
        prompts.push(payload);
        if (!payload.delivery) return;
        const { delivery, stem, plan } = payload;
        fs.writeFileSync(path.join(delivery, stem + '.md'),
          '---\ntitle: ' + plan.title + '\ngoal: 目标\n---\n\n## 讲解\n\n写一个函数。\n\n::: quiz 理解 锚点：函数\n:::\n');
        fs.appendFileSync(path.join(delivery, stem + '.md'), '\n::: interactive input\n:::\n');
        fs.mkdirSync(path.join(delivery, 'interactive'), { recursive: true });
        fs.writeFileSync(path.join(delivery, 'interactive/input.html'), '<input type="range">');
        fs.writeFileSync(path.join(delivery, stem + '.quiz.json'), JSON.stringify({
          函数: [{ kind: '客观题', q: '函数的输入是什么', opts: ['参数', '返回值'], ans: 0, why: '调用时传入参数' }],
        }));
        fs.writeFileSync(path.join(delivery, 'review.json'), '{"ready":true,"role":"practice-evaluator"}');
      }, async whenIdle() {} };
    online.push(agent);
    return { agent };
  };
  const post = fields => f.act('supplement', { workspace: f.workspace, ...fields });
  const status = async () => (await (await post({ action: 'status' })).json()).application;
  for (const [round, recent] of [false, true, true].entries()) {
    const apply = { action: 'apply', request: '想看更多例子', recent };
    const { application } = await (await post(apply)).json();
    const { id } = application;
    assert.equal(application.phase, 'planning');
    assert.equal((await post(apply)).status, 409);
    assert.equal(prompts.at(-1).recent, undefined);
    assert.equal((await post({ action: 'confirm', id, note: '' })).status, 409);
    fs.writeFileSync(prompts.at(-1).planFile, JSON.stringify({
      title: '函数入门', objective: '理解输入和输出', outline: '举例说明', practice: '一道单选',
    }));
    const planVersion = (await status()).plan.version;
    const confirm = { action: 'confirm', id, planVersion, note: '请用水果举例', qaHistory: round === 1 ? undefined : [...history.keys(), archived] };
    assert.equal((await post({ ...confirm, planVersion: 'stale' })).status, 409);
    assert.equal((await post(confirm)).ok, true);
    assert.equal((await post(confirm)).status, 409);
    assert.equal(f.read().supplementJobs?.[0].phase, 'writing');
    // 202 仅表示受理，制作会话可能仍在异步挂载或改名。
    for (let i = 0; i < 200 && (await status()).phase === 'writing'; i++) await delay(10);
    assert.equal((await status()).phase, 'complete');
    assert.equal(f.read().supplementJobs?.length || 0, 0);
    const payload = prompts.at(-1);
    const saved = JSON.parse(fs.readFileSync(path.join(payload.delivery, 'request.json'), 'utf8'));
    assert.equal(saved.signer, 'practice-evaluator');
    assert.equal(saved.phase, 'complete');
    assert.equal(payload.note, undefined);
    assert.equal(payload.request, undefined);
    assert.equal(payload.lessonFile, path.join(payload.delivery, payload.stem + '.md'));
    assert.equal(payload.reviewFile, path.join(payload.delivery, 'review.json'));
    assert.equal(payload.recent !== undefined, recent);
    if (round === 1) {
      assert.equal(saved.usage, '本次参考了 1 道已作答的题。');
      assert.deepEqual(observed, []);
    } else if (recent) {
      assert.deepEqual(payload.recent.questions.map(q => q.question), ['为何这样调用？', '历史提问']);
      assert.deepEqual(observed, [...history.keys()].flatMap(id => [id, 'released']));
      assert.equal(saved.usage, '本次参考了 1 道已作答的题和 2 条答疑提问。');
      assert.deepEqual(payload.recent.attempts.map(a => a.question), ['函数的输入是什么']);
    }
    assert.equal(f.read().supplements.at(-1).id, id);
    const extra = lessonBaseline(path.join(f.dir, 'supplements', id), payload.stem);
    assert.equal(JSON.parse(extra.interactive).components.input, '<input type="range">');
    assert.equal(extra.version, f.read().supplements.at(-1).revision_version);
    assert.ok(interactiveGrant(path.join(f.dir, 'supplements', id), id, extra.version).allowed());
    assert.ok(writeProgressStatus({ workspace: f.workspace, subject: 'demo', node: id, status: '已学完' }).ok);
    assert.equal(f.read().supplements.at(-1).tier, '已学完');
    assert.equal(fs.existsSync(path.join(f.dir, 'progress.yaml')), false);
    assert.equal(fs.existsSync(path.join(f.dir, '.stage/generation.json')), false);
    const { supplements, ...main } = f.read();
    assert.deepEqual(main, before);
    assert.equal(supplements.length, round + 1);
    if (!recent) {
      const first = supplements[0];
      assert.ok(writeAttempts({ workspace: f.workspace, subject: 'demo', node: first.id,
        questions: { '函数#0': { 选: 0, 对: false } }, expectedVersion: first.attempts.version,
        quizVersion: first.quiz_version, operationId: 'practice-supplement' }).ok);
      assert.equal(fs.existsSync(path.join(f.dir, 'attempts')), false);
      assert.deepEqual(observed, []);
    } else if (round === 1) {
      for (const subjectSlug of ['demo', 'other']) {
        const qa = await openAskSession({ workspace: f.workspace, agents: f.agents, agentPresets: f.ctx.agentPresets,
          agentDefaultModel: f.ctx.get('agentDefaultModel'), llm: { listProviders: () => ['demo'] }, readMemory: () => '不应采集' },
        { subjectSlug, nodeId: 'n0' });
        assert.ok(qa.ok);
        online.at(-1).inject({ id: 'q1', source: { kind: 'user' }, content: [
          { type: 'text', text: subjectSlug === 'demo' ? '为何这样调用？' : '不应跨科' },
        ] });
        const agent = online.at(-1);
        const events = structuredClone(agent.session.snapshotEvents());
        events.at(-1).data.content[0].text = subjectSlug === 'demo' ? '历史提问' : '其他科目';
        events.at(-1).time = 2;
        const id = 'marmuse-qa-00000000-0000-4000-8000-00000000000' + (history.size + 1);
        history.set(id, { header: { ...agent.session.header, id }, events });
        agent.session = { ...agent.session }; // 相同在线会话的新包装
      }
    }
  }
  assert.equal(online.filter(a => a.session.id.startsWith('marmuse-coach-')).length, 1);
  const { application } = await (await post({ action: 'apply', request: '另一个问题', recent: false })).json();
  assert.equal((await post({ action: 'cancel', id: application.id })).status, 200);
  assert.equal(await status(), null, '取消不应恢复上一份已完成的申请');
  assert.equal(f.read().supplementJobs?.length || 0, 0);
});

test('宿主重启后持久化的补课制作状态显示为失败并可恢复', t => {
  const f = fixture(t);
  const uuid = '11111111-1111-4111-8111-111111111111';
  const id = 'extra-11111111111141118111111111111111';
  const stage = path.join(f.dir, '.stage', 'supplement-' + uuid);
  fs.mkdirSync(stage, { recursive: true });
  fs.writeFileSync(path.join(stage, 'request.json'), JSON.stringify({
    id, stage, request: '讲解', recent: false, runtime: 'previous-runtime',
    phase: 'writing', signer: 'practice-evaluator', message: '', plan: { title: '独立课程' },
  }));
  const job = f.read().supplementJobs?.[0];
  assert.equal(job?.phase, 'failed');
  assert.match(job?.message || '', /宿主重启时制作中断/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(stage, 'request.json'), 'utf8')).phase, 'failed');
});

test('明确拒绝旧制作索引和嵌套补课交付，原文件保持不变', t => {
  const f = fixture(t);
  const stage = path.join(f.dir, '.stage');
  fs.mkdirSync(stage, { recursive: true });
  const legacyGeneration = JSON.stringify({ node: 'n0', role: 'learning-coach',
    session: 'marmuse-lesson-11111111-1111-4111-8111-111111111111', version: 'a'.repeat(64) });
  fs.writeFileSync(path.join(stage, 'generation.json'), legacyGeneration);
  assert.throws(() => readGenerations(f.dir), /generation\.json/);
  assert.equal(fs.readFileSync(path.join(stage, 'generation.json'), 'utf8'), legacyGeneration);

  const valid = { ...JSON.parse(legacyGeneration), role: 'practice-evaluator' };
  const copied = { ...valid, session: valid.session.replace('marmuse-', 'studymate-') };
  const original = JSON.stringify({ format: 2, jobs: [copied] });
  fs.writeFileSync(path.join(stage, 'generation.json'), original);
  assert.equal(readGenerations(f.dir)[0].session, copied.session);
  assert.doesNotThrow(f.read);
  assert.equal(fs.readFileSync(path.join(stage, 'generation.json'), 'utf8'), original);
  for (const jobs of [[valid, { ...valid, node: 'n1', role: 'learning-coach' }], [valid, valid], [null]]) {
    const bad = JSON.stringify({ format: 2, jobs });
    fs.writeFileSync(path.join(stage, 'generation.json'), bad);
    assert.throws(f.read, /generation\.json/);
    assert.equal(fs.readFileSync(path.join(stage, 'generation.json'), 'utf8'), bad);
  }
  const id = 'extra-' + 'a'.repeat(32);
  const batch = path.join(stage, 'supplement-11111111-1111-4111-8111-111111111111');
  fs.mkdirSync(path.join(batch, 'delivery'), { recursive: true });
  const request = JSON.stringify({ id, stage: batch, request: 'x', recent: false,
    phase: 'planning', runtime: 'current' });
  fs.writeFileSync(path.join(batch, 'request.json'), request);
  assert.throws(() => readSupplementRequest(batch), /嵌套 delivery/);
  assert.equal(fs.readFileSync(path.join(batch, 'request.json'), 'utf8'), request);
});

test('方案讨论可缺 signer，制作恢复缺签署者或交稿角色时保留原件', t => {
  const f = fixture(t);
  const stage = path.join(f.dir, '.stage', 'supplement-11111111-1111-4111-8111-111111111111');
  fs.mkdirSync(stage, { recursive: true });
  const job = { stage, id: 'extra-' + 'a'.repeat(32), request: 'x', recent: false, phase: 'planning' };
  const file = path.join(stage, 'request.json');
  fs.writeFileSync(file, JSON.stringify(job));
  assert.equal(f.read().supplementJobs[0].phase, 'planning');
  for (const phase of ['writing', 'failed', 'complete']) {
    const raw = JSON.stringify({ ...job, phase });
    fs.writeFileSync(file, raw);
    assert.throws(f.read, /signer/);
    assert.equal(fs.readFileSync(file, 'utf8'), raw);
  }
  const raw = JSON.stringify({ ...job, phase: 'writing', signer: 'practice-evaluator' });
  fs.writeFileSync(file, raw);
  fs.writeFileSync(path.join(stage, 'review.json'), '{"ready":true}');
  assert.throws(f.read, /practice-evaluator/);
  assert.equal(fs.readFileSync(file, 'utf8'), raw);
});

test('旧发布计划即使摘要匹配也不能恢复或撤回，现行 format 1 请求仍能读取', t => {
  const f = fixture(t);
  const id = '11111111-1111-4111-8111-111111111111';
  const dir = path.join(f.dir, '.revisions', 'n0', id);
  fs.mkdirSync(dir, { recursive: true });
  const raw = JSON.stringify({ format: 1, before: {}, after: {} });
  const job = { format: 1, id, node: 'n0', stem: '0001-n0', phase: 'copying',
    session: 's', message: '', note: '', items: [], planVersion: revisionHash(raw) };
  const files = {
    'publish.json': raw, 'request.json': JSON.stringify({ ...job, phase: 'complete' }),
    '../current.json': JSON.stringify(job),
  };
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  assert.deepEqual(revisionRead(f.dir, 'n0'), job);
  assert.throws(() => historySource(f.dir, 'n0', id), /format:2/);
  assert.throws(() => rollbackRevision(f.dir, job), /format:2/);
  for (const [name, content] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(dir, name), 'utf8'), content);
});

test('已签署的 format 2 发布计划两侧都要核验题型，旧快照不能续办、撤回或恢复', t => {
  for (const side of ['before', 'after']) {
    const f = fixture(t);
    const id = '11111111-1111-4111-8111-111111111111';
    const dir = path.join(f.dir, '.revisions', 'n0', id);
    fs.mkdirSync(dir, { recursive: true });
    const current = JSON.stringify({ 题: [{ kind: '客观题', q: '题', opts: ['甲', '乙'], ans: 0, why: '甲' }] });
    const records = { attempts: null, annotations: null, tier: '未开始', position: '' };
    const plan = { format: 2, before: { markdown: '原', quiz: current }, after: { markdown: '新', quiz: current },
      old: records, next: records };
    plan[side].quiz = JSON.stringify({ 题: [{ q: '题', opts: ['甲', '乙'], ans: 0, why: '甲' }] });
    const hash = item => revisionHash(item.markdown + '\0' + item.quiz);
    const raw = JSON.stringify(plan);
    const job = { format: 1, id, node: 'n0', stem: '0001-n0', phase: 'copying', version: hash(plan.before),
      proposal: hash(plan.after), planVersion: revisionHash(raw) };
    const files = { 'publish.json': raw, 'request.json': JSON.stringify({ ...job, phase: 'complete' }),
      '../current.json': JSON.stringify(job), '../../../lessons/0001-n0.md': plan.before.markdown,
      '../../../lessons/0001-n0.quiz.json': plan.before.quiz };
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
    const error = new RegExp(side + '\\.quiz.*kind');
    assert.throws(() => historySource(f.dir, 'n0', id), error);
    assert.throws(() => publishRevision(f.dir, job, '', ''), error);
    assert.throws(() => rollbackRevision(f.dir, job), error);
    for (const [name, content] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(dir, name), 'utf8'), content);
  }
});

function revisionFixture(f, node = 'n0') {
  let route;
  registerRevisionRoutes({ ...f.ctx, inject(_names, callback) {
    callback({ connection: { fetch: { register: item => { route = item; } } }, effect: fn => fn() });
  } });
  return async (action, fields = {}) => {
    const state = f.read();
    const base = { node, subject: 'demo', workspace: f.workspace, settings: state.settings.version,
      expectedVersion: state.nodes.find(n => n.id === node).revision_version, id: revisionRead(f.dir, node)?.id };
    const response = await route.fetch(new Request('http://localhost/api/marmuse/course/revision?subject=demo&node=' + node,
      action ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...base, action, ...fields }) } : {}));
    const data = await response.json();
    return { ...data, status: response.status };
  };
}
async function waitForDraft(f, node = 'n0') {
  for (let i = 0; i < 200 && revisionWork.has(f.dir, node); i++) await delay(10);
  assert.equal(revisionWork.has(f.dir, node), false);
}
function mockAuthor(f, transform) {
  f.ctx.agentPresets.mount = async () => ({ id: 'marmuse-learning' });
  f.agents.create = async options => {
    const setupCommit = await options.setup({});
    setupCommit?.commit();
    return { agent: { session: { id: options.sessionId, header: options.meta }, async whenIdle() {},
      async followup(message) {
        const text = message.content[0].text;
        const payload = JSON.parse(text.slice(text.indexOf('{'), text.indexOf('。先读当前正式稿')));
        const { revision, stem } = payload;
        const file = path.join(revision, 'deliver', stem + '.md');
        fs.writeFileSync(file, await transform(fs.readFileSync(file, 'utf8'), payload));
        fs.writeFileSync(path.join(revision, 'review.json'), JSON.stringify({ ready: true, summary: '调整正文' }));
      } } };
  };
}
test('整课重做要求明确确认，拒绝陈旧记录，恢复旧版带回作答、标注和进度', async t => {
  const f = fixture(t);
  await f.act('next');
  await settled(f);
  const old = f.read().nodes[0];
  const base = { workspace: f.workspace, subject: 'demo', node: 'n0' };
  assert.ok(writeAttempts({ ...base, questions: { '函数#0': { 选: 0, 对: true } }, expectedVersion: old.attempts.version,
    quizVersion: old.quiz_version, operationId: 'answer-1' }).ok);
  assert.ok(writeProgressStatus({ ...base, status: '已学完' }).ok);
  const act = revisionFixture(f);
  mockAuthor(f, md => md.replace('写一个函数。', '从简单的例子开始学习函数。'));
  const started = await act('start', { mode: 'rewrite', note: '', items: [] });
  assert.equal(started.status, 202);
  await waitForDraft(f);
  const first = await act();
  assert.equal(first.job.phase, 'review', first.job.message);
  const publish = state => ({ proposal: state.job.proposal, token: state.preview.impact.token });
  assert.equal((await act('publish', publish(first))).status, 409);
  const item = { id: 'a-1', note: '笔记', updatedAt: '2026-12-16T00:00:00Z',
    anchor: { section: '讲解', blockHash: 'a1b2c3d4', hintOffset: 0, exact: '函数', prefix: '', suffix: '' } };
  const write = writeAnnotations({ ...base, items: [item], operationId: 'note-1', expectedVersion: old.annotations.version });
  assert.ok(write.ok, JSON.stringify(write));
  assert.equal((await act('publish', { ...publish(first), reset: true })).status, 409);
  const ready = await act();
  assert.equal(ready.preview.impact.from.highlights, 1);
  const result = await act('publish', { ...publish(ready), reset: true });
  assert.equal(result.status, 200, JSON.stringify(result.error));
  const latest = f.read().nodes[0];
  assert.equal(latest.tier, '未开始');
  assert.equal(latest.annotations.items.length, 0);
  assert.deepEqual(latest.attempts.questions, {});
  assert.equal(writeAnnotations({ ...base, items: [item], operationId: 'late', expectedVersion: latest.annotations.version }).ok, false);
  assert.equal(writeAttempts({ ...base, operationId: 'late-answer', expectedVersion: latest.attempts.version,
    quizVersion: old.quiz_version, questions: { '函数#0': { 选: 1, 对: false } } }).ok, false);
  const restore = await act('restore', { source: result.history[0].id });
  assert.equal(restore.preview.impact.to.notes, 1);
  assert.equal(f.read().nodes[0].tier, '未开始');
  const restored = await act('publish', { ...publish(restore), reset: true });
  assert.equal(restored.history.length, 2);
  const saved = f.read().nodes[0];
  assert.equal(saved.tier, '已学完');
  assert.equal(saved.lesson_md, old.lesson_md);
  assert.equal(saved.annotations.items[0].note, '笔记');
  assert.ok(saved.attempts.questions['函数#0']);
});
test('修订路由按失败原因返回状态和错误码，系统异常不泄露路径', async t => {
  const f = fixture(t);
  await f.act('next');
  await settled(f);
  const act = revisionFixture(f);
  const start = fields => act('start', { note: '修订', items: [], ...fields });
  for (const [fields, status, code] of [
    [{ items: [null] }, 400, 'body-invalid'],
    [{ node: '../n0' }, 400, 'node-invalid'],
    [{ node: 'n1' }, 404, 'lesson-missing'],
    [{ expectedVersion: 'stale' }, 409, 'version-conflict'],
  ]) {
    const result = await start(fields);
    assert.deepEqual([result.status, result.error.code], [status, code]);
  }
  const mkdir = fs.mkdirSync;
  const spy = t.mock.method(fs, 'mkdirSync', (file, ...args) => {
    if (String(file).includes('.revisions')) {
      throw Object.assign(new Error('修订记录无法保存 ' + f.dir), { code: 'ENOSPC', syscall: 'mkdir' });
    }
    return mkdir(file, ...args);
  });
  const failed = await start();
  spy.mock.restore();
  assert.deepEqual([failed.status, failed.error.code], [500, 'write-failed']);
  assert.ok(!failed.error.message.includes(f.dir));
  assert.equal(revisionRead(f.dir, 'n0'), null);
});

test('交稿缺失给出恢复提示，重试和再次修订保留上轮草稿', async t => {
  const f = fixture(t);
  await f.act('next');
  await settled(f);
  const act = revisionFixture(f);
  f.agents.create = async () => { throw new Error('模拟断开'); };
  await act('start', { note: '改一下', items: [] });
  await waitForDraft(f);
  const error = await act('recover');
  assert.deepEqual([error.status, error.error.code], [409, 'operation-id-conflict']);
  assert.match(JSON.stringify(error), /尚未收到修订稿/);
  assert.doesNotMatch(JSON.stringify(error), /ENOENT|review.json/);
  let retryPayload = null;
  mockAuthor(f, (md, payload) => {
    if (!payload.followup) retryPayload = payload;
    return md.replace('函数。', payload.followup ? '函数。再来一个。' : '函数。第一稿。');
  });
  await act('retry');
  await waitForDraft(f);
  assert.match(retryPayload?.previous_error || '', /模拟断开/);
  const first = await act();
  assert.equal(first.job.phase, 'review', first.job.message);
  await act('refine', { note: '继续改', proposal: first.job.proposal });
  await waitForDraft(f);
  const second = await act();
  assert.match(second.preview.after.markdown, /再来一个。第一稿/);
  assert.doesNotMatch(f.read().nodes[0].lesson_md, /第一稿/);
});
test('按节点并发制作、跨课修订和同课互斥，批次状态独立', async t => {
  const f = fixture(t, 3);
  const curriculum = path.join(f.dir, 'curriculum.yaml');
  const data = JSON.parse(fs.readFileSync(curriculum));
  fs.writeFileSync(curriculum, JSON.stringify(data));
  f.body.expectedVersion = f.read().settings.version;
  let release;
  const barrier = new Promise(resolve => { release = resolve; });
  const orig = f.agents.create;
  f.agents.create = async options => {
    if (options.sessionId.startsWith('marmuse-lesson-')) await barrier;
    return orig(options);
  };
  const calls = [f.act('next', { node: 'n2' }), f.act('next')];
  assert.equal(f.read().generations.filter(g => g.active).length, 2);
  assert.equal((await f.act('next', { node: 'n2' })).status, 409);
  release();
  await Promise.all(calls);
  for (let i = 0; i < 200 && running.has(f.dir); i++) await delay(10);
  const course = f.read();
  assert.ok(course.nodes[0].lesson && course.nodes[2].lesson, JSON.stringify(course.generations));
  assert.equal(course.nodes[1].lesson, '');
  mockAuthor(f, md => md.replace('写一个函数。', '写两个函数。'));
  const revise = f.agents.create;
  f.agents.create = options => options.sessionId.startsWith('marmuse-lesson-') ? orig(options) : revise(options);
  const gen = f.act('next', { node: 'n1' });
  const a = revisionFixture(f), b = revisionFixture(f, 'n2');
  const request = { note: '改正文', items: [] };
  const revisions = await Promise.all([a('start', request), b('start', request)]);
  assert.ok(revisions.every(response => response.status === 202));
  assert.equal((await a('start', request)).status, 409);
  await gen;
  await waitForDraft(f); await waitForDraft(f, 'n2');
  await settled(f);
  assert.equal((await a()).job.phase, 'review');
  assert.equal((await b()).job.phase, 'review');
  assert.ok(f.read().nodes[1].lesson);
});
test('总控离线时按需恢复，归档与删除需要显式选择，临时错误保留关联', async t => {
  const f = fixture(t);
  let count = 0, resumes = 0;
  const registry = { archivedSessionIds: [], async unarchiveSession() { this.archivedSessionIds = []; } };
  const get = f.ctx.get;
  const query = { async observeSession(id) { return { header: { id, cwd: f.workspace, agentPreset: 'marmuse-learning' }, [Symbol.dispose]() {} }; } };
  f.ctx.get = k => ({ sessionQuery: query, workspaceRegistry: registry })[k] ?? get(k);
  f.agents.create = async options => {
    count++;
    await options.setup({});
    return { agent: { session: { id: options.sessionId, header: options.meta }, inject() {} } };
  };
  f.agents.resume = async options => {
    resumes++;
    await options.setup({});
    return { agent: { session: { id: options.resumeSessionId, header: { cwd: f.workspace, agentPreset: 'marmuse-learning' } } } };
  };
  const open = async fields => (await f.act('supplement', { workspace: f.workspace, ...fields })).json();
  const { sessionId } = await open();
  assert.equal((await open()).sessionId, sessionId);
  registry.archivedSessionIds.push(sessionId);
  assert.equal((await open()).coach, 'archived');
  assert.equal((await open({ coachAction: 'restore', coachId: sessionId })).sessionId, sessionId);
  assert.equal(resumes, 2);
  query.observeSession = async () => { throw new Error('连接中断'); };
  await assert.rejects(open(), /连接中断/);
  query.observeSession = async () => { throw Object.assign(new Error('missing'), { code: 'SESSION_QUERY_SESSION_NOT_FOUND' }); };
  assert.equal((await open()).coach, 'missing');
  assert.equal(count, 1);
  assert.notEqual((await open({ coachAction: 'new', coachId: sessionId })).sessionId, sessionId);
});
test('删除前题后保留后题的作答和草稿，排版变化不会清空记录', () => {
  const a = { q: '甲' }, b = { q: '乙' };
  const mapping = questionMapping(JSON.stringify({ 题: [a, b] }), JSON.stringify({ 题: [b] }));
  const records = { attempts: JSON.stringify({ 题: { '题#1': { id: '题#1' } }, 草稿: { '题#1': { 文本: '草稿' } } }) };
  const saved = JSON.parse(nextRecords(records, mapping, false, 'example').attempts);
  assert.equal(saved.题['题#0'].id, '题#0');
  assert.equal(saved.草稿['题#0'].文本, '草稿');
  assert.equal(revisionScale('公式 $x^2$。', '公式  $x^2$。').large, false);
  assert.ok(revisionScale('原来是这个正文'.repeat(10), '完全不同的新内容'.repeat(10)).large);
});


test('发布中断后凭已核对的计划续办或撤回，不再依赖作者交付目录', async t => {
  for (const action of ['publish', 'rollback']) {
    const f = fixture(t);
    await f.act('next');
    await settled(f);
    const act = revisionFixture(f);
    mockAuthor(f, md => md.replace('写一个函数。', '写两个函数。'));
    await act('start', { note: '局部修订', items: [] });
    await waitForDraft(f);
    const draft = await act();
    const result = await act('publish', { token: draft.preview.impact.token, proposal: draft.job.proposal });
    assert.equal(result.status, 200);
    const dir = path.join(f.dir, '.revisions', 'n0');
    const current = path.join(dir, 'current.json');
    const job = JSON.parse(fs.readFileSync(current, 'utf8'));
    fs.writeFileSync(current, JSON.stringify({ ...draft.job, planVersion: job.planVersion, phase: 'copying' }));
    fs.renameSync(path.join(dir, job.id, 'deliver'), path.join(dir, job.id, 'offline'));
    const resumed = await act(action);
    assert.equal(resumed.status, 200);
    assert.equal(resumed.job.phase, action === 'publish' ? 'complete' : 'cancelled');
    assert.equal(f.read().nodes[0].lesson_md, action === 'publish' ? draft.preview.after.markdown : draft.preview.before.markdown);
  }
});

test('总控收到建课消息后断线，保留已经写入的草稿和资料', async t => {
  const f = fixture(t, 1);
  const dir = path.join(f.workspace, '.learning', 'subjects', 'keep-draft');
  f.agents.create = async options => {
    await options.setup({});
    return { agent: {
      session: { id: options.sessionId, header: options.meta },
      inject() {},
      followup() {
        fs.writeFileSync(path.join(dir, 'MISSION.md'), '已记录的目标');
        throw new Error('连接中断');
      },
    } };
  };
  const response = await courseAction(f.ctx, f.workspace, 'create', { name: '草稿课', slug: 'keep-draft' }, acceptLesson);
  assert.equal(response.status, 500);
  assert.equal(fs.readFileSync(path.join(dir, 'MISSION.md'), 'utf8'), '已记录的目标');
});

test('新建空白课支持写入封面色板，筹备态允许续连总控与保存预设，并继续拦截生课和补课申请', async t => {
  const f = fixture(t, 1);
  const createdSessions = [];
  f.agents.create = async options => {
    await options.setup({});
    const agent = {
      session: { id: options.sessionId, header: options.meta },
      inject() {},
      followup(message) { f.calls.push([options.sessionId, message]); },
    };
    createdSessions.push(agent);
    return { agent };
  };
  f.agents.list = () => createdSessions;

  const badCover = await courseAction(f.ctx, f.workspace, 'create', {
    name: '坏封面课', goal: '目标', slug: 'bad-cover', cover: { palette: 'neon' },
  }, acceptLesson);
  assert.equal(badCover.status, 400);

  const badMode = await courseAction(f.ctx, f.workspace, 'create', {
    name: '坏模式课', slug: 'bad-mode', planningMode: 'turbo',
  }, acceptLesson);
  assert.equal(badMode.status, 400);

  const quick = await courseAction(f.ctx, f.workspace, 'create', {
    name: '快速微积分', slug: 'quick-calc', planningMode: 'quick',
    files: [{ name: '高等数学考纲.pdf', data: new Uint8Array([0x25, 0x50, 0x44, 0x46]), note: '按考纲划范围' }],
  }, acceptLesson);
  assert.equal(quick.status, 202);
  const quickBody = await quick.json();
  assert.deepEqual(quickBody.referenceFiles, ['高等数学考纲.pdf']);
  const quickMsg = f.calls.at(-1)?.[1]?.content?.[0]?.text || '';
  assert.match(quickMsg, /快速建课/);
  assert.match(quickMsg, /onboarding\.md/);
  assert.match(quickMsg, /高等数学考纲\.pdf（用途：按考纲划范围）/);
  const quickSubject = buildSubject(path.join(f.workspace, '.learning', 'subjects', 'quick-calc'), 'quick-calc', f.workspace);
  assert.equal(quickSubject.reference.length, 1);
  assert.equal(quickSubject.reference[0].source, 'learner');
  assert.equal(quickSubject.reference[0].note, '按考纲划范围');

  const created = await courseAction(f.ctx, f.workspace, 'create', {
    name: '分布式一致性', slug: 'raft-course', cover: { palette: 'pine' },
  }, acceptLesson);
  assert.equal(created.status, 202);
  const deepMsg = f.calls.at(-1)?.[1]?.content?.[0]?.text || '';
  assert.match(deepMsg, /深度定制/);
  assert.match(deepMsg, /onboarding\.md/);
  const createdBody = await created.json();
  assert.equal(createdBody.ok, true);
  assert.equal(createdBody.subject, 'raft-course');
  assert.ok(createdBody.sessionId);

  const blankDir = path.join(f.workspace, '.learning', 'subjects', 'raft-course');
  const blank = buildSubject(blankDir, 'raft-course', f.workspace);
  assert.equal(blank.nodes.length, 0);
  assert.equal(blank.cover?.palette, 'pine');

  const reconnect = await courseAction(f.ctx, f.workspace, 'supplement', {
    workspace: f.workspace, subject: 'raft-course', expectedVersion: blank.settings.version,
  }, acceptLesson);
  assert.equal(reconnect.status, 200);
  assert.equal((await reconnect.json()).sessionId, createdBody.sessionId);

  const savedSettings = await courseAction(f.ctx, f.workspace, 'settings', {
    subject: 'raft-course', expectedVersion: blank.settings.version,
    values: { ...blank.settings.values, pace: '紧凑' },
  }, acceptLesson);
  assert.equal(savedSettings.status, 200);
  assert.equal(buildSubject(blankDir, 'raft-course', f.workspace).settings.values.pace, '紧凑');

  const nextBlocked = await courseAction(f.ctx, f.workspace, 'next', {
    subject: 'raft-course', node: 'n0', expectedVersion: buildSubject(blankDir, 'raft-course', f.workspace).settings.version,
  }, acceptLesson);
  assert.equal(nextBlocked.status, 404);

  const applyBlocked = await courseAction(f.ctx, f.workspace, 'supplement', {
    workspace: f.workspace, subject: 'raft-course', expectedVersion: buildSubject(blankDir, 'raft-course', f.workspace).settings.version,
    action: 'apply', request: '补一节', recent: false,
  }, acceptLesson);
  assert.equal(applyBlocked.status, 409);
});

test('交互课只发布正文引用的 HTML，源码不进书库响应', async t => {
  const f = fixture(t);
  t.mock.method(os, 'homedir', () => f.workspace);
  f.control.beforeReview = files => {
    files['lessons/0001-n0.md'] += '\n::: interactive graph\n:::\n';
    files['interactive/graph.html'] = '<canvas id="demo-plot"></canvas>';
  };
  await f.act('next');
  assert.equal(await settled(f), null);
  const attempts = path.join(f.dir, 'attempts', '0001-n0.json');
  fs.mkdirSync(path.dirname(attempts), { recursive: true });
  fs.writeFileSync(attempts, JSON.stringify({ 题: { '函数#0': { 作答历史: [] } } }));
  const initial = f.read().nodes[0];
  assert.doesNotMatch(JSON.stringify(initial), /demo-plot/);
  assert.ok(interactiveGrant(f.dir, 'n0', initial.revision_version).allowed());
  const act = revisionFixture(f);
  mockAuthor(f, (markdown, { revision }) => {
    const file = path.join(revision, 'deliver', 'interactive', 'graph.html');
    assert.match(fs.readFileSync(file, 'utf8'), /demo-plot/);
    fs.writeFileSync(file, '<canvas></canvas>');
    return markdown;
  });
  await act('start', { mode: 'repair', note: '只改演示', items: [] });
  await waitForDraft(f);
  const review = await act();
  assert.equal(review.preview?.interactiveChanged, true, review.job.message);
  const publish = state => act('publish', { proposal: state.job.proposal, token: state.preview.impact.token, reset: !!state.job.restoreId });
  const published = await publish(review);
  assert.equal(published.status, 200);
  const bundle = path.join(f.dir, 'lessons', '0001-n0.interactive.json');
  const contents = JSON.parse(fs.readFileSync(bundle, 'utf8'));
  assert.equal(contents.components.graph, '<canvas></canvas>');
  assert.ok(interactiveGrant(f.dir, 'n0', f.read().nodes[0].revision_version).allowed());
  assert.notEqual(f.read().nodes[0].revision_version, initial.revision_version);
  // 修订轮次仍更新以拒绝旧页面写入，题库和实际作答应保留。
  assert.deepEqual(f.read().nodes[0].pool, initial.pool);
  assert.ok(f.read().nodes[0].attempts.questions['函数#0']);
  const restore = await act('restore', { source: published.history[0].id });
  assert.equal((await publish(restore)).status, 200);
  assert.match(fs.readFileSync(bundle, 'utf8'), /demo-plot/);
});

test('验收后替换暂存正文会中止发布并保留交付目录', async t => {
  const f = fixture(t);
  f.control.accept = batch => acceptLesson({
    ...batch,
    current() {
      fs.appendFileSync(path.join(batch.stage, 'deliver', 'lessons', batch.stem + '.md'), '改动');
      return true;
    },
  });
  await f.act('next');
  assert.match((await settled(f)).message, /验收后交付文件已改变/);
  assert.equal(f.read().nodes[0].lesson, '');
  assert.ok(fs.existsSync(f.control.stage));
});
