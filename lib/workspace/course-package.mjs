import { checkedComponents } from './interactive.ts';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { packEntries, unpackEntries, relPath, sha256, MAX_BYTES } from './package-archive.mjs';
import { switchDirectory } from './directory-transfer.ts';
import { writeAtomicFile } from './atomic-file.ts';
import { isSubjectBusy } from './course-busy.ts';

import { buildSubject, hasActiveCoachSession } from './library.ts';
import { readYaml } from './library-files.ts';
import { parseYaml } from '../core/yaml.ts';
import { checkPoolKinds } from '../core/questions.ts';
import { courseSlugOccupied, isNewCourseSlug } from './paths.ts';
import { emptyProgress } from './progress.ts';
import { formatProgressYaml } from './progress-format.ts';
import { RevisionError } from './revision-error.ts';
import { localImageReferences } from '../core/image-references.ts';
import { removeTreeSync } from './fs-remove.mjs';
import { buildPortableUsageLedger } from './usage-ledger.ts';

const FORMAT = 1;
const ROOT_FILES = new Set([
  'subject.yaml', 'curriculum.yaml',
  'GLOSSARY.md', 'MISSION.md', 'RESOURCES.md',
  'cover-motif.svg', 'cover-preference.json',
]);
const BACKUP_FILES = new Set(['course-settings.json', 'qa-settings.json', 'progress.yaml', 'misconceptions.yaml', 'MEMORY.yaml']);
const COVER_ASSET_FILES = ['assets/cover-motif.svg', 'assets/cover-custom.webp', 'assets/cover-custom.png', 'assets/cover-custom.jpg'];

function fail(message) { throw new RevisionError(400, 'body-invalid', message); }
function safeSlug(value) {
  if (!isNewCourseSlug(value)) fail('科目 slug 不合法。');
  return value;
}
function walk(root, relative = '') {
  const dir = path.join(root, relative);
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat) return [];
  if (!stat.isDirectory()) fail('课程包来源不是普通目录：' + relative);
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) fail(`拒绝符号链接：${rel}`);
    if (entry.isDirectory()) out.push(...walk(root, rel));
    else if (entry.isFile()) out.push(rel);
    else fail(`无法处理的文件类型：${rel}`);
  }
  return out;
}
function readExportFile(root, rel) {
  let file = root;
  const parts = relPath(rel).split('/');
  for (const [index, part] of parts.entries()) {
    file = path.join(file, part);
    const stat = fs.lstatSync(file);
    if (index === parts.length - 1 ? !stat.isFile() : !stat.isDirectory()) fail('课程包来源不能使用链接或特殊文件：' + rel);
  }
  return fs.readFileSync(file);
}

