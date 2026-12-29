import { isDirectory } from '../workspace/read-files.ts';
import { firstLessonNumber } from '../workspace/lesson-record.ts';
import { localToday } from '../workspace/local-date.ts';
/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 域 host —— 域数据的**唯一读法**

   这一层回答「域 X 里有什么」，`access.ts` 回答「你能不能读域 X」。两者合起来才是边界：
   工具的读盘入口只有 `access.read(domain, target?)`，而数据在这里——`lib/**` 与 `fs` 只被
   这一个文件碰，工具拿不到直连（这里要的是「真的拿不到」，不是「约好不拿」）。

   读法有两条，同一个 `read(domain, target?)` 按 `target` 分：

     · **没给 target** —— 这个域的**整体视图**。工作区里每个科目的那一份折在一起，
       主要是给 `marmuse_workspace_context` 用（它要一次拿到全部科目的现状）。
     · **给了 target** —— 这个域里的**一份具体东西**（文件路径，或以 `/` 结尾的目录路径）。
       给校验器与改写工具用（它们指着盘上的某个文件干活）。

   视图是**逐域投影**的，不是把 `readLibrary()` 那份 payload 直接递出去：payload 里
   `nodes[].pool` 与 `nodes[].lesson_md` 是别的域的东西，`subjects` 的切片必须把它们摘掉——
   否则「声明了 subjects」的工具顺着节点就能读到题库，guard 就成了摆设。

   没工作区时 `workspace` 域照实说 `ready:false`（`workspace.context` 要把它变成一个可读的
   摘要，不是一个异常），其余域一律抛一句能照着做的消息。
   ───────────────────────────────────────────────────────────────────────── */

import fs from 'node:fs';
import path from 'node:path';

import { readLibrary } from '../workspace/library.ts';
import { configFile, resolveWorkspace } from '../workspace/workspace.ts';
import { cmpCodePoints } from '../core/format.ts';
// 全仓唯一一份路径包含判据：文本闸与真身闸都只接这对谓词，不另写副本。
import { isWithin, isWithinReal, realPathOf } from '../workspace/paths.ts';
import { PathViolationError } from './access.ts';
import { MEMORY_FILE, readMemoryFile } from '../core/memory.ts';
import { agentMemory, personalizationContext } from '../workspace/personalization.ts';
import { readAttempts, attemptsVersion } from '../workspace/attempts.ts';
import type { Domain } from './domains.ts';

import { RESERVED_STEMS } from '../core/reserved-stems.ts';
import { subjectFacts } from '../workspace/subject-projection.ts';
import { isFile, readFileView, readYamlView, stageSnapshot, assetsView, publicationLocked } from '../workspace/vault-views.ts';
export type { FileView, YamlView, StageEntryView, StageView, AssetsView } from '../workspace/vault-views.ts';

type LibraryPayload = ReturnType<typeof readLibrary>;

/* ── 工作区事实 ─────────────────────────────────────────────────────────── */

export interface WorkspaceFacts {
  path: string;
  configFile: string;
  /** 配置里有 workspace、且 `<workspace>/.learning/subjects/` 真是目录。 */
  ready: boolean;
  /** 本地日期 `YYYY-MM-DD`。**不走 `readLibrary()` 的 today**：那个字段取的是科目
   *  `updated_at` 的字典序最大值的日期，是数据派生的，不是日历。总控要的是今天。 */
  today: string;
  timeZone: string;
  subjectsDir: string;
}

const SUBJECT_DIR = 'subjects';

/* ── 域的读法 ───────────────────────────────────────────────────────────── */

export interface Vault {
  /** 工作区事实：**永不抛**（没工作区就是 `ready:false`）。 */
  facts(): WorkspaceFacts;
  /** 域的装载器，交给 `createAccess`。 */
  load(domain: Domain, target?: string, options?: unknown): unknown;
}

