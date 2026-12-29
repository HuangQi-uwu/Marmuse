import { createDirectoryHandles } from './handles.ts';
import { createBackfill } from './backfill.ts';
import { messageOf } from '../core/error-message.ts';
import { isWithin } from '../workspace/paths.ts';
import { isDirectory } from '../workspace/read-files.ts';
/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 工作区目录树监听

   两件事，分开做：

   1. **一个目录的观察原语**（`ObserveDirectory`）。两条实现：
      · `capabilityObserver` —— 宿主的 `ctx.fs.watch(target, changed, signal)`
        （`dsh-plugin-api.md` §7.1；dsh-fs-local 底下是 chokidar，跨平台、宿主自己维护）；
      · `nodeObserver` —— Node 自带 `fs.watch`（§7.4 的退路：平台差异多，必须容错）。
      两条都只报「这个目录的直接子项有变化」，**不给文件名**，这正是宿主契约的样子。

   2. **目录集合**：学习工作区的树是四层深
      （`<工作区>/.learning/subjects/<科目>/{lessons,attempts,lab,…}`），
      而原语的粒度是「直接子项」（`dsh-fs-local` 用 chokidar 时写死 `depth: 0`）。
      所以这里**自己维护一个目录集合**：只重读发生变更的目录，目录结构变化时，
      给新出现的目录补一个观察者、把没了的摘掉。
      ——新建科目、新建 lessons/ 这种「外层新建」就是靠这一步被看见的（验收第 3 条）。

   容错是硬要求（验收第 4 条）：单个目录观察不起来、某次读盘失败、观察者报 error，
   都只记一句问题、不影响别的目录，也不许把异常扔回 fs 的事件回调。
   ───────────────────────────────────────────────────────────────────────── */

import fs from 'node:fs';
import path from 'node:path';

/** 关掉一个目录观察者。 */
export type CloseDirectory = () => Promise<void> | void;

/**
 * 观察一个目录的**直接子项**。初始化失败就抛（调用方会退到别的后端或跳过这个目录）。
 * `changed(error?)`：宿主/Node 的回调形状，error 只表示「观察本身出了问题」，不是文件名。
 */
export type ObserveDirectory = (directory: string, changed: (error?: Error) => void) => Promise<CloseDirectory>;

/** 宿主 `ctx.fs` 里我们用到的最小面（形状由 `dsh-fs` 定，这里按用到的成员收窄）。 */
export interface FsWatchService {
  resolve(target: string, options?: { signal?: AbortSignal }): Promise<unknown>;
  watch(target: unknown, changed: (error?: Error) => void, signal: AbortSignal): Promise<() => Promise<void>>;
}

export function isFsWatchService(value: unknown): value is FsWatchService {
  const service = value as Partial<FsWatchService> | null | undefined;
  return Boolean(service) && typeof service?.resolve === 'function' && typeof service?.watch === 'function';
}

/** 宿主 fs 能力后端。目标先 `resolve` 成 FsTarget——宿主契约要求，别自己拼路径塞进去。 */
export function capabilityObserver(service: FsWatchService): ObserveDirectory {
  return async (directory, changed) => {
    const controller = new AbortController();
    const target = await service.resolve(directory);
    const close = await service.watch(target, (error) => changed(error), controller.signal);
    return async () => { controller.abort(); await close(); };
  };
}

/** Node `fs.watch` 后端。 */
export function nodeObserver(): ObserveDirectory {
  return async (directory, changed) => {
    // persistent:false 是**刻意**的：观察句柄不再吊住事件循环。监听是给已打开的页面用的，
    // 不是进程的存活理由——宿主该退出时就该退出，不必等我们；被支起来跑一会儿的宿主
    // （单测、一次性脚本）也不会因为多了一个 watcher 而永远结束不了。
    const watcher = fs.watch(directory, { persistent: false }, () => changed());
    // 没有 error 监听的 FSWatcher 会把 error 事件升成未捕获异常 → 拖垮宿主。
    // 这里是「一次观察失败不许让插件失效」的第一道闸。
    watcher.on('error', (error) => changed(error instanceof Error ? error : new Error(String(error))));
    return () => watcher.close();
  };
}

