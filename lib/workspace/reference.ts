import { isDirectory, readTextIfPresent } from './read-files.ts';
/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 服务端数据层 —— reference/ 目录的清单、版本号、读取与写入

   `reference/` 是**人机共写**的目录：资料收集角色把本地教材、速查页转进来，
   学生也可以从阅读端直接放自己手上的讲义。两边同放一处，所以：

     · 来源标记：带 `source: learner` front matter 的 Markdown 算学生放的，其余一律算
       agent 收的——日后要能分清哪份是模型产物、哪份是人放的；
     · 并发保护：客户端写之前先报它看到的版本号（payload 里的 reference_version），
       对不上就 409 拒绝并重读当前清单，绝不覆盖别人的改动（目标态规格 §4.3）；
     · 幂等：同一个 operationId 重放只回放上次的响应，不写第二遍（双击与超时重试）。

   清单、版本号、读取、写入四件事必须共用同一套「什么算一条资料」的规则——版本号是写入
   时的栅栏，清单与它不同源就会出现「明明没人动过却报冲突」。所以规则都收在本模块里，
   `lib/workspace/library.ts` 只负责把清单与版本号挂进 payload（它 import 本模块；反过来会成环）。
   ───────────────────────────────────────────────────────────────────────── */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { subjectDirOf, isWithin, isWithinReal, realPathOf } from './paths.ts';
import type { ROUTE_ERROR_CODES } from '../core/envelope.ts';
import { parseFrontMatter, fileNameStem, quoteScalar, quotedScalar, cleanNoteText, NOTE_MAX } from './reference-format.ts';
import { refusal, type ReferenceRefusal, type ReferenceEntry } from './reference-errors.ts';
import {
  toPosix, stemOf, toIso, COLLISION_MAX, readLearnerManifest, writeLearnerManifest, stageReferenceFiles,
  type LearnerManifest, type UploadReferenceFile,
} from './reference-files.ts';
export { stageReferenceFiles, REFERENCE_FILE_MAX_BYTES, REFERENCE_BATCH_MAX_BYTES, REFERENCE_BATCH_MAX_FILES, REFERENCE_UPLOAD_EXTS } from './reference-files.ts';
export type { UploadReferenceFile } from './reference-files.ts';
export type { ReferenceRefusal, ReferenceEntry } from './reference-errors.ts';

// 幂等与版本号校验共用纯函数（见 lib/core/fence.ts）。
// 台账实例仍是本模块自己的：reference/ 的指纹是「科目+标题+正文」，attempts/ 的是「节点+一次作答」，
// 共用一个 Map 会让两份台账互相挤掉（上限是共享的），幂等反而在最需要它的时候失效。
import { IdempotencyLedger, checkOperationId, fingerprintOf, OPERATION_ID_MAX } from '../core/fence.ts';
// 清单排序的判据同理住在纯函数域：`sorted()` 按码位、JS 的 `<` 按 UTF-16 码元，增补平面字符会分叉。
// `lib/workspace/library.ts` 走的也是这一份，同一份清单在两处排出来的顺序必须逐字相同。
import { cmpCodePoints } from '../core/format.ts';
import type { Stats } from 'node:fs';

/* ── 常量 ──────────────────────────────────────────────────────────────── */

/** 目录名跳过：__pycache__ 是本仓库 Python 侧的产物，混进清单只会让人误以为是一份资料。 */
const SKIP_DIRS = new Set(['__pycache__']);

/** 支持内联图片预览的扩展名。 */
const IMAGE_PREVIEW_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg']);

/** 能当文本读出来的扩展名；PDF/Office 之类二进制在 payload 里列出，但读不到正文。 */
const TEXT_EXTS = new Set([
  '.md', '.markdown', '.txt', '.text', '.json', '.yaml', '.yml', '.csv', '.tsv', '.html', '.htm',
  '.tex', '.py', '.js', '.ts', '.c', '.cpp', '.java', '.rs',
]);

/** 按来源标记解析 front matter 的扩展名（只有 Markdown 会带 front matter）。 */
const MARKDOWN_EXTS = new Set(['.md', '.markdown']);

/** 标题上限：一个标题不该是一段话，界面上也放不下；超了让人自己拆短。 */
const TITLE_MAX = 120;


