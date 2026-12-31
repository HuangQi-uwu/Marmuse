// 只校验可以从实现推导的事实。操作体验与模型回答仍需浏览器和真实会话复核。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { KEY_ACTIONS, keyLabel } from '../../client/src/key-bindings.js';
import { RAIL_ITEMS } from '../../client/src/rail-config.js';
import { QA_HINT_OPTIONS, QA_WEB_OPTIONS } from '../../client/src/qa-options.js';
import { QA_DEFAULTS_FILE, QA_SETTINGS_FILE, QA_HINT_MODES, QA_WEB_MODES } from '../../lib/core/qa-settings.ts';
import { READER_ROUTES, COURSE_ACTIONS } from '../../lib/core/contracts.ts';
import { STUDY_TOOL_NAMES, QA_TOOL_NAMES } from '../../lib/tools/index.ts';
import { exportCourseBuffer } from '../../lib/workspace/course-package.mjs';
import { MAX_BYTES, MAX_FILES } from '../../lib/workspace/package-archive.mjs';

const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const guide = read('docs/使用/使用说明.md');
const diagram = read('docs/设计/设置与快捷键流程.svg');
const code = text => '`' + text + '`';

function table(doc, heading) {
  const lines = doc.split('\n');
  const start = lines.findIndex(line => line.startsWith('| ' + heading + ' |'));
  assert.ok(start >= 0, '缺少文档表格 ' + heading);
  const rows = [];
  for (const line of lines.slice(start + 2)) {
    if (!line.startsWith('|')) break;
    rows.push(line.split('|').slice(1, -1).map(cell => cell.trim()));
  }
  assert.ok(rows.length, '空表格 ' + heading);
  return rows;
}

