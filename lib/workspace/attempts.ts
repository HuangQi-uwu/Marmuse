import { LIMITS, RECORD_ERRORS } from '../core/contracts.ts';
import { isDirectory, readTextIfPresent } from './read-files.ts';
import { subjectDirOf } from './paths.ts';
import { lessonDirectory } from './supplements.ts';
import { lessonRecord, isValidNodeId, lessonNumberOf, versionOfText, emptyVersion } from './lesson-record.ts';
import { writeAtomicFile } from './atomic-file.ts';
import { revisionRead, revisionHash } from './revisions.ts';
/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 服务端数据层 —— 作答数据的读取与写入

   `attempts/<NNNN>-<节点id>.json` 与课件**一一对应**（目标态规格 §5.3）：
   学生在课件里作答留下的记录（作答历史、错因、上次结果）写在这里，**绝不写回 `.quiz.json`**
   ——题库是模型写的课件内容文件，锚点与正文逐字对应，两边共写同一个文件随时会撞车。

   写入与 `reference/` 共用幂等和版本校验逻辑（见 `lib/core/fence.ts`）：
     · **幂等**：同一个 `operationId` 重放只回放上次的回执，不写第二遍；
     · **版本号**：`expectedVersion` 对不上就拒绝并**重读**当前内容，绝不覆盖别人的改动。
   并发来自两侧：学生答题（阅读端）与模型重出题（出题角色）。

   作答记录用于回顾单题结果，不负责生成复习计划。
   ───────────────────────────────────────────────────────────────────────── */

import fs from 'node:fs';
import path from 'node:path';

import { checkOperationId, fingerprintOf, OPERATION_ID_MAX } from '../core/fence.ts';
import { errorBody } from '../core/envelope.ts';
import type { AttemptEntry, QuestionAttempts, AttemptDraft, AttemptsData, AttemptsRead, AttemptsRefusal, AttemptsSuccess, AttemptsWriteResult } from './attempt-types.ts';
import { submitAttempt, type AttemptPort } from './attempt-submit.ts';
import { createScopedLedger } from './record-scope.ts';
import { checkPoolKinds } from '../core/questions.ts';

/* ── 形状 ──────────────────────────────────────────────────────────────── */

export type { AttemptEntry, QuestionAttempts, AttemptDraft, AttemptsData, AttemptsRead, AttemptsRefusal, AttemptsSuccess, AttemptsWriteResult } from './attempt-types.ts';

/* ── 常量 ──────────────────────────────────────────────────────────────── */

/** 一次写入里最多带多少道题：题数是课件规模决定的，这里只挡「有人拿它当数据库灌」。 */
const QUESTIONS_MAX = 200;

/** 草稿键上限：草稿只增不回收会把文件拖成无界；写侧按 `时` 驱逐最旧的，不设 TTL。 */
const DRAFT_MAX = 200;

/** 主观题文本（草稿与历史快照同一上限）：粘贴十万字进来的，写入侧截断而不是拒绝——拒绝会让人丢整段。 */
const TEXT_MAX = LIMITS.answerCodePoints;

/** 落盘缩进：与 `.quiz.json` 一致（题库是 indent=2 手写风格，作答数据跟着走，diff 才好读）。 */
const JSON_INDENT = 2;

const attemptLedger = createScopedLedger<AttemptsSuccess>();

/* ── 读取 ──────────────────────────────────────────────────────────────── */