function referencedAssets(subjectDir, lessonFiles) {
  const result = new Set();
  for (const rel of lessonFiles) {
    const text = readExportFile(subjectDir, rel).toString('utf8');
    for (const resolved of localImageReferences(text, rel)) {
      if (/^assets\/.*\.(?:png|jpe?g|webp|svg|gif)$/i.test(resolved)) result.add(resolved);
    }
  }
  return result;
}
function parseSubjectName(yamlText, fallback) {
  const match = /^\s*name\s*:\s*(.+)$/m.exec(String(yamlText || ''));
  if (!match) return fallback;
  return match[1].trim().replace(/^["']|["']$/g, '').trim() || fallback;
}
function collectFiles(subjectDir, mode, includeReferences) {
  const all = [];
  for (const name of ROOT_FILES) if (fs.existsSync(path.join(subjectDir, name))) all.push(name);
  if (mode === 'backup') for (const name of BACKUP_FILES) if (fs.existsSync(path.join(subjectDir, name))) all.push(name);
  for (const rel of COVER_ASSET_FILES) if (fs.existsSync(path.join(subjectDir, rel))) all.push(rel);
  const lessons = walk(subjectDir, 'lessons').filter(file => mode === 'share'
    ? /^lessons\/\d{4}-[^/]+\.(?:md|quiz\.json|interactive\.json)$/.test(file)
    : /\.(?:md|quiz\.json|interactive\.json)$/.test(file));
  all.push(...lessons);
  if (fs.existsSync(path.join(subjectDir, 'supplements'))) {
    const suppFiles = walk(subjectDir, 'supplements').filter(file => {
      if (mode === 'backup') return true;
      const match = /^supplements\/(extra-[a-f0-9]{32})\/(.+)$/.exec(file);
      if (!match) return false;
      const [, id, rest] = match;
      if (!fs.existsSync(path.join(subjectDir, 'supplements', id, 'lesson.json'))) return false;
      return ['lesson.json', 'lessons/0001-' + id + '.md', 'lessons/0001-' + id + '.quiz.json', 'lessons/0001-' + id + '.interactive.json'].includes(rest);
    });
    all.push(...suppFiles);
  }
  if (includeReferences && fs.existsSync(path.join(subjectDir, 'reference'))) {
    all.push(...walk(subjectDir, 'reference').filter(file => mode === 'backup' || !file.includes('/.')));
  }
  const mdForAssets = all.filter(file => /\.(md|html?)$/i.test(file) && !file.includes('/.revisions/'));
  for (const asset of referencedAssets(subjectDir, mdForAssets)) if (fs.existsSync(path.join(subjectDir, asset))) all.push(asset);
  if (mode === 'backup') {
    for (const dir of ['attempts', 'annotations', 'learning-records']) if (fs.existsSync(path.join(subjectDir, dir))) all.push(...walk(subjectDir, dir));
  }
  return [...new Set(all)].map(relPath).sort();
}

function checkCourseComponents(files) {
  for (const [rel, data] of files) {
    if (!/^(?:supplements\/[^/]+\/)?lessons\/[^/]+\.(md|interactive\.json)$/.test(rel)) continue;
    if (rel.endsWith('.md')) {
      const bundle = files.get(rel.slice(0, -3) + '.interactive.json');
      checkedComponents(data.toString('utf8'), bundle?.toString('utf8') ?? '');
    } else if (!files.has(rel.slice(0, -'.interactive.json'.length) + '.md')) fail('交互资源缺少课件 ' + rel);
  }
}

export function exportCourseBuffer({ subjectDir, mode = 'share', includeReferences = mode === 'backup' }) {
  subjectDir = path.resolve(subjectDir);
  if (!fs.lstatSync(subjectDir).isDirectory()) fail('科目目录不存在。');
  if (!['share', 'backup'].includes(mode)) fail('导出模式只能是 share 或 backup。');
  const slug = safeSlug(path.basename(subjectDir));
  if (hasActiveCoachSession(subjectDir) && !readYaml(path.join(subjectDir, 'curriculum.yaml')).nodes?.length) {
    fail('课程还在规划中，请生成大纲后再导出。');
  }
  const files = collectFiles(subjectDir, mode, includeReferences);
  const entries = [];
  let total = 0;
  const manifestFiles = [];
  for (const rel of files) {
    let data = readExportFile(subjectDir, rel);
    if (mode === 'share' && /^supplements\/[^/]+\/lesson\.json$/.test(rel)) {
      const { id, title, objective, created } = JSON.parse(data.toString('utf8'));
      if (id !== rel.split('/')[1] || typeof title !== 'string' || typeof objective !== 'string') fail('补课信息无效。');
      data = Buffer.from(JSON.stringify({ id, title, objective, created: Number.isFinite(created) ? created : undefined }));
    }
    total += data.length;
    if (total > MAX_BYTES) fail('课程包超过 512 MiB 限制。');
    entries.push([`subject/${rel}`, data]);
    manifestFiles.push({ path: rel, bytes: data.length, sha256: sha256(data) });
  }
  if (mode === 'backup') {
    const ledgerJson = buildPortableUsageLedger(subjectDir);
    if (ledgerJson) {
      const data = Buffer.from(ledgerJson, 'utf8');
      total += data.length;
      if (total > MAX_BYTES) fail('课程包超过 512 MiB 限制。');
      const rel = '.stage/usage-ledger.json';
      entries.push([`subject/${rel}`, data]);
      manifestFiles.push({ path: rel, bytes: data.length, sha256: sha256(data) });
    }
  }
  checkCourseComponents(new Map(entries.map(([key, value]) => [key.slice('subject/'.length), value])));
  const subjectYaml = entries.find(([name]) => name === 'subject/subject.yaml')?.[1].toString('utf8') || '';
  const name = parseSubjectName(subjectYaml, slug);
  const lessonsCount = files.filter(f => f.startsWith('lessons/') && f.endsWith('.md')).length;
  const manifest = {
    format: FORMAT,
    kind: 'marmuse-course',
    slug,
    name,
    mode,
    includeReferences: !!includeReferences,
    lessonsCount,
    totalBytes: total,
    exportedAt: new Date().toISOString(),
    files: manifestFiles,
  };
  entries.unshift(['manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n')]);
  const archive = packEntries(entries);
  return { slug, name, mode, files: manifestFiles.length, bytes: archive.length, archive, manifest };
}

export function exportCourse({ subjectDir, output, mode = 'share', includeReferences = mode === 'backup' }) {
  const result = exportCourseBuffer({ subjectDir, mode, includeReferences });
  const resolvedOut = path.resolve(output);
  writeAtomicFile(resolvedOut, result.archive, 0o600);
  return { output: resolvedOut, slug: result.slug, mode: result.mode, files: result.files, bytes: result.bytes, manifest: result.manifest };
}

function archived(workspace, slug) {
  return !!fs.lstatSync(path.resolve(workspace, '.learning', 'archive', slug), { throwIfNoEntry: false });
}

function checkDestination(workspace, slug, mode) {
  for (const subdir of ['', 'subjects', 'archive', ...(mode === 'replace' ? ['.trash'] : [])]) {
    const entry = fs.lstatSync(path.resolve(workspace, '.learning', subdir), { throwIfNoEntry: false });
    if (entry && !entry.isDirectory()) throw new RevisionError(400, 'path-invalid', '导入目标必须是普通目录。');
  }
  if (archived(workspace, slug)) throw new RevisionError(409, 'name-conflict', '归档区已有该课程标识，请另存为新课程。');
  const stat = fs.lstatSync(path.resolve(workspace, '.learning', 'subjects', slug), { throwIfNoEntry: false });
  if (mode === 'replace' && stat?.isDirectory() && isSubjectBusy(path.resolve(workspace, '.learning', 'subjects', slug))) {
    throw new RevisionError(409, 'operation-id-conflict', '目标课程正在制作课件或修订中，请完成后再覆盖导入。');
  }
  if (mode === 'replace' ? !stat?.isDirectory() : !!stat) {
    throw new RevisionError(409, 'name-conflict', '目标课程状态已变化，请刷新后重新选择。');
  }
}

function validateLessonQuiz(data, rel) {
  let pool;
  try { pool = JSON.parse(data.toString('utf8')); } catch { fail(rel + ' 题库 JSON 无效。'); }
  if (!pool || typeof pool !== 'object' || Array.isArray(pool)
    || Object.values(pool).some(group => !Array.isArray(group) || !group.length)) fail(rel + ' 题库结构无效。');
  const [issue] = checkPoolKinds(pool);
  if (issue) fail(rel + ' 第 ' + (issue.index + 1) + ' 题：' + issue.message);
}

function nextAvailableSlug(workspace, baseSlug) {
  let candidate = baseSlug;
  if (!courseSlugOccupied(workspace, candidate)) return candidate;
  for (let n = 2; n < 1000; n += 1) {
    candidate = `${baseSlug}-${n}`;
    if (!courseSlugOccupied(workspace, candidate)) return candidate;
  }
  return `${baseSlug}-${crypto.randomUUID().slice(0, 6)}`;
}

function validatePackage(buffer) {
  const entries = unpackEntries(buffer);
  const manifestRaw = entries.get('manifest.json');
  if (!manifestRaw) fail('缺少 manifest.json，不是有效的栖白课程包。');
  let manifest;
  try { manifest = JSON.parse(manifestRaw.toString('utf8')); } catch { fail('manifest.json 不是有效 JSON。'); }
  if (manifest?.format !== FORMAT || manifest?.kind !== 'marmuse-course' || !Array.isArray(manifest.files)) {
    fail('课程包格式不受支持。');
  }
  const slug = safeSlug(manifest.slug);
  const files = new Map();
  for (const item of manifest.files) {
    if (!item || typeof item.path !== 'string' || !Number.isSafeInteger(item.bytes) || typeof item.sha256 !== 'string') fail('manifest 文件项无效。');
    const rel = relPath(item.path);
    if (files.has(rel)) fail('manifest 文件重复：' + rel);
    const data = entries.get('subject/' + rel);
    if (!data) fail('manifest 文件缺失：' + rel);
    if (data.length !== item.bytes || sha256(data) !== item.sha256) fail('文件校验失败：' + rel);
    if (/^(?:supplements\/[^/]+\/)?lessons\/[^/]+\.quiz\.json$/.test(rel)) validateLessonQuiz(data, rel);
    files.set(rel, data);
  }
  if (entries.size !== files.size + 1) fail('包内存在未声明文件。');
  const subjectEntry = entries.get('subject/subject.yaml');
  const curriculumEntry = entries.get('subject/curriculum.yaml');
  if (!subjectEntry || !curriculumEntry) fail('课程包缺少 subject.yaml 或 curriculum.yaml。');
  try {
    const meta = parseYaml(subjectEntry.toString('utf8'));
    const outline = parseYaml(curriculumEntry.toString('utf8'));
    if ([...files.keys()].some(file => /^lab\//i.test(file))
      || (Array.isArray(outline.nodes) && outline.nodes.some(node => Object.hasOwn(node, 'kind')))) {
      fail('课程包包含已退役的课型或外部任务材料，请先迁移原书库再导出。');
    }
    if (Object.hasOwn(meta, 'course_mode') || Object.hasOwn(outline, 'mode')) {
      fail('课程包使用已退役的课程模式，请先升级原课程。');
    }
  } catch (error) {
    if (error instanceof RevisionError) throw error;
    fail('课程包的科目信息或大纲格式无效。');
  }
  checkCourseComponents(files);
  return { manifest, files, slug, subjectEntry };
}

export function inspectCourseBuffer(rawBuffer, workspace = '') {
  const { manifest, slug, subjectEntry } = validatePackage(rawBuffer);
  const name = (typeof manifest.name === 'string' && manifest.name.trim())
    ? manifest.name.trim()
    : parseSubjectName(subjectEntry ? subjectEntry.toString('utf8') : '', slug);
  const lessonsCount = Number.isSafeInteger(manifest.lessonsCount)
    ? manifest.lessonsCount
    : manifest.files.filter(f => typeof f?.path === 'string' && f.path.startsWith('lessons/') && f.path.endsWith('.md')).length;
  const refCount = manifest.files.filter(f => typeof f?.path === 'string' && f.path.startsWith('reference/') && !f.path.endsWith('/.learner-manifest.json')).length;
  const totalBytes = manifest.files.reduce((sum, f) => sum + (Number.isSafeInteger(f?.bytes) ? f.bytes : 0), 0);
  const archivedConflict = !!workspace && archived(workspace, slug);
  const existsInWorkspace = !!workspace && courseSlugOccupied(workspace, slug);
  const suggestedSlug = workspace ? nextAvailableSlug(workspace, slug) : slug;
  return {
    slug,
    name,
    mode: manifest.mode === 'backup' ? 'backup' : 'share',
    exportedAt: typeof manifest.exportedAt === 'string' ? manifest.exportedAt : '',
    filesCount: manifest.files.length,
    lessonsCount,
    refCount,
    totalBytes,
    existsInWorkspace,
    archivedConflict,
    suggestedSlug,
    manifest,
  };
}

// 预览、命令行与页面安装共用同一验证器。跨监听暂停窗口只传经过核对的文件集合。
export function prepareCourseImport({ buffer, workspace, slug, mode = 'new' }) {
  if (!['new', 'replace'].includes(mode)) fail('安装模式只能是 new 或 replace。');
  const { slug: packageSlug, files } = validatePackage(buffer);
  const targetSlug = safeSlug(slug || packageSlug);
  const root = path.resolve(workspace, '.learning', 'subjects');
  const target = path.join(root, targetSlug);
  checkDestination(workspace, targetSlug, mode);
  return {
    target, mode,
    install: () => installVerified({ workspace, root, target, targetSlug, packageSlug, mode, files }),
  };
}

export function installCourseBuffer(options) {
  return prepareCourseImport(options).install();
}

function installVerified({ workspace, root, target, targetSlug, packageSlug, mode, files }) {
  checkDestination(workspace, targetSlug, mode);
  fs.mkdirSync(root, { recursive: true });
  const stage = fs.mkdtempSync(path.join(root, '.import-'));
  try {
    for (const [rel, data] of files) {
      const dest = path.join(stage, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, data, { flag: 'wx' });
    }
    const subjectYamlPath = path.join(stage, 'subject.yaml');
    // 另存为新 slug 时同步改写 subject.yaml 的 slug 字段，确保与目录名一致
    let subjectYamlText = fs.readFileSync(subjectYamlPath, 'utf8');
    const installedName = parseSubjectName(subjectYamlText, targetSlug);
    if (targetSlug !== packageSlug) {
      subjectYamlText = subjectYamlText.replace(/^(\s*slug\s*:\s*).+$/m, `$1"${targetSlug}"`);
      fs.writeFileSync(subjectYamlPath, subjectYamlText, 'utf8');
    }
    // 分享包可能不含 progress.yaml，补一份空骨架避免阅读端读取缺文件
    const progressPath = path.join(stage, 'progress.yaml');
    if (!fs.existsSync(progressPath)) {
      fs.writeFileSync(progressPath, formatProgressYaml(emptyProgress()), { flag: 'wx' });
    }
    // 以阅读端的实际解析规则检查暂存副本。失败时目标目录尚未移动。
    try {
      const course = buildSubject(stage, targetSlug, workspace, true);
      if (course.slug !== targetSlug) fail('课程标识与目标目录不一致。');
      if (mode === 'replace' && !course.nodes.length) {
        const original = readYaml(path.join(target, 'curriculum.yaml'));
        if (original.nodes?.length) fail('空大纲不能覆盖已有课节的课程。');
      }
    } catch (error) {
      fail('课程包无法读取，原课程未改动。' + (error instanceof Error ? error.message.replaceAll(stage, '课程包') : ''));
    }
    checkDestination(workspace, targetSlug, mode);
    let backup = null;
    if (mode === 'replace') {
      const trashRoot = path.resolve(workspace, '.learning', '.trash');
      fs.mkdirSync(trashRoot, { recursive: true });
      backup = path.join(trashRoot, targetSlug + '-before-import-' + crypto.randomUUID() + '.bak');
    }
    switchDirectory(stage, target, backup, () => {
      const installed = buildSubject(target, targetSlug, workspace, true);
      if (installed.slug !== targetSlug) fail('导入后科目标识不一致，已撤回。');
    });
    if (backup) {
      try { removeTreeSync(backup); }
      catch { console.warn('Marmuse：旧课程备份仍在回收区，请核对后处理。'); }
    }
    return { target, slug: targetSlug, name: installedName, mode, files: files.size };
  } finally {
    try { removeTreeSync(stage); } catch { /* 原课程备份不在暂存目录内 */ }
  }
}

export function installCourse({ archive, workspace, slug, mode = 'new' }) {
  return installCourseBuffer({ buffer: fs.readFileSync(archive), workspace, slug, mode });
}

export function inspectCourse(archive) {
  return inspectCourseBuffer(fs.readFileSync(archive)).manifest;
}