/** 写入成功：entry 是刚落的那一份，reference/version 是写完之后重读的清单（下一个 expectedVersion）。 */
export interface ReferenceSuccess {
  ok: true;
  entry: ReferenceEntry;
  entries?: ReferenceEntry[];
  reference: ReferenceEntry[];
  version: string;
}

export interface ReferenceMutationSuccess {
  ok: true;
  reference: ReferenceEntry[];
  version: string;
  entry?: ReferenceEntry;
}

export type MutationResult = ReferenceMutationSuccess | ReferenceRefusal;
export type WriteResult = ReferenceSuccess | ReferenceRefusal;

/** 一次遍历里走到的文件：相对 reference/ 的路径 + stat（版本号与条目都从它俩算）。 */
interface WalkedFile {
  rel: string;
  stat: Stats;
}

/**
 * 幂等台账：operationId → { fingerprint, response }。**只在内存里**，
 * 只防同一个宿主进程内的双击与重试；宿主重启后台账就没了——所以
 * operationId 也写进了文件的 front matter，留给以后做持久幂等（或人工对账）用。
 */
const LEDGER = new IdempotencyLedger<WriteResult>();

/* ── 路径 ──────────────────────────────────────────────────────────────── */

/** 目录里的名字要不要跳过：隐藏文件与 __pycache__ 都不是资料。 */
function isSkippedName(name: string): boolean {
  return name.startsWith('.') || SKIP_DIRS.has(name);
}

/* ── 清单与版本号 ──────────────────────────────────────────────────────── */

/**
 * 一棵 reference/ 下的全部文件，按相对路径的**码位**序（版本号与 payload 都用这个顺序）。
 * 目录不存在返回空数组；断链、读不动的条目跳过——缺一个文件不该让整份 payload 崩掉。
 * realBoundary 是**科目目录**已解过符号链接的真实路径：解出来跑到科目外面的条目一律不收，
 * 否则清单会列出一份读不到（或不该读）的资料，版本号也会跟着一起抖。
 */
function walkReference(root: string, realBoundary: string | null, prefix = '', out: WalkedFile[] = [], depth = 0): WalkedFile[] {
  if (depth > 32) return out; // 目录树深得离谱时主动截断，不做无限递归
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries.sort((a, b) => cmpCodePoints(a.name, b.name))) {
    if (isSkippedName(entry.name)) continue;
    const full = path.join(root, entry.name);
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    let stat;
    try {
      stat = fs.statSync(full); // 跟随符号链接，与 `lib/workspace/library.ts` 的 collectFileNames 一致
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      // 指向目录的符号链接**不进**：跟着走会成环（同一个文件被列 32 遍、payload 无谓膨胀），
      // 也可能指到 reference/ 外面去。
      if (!entry.isSymbolicLink()) walkReference(full, realBoundary, rel, out, depth + 1);
    } else if (stat.isFile()) {
      // 指向文件的链接跟随，但解出来必须还在科目目录里（目标态规格 §4.3：路径越界一律拒绝）
      if (isWithinReal(realBoundary, full)) out.push({ rel, stat });
    }
  }
  return out;
}

/** 一条文件 → payload 条目。 */
function entryFor(dir: string, rel: string, stat: Stats, snapshot?: string, manifest?: LearnerManifest): ReferenceEntry {
  const name = path.posix.basename(rel);
  const ext = path.posix.extname(name);
  // 带 `source: learner` front matter 的 Markdown 或登记在隐藏索引中的导入文件均标记为「我加的」；
  // 原文件本身一字节不改，其余归为资料收集角色产物。
  const front = MARKDOWN_EXTS.has(ext.toLowerCase()) ? parseFrontMatter(snapshot ?? readTextIfPresent(path.join(dir, rel)) ?? '') : null;
  const frontLearner = front !== null && front.get('source') === 'learner';
  const manifestHit = manifest?.get(rel) ?? null;
  const learner = frontLearner || manifestHit !== null;
  const note = manifestHit?.note || '';
  return {
    path: rel,
    name,
    title: frontLearner && front.get('title') ? front.get('title')! : stemOf(name),
    ext,
    bytes: stat.size,
    source: learner ? 'learner' : 'agent',
    added_at: frontLearner ? (front.get('added_at') || '') : (manifestHit?.added_at || ''),
    ...(note ? { note } : {}),
  };
}