/** 工作区里一个路径是什么：校验器与改写工具靠它展开目录、定位科目目录。 */
export interface PathFacts {
  path: string;
  /** `stat` 语义（跟着符号链接走）：符号链接指向文件时这里是 `file`。 */
  kind: 'file' | 'dir' | 'missing';
  /**
   * `lstat` 语义：路径**占了位**就算 true——断链的符号链接不是 file 也不是 dir，
   * 但它挡着一个目标名（`renumber_lessons` 的「目标名已存在」要按这个判）。
   */
  lexists: boolean;
  /** 离它最近的、含 `curriculum.yaml` 的上级目录；找不到是 null。 */
  subjectDir: string | null;
  /** `kind: dir` 时的下一层名字（按码位排）；不是目录就是空数组。 */
  entries: string[];
}

function lexists(target: string): boolean {
  try {
    fs.lstatSync(target);
    return true;
  } catch {
    return false;
  }
}

function pathFacts(target: string): PathFacts {
  const kind = isFile(target) ? 'file' : (isDirectory(target) ? 'dir' : 'missing');
  let subjectDir: string | null = null;
  let directory = kind === 'dir' ? target : path.dirname(target);
  for (let depth = 0; depth < 4; depth += 1) {
    if (isFile(path.join(directory, 'curriculum.yaml'))) {
      subjectDir = directory;
      break;
    }
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  const entries = kind === 'dir'
    ? fs.readdirSync(target, { withFileTypes: true }).map((entry) => entry.name).sort(cmpCodePoints)
    : [];
  return { path: target, kind, lexists: kind !== 'missing' || lexists(target), subjectDir, entries };
}

/* ── 原有的两个域：实验目录与作答数据 ────────────────────────────────────
   这两个读法的共同点是「一个 slug 加一个节点」才定位得到东西，所以 `target` 之外还要一个
   `options`。

   **这里没有路径包含判据，也没有 realpath**——不是漏了，是这条路根本不由用户拼路径：
     · 科目目录 = `<工作区>/.learning/subjects/<slug>`，而 slug 先验过「非空、不带 `/` 与 `\`、
       不含 `..`」，再要求盘上真有这个目录（`requireSubjectDir`）；
     · 实验目录名 = `readdirSync(<科目>/lab)` 列出来的**真实目录名**里挑一个，不是 `options`
       里的字符串（`labRead`）。
   两条都只吃盘上已有的名字，所以 `..` 没有入口；其余按路径访问的读域统一经 `resolveTarget`
   调用 `lib/workspace/paths.ts` 的唯一包含判据。 */

/** `options` 里的一个字符串字段；不是字符串就当没给。 */
function optionString(options: unknown, key: string): string {
  if (typeof options !== 'object' || options === null) return '';
  const value = (options as Record<string, unknown>)[key];
  return typeof value === 'string' ? value.trim() : '';
}

/** 科目 slug → 科目目录的绝对路径。slug 不合法/不存在就抛一句能照着改的话。 */
function requireSubjectDir(subject: string): string {
  const workspace = resolveWorkspace();
  if (workspace === '') {
    throw new Error('读不了这个域：没找到学习工作区——`~/.dsh/marmuse-config.yaml` 里没有 '
      + 'workspace。请在栖白插件设置中选择学习工作区。');
  }
  if (subject === '' || subject.includes('/') || subject.includes('\\') || subject.includes('..')) {
    throw new Error(`科目名「${subject}」不合法：它就是 subjects/ 下那个目录名，不能为空、不能带分隔符或 ..`);
  }
  const dir = path.join(workspace, '.learning', SUBJECT_DIR, subject);
  if (!isDirectory(dir)) throw new Error(`没有这个科目：${dir} 不是一个目录`);
  return dir;
}

/**
 * 给科目 slug、给科目目录、给它的 `lessons/` 目录，都给回 `lessons/` 目录
 * （课件与题库都在这一层）。定位不到返回 null——**不猜**，猜错就是把别的科目的题库读出来。
 *
 * `gate` 传 `resolveTarget`：目录这一支给的是「路径」而不是 slug，必须和其余读域过同一道闸
 * 。不接的话，`pool` 域带 `options.node` 时能拿树外任意已存在的目录当科目目录，
 * 再从那里面按 `<NNNN>-<node>.quiz.json` 读题库——闸在 `resolveTarget`，这里绕过去就白修了。
 */
function lessonDirOf(target: string, gate: (dir: string) => string): string | null {
  if (isDirectory(target)) {
    const dir = gate(target);
    return isDirectory(path.join(dir, 'lessons')) ? path.join(dir, 'lessons') : dir;
  }
  const dir = requireSubjectDir(target);
  if (isDirectory(path.join(dir, 'lessons'))) return path.join(dir, 'lessons');
  return isDirectory(dir) ? dir : null;
}

/** 课件编号：`lessons/` 里 `<NNNN>-<节点id>.md` 前缀的那四位数字。找不到返回 `0000`。 */
function vaultLessonNumber(lessonsDir: string, node: string): string {
  try {
    return firstLessonNumber(fs.readdirSync(lessonsDir), node) ?? '0000';
  } catch {
    return '0000';
  }
}

/** `lab` 域的一份读法：定到「这个节点的实验目录」，没有就 null（不是抛）。 */
function labRead(subjectDir: string, slug: string, options: unknown):
{ slug: string; node: string; dir: string; run: string | null; runDir: string | null; entries: string[] } | null {
  const labRoot = path.join(subjectDir, 'lab');
  const node = optionString(options, 'node');
  if (node === '') return null;
  if (!isDirectory(labRoot)) return null;
  const entries = fs.readdirSync(labRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'solutions')
    .map((entry) => entry.name)
    .sort(cmpCodePoints);
  // 节点 id → 课件编号：与 `attempts.ts`、`library.ts` 走同一条（节点 id 里没有编号，
  // 凭空造一个就会错位）。
  const number = vaultLessonNumber(path.join(subjectDir, 'lessons'), node);
  if (number === '0000') return null;
  const run = entries.find((name) => name.startsWith(`${number}-`)) ?? null;
  const runDir = run === null ? null : path.join(labRoot, run);
  return { slug, node, dir: labRoot, run, runDir, entries };
}

/* ── 入参层名字拒绝───────────────────────────────────────────
   两类在归一化之前就该拒的名字：它们与目录包含判据正交——名字本身就是脏的，不必等解出真身。 */

/**
 * 对**原始 target** 判名字合法性，返回它的 basename（错误消息里只放这个，不放整条路径）。
 *   · ADS 流名：`file.txt:stream`——冒号在 Win32 上是命名流分隔符，正常文件名不会有；
 *   · 保留设备名：`CON` / `NUL` / `COM1`……主干（第一个 `.` 之前的部分）无论带不带扩展名
 *     都落到设备上（`CON.txt` 也一样）。
 */
function rejectIllegalTargetName(target: string): string {
  const base = path.basename(target);
  if (base.includes(':')) {
    throw new PathViolationError({
      basename: base,
      why: '名字里带冒号，是 Windows 的命名流（ADS）写法，学习文件不许走流名',
    });
  }
  const stem = base.split('.')[0].toLowerCase();
  if (RESERVED_STEMS.has(stem)) {
    throw new PathViolationError({
      basename: base,
      why: '这是 Windows 保留的设备名，不能当学习文件或目录的名字用',
    });
  }
  return base;
}

export function createWorkspaceVault(): Vault {
  let factsCache: WorkspaceFacts | null = null;
  let subjectFilter: ReadonlySet<string> | undefined;
  let libraryCache: LibraryPayload | null = null;
  let libraryError: Error | null = null;
  // 工作区真身根的缓存：`undefined` = 还没算过；`null` = realpath 解不出来（fail-closed）。
  let realRootCache: string | null | undefined = undefined;

  const facts = (): WorkspaceFacts => {
    if (factsCache) return factsCache;
    const root = resolveWorkspace();
    const subjectsDir = root === '' ? '' : path.join(root, '.learning', SUBJECT_DIR);
    factsCache = {
      path: root,
      configFile: configFile(),
      ready: root !== '' && isDirectory(subjectsDir),
      subjectsDir,
      ...localToday(),
    };
    return factsCache;
  };

  const workspaceOrThrow = (domain: Domain): string => {
    const current = facts();
    if (current.path === '') {
      throw new Error(`读不了「${domain}」域：没找到学习工作区——${current.configFile} 里没有 `
        + 'workspace。请在栖白插件设置中选择学习工作区。');
    }
    return current.path;
  };

  /** `readLibrary()` 的懒加载 + 缓存：一次工具调用里多个域只读一遍盘。 */
  const library = (domain: Domain, selection?: unknown): LibraryPayload => {
    const workspace = workspaceOrThrow(domain);
    // 答疑的授权范围在读盘前确定。每次工具调用只复用同一范围的快照。
    const filter = selection instanceof Set ? selection : undefined;
    if ((libraryCache || libraryError) && subjectFilter !== filter) throw new Error('读取科目范围已改变');
    subjectFilter = filter;
    if (libraryCache) return libraryCache;
    if (libraryError) throw libraryError;
    try {
      libraryCache = readLibrary({ workspace, subjectFilter });
      return libraryCache;
    } catch (error) {
      libraryError = error instanceof Error ? error : new Error(String(error));
      throw libraryError;
    }
  };

  const subjectDirs = (): string[] => {
    const current = facts();
    if (!current.ready) return [];
    return fs.readdirSync(current.subjectsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort(cmpCodePoints);
  };

  /**
   * 取址出口：全部读域与写侧科目定位都经这里，边界判据只此一处。
   *
   * fail-closed 顺序：
   *   1. 入参层：ADS 流名 / 保留设备名，归一化之前对原始 target 拒；
   *   2. 没配工作区：直接抛——不退化成 `path.resolve(target)`（那会按进程 cwd 取址，闸就没了）；
   *   3. 文本闸：归一化后的路径必须在工作区根之内；
   *   4. 真身闸：解掉链接 / 联接后的真实路径必须仍在工作区真身根之内；真身根算不出来时判越界。
   */
  const resolveTarget = (target: string): string => {
    const base = rejectIllegalTargetName(target);
    const workspace = facts().path;
    if (workspace === '') {
      throw new PathViolationError({
        basename: base,
        why: '还没有配置学习工作区，请在栖白插件设置中选择学习工作区',
      });
    }
    const resolved = path.isAbsolute(target)
      ? path.normalize(target)
      : path.resolve(workspace, target);
    if (!isWithin(workspace, resolved)) {
      throw new PathViolationError({
        basename: base,
        why: '解出来的路径不在学习工作区目录之内',
      });
    }
    if (realRootCache === undefined) {
      // `facts()` 在实例生命周期内只算一次（factsCache），workspace 不会变，真身根随之算一次即可；
      // 缓存挂在本闭包里、不进模块级全局状态——换一个 vault 实例就是一份新缓存。
      realRootCache = realPathOf(workspace);
    }
    if (!isWithinReal(realRootCache, resolved)) {
      throw new PathViolationError({
        basename: base,
        why: '真身（解掉链接 / 联接之后）跑出了学习工作区目录',
      });
    }
    return resolved;
  };

  /** 域的读法总入口：`target` 的含义见文件头，`options` 的含义见 `access.ts` 的 `DomainLoader`。 */
  const load = (domain: Domain, target?: string, options?: unknown): unknown => {
    // 大纲调整只需知道科目是否可写，无需向总控开放课件正文。
    if ((domain === 'subjects' || domain === 'lessons') && target && options === 'publication-lock') {
      const dir = resolveTarget(target);
      return publicationLocked(dir);
    }
    switch (domain) {
      case 'learning-memory': {
        const focusText = options && typeof options === 'object' && typeof (options as { focusText?: unknown }).focusText === 'string'
          ? (options as { focusText: string }).focusText
          : '';
        return options === 'observations' ? agentMemory(workspaceOrThrow(domain), target)
          : personalizationContext(workspaceOrThrow(domain), target, focusText);
      }
      case 'workspace':
        // 没给 target = 工作区事实；给了 target = 「工作区里这个路径是什么」。
        // 校验器的参数是文件或目录，展开目录、定位科目目录都问这一处——
        // 别的地方不许直接碰 fs（域边界只有一个执行点）。
        if (target !== undefined) return pathFacts(resolveTarget(target));
        return facts();

      case 'memory': {
        const workspace = workspaceOrThrow(domain);
        const file = path.join(workspace, '.learning', MEMORY_FILE);
        const present = !!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile();
        if (present) readMemoryFile('shared', fs.readFileSync(file, 'utf8'));
        return { file, present, markdown: '' };
      }

      case 'subjects': {
        if (target === undefined) return library(domain, options).subjects.map(subjectFacts);
        // 文件支：`subject.yaml` 的原文与解析值（校验器要用），外加科目目录（比 slug 用）
        const file = resolveTarget(target);
        const view = readYamlView(file);
        const located = pathFacts(file);
        return {
          ...view,
          subjectDir: located.subjectDir ?? (located.kind === 'dir' ? file : path.dirname(file)),
        };
      }

      case 'curriculum': {
        if (target === undefined) {
          return library(domain).subjects.map((subject) => ({
            slug: subject.slug,
            nodes: subject.nodes.map((node) => ({
              id: node.id, title: node.title, kind: node.kind, number: node.number,
              chapter: node.chapter, prerequisites: node.prerequisites,
            })),
            order: subject.order,
          }));
        }
        const file = resolveTarget(target);
        const view = readYamlView(file);
        const located = pathFacts(file);
        return {
          ...view,
          subjectDir: located.subjectDir ?? (located.kind === 'dir' ? file : path.dirname(file)),
        };
      }

      case 'progress': {
        if (target === undefined) {
          return library(domain).subjects.map((subject) => ({
            slug: subject.slug,
            updated_at: subject.updated_at,
            project: subject.project,
            stats: subject.stats,
            nodes: subject.nodes.map((node) => ({
              id: node.id, tier: node.tier, raw_status: node.raw_status, notes: node.notes,
            })),
          }));
        }
        const file = resolveTarget(target);
        const view = readYamlView(file);
        // 引用完整性要的另一半：同一科目的大纲节点 id（不额外声明 curriculum 就拿不到）
        const located = pathFacts(file);
        const dir = located.subjectDir ?? (located.kind === 'dir' ? file : path.dirname(file));
        const curriculumFile = path.join(dir, 'curriculum.yaml');
        const curriculum = isFile(curriculumFile) ? readYamlView(curriculumFile).value : null;
        return { ...view, subjectDir: dir, curriculum };
      }

      case 'lessons': {
        if (target === undefined) {
          return library(domain, options).subjects.flatMap((subject) => [...subject.nodes, ...subject.supplements ?? []].map((node) => ({
            slug: subject.slug, node: node.id, number: node.number,
            file: node.lesson, markdown: node.lesson_md,
          })));
        }
        return readFileView(resolveTarget(target));
      }

      case 'pool': {
        if (target === undefined) {
          return library(domain, options).subjects.flatMap((subject) => [...subject.nodes, ...subject.supplements ?? []].map((node) => ({
            slug: subject.slug, node: node.id, file: node.lesson.replace(/\.md$/, '.quiz.json'),
            pool: node.pool,
          })));
        }
        // 起多一种给法：`subject` 定位到科目目录（或它下面的 lessons/），再给 `options.node`。
        // 为什么不把「拼题库文件路径」交给调用方：文件名是 `<NNNN>-<节点id>.quiz.json`，那个
        // 编号只能从课件文件名上取（`lib/workspace/lesson-record.ts` 的 lessonNumberOf 是同一套）——
        // 让每个调用方各拼一次，迟早有一处拼错。
        const wantsNode = optionString(options, 'node');
        if (wantsNode !== '') {
          const dir = lessonDirOf(target, resolveTarget);
          if (dir === null) throw new Error(`定位不到科目「${target}」的 lessons/ 目录：题库与课件都在那一层`);
          const file = path.join(dir, `${vaultLessonNumber(dir, wantsNode)}-${wantsNode}.quiz.json`);
          const view = readFileView(file);
          if (!view.present) return { ...view, value: null, error: null };
          try {
            return { ...view, value: JSON.parse(view.text), error: null };
          } catch (error) {
            return { ...view, value: null, error: error instanceof Error ? error : new Error(String(error)) };
          }
        }
        const file = resolveTarget(target);
        const view = readFileView(file);
        if (!view.present) return { ...view, value: null, error: null };
        try {
          return { ...view, value: JSON.parse(view.text), error: null };
        } catch (error) {
          return { ...view, value: null, error: error instanceof Error ? error : new Error(String(error)) };
        }
      }

      case 'assets': {
        // 目录（科目目录）= 图片库的整幅视图（索引原文 + 图片清单）；
        // 文件 = 单份东西的存在性与字节数（`::: figure` 的图片存在性就走这一支）。
        // 图片是二进制，文件支**不**返回文本——校验器不需要把 500 KB 的 PNG 读成字符串。
        if (target === undefined) {
          return subjectDirs().map((slug) => assetsView(path.join(facts().subjectsDir, slug)));
        }
        const resolved = resolveTarget(target);
        if (isDirectory(resolved)) return assetsView(resolved);
        const view = readFileView(resolved);
        return { file: resolved, present: view.present, bytes: view.bytes };
      }

      case 'records': {
        if (target === undefined) {
          return library(domain).subjects.map((subject) => ({
            slug: subject.slug, records: subject.records,
          }));
        }
        return readFileView(resolveTarget(target));
      }

      case 'reference': {
        if (target === undefined) {
          return library(domain).subjects.map((subject) => ({
            slug: subject.slug,
            version: subject.reference_version,
            entries: subject.reference,
          }));
        }
        return readFileView(resolveTarget(target));
      }

      case 'resources': {
        // 课程覆盖检查只需要读资源清单，文件名限定为 RESOURCES.md。
        if (target === undefined) throw new Error('「resources」域要指定资源清单文件');
        const file = resolveTarget(target);
        if (path.basename(file) !== 'RESOURCES.md') {
          throw new Error(`「resources」域只认 RESOURCES.md 这一份文件，不读 ${path.basename(file)}`
            + `（收到的是 ${file}）：要读别的文件请用对应的域。`);
        }
        const view = readFileView(file);
        return { file, present: view.present, markdown: view.text, bytes: view.bytes };
      }

      case 'misconceptions': {
        if (target === undefined) {
          return library(domain).subjects.map((subject) => ({
            slug: subject.slug,
            library: subject.misconceptions,
          }));
        }
        return readYamlView(resolveTarget(target));
      }

      case 'lab': {
        // 命令的落脚点。`target` 是科目 slug，`options.node` 是节点 id——
        // 实验目录按 `<NNNN>-<短名>` 命名、编号与课件位次对齐（`lib/workspace/library.ts` 的 readLab
        // 是同一套命名），所以不给出节点就定位不到「这一课的实验目录」。
        // 返回 null 而不是抛：**「这一课没有实验材料」是正常结果**（概念课就没有），
        // 调用方按 null 做无实验材料处理即可。
        if (target === undefined) throw new Error('「lab」域要指定科目 slug：实验目录属于某个科目');
        return labRead(requireSubjectDir(target), target, options);
      }

      case 'attempts': {
        // 作答数据的读法。`target` 是科目 slug，`options.node` 是节点 id。
        // 与 `library.ts` 挂进 payload 的 `node.attempts` **同一份数据、同一套函数**
        // （lib/workspace/attempts.ts），不是第二份真相。
        if (target === undefined) throw new Error('「attempts」域要指定科目 slug：作答数据属于某个科目的某个节点');
        const node = optionString(options, 'node');
        if (node === '') return { present: false, version: '', questions: {} };
        if (optionString(options, 'view') === 'summary') {
          // 本次调用已经读过的快照。避免按节点重复解析整份作答文件。
          const course = library(domain).subjects.find((item) => item.slug === target);
          const current = course?.nodes.find((item) => item.id === node);
          return current?.attempts ?? null;
        }
        if (subjectFilter && !subjectFilter.has(target)) throw new Error('作答不属于已授权科目');
        const read = readAttempts({ workspace: facts().path, subject: target, node });
        return read === null
          ? { present: false, version: attemptsVersion({ workspace: facts().path, subject: target, node }), questions: {} }
          : { present: true, version: read.version, file: read.file, questions: read.data.题 };
      }

      case 'handoff':
        if (target === undefined) {
          throw new Error('「handoff」域要指定 stage 目录：它是角色暂存区，不属于工作区布局');
        }
        return stageSnapshot(resolveTarget(target));

      default:
        throw new Error(`域「${domain as string}」还没有读法——domains.ts 加了域就要在这里补上`);
    }
  };

  return { facts, load };
}