/** 扫盘上限：层级与目录数都封顶，工作区再乱也不会挂出成百上千个 watcher。 */
export const WATCH_MAX_DEPTH = 4;
export const WATCH_MAX_DIRECTORIES = 64;
/** 去抖窗口：一次保存可能来好几条事件（rename + change，编辑器还会「临时文件 + rename」）。 */
export const WATCH_DEBOUNCE_MS = 150;

/** 扫盘时跳过的大目录（学习工作区里不该有，真有了也不该被监听到）。 */
const SKIPPED = new Set(['node_modules', '.git']);

// 一次列目录同时获取下层目录和变更指纹。忽略 atime，阻断 Windows 读取事件的回声。
type DirectoryState = { signature: string; children: string[] };
// 旧枚举结果可能在挂接、重试或补查前已被替换成目录联接。
function safeDirectory(root: string, directory: string): boolean {
  if (!isWithin(root, directory)) return false;
  try {
    for (let dir = path.resolve(directory); path.relative(root, dir) !== ''; dir = path.dirname(dir)) {
      const entry = fs.lstatSync(dir);
      if (entry.isSymbolicLink() || !entry.isDirectory()) return false;
    }
    return isDirectory(root);
  } catch { return false; }
}

function readDirectoryState(directory: string): DirectoryState | null {
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(directory, { withFileTypes: true }); }
  catch { return null; }
  const children: string[] = [];
  const rows: string[] = [];
  for (const entry of entries) {
    if (entry.isSymbolicLink() || (entry.isDirectory() && SKIPPED.has(entry.name))) continue;
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) children.push(file);
    try {
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      rows.push(JSON.stringify([entry.name, entry.isDirectory(), stat?.mtimeMs, stat?.size]));
    } catch { rows.push(JSON.stringify([entry.name, null])); }
  }
  return { signature: rows.sort().join('\n'), children: children.sort() };
}

// 只对实际枚举到的子目录排序。阅读端给出的科目标识从不参与路径拼接。
function planDirectories(root: string, maxDepth: number, limit: number,
  states: Map<string, DirectoryState>, preferred: string) {
  if (!isDirectory(root)) return null;
  const queues: string[][] = [[root], [], [], [], []];
  const offsets = queues.map(() => 0);
  const selected: string[] = [];
  while (selected.length < limit) {
    const rank = queues.findIndex((queue, n) => offsets[n] < queue.length);
    if (rank < 0) break;
    const directory = queues[rank][offsets[rank]++];
    if (!safeDirectory(root, directory)) continue;
    selected.push(directory);
    const state = states.get(directory) ?? readDirectoryState(directory);
    if (!state) continue;
    states.set(directory, state);
    for (const child of state.children) {
      const parts = path.relative(root, child).split(path.sep);
      if (parts.length > maxDepth) continue;
      const [area, group, subject, section] = parts;
      let priority = 4;
      if (area === '.learning' && (!group || group === 'subjects')) {
        if (!subject) priority = 0;
        else if (subject === preferred) priority = 1;
        else if (!section) priority = 2;
        else if (section === 'lessons') priority = 3;
      }
      queues[priority].push(child);
    }
  }
  const retained = new Set(selected);
  for (const directory of states.keys()) if (!retained.has(directory)) states.delete(directory);
  return selected;
}

export function collectDirectories(root: string, maxDepth = WATCH_MAX_DEPTH, limit = WATCH_MAX_DIRECTORIES): string[] | null {
  return planDirectories(root, maxDepth, limit, new Map(), '');
}

export interface TreeWatchOptions {
  workspace: string;
  observe: ObserveDirectory;
  /** 后端名字（`fs-service` / `node-fs`）：只用于诊断与报告。 */
  backend: string;
  /** 去抖之后回调一次：这一批里有哪些**目录**变了（绝对路径）。 */
  onChanged: (directories: string[]) => void;
  /** 出问题时的单行说明（不该抛；由调用方决定往哪写）。 */
  onProblem?: (message: string) => void;
  debounceMs?: number;
  maxDepth?: number;
  maxDirectories?: number;
  retryMs?: number;
  backfillMs?: number;
}

