import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseLesson } from '../../lib/core/lesson.ts';
import { checkPoolKinds } from '../../lib/core/questions.ts';
import { validateCurriculum, validateProgress, validateSubject } from '../../lib/core/validate.ts';
import { parseYaml } from '../../lib/core/yaml.ts';
import { buildLibrary, buildSubject } from '../../lib/workspace/library.ts';
import { localDate } from '../../lib/workspace/local-date.ts';
import { renderMathError } from '../../lib/workspace/math.ts';
import { seedStarterCourseIfFirst, STARTER_COURSE_SLUG } from '../../lib/workspace/starter-course.ts';
import { rememberWorkspace } from '../../lib/workspace/workspace.ts';
import { fnv1a8, resolveAnchor } from '../../client/src/annotations-kernel.js';
import { parseLesson as parseClientLesson } from '../../client/src/markdown.js';
import { removeTree } from './fixtures/fs-rm.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TEMPLATE_DIR = path.join(ROOT, 'templates', 'starter-course');
const tempRoots = [];
after(() => { for (const dir of tempRoots) removeTree(dir); });

function makeTemp() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'marmuse-starter-'));
  tempRoots.push(dir);
  return dir;
}

test('内置导览课模板通过全套 schema、课件、题库与预埋注释校验', () => {
  const readYamlDoc = (name) => {
    const source = fs.readFileSync(path.join(TEMPLATE_DIR, name), 'utf8');
    return { value: parseYaml(source, { file: name }), source, file: name };
  };
  const s = readYamlDoc('subject.yaml');
  const c = readYamlDoc('curriculum.yaml');
  const p = readYamlDoc('progress.yaml');

  const rs = validateSubject({
    ...s,
    schema: JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'subject.schema.json'), 'utf8')),
    dirName: STARTER_COURSE_SLUG,
  });
  const rc = validateCurriculum({
    ...c,
    schema: JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'curriculum.schema.json'), 'utf8')),
  });
  const rp = validateProgress({
    ...p,
    schema: JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas', 'progress.schema.json'), 'utf8')),
    curriculum: c.value,
  });
  assert.equal(rs.blockingCount, 0, JSON.stringify(rs.problems));
  assert.equal(rc.blockingCount, 0, JSON.stringify(rc.problems));
  assert.equal(rp.blockingCount, 0, JSON.stringify(rp.problems));

  const md1File = path.join(TEMPLATE_DIR, 'lessons', '0001-quickstart-basics.md');
  const quiz1File = path.join(TEMPLATE_DIR, 'lessons', '0001-quickstart-basics.quiz.json');
  const md2File = path.join(TEMPLATE_DIR, 'lessons', '0002-quickstart-manage.md');
  const md1 = fs.readFileSync(md1File, 'utf8');
  const quiz1Raw = fs.readFileSync(quiz1File, 'utf8');
  const md2 = fs.readFileSync(md2File, 'utf8');
  const pool1 = JSON.parse(quiz1Raw);

  assert.deepEqual(checkPoolKinds(pool1, { poolRaw: quiz1Raw }), []);
  const res1 = parseLesson(md1, md1File, {
    pool: pool1,
    poolPresent: true,
    poolRaw: quiz1Raw,
    poolFile: quiz1File,
    outlineTitle: '先别急着点跳过',
    nodeId: 'quickstart-basics',
    checkMath: renderMathError,
  });
  assert.deepEqual(res1.errors, []);
  assert.deepEqual(res1.notes, []);

  const res2 = parseLesson(md2, md2File, {
    poolPresent: false,
    outlineTitle: '管理与修复',
    nodeId: 'quickstart-manage',
    checkMath: renderMathError,
  });
  assert.deepEqual(res2.errors, []);
  assert.deepEqual(res2.notes, []);

  // 验证预埋注释精准落到「这里只有你一个人」的「人」字
  const annot = JSON.parse(fs.readFileSync(path.join(TEMPLATE_DIR, 'annotations', '0001-quickstart-basics.json'), 'utf8'));
  assert.equal(annot.items.length, 1);
  const plain = (text) => String(text || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');
  const parsed = parseClientLesson(md1);
  const blocks = [];
  const parts = [];
  let offset = 0;
  for (const sec of parsed.sections) {
    if (blocks.length > 0) { parts.push('\n'); offset += 1; }
    const title = plain(sec.title);
    blocks.push({ index: blocks.length, section: title, text: title, blockHash: fnv1a8(title), start: offset, end: offset + title.length });
    parts.push(title);
    offset += title.length;
    for (const b of sec.blocks) {
      if (b.type === 'para') {
        parts.push('\n');
        offset += 1;
        const text = plain(b.text);
        blocks.push({ index: blocks.length, section: title, text, blockHash: fnv1a8(text), start: offset, end: offset + text.length });
        parts.push(text);
        offset += text.length;
      }
    }
  }
  const fullText = parts.join('');
  const resolved = resolveAnchor(annot.items[0].anchor, { fullText, blocks });
  assert.equal(fullText.slice(resolved.start, resolved.end), '人');
});

