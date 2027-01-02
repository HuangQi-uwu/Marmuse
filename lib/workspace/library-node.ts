import { contentVersion } from './interactive.ts';
import path from 'node:path';
import type { ticketPhase } from './course-generation.ts';
import type { SubjectNode } from './library-types.ts';
import { indexLessons, lessonNumber, pick } from './library-files.ts';
import { readOptionalText } from './read-files.ts';
import { parseAnchors } from '../core/anchors.ts';
import { analyzeLessonPool } from '../core/lesson.ts';
import { readAttempts, attemptsVersion } from './attempts.ts';
import { readAnnotations, annotationsVersion } from './annotations.ts';
import { revisionRead, revisionHash, readBundle } from './revisions.ts';

interface LessonScope {
  workspace: string;
  slug: string;
  lessons: Map<string, ReturnType<typeof indexLessons>>;
  phases: ReadonlyMap<string, ReturnType<typeof ticketPhase>>;
}

export function readNode(scope: LessonScope, subjectDir: string, node: any, chapter: number, progressNodes: any): SubjectNode {
  const { workspace, slug, phases } = scope;
  const lessonsDir = path.join(subjectDir, 'lessons');
  const nodeId = node.id;
  // 中断在正文落盘与正式复验之间时，仍须先续办本课。
  let index = scope.lessons.get(lessonsDir);
  if (!index) {
    index = indexLessons(lessonsDir);
    scope.lessons.set(lessonsDir, index);
  }
  const lessonFile = phases.get(nodeId) === 'copying' ? null : index.files.get(String(nodeId)) ?? null;
  const record = { workspace, subject: slug, node: nodeId };
  const number = lessonNumber(lessonFile);
  const lessonMarkdown = lessonFile === null
    ? ''
    : readOptionalText(path.join(lessonsDir, lessonFile)) ?? '';

  // 题库路径是把课件的 .md 换成 .quiz.json（不是追加），与参考实现的 with_suffix 一致
  const poolFile = lessonFile === null
    ? null
    : path.join(lessonsDir, lessonFile.replace(/\.md$/, '.quiz.json'));
  let pool: Record<string, unknown> = {};
  let poolRaw = '';
  const raw = poolFile === null ? null : readOptionalText(poolFile);
  if (raw !== null) {
    poolRaw = raw;
    try {
      pool = JSON.parse(raw);
    } catch (error) {
      throw new Error(`题库不是合法 JSON：${poolFile}\n    ${(error as Error).message}`);
    }
    if (!pool || typeof pool !== 'object' || Array.isArray(pool)) {
      throw new Error(`${poolFile} 顶层必须是锚点到题目数组的映射。`);
    }
  }
  let interactive = '';
  if (lessonFile && lessonMarkdown.includes('interactive')) {
    try { interactive = readBundle(subjectDir, 'lessons/' + lessonFile.slice(0, -3)); }
    catch { /* 损坏的实验只影响当前交互块，正文仍可读。 */ }
  }
  const { reconciliation, issues: questionKinds } = analyzeLessonPool(
    parseAnchors(lessonMarkdown), pool, poolFile ? path.basename(poolFile) : '', poolRaw,
  );
  const { anchors, orphanKeys, orphans } = reconciliation;
  // 没有合法题型就没有可用的判分入口。显式题型的其余字段问题保留逐题诊断。
  const invalidKinds = questionKinds.filter(issue => {
    const group = pool[issue.anchor];
    return issue.code === 'unknown-kind' || (Array.isArray(group) && group[issue.index]?.kind == null);
  });
  if (invalidKinds.length) throw new Error(invalidKinds.map(issue =>
    `${issue.file}:${issue.line} 锚点「${issue.anchor}」第 ${issue.index + 1} 题，${issue.message}`).join('\n'));
  // 作答数据：与课件一一对应，只服务当场回顾；损坏记录单独标记，仍允许阅读课件
  const attempt = lessonFile === null
    ? null
    : readAttempts(record, index);
  // 课件页标注：与 attempts 是同一族，同样只读、坏了不抛。每个节点只走一次
  // 读取（读不到时再取一次空基线版本号——第一次标注要带上它，不能是空串）。
  const annotated = lessonFile === null
    ? null
    : readAnnotations(record, index);

  const run = (Object.hasOwn(progressNodes, nodeId) ? progressNodes[nodeId] : null) || {};
  // progress 只记有变化的节点，没写的按大纲里的初始快照算
  // 修订元数据损坏时仍允许阅读正式课件。写入端独立复核记录，不会据此覆盖旧版。
  let revision = null;
  if (lessonFile && /^[a-z0-9]+([.-][a-z0-9]+)*$/.test(nodeId)) {
    try { revision = revisionRead(subjectDir, nodeId); } catch { /* 修复面板报告具体错误 */ }
  }
  const rawStatus = run.status ?? node.status;

  return {
    id: nodeId,
    title: String(pick(node, 'title', nodeId)),
    objective: String(pick(node, 'objective', '')),
    problem: String(pick(node, 'problem', '')),
    concepts: node.concepts || [],
    pitfalls: node.pitfalls || [],
    realworld: String(pick(node, 'realworld', '')),
    practice: String(pick(node, 'practice', '')),
    resources: node.resources || [],
    prerequisites: node.prerequisites || [],
    chapter,
    tier: rawStatus,
    raw_status: rawStatus,
    notes: String(pick(run, 'notes', '')),
    number,
    // 课件正文整段内联：页面拿到 payload 就该能直接渲染，不必再回主机取一次
    lesson_md: lessonMarkdown,
    // 文件名也留着：正文里的相对图片是按 lessons/ 解析的，页面要靠它拼基准路径
    lesson: lessonFile === null ? '' : `${slug}/${lessonFile}`,
    pool,
    quiz_version: revisionHash(poolRaw + (revision?.epoch || '')),
    record_epoch: revision?.epoch || '', position_key: revision?.position || '',
    revision_version: contentVersion(lessonMarkdown, poolRaw, interactive),
    anchors,
    orphan_keys: orphanKeys,
    orphans,
    question_kinds: questionKinds,
    attempts: {
      present: attempt !== null,
      version: attempt === null
        ? attemptsVersion(record, index)
        : attempt.version,
      questions: attempt === null ? {} : attempt.data.题,
      drafts: attempt === null ? {} : (attempt.data.草稿 ?? {}),
    },
    // 标注按 id 升序（由 readAnnotations 归一化并排序）
    annotations: {
      present: annotated !== null,
      version: annotated === null
        ? annotationsVersion(record, index)
        : annotated.version,
      items: annotated === null ? [] : annotated.data.items,
    },
  };
}