export interface TreeWatch {
  backend: string;
  /** 当前挂着的目录（测试与报告用）。 */
  directories(): string[];
  prioritize(subject: string): void;
  setSubscribed(active: boolean): void;
  /** 在删除或移动某棵子树前主动释放该路径及其全部子目录的观察句柄（Windows 防 EPERM/DELETE_PENDING）。 */
  releasePrefix(targetDir: string): Promise<void>;
  /** 暂停对某棵子树的监听、释放句柄、执行变更后再恢复同步，避免 Windows 句柄竞争与重挂。 */
  withPausedPrefix<T>(targetDir: string, fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/**
 * 起一份目录树监听。返回时集合已经建好（第一波改动不会漏）。
 */
export async function startTreeWatch(options: TreeWatchOptions): Promise<TreeWatch> {
  const { workspace, observe, backend, onChanged, onProblem } = options;
  const debounceMs = options.debounceMs ?? WATCH_DEBOUNCE_MS;
  const maxDepth = options.maxDepth ?? WATCH_MAX_DEPTH;
  const limit = options.maxDirectories ?? WATCH_MAX_DIRECTORIES;

  let retry: ReturnType<typeof setTimeout> | undefined;
  let delay = options.retryMs ?? 1000;
  const pending = new Set<string>();
  const pausedPrefixes = new Map<string, number>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  let syncing = false;
  let resync = false;

  const isPausedPath = (directory: string): boolean => {
    for (const prefix of pausedPrefixes.keys()) {
      if (isWithin(prefix, directory)) return true;
    }
    return false;
  };
  // 首次挂观察者之前建立基线，避免漏掉挂接过程中收到的事件。
  const states = new Map<string, DirectoryState>();
  let preferred = '';

  const problem = (message: string): void => { onProblem?.(message); };


  function scheduleRetry(): void {
    if (closed || retry) return;
    retry = setTimeout(() => {
      retry = undefined;
      void sync();
    }, delay);
    retry.unref();
    delay = Math.min(30000, delay * 2);
  }

  const handles = createDirectoryHandles(observe, (directory, error) => {
    if (closed || isPausedPath(directory)) return;
    if (!safeDirectory(workspace, directory)) {
      // 已删除目录在 Windows 上可能不断触发回调，立即失效，随后重查父目录。
      void handles.release(dir => isWithin(directory, dir));
      const parent = directory === workspace ? workspace : path.dirname(directory);
      states.delete(parent);
      touch(parent);
      return;
    }
    if (error) {
      void handles.release(dir => dir === directory);
      problem(`监听异常：${messageOf(error)}`);
      scheduleRetry();
    }
    touch(directory);
  }, (_directory, error) => {
    problem(`监听失败：${messageOf(error)}`);
    scheduleRetry();
  });

  function publish(dirs: string[]): void {
    if (closed || !dirs.length) return;
    try { onChanged(dirs); } catch (error) {
      problem(`变更回调抛了：${messageOf(error)}`);
    }
  }

  const backfill = createBackfill(workspace, maxDepth, readDirectoryState,
    dir => closed || handles.has(dir) || isPausedPath(dir) || !safeDirectory(workspace, dir),
    publish, options.backfillMs ?? 1000);

  async function add(directory: string): Promise<void> {
    if (!safeDirectory(workspace, directory)) return;
    await handles.open(directory);
    if (closed || !handles.has(directory) || isPausedPath(directory)) return;
    // 对照挂接前的基线，覆盖 observe 尚未就绪且没有回调的窗口。
    if (!safeDirectory(workspace, directory) ||
        readDirectoryState(directory)?.signature !== states.get(directory)?.signature) touch(directory);
  }

  const sync = async (): Promise<void> => {
    if (closed) return;
    if (syncing) { resync = true; return; }
    syncing = true;
    try {
      do {
        resync = false;
        const desired = planDirectories(workspace, maxDepth, limit, states, preferred);
        if (desired === null) {
          // 读不到工作区（刚被删/还没建好）：保留现有观察者，等下一次变更再试
          problem(`扫不了 ${workspace}，这一轮不调整监听目录`);
          scheduleRetry();
          break;
        }
        const filtered = desired.filter((directory) => !isPausedPath(directory));
        const wanted = new Set(filtered);
        await handles.release(dir => !wanted.has(dir));
        if (closed || resync) continue;
        await Promise.all(filtered.filter(dir => !handles.has(dir) && !isPausedPath(dir)).map(add));
        if (closed || resync) continue;
        const uncovered: string[] = [];
        for (const dir of filtered) {
          if (path.relative(workspace, dir).split(path.sep).length >= maxDepth && dir !== workspace) continue;
          for (const child of states.get(dir)?.children ?? []) {
            if (!wanted.has(child) && !isPausedPath(child)) uncovered.push(child);
          }
        }
        backfill.setRoots(uncovered);
        if (!retry) delay = options.retryMs ?? 1000;
      } while (resync && !closed);
    } finally {
      syncing = false;
    }
  };

  function flush(): void {
    timer = null;
    const directories = [...pending];
    pending.clear();
    if (closed || directories.length === 0) return;
    const changed: string[] = [];
    let topology = false;
    for (const directory of directories) {
      if (isPausedPath(directory)) continue;
      const before = states.get(directory);
      const after = safeDirectory(workspace, directory) ? readDirectoryState(directory) : null;
      if (after && before?.signature === after.signature) continue;
      changed.push(directory);
      if (!after || !before || before.children.join('\0') !== after.children.join('\0')) topology = true;
      if (after) states.set(directory, after);
      else states.delete(directory);
    }
    publish(changed);
    if (topology) void sync();
  }

  function touch(directory: string): void {
    if (closed) return;
    pending.add(directory);
    if (timer) return;
    timer = setTimeout(flush, debounceMs);
    // 不吊住事件循环：宿主退出时不必等这个窗口
    if (typeof timer.unref === 'function') timer.unref();
  }

  await sync();

  const releasePrefix = async (targetDir: string): Promise<void> => {
    const normalized = path.resolve(targetDir);
    await handles.release(dir => isWithin(normalized, dir));
  };

  return {
    backend,
    directories: () => handles.directories().sort(),
    setSubscribed: active => backfill.setActive(active),
    prioritize(subject) {
      if (preferred === subject || closed) return;
      preferred = subject;
      void sync();
    },
    releasePrefix,
    async withPausedPrefix<T>(targetDir: string, fn: () => Promise<T>): Promise<T> {
      const normalized = path.resolve(targetDir);
      if (!isWithin(workspace, normalized)) return fn();
      pausedPrefixes.set(normalized, (pausedPrefixes.get(normalized) ?? 0) + 1);
      const prior = [...states].filter(([dir]) => isWithin(normalized, dir));
      try {
        await releasePrefix(normalized);
        // Windows 内核在 fs.watch / chokidar close 返回后仍需短暂排空 ReadDirectoryChangesW 句柄。
        if (process.platform === 'win32') {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        return await fn();
      } finally {
        const count = (pausedPrefixes.get(normalized) ?? 1) - 1;
        if (count) pausedPrefixes.set(normalized, count);
        else pausedPrefixes.delete(normalized);
        if (!closed && !isPausedPath(normalized)) {
          // 在新基线覆盖旧值之前核对暂停期间的变化。
          const changed: string[] = [];
          for (const [dir, before] of prior) {
            if (isPausedPath(dir)) continue;
            const after = safeDirectory(workspace, dir) ? readDirectoryState(dir) : null;
            if (before.signature !== after?.signature) changed.push(dir);
            states.delete(dir);
            pending.delete(dir);
          }
          const parent = normalized === workspace ? workspace : path.dirname(normalized);
          states.delete(parent);
          if (!prior.length) touch(parent);
          publish(changed);
          await sync();
        }
      }
    },
    async close() {
      closed = true;
      if (timer) clearTimeout(timer);
      if (retry) clearTimeout(retry);
      backfill.close();
      pending.clear();
      await handles.release(() => true);
    },
  };
}
