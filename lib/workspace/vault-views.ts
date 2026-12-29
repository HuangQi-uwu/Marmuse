import { isDirectory } from '../workspace/read-files.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml, YamlParseError } from '../core/yaml.ts';
import { cmpCodePoints } from '../core/format.ts';
import { pendingPublication, revisionWork } from '../workspace/revisions.ts';
import { running, readGenerations, ticketPhase } from '../workspace/course-generation.ts';

export function publicationLocked(dir: string): boolean {
  return running.has(dir) || revisionWork.has(dir) || pendingPublication(dir)
    || readGenerations(dir).some(job => ticketPhase(dir, path.basename(dir), job) === 'copying');
}

/* ── 按文件读的公用形状 ─────────────────────────────────────────────────── */

export interface FileView {
  file: string;
  present: boolean;
  text: string;
  bytes: number;
}

export interface YamlView extends FileView {
  /** 解析出来的值；解不开时是 null，原因在 `error`。 */
  value: unknown;
  error: { message: string; line: number } | null;
}

export function isFile(target: string): boolean {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

export function readFileView(file: string): FileView {
  try {
    const raw = fs.readFileSync(file);
    return { file, present: true, text: raw.toString('utf8'), bytes: raw.byteLength };
  } catch (error) {
    // ENOENT / EISDIR 是「没有这份东西」，交给调用方决定怎么报；别的（EACCES 之类）是真故障
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'EISDIR' || code === 'ENOTDIR') {
      return { file, present: false, text: '', bytes: 0 };
    }
    throw new Error(`读不了 ${file}：${(error as Error).message}`);
  }
}

/**
 * 读一份 YAML：**解析失败不抛**，变成 `error` 字段。
 * 校验工具要的是「逐条问题」，让解析异常穿透 guard 会把一条本该带行号的报告变成一句崩溃。
 */
export function readYamlView(file: string): YamlView {
  const view = readFileView(file);
  if (!view.present) return { ...view, value: null, error: null };
  try {
    return { ...view, value: parseYaml(view.text, { file }), error: null };
  } catch (error) {
    if (error instanceof YamlParseError) {
      return { ...view, value: null, error: { message: error.message, line: error.line } };
    }
    throw error;
  }
}

/* ── 交接暂存区的盘上快照 ───────────────────────────────────────────────── */

export interface StageEntryView {
  path: string;
  kind: 'file' | 'dir' | 'symlink' | 'other';
  sha256?: string;
  target?: string;
}

export interface StageView {
  stage: string;
  present: boolean;
  entries: StageEntryView[];
  manifest: FileView;
  ticket: string;
}

function sha256(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** `deliver/` 与 `handoff.json` 的盘上快照——形状与 `lib/core/validate.ts` 的 `StageEntry` 对齐。 */
export function stageSnapshot(stage: string): StageView {
  const entries: StageEntryView[] = [];
  const walk = (directory: string, prefix = ''): void => {
    for (const dirent of fs.readdirSync(directory, { withFileTypes: true })
      .sort((a, b) => cmpCodePoints(a.name, b.name))) {
      const relative = prefix ? `${prefix}/${dirent.name}` : dirent.name;
      const full = path.join(directory, dirent.name);
      if (dirent.isSymbolicLink()) {
        entries.push({ path: relative, kind: 'symlink', target: fs.readlinkSync(full) });
      } else if (dirent.isDirectory()) {
        entries.push({ path: relative, kind: 'dir' });
        walk(full, relative);
      } else if (dirent.isFile()) {
        entries.push({ path: relative, kind: 'file', sha256: sha256(full) });
      } else {
        entries.push({ path: relative, kind: 'other' });
      }
    }
  };
  // .stage 和批次均须为科目内的独立目录。拒绝借用同工作区其他批次的交付物。
  const present = isDirectory(stage) && !fs.lstatSync(path.dirname(stage)).isSymbolicLink()
    && !fs.lstatSync(stage).isSymbolicLink();
  if (present) walk(stage);
  const regular = (name: string): FileView => {
    const file = path.join(stage, name);
    return entries.some(entry => entry.path === name && entry.kind === 'file')
      ? readFileView(file) : { file, present: false, text: '', bytes: 0 };
  };
  return { stage, present, entries, ticket: regular('task.json').text, manifest: regular('handoff.json') };
}

/** 文件头取几个字节：四种位图的宽高都在前 30 字节里（`lib/core/image.ts`）。 */
const POOL_HEAD_BYTES = 64;

/** 只读文件头那几个字节——**不把整张图读进内存**（图片库单张上限 500 KB，一份库几十张）。 */
function poolHead(file: string): Uint8Array {
  try {
    const handle = fs.openSync(file, 'r');
    try {
      const buffer = Buffer.alloc(POOL_HEAD_BYTES);
      const read = fs.readSync(handle, buffer, 0, POOL_HEAD_BYTES, 0);
      return buffer.subarray(0, read);
    } finally {
      fs.closeSync(handle);
    }
  } catch {
    return new Uint8Array(0);
  }
}

/** 图片库目录里的图片清单（名字 + 字节数 + 文件头）；目录不在就是空清单，不抛。 */
function listPoolFiles(dir: string): { name: string; bytes: number; head: Uint8Array }[] {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = path.join(dir, entry.name);
      return { name: entry.name, bytes: fs.statSync(file).size, head: poolHead(file) };
    })
    .sort((a, b) => cmpCodePoints(a.name, b.name));
}

/** 一个科目的图片库整幅视图：索引原文、图片清单（含文件头）、以及「索引写错地方」的旁证。 */
export interface AssetsView {
  dir: string;
  poolDir: string;
  index: FileView;
  misplacedIndex: boolean;
  files: { name: string; bytes: number; head: Uint8Array }[];
}

export function assetsView(subjectDir: string): AssetsView {
  const poolDir = path.join(subjectDir, 'assets', 'img', 'pool');
  return {
    dir: subjectDir,
    poolDir,
    index: readFileView(path.join(subjectDir, 'assets', 'img', 'pool.md')),
    misplacedIndex: isFile(path.join(poolDir, 'pool.md')),
    files: listPoolFiles(poolDir),
  };
}
