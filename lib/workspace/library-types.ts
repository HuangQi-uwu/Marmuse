import type { LessonOutline } from '../core/lesson-outline.ts';
import type { AnchorMatch } from '../core/anchors.ts';
import type { PoolKindIssue } from '../core/questions.ts';
import type { AttemptDraft } from './attempts.ts';
import type { Annotation } from './annotations.ts';
import type { readSettings } from './course-settings.ts';
import type { generationStatus } from './course-generation.ts';
import type { ReferenceEntry } from './reference.ts';
import type { Misconception } from '../core/misconceptions.ts';
import type { SubjectCover } from '../core/cover.ts';
import type { supplementJobs } from './supplements.ts';
import type { ArchivedSubjectSummary } from './storage.ts';
import type { CourseQaSettingsView } from './qa-settings.ts';
import type { CourseUsageBrief } from './usage.ts';

/* ── 形状 ──────────────────────────────────────────────────────────────────
   这一份 JSON 是与阅读端（client/src/）之间的契约：字段名、层级、空值口径都按它走。
   值域来自学习文件的地方标 unknown/any —— 那些地方本来就有运行期检查兜着，把检查
   改成类型收窄会连带改掉表达式，而这次迁移要求运行期逐字不变。 */

/** 术语表里的一条词。 */
export interface GlossaryTerm {
  term: string;
  def: string;
  node?: string;
  source?: string;
}

/** 术语表的一个 `## 分组`。 */
export interface GlossaryGroup {
  title: string;
  terms: GlossaryTerm[];
}

/** MISSION.md 解析出来的小节：`title` 是一级标题，`sections` 是「小节名 → 行数组」。 */
export interface Mission {
  title: string;
  sections: Record<string, string[]>;
}

/** 一条学习记录。 */
export interface LearningRecord {
  file: string;
  title: string;
  date: string;
  markdown: string;
}

/** 一个 lab 任务。 */
export interface Lab {
  dir: string;
  files: string[];
  readme: string;
}

/** 大纲里的一个节点，加上从文件里算出来的东西。 */
export interface SubjectNode extends LessonOutline {
  kind: string;
  objective: string;
  problem: string;
  concepts: unknown[];
  pitfalls: unknown[];
  realworld: string;
  practice: string;
  resources: unknown[];
  chapter: number;
  tier: string;
  raw_status: string;
  notes: string;
  number: string;
  lesson_md: string;
  lesson: string;
  quiz_version: string;
  revision_version: string;
  record_epoch: string;
  position_key: string;
  pool: Record<string, any>;
  anchors: AnchorMatch[];
  /** @deprecated 请使用含行号与题数的 orphans。 */
  orphan_keys: string[];
  /** 与 orphan_keys 同源，另带键在题库文件里的行号与题数（旧实现没有任何消费方） */
  orphans: { key: string; line: number; count: number }[];
  /** 题库里每道题的题型结论（未知题型 / 字段不全），带题库文件与行号 */
  question_kinds: PoolKindIssue[];
  /** 这个节点的作答数据（attempts/<NNNN>-<节点id>.json）；没作答过就是空 */
  attempts: AttemptsView;
  /** 这个节点的课件页标注（annotations/<NNNN>-<节点id>.json）；没标过就是空 */
  annotations: AnnotationsView;
  lab: Lab | null;
}

/** 阅读端要的作答数据：**只服务当场回顾**（「上次你选了 B」），不做汇总视图、不排期。 */
interface AttemptsView {
  /** 文件在不在——界面据此区分「没作答过」与「读不到」 */
  present: boolean;
  corrupt?: boolean;
  /** 写回时把它当 expectedVersion 带上来 */
  version: string;
  /** 题 id（<锚点文本>#<题号>）→ 这道题的作答记录 */
  questions: Record<string, unknown>;
  /**
   * 题 id → 主观题草稿。**与 questions 分开**：草稿是状态不是事件，不进历史、不改上次结果，
   * 只服务「切 tab / 刷新之后输入框里的字还在」。
   */
  drafts: Record<string, AttemptDraft>;
}

/**
 * 阅读端要的标注数据：课件页把高亮与注释贴回正文时用。
 *
 * 与 `AttemptsView` 同一口径：`present` 区分「没标过」与「读不到」，`version` 是写回时
 * 要带上的栅栏。标注**按 id 排序**给出去——对象键的顺序在 JSON 里不是契约，界面要稳定
 * 就由这里定序。Host 不在这里判 range 指向的块还在不在（块切分只由客户端说了算）。
 */
interface AnnotationsView {
  /** 文件在不在——界面据此区分「没标过」与「读不到」 */
  present: boolean;
  corrupt?: boolean;
  /** 写回时把它当 expectedVersion 带上来 */
  version: string;
  /** 当前全部标注，按 id 升序 */
  items: Annotation[];
}

/** 一份科目的 payload。 */
export interface SubjectPayload {
  slug: string;
  name: string;
  goal: string;
  status: string;
  cover?: SubjectCover;
  created_at: string;
  legacyProgress?: boolean;
  updated_at: string;
  project: string;
  mission: Mission;
  settings: ReturnType<typeof readSettings>;
  qa_settings?: CourseQaSettingsView;
  usage_summary?: CourseUsageBrief;
  generation: ReturnType<typeof generationStatus>;
  generations: NonNullable<ReturnType<typeof generationStatus>>[];
  glossary: GlossaryGroup[];
  glossary_version: string;
  resources_md: string;
  reference: ReferenceEntry[];
  reference_version: string;
  misconceptions: Misconception[];
  /** @deprecated 请使用 misconceptions。 */
  misconception_library: Misconception[];
  records: LearningRecord[];
  nodes: SubjectNode[];
  supplements?: SubjectNode[];
  supplementIssues?: string[];
  supplementJobs?: ReturnType<typeof supplementJobs>;
  chapters: number;
  chapter_details: { number: number; title: string; objective: string }[];
  stats: Record<string, number>;
  continue_node: string;
  order: Record<string, number>;
}

/** 一门读不出来的科目。payload 里**照旧带着它**，不是悄悄少一门。 */
export interface UnreadableSubject {
  /** 科目目录名。只敢信目录名：`subject.yaml` 可能正是坏的那一份。 */
  dir: string;
  /** 原样带出读盘错误——里面有 `<文件>:<行>:<列>` 与那行原文，学生照着能去修。 */
  error: string;
}

/** 阅读端拿到的整份快照。 */
export interface LibraryPayload {
  workspace: string;
  library_name?: string;
  generated_at: string;
  today: string;
  /** @deprecated 固定为空串。个人资料从独立接口读取。 */
  memory_md: string;
  learner_name?: string;
  subjects: SubjectPayload[];
  /**
   * 读不出来的科目。**只坏这一门**：它不进 `subjects`（读不出来就是读不出来），
   * 但错误原样递到阅读端，让学生看得见是哪门、哪份文件第几行——整页一张
   * 「读不到学习工作区」会把「一门坏」说成「工作区没了」，还把其余科目一起带走。
   * 只有 `isolateBrokenSubjects` 开着（阅读端那条路由）才会非空：原生工具走默认，
   * 读不全就当场抛。
   */
  unreadable: UnreadableSubject[];
  archived?: ArchivedSubjectSummary[];
}