/**
 * 条目清单（path + size + mtime）算出来的稳定字符串：写入时的并发栅栏。
 * 空目录也有版本号（空清单的哈希）：**不能**给空串——那样第一次写入就没法带期望版本。
 */
function versionOf(files: WalkedFile[]): string {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(`${file.rel}\u0000${file.stat.size}\u0000${Math.round(file.stat.mtimeMs)}\n`);
  }
  return hash.digest('hex').slice(0, 16);
}

/** 清单与版本号共用一次遍历：两者必然同源，否则会出现「没人动过却报冲突」。
    realBoundary 是科目目录已解过符号链接的真实路径，越界的条目在遍历里就被丢掉。 */
function listReferenceDir(dir: string, realBoundary: string | null): { entries: ReferenceEntry[]; version: string } {
  const files = walkReference(dir, realBoundary);
  const manifest = files.length ? readLearnerManifest(dir) : undefined;
  return { entries: files.map((file) => entryFor(dir, file.rel, file.stat, undefined, manifest)), version: versionOf(files) };
}

/** 一次性拿到清单与版本号（同一次遍历，两者必然同源）。传的是**科目目录**，不是 reference/。 */
export function listReference({ subjectDir }: { subjectDir?: unknown }): { entries: ReferenceEntry[]; version: string } {
  const hasSubject = typeof subjectDir === 'string' && subjectDir !== '';
  const root = hasSubject ? path.join(subjectDir, 'reference') : '';
  return listReferenceDir(root, hasSubject ? realPathOf(subjectDir) : '');
}

/** 现有条目的版本号：以条目清单（路径 + 大小 + mtime）算出来的稳定字符串。 */
export function referenceVersion({ workspace, subject }: { workspace?: unknown; subject?: unknown } = {}): string {
  const dir = subjectDirOf(workspace, subject);
  if (dir === null) return '';
  return listReferenceDir(path.join(dir, 'reference'), realPathOf(dir)).version;
}

/* ── 读取 ──────────────────────────────────────────────────────────────── */

/**
 * 读取一份参考资料的文本内容（只给 .md/.txt 之类的文本；二进制返回 null）。
 * 越界、不存在、不是文本、或者落在清单会跳过的目录里（隐藏目录、__pycache__）都返回 null。
 */