/** 一份读进来的对象 → `AttemptsData`；形状不对（顶层不是对象）返回 null。 */
function toAttemptsData(value: unknown, nodeId: string, lessonName: string): AttemptsData | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.节点 !== undefined && raw.节点 !== nodeId) return null;
  if (!raw.题 || typeof raw.题 !== 'object' || Array.isArray(raw.题)) return null;
  if (raw.草稿 !== undefined && (!raw.草稿 || typeof raw.草稿 !== 'object' || Array.isArray(raw.草稿))) return null;
  const questions = raw.题 as Record<string, unknown>;
  const out: Record<string, QuestionAttempts> = {};
  for (const [id, entry] of Object.entries(questions)) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return null;
    const item = entry as Record<string, unknown>;
    const rows = item['作答历史'];
    const last = item['上次结果'];
    if (rows !== undefined && (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row)))) return null;
    if (last !== undefined && (!last || typeof last !== 'object' || Array.isArray(last))) return null;
    const history = Array.isArray(item['作答历史'])
      ? item['作答历史'].filter((one): one is Record<string, unknown> => typeof one === 'object' && one !== null)
      : [];
    out[id] = {
      id: typeof item.id === 'string' ? item.id : id,
      作答历史: history.map(normalizeEntry),
      上次结果: normalizeEntry(
        typeof item['上次结果'] === 'object' && item['上次结果'] !== null
          ? item['上次结果'] as Record<string, unknown>
          : (history[history.length - 1] ?? {}),
      ),
    };
  }
  const drafts: Record<string, AttemptDraft> = {};
  if (typeof raw['草稿'] === 'object' && raw['草稿'] !== null && !Array.isArray(raw['草稿'])) {
    for (const [id, entry] of Object.entries(raw['草稿'] as Record<string, unknown>)) {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return null;
      const item = entry as Record<string, unknown>;
      if (typeof item['文本'] !== 'string') return null;
      drafts[id] = {
        文本: item['文本'],
        时: typeof item['时'] === 'string' ? item['时'] : '',
      };
    }
  }
  const data: AttemptsData = {
    节点: typeof raw['节点'] === 'string' ? raw['节点'] : nodeId,
    课件: typeof raw['课件'] === 'string' ? raw['课件'] : lessonName,
    幂等键: typeof raw['幂等键'] === 'string' ? raw['幂等键'] : undefined,
    最后写入: typeof raw['最后写入'] === 'string' ? raw['最后写入'] : '',
    题: out,
  };
  // 空对象不落进去：旧文件读回来还是旧形状，深比较（与旧套件）不用为「多了一个空草稿」改
  if (Object.keys(drafts).length > 0) data.草稿 = drafts;
  return data;
}

/** 历史里的一条：认不出的值一律退回安全默认（宁可少显示一条，也不要给界面一个错的值）。 */
function normalizeEntry(value: Record<string, unknown>): AttemptEntry {
  const chosen = value['选'];
  const entry: AttemptEntry = {
    时: typeof value['时'] === 'string' ? value['时'] : '',
    选: typeof chosen === 'number' && Number.isInteger(chosen) ? chosen : null,
    对: value['对'] === true,
  };
  if (typeof value['自评'] === 'string') entry.自评 = value['自评'];
  if (typeof value['错因'] === 'string') entry.错因 = value['错因'];
  if (typeof value['预测'] === 'string') entry.预测 = value['预测'];
  if (typeof value['作答'] === 'string') entry.作答 = value['作答'];
  return entry;
}

