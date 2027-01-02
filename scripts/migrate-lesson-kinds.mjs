// node scripts/migrate-lesson-kinds.mjs [--apply] <书库根目录> ...
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../lib/core/yaml.ts';
import { validateCurriculum } from '../lib/core/validate-curriculum.ts';
import { writeAtomicFile } from '../lib/workspace/atomic-file.ts';
import { buildSubject } from '../lib/workspace/library.ts';
import { readGenerations } from '../lib/workspace/course-generation.ts';
import { readBundle } from '../lib/workspace/revisions.ts';
import { checkedComponents, contentVersion } from '../lib/workspace/interactive.ts';
import { interactiveGrant } from '../lib/workspace/interactive-trust.ts';

const schema = JSON.parse(fs.readFileSync(new URL('../schemas/curriculum.schema.json', import.meta.url)));
const read = file => fs.readFileSync(file, 'utf8');

function checked(root, ...parts) {
  const file = path.resolve(root, ...parts);
  assert.ok(file.startsWith(root + path.sep) && fs.realpathSync.native(file) === file, '路径越界或存在链接 ' + file);
  return file;
}

function outline(file, before) {
  const json = before.trimStart().startsWith('{');
  const parse = json ? JSON.parse : parseYaml;
  const value = parse(before);
  const nodes = value.nodes.filter(node => Object.hasOwn(node, 'kind'));
  if (!nodes.length) return null;
  for (const node of nodes) delete node.kind;
  const text = json
    ? JSON.stringify(value, null, 2).replaceAll('\n', before.includes('\r\n') ? '\r\n' : '\n') + (before.match(/\r?\n$/)?.[0] ?? '')
    : before.replace(/^ +kind:[^\r\n]*(?:\r?\n|$)/gm, '');
  assert.deepStrictEqual(parse(text), value, '无法仅移除节点课型 ' + file);
  const errors = validateCurriculum({ file, text, value, schema }).problems.filter(p => p.blocking);
  if (errors.length) throw new Error(file + ' ' + errors.map(p => p.message).join('、'));
  return { file, before, text, count: nodes.length };
}

function plan(root) {
  const subjects = checked(root, '.learning', 'subjects');
  const changes = [], archives = [], grants = [];
  for (const entry of fs.readdirSync(subjects, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || !entry.isDirectory()) continue;
    const dir = checked(subjects, entry.name);
    if (!fs.existsSync(path.join(dir, 'curriculum.yaml'))) continue;
    const file = checked(dir, 'curriculum.yaml');
    const change = outline(file, read(file));
    if (change) changes.push(change);
    const lab = path.join(dir, 'lab');
    if (fs.existsSync(lab)) {
      assert.ok(fs.lstatSync(checked(dir, 'lab')).isDirectory());
      archives.push(lab);
    }
    if (!change && !fs.existsSync(lab)) continue;
    const subject = buildSubject(dir, entry.name, root, true);
    const published = new Set(subject.nodes.filter(n => n.lesson).map(n => n.id));
    if (readGenerations(dir).some(job => !job.published && !published.has(job.node))) {
      throw new Error('有未发布的制作任务 ' + dir);
    }
    for (const node of subject.nodes) {
      const before = node.lesson_md;
      if (!before?.includes('lab/')) continue;
      // 仅匹配已核对的独立任务段，保留同名 HTML 组件和普通练习。
      const text = before.replace(/^## 动手实操：粘合手术实验\r?\n\r?\n理解了商拓扑[^\r\n]*lab\/0004-n4\/任务单\.md[^\r\n]*\r?\n\r?\n打开任务目录查看说明，动手完成全部练习与证明。\r?\n\r?\n(?=::: resources)/m, '');
      if (text.includes('lab/')) throw new Error('请先核对外部材料引用 ' + node.lesson);
      const name = path.basename(node.lesson, '.md');
      const lesson = checked(dir, 'lessons', name + '.md');
      const quiz = read(checked(dir, 'lessons', name + '.quiz.json'));
      const bundle = readBundle(dir, 'lessons/' + name);
      checkedComponents(text, bundle);
      assert.equal(contentVersion(before, quiz, bundle), node.revision_version);
      if (bundle && interactiveGrant(dir, node.id, node.revision_version).allowed()) {
        grants.push(interactiveGrant(dir, node.id, contentVersion(text, quiz, bundle)));
      }
      changes.push({ file: lesson, before, text });
    }
  }
  return { root, changes, archives, grants };
}

export function migrate(roots, apply = false) {
  const plans = [...new Set(roots.map(root => fs.realpathSync.native(root)))].map(plan);
  const undo = [];
  try {
    for (const { root, changes, archives, grants } of plans) {
      console.log(root, '节点', changes.reduce((n, c) => n + (c.count ?? 0), 0),
        '课件', changes.filter(c => !c.count).length, '归档目录', archives.length, '保留交互授权', grants.length);
      if (!apply || !(changes.length + archives.length)) continue;
      const backup = fs.mkdtempSync(path.join(root, '.marmuse-before-kinds-'));
      console.log('备份', backup);
      const target = file => {
        const dest = path.join(backup, path.relative(root, file));
        assert.ok(dest.startsWith(backup + path.sep));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        return dest;
      };
      for (const { file, before } of changes) writeAtomicFile(target(file), before);
      for (const { file, before, text } of changes) {
        assert.ok(read(file) === before, '文件已变化 ' + file);
        writeAtomicFile(file, text);
        undo.push(() => { if (read(file) === text) writeAtomicFile(file, before); });
        assert.ok(read(file) === text);
      }
      for (const lab of archives) {
        const dest = target(lab);
        fs.renameSync(checked(root, path.relative(root, lab)), dest);
        undo.push(() => fs.renameSync(dest, lab));
      }
      for (const grant of grants) grant.allow();
    }
  } catch (error) {
    for (const restore of undo.reverse()) {
      try { restore(); } catch (failure) { console.error('请从备份还原', failure); }
    }
    throw error;
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const apply = args[0] === '--apply';
  if (apply) args.shift();
  if (!args.length) throw new Error('请提供书库根目录，默认仅预览，--apply 才会写入');
  migrate(args, apply);
}