export function readReference({ workspace, subject, relPath }: { workspace?: unknown; subject?: unknown; relPath?: unknown } = {}): { text: string; entry: ReferenceEntry } | null {
  const subjectDir = subjectDirOf(workspace, subject);
  if (subjectDir === null || typeof relPath !== 'string' || relPath === '') return null;
  const dir = path.join(subjectDir, 'reference');
  const full = path.resolve(dir, relPath);
  if (!isWithin(dir, full)) return null;
  // 文本判据挡不住符号链接：解掉链接后还得落在**科目目录**里（科目目录自己可以是链接）
  if (!isWithinReal(realPathOf(subjectDir), full)) return null;
  const relative = toPosix(path.relative(dir, full));
  if (relative.split('/').some((segment) => segment === '' || isSkippedName(segment))) return null;
  if (!TEXT_EXTS.has(path.extname(full).toLowerCase())) return null;
  let stat;
  try {
    stat = fs.statSync(full);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;
  const text = readTextIfPresent(full);
  // 扩展名说是文本、内容其实是二进制：不当文本给出去，让界面按「打不开」处理
  if (text === null || text.includes('\u0000')) return null;
  return { text, entry: entryFor(dir, relative, stat, text, readLearnerManifest(dir)) };
}

/**
 * 读取一份参考资料中的图片文件（用于阅读端内联预览，严格限制白名单与路径边界）。
 */
export function readReferenceImage({ workspace, subject, relPath }: { workspace?: unknown; subject?: unknown; relPath?: unknown } = {}): { file: string; ext: string } | null {
  const subjectDir = subjectDirOf(workspace, subject);
  if (subjectDir === null || typeof relPath !== 'string' || relPath === '') return null;
  const dir = path.join(subjectDir, 'reference');
  const full = path.resolve(dir, relPath);
  if (!isWithin(dir, full)) return null;
  if (!isWithinReal(realPathOf(subjectDir), full)) return null;
  const relative = toPosix(path.relative(dir, full));
  if (relative.split('/').some((segment) => segment === '' || isSkippedName(segment))) return null;
  const ext = path.extname(full).toLowerCase();
  if (!IMAGE_PREVIEW_EXTS.has(ext)) return null;
  try {
    if (!fs.statSync(full).isFile()) return null;
  } catch {
    return null;
  }
  return { file: full, ext };
}

/* ── 写入 ──────────────────────────────────────────────────────────────── */

/**
 * 写入一份**学生自己添加**的参考资料。返回
 * `{ ok:true, entry, reference, version }` 或 `{ ok:false, status, error, message, reference?, version? }`。
 *
 * 400 的三种口子分别是：科目名不合法/科目不存在、标题与正文不合法、**没带 expectedVersion**。
 * 版本号是必填的：宁可让老的客户端写不进来（它会读到一次 400，重新读库再写），也不要
 * 让一次过期的提交静默盖掉别人刚放进去的资料。
 */
export function writeReference({ workspace, subject, title, markdown, expectedVersion, operationId, now }:
  { workspace?: unknown; subject?: unknown; title?: unknown; markdown?: unknown;
    expectedVersion?: unknown; operationId?: unknown; now?: unknown } = {}): WriteResult {
  // 先把请求体过一遍再碰台账：坏请求不该占用一个 operationId
  const verdict = checkOperationId(operationId);
  if (!verdict.ok) {
    return refusal(400, 'operation-id-invalid', `缺少或过长的 operationId（上限 ${OPERATION_ID_MAX} 字符）：没有它没法区分重复提交与新提交`);
  }
  const opId = verdict.id;
  const subjectDir = subjectDirOf(workspace, subject);
  if (subjectDir === null) {
    return refusal(400, 'subject-invalid', '科目名不合法：不能为空，也不能带 / 、\\ 或 ..');
  }
  if (!isDirectory(subjectDir)) {
    return refusal(400, 'subject-invalid', `科目不存在：${String(subject)}`);
  }
  // 标题先折成一行：换行、制表符、全角空格都当空白处理——标题是一行字，不是一段文本。
  // 这样后面写 front matter 时也不可能被值里的换行插出一行新键。
  const cleanTitle = typeof title === 'string' ? title.replace(/\s+/gu, ' ').trim() : '';
  if (cleanTitle === '') {
    return refusal(400, 'title-invalid', '标题不能为空');
  }
  if ([...cleanTitle].length > TITLE_MAX) {
    return refusal(400, 'title-invalid', `标题太长（上限 ${TITLE_MAX} 字）`);
  }
  if (typeof markdown !== 'string' || markdown.replace(/\s+/gu, '') === '') {
    return refusal(400, 'markdown-invalid', '正文不能为空');
  }
  const version = expectedVersion === undefined || expectedVersion === null ? '' : String(expectedVersion).trim();
  if (version === '') {
    return refusal(400, 'expected-version-required', '缺少 expectedVersion：先读一次库拿到 reference_version 再写（没有它挡不住覆盖别人的改动）');
  }

  const dir = path.join(subjectDir, 'reference');
  // 边界给的是科目目录：reference/ 自己挂成符号链接指向别处时，下面每一次读写都要被挡下
  const realSubject = realPathOf(subjectDir);
  const fingerprint = fingerprintOf([`${subject}`, cleanTitle, createHash('sha256').update(markdown).digest('hex')]);

  // 幂等回放放在版本校验**之前**：第一次写成功之后版本号已经变了，重试带回来的
  // expectedVersion 必然是旧的，先校版本就会把一次正常的重试误判成冲突。
  const ledgerKey = JSON.stringify([realSubject, opId]);
  const lookup = LEDGER.lookup(ledgerKey, fingerprint);
  if (lookup.kind === 'replay') return lookup.response;
  if (lookup.kind === 'conflict') {
    const current = listReferenceDir(dir, realSubject);
    return {
      ...refusal(409, 'operation-id-conflict', '同一个 operationId 又提交了不同的内容：换个 operationId 再写（这次不写盘）'),
      reference: current.entries,
      version: current.version,
    };
  }

  const current = listReferenceDir(dir, realSubject);
  if (version !== current.version) {
    // 冲突时拒绝写入并**重读**：把当前清单与版本号一起带回去，界面不必再跑一趟
    return {
      ...refusal(409, 'version-conflict', '参考资料已经变了：版本号对不上，这次不写（请按新清单重来）'),
      reference: current.entries,
      version: current.version,
    };
  }

  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (error) {
    return refusal(500, 'write-failed', `建不了 reference/ 目录：${error instanceof Error ? error.message : String(error)}`);
  }

  const body = markdown.replace(/^\ufeff/, '');
  const content = [
    '---',
    `title: ${quoteScalar(cleanTitle)}`,
    'source: learner',
    `added_at: ${quotedScalar(toIso(now))}`,
    `operation_id: ${quoteScalar(opId)}`,
    '---',
    '',
    body.endsWith('\n') ? body : `${body}\n`,
  ].join('\n');

  const stem = fileNameStem(cleanTitle);
  let full = null;
  for (let index = 1; index <= COLLISION_MAX; index++) {
    const candidate = path.join(dir, `${stem}${index === 1 ? '' : `-${index}`}.md`);
    // 名字是拼出来的，理论上越不了界；写盘前再证一次，与取址那边同一个判据
    if (!isWithin(dir, candidate)) return refusal(400, 'path-invalid', '算出来的文件名跑到 reference/ 外面了：标题里带了路径分隔符？');
    // 文本判据挡不住符号链接：reference/ 指向科目外面时，这一笔必须写不进去
    if (!isWithinReal(realSubject, candidate)) {
      return refusal(400, 'path-invalid', '算出来的文件名落到科目目录外面了：reference/ 是不是指向别处的符号链接？');
    }
    try {
      fs.writeFileSync(candidate, content, { flag: 'wx' }); // wx：绝不覆盖已有文件，也不覆盖同名目录
      full = candidate;
      break;
    } catch (error) {
      // catch 拿到的是 unknown；这里只读 errno 的 code（类型断言，运行期一字未改）
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EEXIST' || code === 'EISDIR') continue; // 撞名就换 -2、-3……
      return refusal(500, 'write-failed', `写不了 ${path.basename(candidate)}：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (full === null) {
    return refusal(409, 'name-conflict', `同名文件太多（试到 -${COLLISION_MAX}）：换个标题再写`);
  }

  const next = listReferenceDir(dir, realSubject);
  const rel = toPosix(path.relative(dir, full));
  const entry = next.entries.find((item) => item.path === rel);
  if (entry === undefined) {
    return refusal(500, 'write-verification-failed', `写完之后读不到刚落的文件：${rel}`);
  }
  const response: WriteResult = { ok: true, entry, reference: next.entries, version: next.version };
  LEDGER.remember(ledgerKey, fingerprint, response);
  return response;
}


/**
 * 批量原样导入多格式个人参考资料到已有科目的 `reference/`（带版本号冲突保护与幂等台账）。
 */
export function writeReferenceFiles({ workspace, subject, files, expectedVersion, operationId, now }:
  { workspace?: unknown; subject?: unknown; files?: UploadReferenceFile[];
    expectedVersion?: unknown; operationId?: unknown; now?: unknown } = {}): WriteResult {
  const verdict = checkOperationId(operationId);
  if (!verdict.ok) {
    return refusal(400, 'operation-id-invalid', `缺少或过长的 operationId（上限 ${OPERATION_ID_MAX} 字符）`);
  }
  const opId = verdict.id;
  const subjectDir = subjectDirOf(workspace, subject);
  if (subjectDir === null || !isDirectory(subjectDir)) {
    return refusal(400, 'subject-invalid', `找不到科目：${String(subject)}`);
  }
  const version = expectedVersion === undefined || expectedVersion === null ? '' : String(expectedVersion).trim();
  if (version === '') {
    return refusal(400, 'expected-version-required', '缺少 expectedVersion，请刷新后重试。');
  }
  if (!Array.isArray(files) || files.length === 0) {
    return refusal(400, 'body-invalid', '请选择至少一个要导入的资料文件。');
  }

  const dir = path.join(subjectDir, 'reference');
  const realSubject = realPathOf(subjectDir);
  const hashParts = files.map((file) => `${file.name}:${file.data.byteLength}:${createHash('sha256').update(file.data).digest('hex')}`);
  const fingerprint = fingerprintOf([`${subject}`, ...hashParts]);

  const ledgerKey = JSON.stringify([realSubject, opId]);
  const lookup = LEDGER.lookup(ledgerKey, fingerprint);
  if (lookup.kind === 'replay') return lookup.response;
  if (lookup.kind === 'conflict') {
    const current = listReferenceDir(dir, realSubject);
    return {
      ...refusal(409, 'operation-id-conflict', '同一个操作编号提交了不同文件，请重试。'),
      reference: current.entries,
      version: current.version,
    };
  }

  const current = listReferenceDir(dir, realSubject);
  if (version !== current.version) {
    return {
      ...refusal(409, 'version-conflict', '参考资料清单刚刚发生变化，请刷新后重新导入。'),
      reference: current.entries,
      version: current.version,
    };
  }

  const staged = stageReferenceFiles(dir, realSubject, files, now);
  if (!staged.ok) return staged;

  const next = listReferenceDir(dir, realSubject);
  const relSet = new Set(staged.relPaths);
  const entries = next.entries.filter((item) => relSet.has(item.path));
  if (entries.length === 0) {
    return refusal(500, 'write-verification-failed', '资料写入后未能读回，请刷新检查。');
  }
  const response: WriteResult = { ok: true, entry: entries[0], entries, reference: next.entries, version: next.version };
  LEDGER.remember(ledgerKey, fingerprint, response);
  return response;
}

/**
 * 更新学习者个人导入资料的一行用途备注（只改 `.learner-manifest.json`，原文件一字节不动）。
 */
export function updateReferenceNote({ workspace, subject, relPath, note, expectedVersion }:
  { workspace?: unknown; subject?: unknown; relPath?: unknown; note?: unknown; expectedVersion?: unknown } = {}): MutationResult {
  const subjectDir = subjectDirOf(workspace, subject);
  if (subjectDir === null || !isDirectory(subjectDir)) {
    return refusal(400, 'subject-invalid', `找不到科目：${String(subject)}`);
  }
  if (typeof relPath !== 'string' || !relPath.trim()) {
    return refusal(400, 'path-invalid', '缺少要修改的资料路径。');
  }
  const cleanNote = cleanNoteText(note);
  if (cleanNote === null) {
    return refusal(400, 'body-invalid', `资料用途备注不能超过 ${NOTE_MAX} 字。`);
  }
  const version = expectedVersion === undefined || expectedVersion === null ? '' : String(expectedVersion).trim();
  if (version === '') {
    return refusal(400, 'expected-version-required', '缺少 expectedVersion，请刷新后重试。');
  }

  const dir = path.join(subjectDir, 'reference');
  const realSubject = realPathOf(subjectDir);
  const current = listReferenceDir(dir, realSubject);
  if (version !== current.version) {
    return {
      ...refusal(409, 'version-conflict', '参考资料清单刚刚发生变化，请刷新后再试。'),
      reference: current.entries,
      version: current.version,
    };
  }
  const full = path.resolve(dir, relPath);
  if (!isWithin(dir, full) || !isWithinReal(realSubject, full)) {
    return refusal(400, 'path-invalid', '目标路径越界，已拒绝操作。');
  }
  const relative = toPosix(path.relative(dir, full));
  const target = current.entries.find((item) => item.path === relative);
  if (!target) return refusal(404, 'not-found', '找不到这份资料，可能已被移除。');
  if (target.source !== 'learner') {
    return refusal(403, 'body-invalid', '仅可编辑自己导入的资料备注。');
  }

  const manifest = readLearnerManifest(dir);
  const existing = manifest.get(relative);
  const addedAt = existing?.added_at || target.added_at || '';
  writeLearnerManifest(dir, realSubject, {
    [relative]: cleanNote ? { added_at: addedAt, note: cleanNote } : { added_at: addedAt },
  });
  const next = listReferenceDir(dir, realSubject);
  const entry = next.entries.find((item) => item.path === relative);
  return { ok: true, entry, reference: next.entries, version: next.version };
}

/**
 * 删除学习者自己导入到 `reference/` 的资料（限定 `source: 'learner'`，同步清理隐藏来源索引）。
 */
export function deleteReferenceFile({ workspace, subject, relPath, expectedVersion }:
  { workspace?: unknown; subject?: unknown; relPath?: unknown; expectedVersion?: unknown } = {}): MutationResult {
  const subjectDir = subjectDirOf(workspace, subject);
  if (subjectDir === null || !isDirectory(subjectDir)) {
    return refusal(400, 'subject-invalid', `找不到科目：${String(subject)}`);
  }
  if (typeof relPath !== 'string' || !relPath.trim()) {
    return refusal(400, 'path-invalid', '缺少要删除的资料路径。');
  }
  const version = expectedVersion === undefined || expectedVersion === null ? '' : String(expectedVersion).trim();
  if (version === '') {
    return refusal(400, 'expected-version-required', '缺少 expectedVersion，请刷新后重试。');
  }

  const dir = path.join(subjectDir, 'reference');
  const realSubject = realPathOf(subjectDir);
  const current = listReferenceDir(dir, realSubject);
  if (version !== current.version) {
    return {
      ...refusal(409, 'version-conflict', '参考资料清单刚刚发生变化，请刷新后再试。'),
      reference: current.entries,
      version: current.version,
    };
  }
  const full = path.resolve(dir, relPath);
  if (!isWithin(dir, full) || !isWithinReal(realSubject, full)) {
    return refusal(400, 'path-invalid', '目标路径越界，已拒绝删除。');
  }
  const relative = toPosix(path.relative(dir, full));
  if (relative.split('/').some((segment) => segment === '' || isSkippedName(segment))) {
    return refusal(400, 'path-invalid', '不能删除隐藏文件或受保护路径。');
  }
  const target = current.entries.find((item) => item.path === relative);
  if (!target) return refusal(404, 'not-found', '找不到这份资料，可能已被删除。');
  if (target.source !== 'learner') {
    return refusal(403, 'body-invalid', '仅可删除自己导入的资料，不能删除资料收集角色生成的条目。');
  }

  try {
    fs.unlinkSync(full);
  } catch (error) {
    return refusal(500, 'write-failed', `删除失败：${error instanceof Error ? error.message : String(error)}`);
  }
  writeLearnerManifest(dir, realSubject, { [relative]: null });
  const next = listReferenceDir(dir, realSubject);
  return { ok: true, reference: next.entries, version: next.version };
}

/**
 * 在已知科目目录内删除学习者导入的参考资料（供存储管理复用于活跃与归档科目）。
 */
export function removeLearnerReferenceByDir(subjectDir: string, relPath: string): { ok: true; freedBytes: number } | { ok: false; status: number; code: typeof ROUTE_ERROR_CODES[number]; message: string } {
  if (!isDirectory(subjectDir)) return { ok: false, status: 404, code: 'not-found', message: '找不到目标科目目录。' };
  const dir = path.join(subjectDir, 'reference');
  const realSubject = realPathOf(subjectDir);
  const current = listReferenceDir(dir, realSubject);
  const full = path.resolve(dir, relPath);
  if (!isWithin(dir, full) || !isWithinReal(realSubject, full)) {
    return { ok: false, status: 400, code: 'path-invalid', message: '目标路径越界，已拒绝删除。' };
  }
  const relative = toPosix(path.relative(dir, full));
  if (relative.split('/').some((segment) => segment === '' || isSkippedName(segment))) {
    return { ok: false, status: 400, code: 'path-invalid', message: '不能删除隐藏文件或受保护路径。' };
  }
  const target = current.entries.find((item) => item.path === relative);
  if (!target) return { ok: false, status: 404, code: 'not-found', message: '找不到这份资料，可能已被删除。' };
  if (target.source !== 'learner') {
    return { ok: false, status: 403, code: 'body-invalid', message: '仅可删除自己导入的资料，不能删除资料收集角色生成的条目。' };
  }
  const freedBytes = fs.lstatSync(full, { throwIfNoEntry: false })?.size || 0;
  try {
    fs.unlinkSync(full);
  } catch (error) {
    return { ok: false, status: 500, code: 'write-failed', message: `删除失败：${error instanceof Error ? error.message : String(error)}` };
  }
  writeLearnerManifest(dir, realSubject, { [relative]: null });
  return { ok: true, freedBytes };
}