test('首次空书库自动注入导览课，删除后不复活，且不影响老库与第二书库', () => {
  const root = makeTemp();
  const dshHome = path.join(root, '.dsh');
  const ws1 = path.join(root, 'lib-first');
  fs.mkdirSync(dshHome, { recursive: true });
  fs.mkdirSync(path.join(ws1, '.learning', 'subjects'), { recursive: true });

  // 1. 首次空书库：成功注入并可读
  const seeded = seedStarterCourseIfFirst({ workspace: ws1, dshHome, packageRoot: ROOT, isFirstLibrary: true });
  assert.equal(seeded, true);
  const lib = buildLibrary({ workspace: ws1 });
  assert.equal(lib.unreadable.length, 0);
  assert.equal(lib.subjects.length, 1);
  assert.equal(lib.subjects[0].slug, STARTER_COURSE_SLUG);
  assert.equal(lib.subjects[0].name, '没有人想读新手教程，所以我只写两节课');
  assert.equal(lib.subjects[0].nodes.length, 2);
  assert.equal(lib.subjects[0].nodes[0].annotations.items.length, 1);
  assert.equal(lib.subjects[0].glossary[0].terms[0].term, '术语表（Glossary）');
  const subjRaw = fs.readFileSync(path.join(ws1, '.learning', 'subjects', STARTER_COURSE_SLUG, 'subject.yaml'), 'utf8');
  assert.match(subjRaw, new RegExp(`created_at: "${localDate()}"`));

  // 2. 用户删除教程后，即使再触发也不复活
  fs.rmSync(path.join(ws1, '.learning', 'subjects', STARTER_COURSE_SLUG), { recursive: true, force: true });
  assert.equal(seedStarterCourseIfFirst({ workspace: ws1, dshHome, packageRoot: ROOT, isFirstLibrary: true }), false);
  assert.equal(fs.readdirSync(path.join(ws1, '.learning', 'subjects')).length, 0);

  // 3. 已有书库记录后新建第二个空书库：绝不自动注入
  rememberWorkspace(ws1, path.join(dshHome, 'marmuse-libraries.json'));
  const ws2 = path.join(root, 'lib-second');
  fs.mkdirSync(path.join(ws2, '.learning', 'subjects'), { recursive: true });
  assert.equal(seedStarterCourseIfFirst({ workspace: ws2, dshHome, packageRoot: ROOT, isFirstLibrary: true }), false);
  assert.equal(fs.readdirSync(path.join(ws2, '.learning', 'subjects')).length, 0);

  // 4. 非首个书库或已有归档课程：不注入
  const ws3 = path.join(root, 'lib-archived');
  fs.mkdirSync(path.join(ws3, '.learning', 'subjects'), { recursive: true });
  fs.mkdirSync(path.join(ws3, '.learning', 'archive', 'old-course'), { recursive: true });
  assert.equal(seedStarterCourseIfFirst({ workspace: ws3, dshHome: path.join(root, '.dsh-fresh'), packageRoot: ROOT, isFirstLibrary: true }), false);
  assert.equal(seedStarterCourseIfFirst({ workspace: ws3, dshHome: path.join(root, '.dsh-fresh'), packageRoot: ROOT, isFirstLibrary: false }), false);

  // 5. buildSubject 单科直读正常
  const ws4 = path.join(root, 'lib-direct');
  fs.mkdirSync(path.join(ws4, '.learning', 'subjects'), { recursive: true });
  assert.equal(seedStarterCourseIfFirst({ workspace: ws4, dshHome: path.join(root, '.dsh-4'), packageRoot: ROOT, isFirstLibrary: true }), true);
  const direct = buildSubject(path.join(ws4, '.learning', 'subjects', STARTER_COURSE_SLUG), STARTER_COURSE_SLUG, ws4);
  assert.equal(direct.nodes.length, 2);
});