test('使用说明与设置导航的分组、页面一致', () => {
  const settings = read('client/src/settings.js');
  const groups = settings.matchAll(/h\('div\.mm-settings__group',\s*null,\s*h\('b',\s*null,\s*'([^']+)'\)((?:,\s*nav\([^)]+\))+)/g);
  const pages = Array.from(groups, ([, name, body]) => [
    name, [...body.matchAll(/nav\('[^']+',\s*'([^']+)'/g)].map(m => m[1]).join('、'),
  ]);
  assert.deepEqual(table(guide, '设置分组'), pages);
  assert.ok(!diagram.includes('>科目记忆</text>'), '科目是学习记忆页内的范围');
});

test('使用说明与流程图采用阅读端实际默认键位', () => {
  assert.deepEqual(table(guide, '操作 | 默认键位').map(row => row.slice(0, 2)),
    KEY_ACTIONS.map(([, label, key]) => [label, code(keyLabel(key))]));
  const labels = [...diagram.matchAll(/<text\b[^>]*>([^<]+)<\/text>/g)].map(m => m[1].trim());
  for (const item of RAIL_ITEMS.filter(item => item.id.startsWith('rail'))) {
    const i = labels.indexOf(item.label);
    assert.ok(i >= 0, item.label);
    assert.equal(labels[i + 1], keyLabel(item.key), item.label);
  }
  const width = read('client/src/panes.js').match(/right:\s*\{[^}]*fallback:\s*(\d+)/);
  assert.ok(width && labels.includes(width[1] + ' px'), '右栏默认宽度');
});

test('答疑选项与核心枚举一致，使用说明、文件归属与规格列出两级设置', () => {
  assert.deepEqual(QA_HINT_OPTIONS.map(([id]) => id), QA_HINT_MODES);
  assert.deepEqual(QA_WEB_OPTIONS.map(([id]) => id), QA_WEB_MODES);
  assert.deepEqual(table(guide, '答疑选项').map(row => row[0]),
    [...QA_HINT_OPTIONS, ...QA_WEB_OPTIONS].map(([, label]) => label));
  for (const doc of [guide, read('docs/规范/文件归属.md'), read('docs/设计/目标态规格.md')]) {
    for (const file of [QA_DEFAULTS_FILE, QA_SETTINGS_FILE]) assert.ok(doc.includes(file), file);
  }
});

test('角色表和技能设计逐项覆盖当前技能，调用目录只列模型可加载项', () => {
  const root = new URL('../../preset/skills/', import.meta.url);
  const skills = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort();
  const names = text => [...text.matchAll(/`([a-z-]+)`/g)].map(m => m[1]);
  assert.deepEqual(table(guide, '类型 | 技能').flatMap(row => names(row[1])).sort(), skills);
  const design = read('docs/设计/技能体系设计说明.md');
  assert.doesNotMatch(design, /\r/);
  assert.deepEqual([...design.matchAll(/^#### \d+\. `([a-z-]+)`/gm)].map(m => m[1]).sort(), skills);
  const exposed = skills.filter(name => !/^disable-model-invocation:\s*true$/m.test(read('preset/skills/' + name + '/SKILL.md')));
  const flow = read('docs/设计/Agent调用与Skill注入流程.md');
  const catalog = flow.split('\n').find(line => line.startsWith('学习模式公开'));
  assert.ok(catalog);
  assert.deepEqual([...catalog.matchAll(/\.\.\/\.\.\/preset\/skills\/([^/]+)\/SKILL.md/g)].map(m => m[1]).sort(), exposed);
  assert.ok(flow.includes('技能目录 · ' + exposed.length + ' 份'));
  for (const preset of ['learning', 'qa']) {
    assert.match(read('preset/' + preset + '/agent.cordis.yml'), /^\s*includeDefaultRoots:\s*false$/m);
  }
});

test('课程包指南的导出表与实际分享、备份清单逐行一致', t => {
  const dir = mkdtempSync(join(tmpdir(), 'marmuse-docs-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const subjectDir = join(dir, 'demo');
  const samples = ['lessons/0001-intro.md', 'reference/text.md', 'lab/task.md', 'lab/solutions/answer.md',
    'progress.yaml', 'attempts/a.json', 'annotations/a.json', 'learning-records/a.md', QA_SETTINGS_FILE, 'learning-memory.json'];
  for (const file of samples) {
    const path = join(subjectDir, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '{}');
  }
  const modes = ['share', 'backup'].map(mode => new Set(
    exportCourseBuffer({ subjectDir, mode }).manifest.files.map(file => file.path)));
  const expected = samples.map(file => [code(file.slice(0, file.lastIndexOf('/') + 1) || file),
    ...modes.map(files => files.has(file) ? '包含' : '不含')]);
  assert.deepEqual(table(read('docs/使用/课程包.md'), '文件或目录'), expected);
});

test('课程包上传、解包与文件数上限和指南一致', () => {
  const doc = read('docs/使用/课程包.md');
  const line = doc.split('\n').find(s => s.includes('阅读端上传上限'));
  const limits = line?.match(/\d+ (?:MiB|个)/g);
  assert.equal(limits?.[1], MAX_BYTES / 1024 ** 2 + ' MiB');
  assert.equal(limits?.[2], MAX_FILES + ' 个');
  for (const [file, name, unit] of [
    ['client/src/course-package-ui.js', 'PACKAGE_MAX_BYTES', ' MiB'],
    ['lib/routes/course-package.ts', 'PACKAGE_UPLOAD_MAX_BYTES', ' MiB'],
  ]) {
    const declaration = read(file).split('\n').find(line => line.startsWith('const ' + name + ' = '));
    assert.ok(declaration, name);
    const parts = declaration.split('=')[1].replace(/[;_]/g, '').split('*').map(Number);
    const value = parts.reduce((a, b) => a * b) / (unit === ' MiB' ? 1024 ** 2 : 1);
    assert.equal(limits?.[0], value + unit, file);
  }
});

test('功能入口的请求路径、方法与课程动作以阅读端契约为准', () => {
  const doc = read('docs/规范/工程约束.md');
  const routes = table(doc, '功能 | 路由键');
  const keys = ['workspace', 'qa', 'qaAuthorize', 'qaSettings', 'repair', 'revision', 'coursePackage', 'events'];
  assert.deepEqual(routes.map(row => row.slice(1)), keys.map(key => {
    const { path, methods } = READER_ROUTES[key];
    return [code(key), code(path), methods.join('、')];
  }));
  assert.deepEqual(table(doc, '课程动作').map(row => row[0]), COURSE_ACTIONS.map(code));
});

test('README 与安装指南的环境要求和代码相符', () => {
  const { engines } = JSON.parse(read('package.json'));
  const major = engines.node.match(/^>=(\d+)/)[1];
  assert.ok(read('README.md').includes('Node.js ' + major + ' 或更高版本'));
  const install = read('docs/使用/安装.md');
  const minimum = read('hosts/dsh/server/dsh-plugin.ts').match(/原生插件接口（需要 ([^+]+)\+）/)[1];
  assert.ok(install.includes(code(minimum) + ' 及以上'), minimum);
});

test('指南列出的校验工具和答疑工具与预设注册表一致', () => {
  const tools = text => [...text.matchAll(/`(marmuse_\w+)`/g)].map(m => m[1]);
  const validators = table(guide, '层级 | 工具 / 命令').flatMap(row => tools(row[1]));
  assert.deepEqual(validators.sort(), STUDY_TOOL_NAMES.filter(name => name.startsWith('marmuse_validate_')).sort());
  const known = new Set([...STUDY_TOOL_NAMES, ...QA_TOOL_NAMES]);
  for (const tool of tools(guide)) assert.ok(known.has(tool), tool);
  for (const tool of QA_TOOL_NAMES) assert.ok(guide.includes(code(tool)), tool);
});
