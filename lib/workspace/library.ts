/* 将工作区读取为阅读端的学习库快照。课件正文与题库随节点返回，
   workspace 标识当前工作区，memory_md 保留空字符串以兼容旧客户端。
   空工作区返回空科目列表。缺失可选文件与解析失败应分别处理，
   调用方可通过 isolateBrokenSubjects 隔离无法读取的科目。 */

import path from 'node:path';
import { hostFile } from './configuration.ts';
import { DEFAULT_LIBRARY_NAME } from './library-protocol.ts';
import fs from 'node:fs';
import type { LibraryPayload, SubjectPayload, UnreadableSubject } from './library-types.ts';
import { isDirectory } from './read-files.ts';
import { cmpCodePoints } from '../core/format.ts';
import { buildSubject } from './library-subject.ts';
import { readLearnerName } from './personalization.ts';
import { listArchivedSummaries } from './storage.ts';

export { buildSubject };

function readLibraryName(learningDir: string): string {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(learningDir, 'library.json'), 'utf8')) as { name?: unknown };
    return typeof value.name === 'string' && value.name.trim() ? value.name.trim() : DEFAULT_LIBRARY_NAME;
  } catch {
    return DEFAULT_LIBRARY_NAME;
  }
}

/* ── 入口 ──────────────────────────────────────────────────────────────── */

/**
 * 读一个学习工作区，产出阅读端要的整份 JSON。
 *
 * @param {{workspace: string, root?: string, isolateBrokenSubjects?: boolean}} options
 *   workspace：工作区目录（其中含 .learning/），相对路径按 root（默认进程 cwd）解析；
 *   root：项目根，只用来解析相对路径；
 *   isolateBrokenSubjects：一门科目读不出来时把错误记进 `unreadable` 继续读其余科目
 *   （阅读端用）；省略则照旧当场抛错，要完整快照的调用方（原生工具）用这个默认。
 * @returns {object} 可直接 JSON.stringify 的 payload
 */
export function hasActiveCoachSession(subjectDir: string): boolean {
  const stageDir = path.join(subjectDir, '.stage');
  try {
    if (!isDirectory(stageDir)) return false;
    return fs.readdirSync(stageDir).some((name) => name.startsWith(hostFile('marmuse-coach-')) && name.endsWith('session.json'));
  } catch {
    return false;
  }
}

interface LibraryOptions {
  workspace?: string;
  root?: string;
  isolateBrokenSubjects?: boolean;
  includePlanning?: boolean;
  readOnly?: boolean;
  includeArchived?: boolean;
  subjectFilter?: ReadonlySet<string>;
}

export function buildLibrary(
  options: LibraryOptions = {},
): LibraryPayload {
  const { workspace: workspaceOption } = options;
  if (typeof workspaceOption !== 'string' || workspaceOption === '') {
    throw new Error('buildLibrary 需要 workspace：学习工作区目录的路径（其中应含 .learning/subjects/）');
  }
  const base = options.root ? path.resolve(options.root) : process.cwd();
  const workspace = path.resolve(base, workspaceOption);
  const learningDir = path.join(workspace, '.learning');
  const subjectsDir = path.join(learningDir, 'subjects');

  if (!isDirectory(subjectsDir)) {
    throw new Error(`找不到学习工作区：${subjectsDir} 不是目录（workspace=${workspace}）`);
  }

  const subjectDirs = fs.readdirSync(subjectsDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && (!options.subjectFilter || options.subjectFilter.has(entry.name)))
    .map((entry) => entry.name)
    .sort(cmpCodePoints);

  // 建课时会先建目录再填内容，所以零节点的科目直接跳过，不出现在阅读端。
  /* 一门读不出来只坏这一门——**只有阅读端这条路开这个开关**。
     默认仍是「坏数据当场抛错、不静默降级」：原生工具要的是完整快照，少一门就该停。
     阅读端相反：它要让其余科目照常打开，并点名是哪门、哪份文件第几行（`unreadable`）。
     以前这里一律抛，一门坏就把整份 payload 作废，页面只剩「读不到学习工作区」那张卡——
     把「一门坏」说成了「工作区没了」。开关开着也**不是静默**：坏的那门带着错误进 payload。 */
  const subjects: SubjectPayload[] = [];
  const unreadable: UnreadableSubject[] = [];
  for (const name of subjectDirs) {
    try {
      const subjectDir = path.join(subjectsDir, name);
      const subject = buildSubject(subjectDir, name, workspace, options.readOnly);
      if (subject.nodes.length > 0 || (options.includePlanning && hasActiveCoachSession(subjectDir))) {
        subjects.push(subject);
      }
    } catch (error) {
      if (!options.isolateBrokenSubjects) throw error;
      unreadable.push({ dir: name, error: error instanceof Error ? error.message : String(error) });
    }
  }
  /* 一个可用科目都没有时给一份**空清单**，不抛错：这是「工作区在、课还没建」，
     不是读盘失败。原来这里抛错，页面于是只能显示「读不到学习工作区」那张错误卡——
     把「还没有科目」说成了「读不出来」，而阅读端本来就有一条 `subjects.length === 0`
     的空态分支（`client/src/` 的主页壳）能照实说这句话；原生工具那一侧同一条判据
     也早就写着「有目录但没有可用科目（建课建到一半）也算『还没有科目』，照实说而不是崩」
     （`lib/tools/context.ts` 现在把这句话自己说出来了）。真正该报「读不到工作区」的只剩
     上面那条：`.learning/subjects/` 这个目录根本不在。 */

  // 注意：这里与参考实现一样取**字典序**最大再截前 10 位，不是按时间先后比大小。
  // 两种写法在 updated_at 混用「只有日期」与「带时区时间戳」时结果不同，见交付说明。
  const updated = subjects.map((subject) => subject.updated_at).filter(Boolean).sort(cmpCodePoints);

  const archived = options.includeArchived ? listArchivedSummaries(workspace) : undefined;
  const learnerName = readLearnerName(workspace);
  return {
    workspace,
    library_name: readLibraryName(learningDir),
    generated_at: new Date().toISOString(),
    today: updated.length === 0 ? '' : updated[updated.length - 1].slice(0, 10),
    memory_md: '',
    ...(learnerName ? { learner_name: learnerName } : {}),
    subjects,
    unreadable,
    ...(archived !== undefined ? { archived } : {}),
  };
}

/** 读盘并构建。与 buildLibrary 同一实现，只是名字更贴合调用点的读法。 */
export function readLibrary(
  options: LibraryOptions = {},
): LibraryPayload {
  return buildLibrary(options);
}

export default buildLibrary;