/** 一次读盘：文本 + 解析后的数据 + 版本号。三个出口共用，栅栏才不会自己抖。 */
function loadAttempts(subjectDir: string, node: string, number: string, lessonName: string):
  { text: string | null; data: AttemptsData | null; version: string; file: string; corrupt: boolean } {
  const file = lessonRecord(subjectDir, 'attempts', number + '-' + node);
  let text: string | null;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch (error) { text = (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : ''; }
  if (text === null) return { text: null, data: null, version: emptyVersion(file), file, corrupt: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // JSON 坏了：当成「读不到」，但版本号仍按原文算——写侧据此能拒绝覆盖一份坏文件
    return { text, data: null, version: versionOfText(text), file, corrupt: true };
  }
  const data = toAttemptsData(parsed, node, lessonName);
  return { text, data, version: versionOfText(text), file, corrupt: data === null };
}

/**
 * 读一个节点的作答数据。文件不在、科目/节点不合法、JSON 坏了、形状不对——一律返回 `null`。
 *
 * **坏了也不抛**：作答数据是**派生记录**（删除记录不影响课件内容），一份写坏的
 * 作答文件不该让整份 payload 崩掉、更不该拦住学生看课件。读不到就当没作答过。
 */
export function readAttempts({ workspace, subject, node }:
  { workspace?: unknown; subject?: unknown; node?: unknown } = {}, index?: Parameters<typeof lessonNumberOf>[2]): AttemptsRead | null {
  const subjectDir = lessonDirectory(subjectDirOf(workspace, subject), node);
  if (subjectDir === null || !isValidNodeId(node)) return null;
  const number = lessonNumberOf(path.join(subjectDir, 'lessons'), node, index);
  if (number === null) return null;
  const loaded = loadAttempts(subjectDir, node, number, `${number}-${node}.md`);
  if (loaded.data === null) return null;
  return { data: loaded.data, version: loaded.version, file: loaded.file };
}

/** 现有作答数据的版本号；文件不在时给**空清单的基线**（不能给空串：第一次作答没法带期望版本）。 */
export function attemptsVersion({ workspace, subject, node }:
  { workspace?: unknown; subject?: unknown; node?: unknown } = {}, index?: Parameters<typeof lessonNumberOf>[2]): string {
  const subjectDir = lessonDirectory(subjectDirOf(workspace, subject), node);
  if (subjectDir === null || !isValidNodeId(node)) return '';
  const number = lessonNumberOf(path.join(subjectDir, 'lessons'), node, index);
  if (number === null) return '';
  return loadAttempts(subjectDir, node, number, `${number}-${node}.md`).version;
}

/* ── 写入 ──────────────────────────────────────────────────────────────── */

function refusal(status: number, error: string, message: string): AttemptsRefusal {
  return { status, ...errorBody(error, message) };
}

/** now 可注入（测试用）：Date / 毫秒数 / 可解析的字符串都行，读不出来的退回当前时间。 */
function toIso(now: unknown): string {
  if (now === undefined || now === null) return new Date().toISOString();
  const date = new Date(now as string | number | Date);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

/** 一次作答的入参：`选`/`自评`/`错因` 由调用方按题型给，这里只做形状收敛。 */
export interface AttemptInput {
  选?: unknown;
  对?: unknown;
  自评?: unknown;
  错因?: unknown;
  /** 预测验证题：学生先写下的预测（纯文本）。 */
  预测?: unknown;
  /** 开放题：自评时快照进历史的那份文本。 */
  作答?: unknown;
  /**
   * 平时打字的那条通道：**只带 `草稿` 的条目**走这一支。它不 push 历史、不动 `上次结果`，
   * 只更新顶层 `草稿[题 id]`——把防抖自动保存塞进 append-only 历史会把 50 条配额灌满，
   * 并把真正的自评挤掉。
   */
  草稿?: unknown;
}

/** 文本上限按**码点**截：按 UTF-16 长度切会把 emoji 的代理对劈成半个。 */
function capText(value: string): string {
  const points = Array.from(value);
  return points.length <= TEXT_MAX ? value : points.slice(0, TEXT_MAX).join('');
}

/** 草稿的 `时` 排序键；认不出时间的按最旧算（宁可先驱逐，也不让它永久占坑）。 */
function draftTime(draft: AttemptDraft | undefined): number {
  const raw = draft && typeof draft.时 === 'string' ? draft.时 : '';
  const time = Date.parse(raw);
  return Number.isFinite(time) ? time : 0;
}

/**
 * 草稿键只增不回收→写侧到上限时按 `时` 保留最新 200 条。
 * `keepIds` 是**本次写入**的题：即使它的时间戳比谁都旧，也不能刚写进去就被自己驱逐。
 * 驱逐**只删键、不重排**：留下的键保持原文件里的先后，一次驱逐不会让整段草稿重新排序
 * （否则写一条新草稿就能把 200 条的 diff 全翻一遍）。
 */
export function pruneDrafts(
  drafts: Record<string, AttemptDraft>,
  keepIds: string[] = [],
): Record<string, AttemptDraft> {
  const ids = Object.keys(drafts);
  if (ids.length <= DRAFT_MAX) return drafts;
  const keep = new Set(keepIds.filter((id) => Object.prototype.hasOwnProperty.call(drafts, id)));
  // 先定「留谁」：本次写入的必留，其余按 `时` 从新到旧补满上限
  const survivor = new Set(keep);
  const rest = ids
    .filter((id) => !survivor.has(id))
    .sort((a, b) => draftTime(drafts[b]) - draftTime(drafts[a]) || a.localeCompare(b));
  for (const id of rest) {
    if (survivor.size >= DRAFT_MAX) break;
    survivor.add(id);
  }
  // 再按原键序重建：顺序与输入逐字一致，只有被驱逐的键消失
  const out: Record<string, AttemptDraft> = {};
  for (const id of ids) {
    if (survivor.has(id)) out[id] = drafts[id];
  }
  return out;
}

/** 入参 → 一条历史记录。认不出的值按「没选、不对」收——**不猜**（猜成「对了」最坏）。 */
function toEntry(raw: AttemptInput, at: string): AttemptEntry {
  const chosen = raw.选;
  const entry: AttemptEntry = {
    时: at,
    选: typeof chosen === 'number' && Number.isInteger(chosen) && chosen >= 0 ? chosen : null,
    对: raw.对 === true,
  };
  if (typeof raw.自评 === 'string' && raw.自评.trim() !== '') entry.自评 = raw.自评.trim();
  if (typeof raw.错因 === 'string' && raw.错因.trim() !== '') entry.错因 = raw.错因.trim();
  // `预测` 与 `作答` 都是学生自己写的正文：**原样落盘**（缩进/换行/首尾空格有意义），只按上限截断；
  // 空判据统一按 trim 后的值——只含空白的文本不算写过，两边都不占键。
  if (typeof raw.预测 === 'string' && raw.预测.trim() !== '') entry.预测 = capText(raw.预测);
  if (typeof raw.作答 === 'string' && raw.作答.trim() !== '') entry.作答 = capText(raw.作答);
  return entry;
}

/**
 * 追加一次作答（或一次批量作答），落进 `attempts/<NNNN>-<节点id>.json`。
 *
 * 返回 `{ok:true, attempts, version}` 或 `{ok:false, status, error, message, attempts?, version?}`。
 * 拒绝码与 `writeReference` 同一套：`operation-id-invalid` / `subject-invalid` / `node-invalid` /
 * `lesson-missing` / `questions-invalid` / `expected-version-required` / `operation-id-conflict` /
 * `version-conflict` / `write-failed`。
 *
 * `questions` 是「题 id → 这次作答」的映射（题 id = `<锚点文本>#<题号>`）。同一次调用里
 * 每一道题各追加一条历史；**没有幂等键的写入一律拒绝**——没有它就分不清双击与新作答。
 */
export function writeAttempts({ workspace, subject, node, questions, quizVersion, expectedVersion, operationId, now }:
  { workspace?: unknown; subject?: unknown; node?: unknown; questions?: unknown; quizVersion?: unknown;
    expectedVersion?: unknown; operationId?: unknown; now?: unknown } = {}): AttemptsWriteResult {
  // 先把请求体过一遍再碰台账：坏请求不该占用一个 operationId（与 writeReference 同一顺序）
  const verdict = checkOperationId(operationId);
  if (!verdict.ok) {
    return refusal(400, 'operation-id-invalid',
      `缺少或过长的 operationId（上限 ${OPERATION_ID_MAX} 字符）：没有它没法区分重复提交与新作答`);
  }
  const opId = verdict.id;

  const subjectDir = lessonDirectory(subjectDirOf(workspace, subject), node);
  if (subjectDir === null) {
    return refusal(400, 'subject-invalid', '科目名不合法：不能为空，也不能带 / 、\\ 或 ..');
  }
  if (!isDirectory(subjectDir)) {
    return refusal(400, 'subject-invalid', `科目不存在：${String(subject)}`);
  }
  if (!isValidNodeId(node)) {
    return refusal(400, 'node-invalid',
      `节点 id 不合法：${JSON.stringify(node)}（要匹配 curriculum.yaml 的 nodes[].id：小写字母数字，用 . 或 - 分段）`);
  }
  const number = lessonNumberOf(path.join(subjectDir, 'lessons'), node);
  if (number === null) {
    // 作答数据与课件一一对应：课件不在就说明这个节点还没有可作答的东西，别先造一份空档案
    return refusal(400, 'lesson-missing', `找不到节点 ${node} 的课件（lessons/<NNNN>-${node}.md）：作答数据与课件一一对应`);
  }
  const revision = revisionRead(subjectDir, node);
  if (revision?.phase === 'copying') return refusal(409, RECORD_ERRORS.questions, '课件正在发布，请稍后刷新再作答。');
  const quizFile = path.join(subjectDir, 'lessons', number + '-' + node + '.quiz.json');
  const quizRaw = readTextIfPresent(quizFile);
  if (!quizRaw) return refusal(400, RECORD_ERRORS.questions, '没有可读取的题库，不能写入作答。');
  if (quizVersion !== undefined || revision) {
    if (quizVersion !== revisionHash(quizRaw + (revision?.epoch || ''))) return refusal(409, RECORD_ERRORS.questions, '题库已更新，请刷新课件后重新核对。');
  }
  // 旧客户端可直接提交作答，须在落盘前按当前题库独立核验题型。
  let quiz;
  try { quiz = JSON.parse(quizRaw); }
  catch { return refusal(400, RECORD_ERRORS.questions, '题库不是合法 JSON，不能写入作答。'); }
  if (!quiz || typeof quiz !== 'object' || Array.isArray(quiz)
    || Object.values(quiz).some(group => !Array.isArray(group) || !group.length)) {
    return refusal(400, RECORD_ERRORS.questions, '题库必须是锚点到非空题目数组的映射。');
  }
  const [issue] = checkPoolKinds(quiz, { poolFile: path.basename(quizFile), poolRaw: quizRaw });
  if (issue) return refusal(400, RECORD_ERRORS.questions, `${issue.file}:${issue.line} ${issue.message}`);
  if (typeof questions !== 'object' || questions === null || Array.isArray(questions)) {
    return refusal(400, RECORD_ERRORS.questions, 'questions 必须是「题 id → 这次作答」的对象');
  }
  const items = Object.entries(questions as Record<string, AttemptInput>);
  if (items.length === 0) {
    return refusal(400, RECORD_ERRORS.questions, 'questions 是空的：没有作答内容就没有要写的东西');
  }
  if (items.length > QUESTIONS_MAX) {
    return refusal(400, RECORD_ERRORS.questions, `一次最多写 ${QUESTIONS_MAX} 道题，实际 ${items.length} 道`);
  }
  for (const [id, item] of items) {
    if (typeof id !== 'string' || id.trim() === '') {
      return refusal(400, RECORD_ERRORS.questions, '题 id 不能是空串（写法：<锚点文本>#<题号>）');
    }
    if (typeof item !== 'object' || item === null) {
      return refusal(400, RECORD_ERRORS.questions, `题 ${id} 的作答必须是对象`);
    }
    if (item.草稿 !== undefined) {
      const draft = item.草稿;
      if (typeof draft !== 'object' || draft === null || Array.isArray(draft)
        || typeof (draft as Record<string, unknown>)['文本'] !== 'string') {
        return refusal(400, RECORD_ERRORS.questions, `题 ${id} 的草稿必须是 { 文本: string }`);
      }
      // 草稿条目只走草稿通道：混进 选/对/作答 会让「这到底算不算一次作答」变得不可判定
      for (const key of ['选', '对', '自评', '错因', '预测', '作答'] as const) {
        if (item[key] !== undefined) {
          return refusal(400, RECORD_ERRORS.questions, `题 ${id} 的草稿条目只带 草稿，不能同时带 ${key}`);
        }
      }
    }
  }
  const version = expectedVersion === undefined || expectedVersion === null ? '' : String(expectedVersion).trim();
  if (version === '') {
    return refusal(400, 'expected-version-required',
      '缺少 expectedVersion：先读一次 payload 拿到该节点的作答版本号再写（没有它挡不住覆盖别人的作答）');
  }

  const dir = path.join(subjectDir, 'attempts');
  const lessonName = `${number}-${node}.md`;
  const at = toIso(now);
  type NormalizedItem = { id: string; draft: AttemptDraft } | { id: string; entry: AttemptEntry };
  const normalized: NormalizedItem[] = items
    .map(([id, item]): NormalizedItem => {
      const cleanId = id.trim();
      if (item.草稿 !== undefined) {
        const draft = item.草稿 as Record<string, unknown>;
        // 时用服务端这一笔的时刻：客户端时钟不可信，草稿的「上次作答时间」也要跟历史同一把尺
        return { id: cleanId, draft: { 文本: capText(String(draft['文本'])), 时: at } };
      }
      return { id: cleanId, entry: toEntry(item, at) };
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // 指纹带上 `作答`（草稿带 `草稿.文本`）：同一道题两次不同的文本必须被认成**两次不同的写入**，
  // 否则同一个 operationId 重放会把后一段真实文本当成「重复提交」丢掉。
  const fingerprint = fingerprintOf([
    String(subject), node, lessonName, String(quizVersion ?? ''),
    ...normalized.map((one) => ('draft' in one
      ? `${one.id}\u0001草稿\u0001${one.draft.文本}`
      : `${one.id}\u0001作答\u0001${one.entry.选 ?? ''}\u0001${one.entry.对}\u0001${one.entry.自评 ?? ''}`
        + `\u0001${one.entry.错因 ?? ''}\u0001${one.entry.预测 ?? ''}\u0001${one.entry.作答 ?? ''}`)),
  ]);

  const ledger = attemptLedger(String(workspace));
  const port: AttemptPort = {
    inspect: () => loadAttempts(subjectDir, node, number, lessonName),
    replay: () => ledger.lookup(opId, fingerprint),
    // 冲突由 conflict() 重读当前记录并随响应带回版本与作答
    reject: (reason) => {
      if (reason === 'corrupt') {
        return refusal(409, 'record-corrupt', '现有作答记录已损坏，已停止覆盖，请先备份并修复该文件。');
      }
      if (reason === 'operation') {
        return conflict(RECORD_ERRORS.operation,
          '同一个 operationId 又提交了不同的作答：换个 operationId 再写（这次不写盘）',
          subjectDir, node, number, lessonName);
      }
      return conflict(RECORD_ERRORS.version,
        '作答数据已经变了：版本号对不上，这次不写（请按当前内容重来）',
        subjectDir, node, number, lessonName);
    },
    prune: pruneDrafts,
    save: (next) => {
      const body = `${JSON.stringify(next, null, JSON_INDENT)}\n`;
      try {
        fs.mkdirSync(dir, { recursive: true });
      } catch (error) {
        return refusal(500, 'write-failed', `建不了 attempts/ 目录：${error instanceof Error ? error.message : String(error)}`);
      }
      const file = lessonRecord(subjectDir, 'attempts', number + '-' + node);
      try {
        writeAtomicFile(file, body);
      } catch (error) {
        return refusal(500, 'write-failed', `写不了 ${path.basename(file)}：${error instanceof Error ? error.message : String(error)}`);
      }
      return { ok: true, attempts: next, version: versionOfText(body) };
    },
    remember: (result) => ledger.remember(opId, fingerprint, result),
  };
  return submitAttempt({
    node, lesson: lessonName, operationId: opId, expectedVersion: version, at, changes: normalized,
  }, port);
}

/** 拒绝并**重读**：把当前作答与版本号一起带回去（不引入文件锁）。 */
function conflict(error: string, message: string, subjectDir: string, node: string, number: string, lessonName: string): AttemptsRefusal {
  const current = loadAttempts(subjectDir, node, number, lessonName);
  const base: AttemptsRefusal = refusal(409, error, message);
  base.version = current.version;
  if (current.data !== null) base.attempts = current.data;
  return base;
}
