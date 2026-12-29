import { isLegacyProgress } from './progress-format.ts';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SubjectPayload, SubjectNode } from './library-types.ts';
import type { indexLessons } from './library-files.ts';
import { readYaml, pick, readYamlList, pyStr } from './library-files.ts';
import { checkProgressRows, checkNodeStatus, TIERS } from '../core/rules.ts';
import { readGenerations, ticketPhase, generationStatus } from './course-generation.ts';
import { isPlainObject } from '../core/schema.ts';
import { readNode } from './library-node.ts';
import { supplementalLessons, supplementMeta, supplementJobs } from './supplements.ts';
import { listReference } from './reference.ts';
import { checkMisconceptions } from '../core/misconceptions.ts';
import { resolveSubjectCover } from './cover.ts';
import { parseMission, parseGlossary, readRecords } from './library-materials.ts';
import { readTextIfPresent } from './read-files.ts';
import { readSettings } from './course-settings.ts';
import { readCourseQaSettings } from './qa-settings.ts';
import { summarizeCourseUsage } from './usage.ts';

/* ── 科目 ──────────────────────────────────────────────────────────────── */

const misconceptionSchema = JSON.parse(fs.readFileSync(
  new URL('../../schemas/misconceptions.schema.json', import.meta.url), 'utf8',
));

export function buildSubject(subjectDir: string, dirName: string, workspace: string, readOnly = false): SubjectPayload {
  const subject = readYaml(path.join(subjectDir, 'subject.yaml'));
  const curriculum = readYaml(path.join(subjectDir, 'curriculum.yaml'));
  if (Object.hasOwn(subject, 'course_mode')) throw new Error('subject.yaml 顶层 course_mode 已退役，请核对原件。');
  if (Object.hasOwn(curriculum, 'mode')) throw new Error('curriculum.yaml 顶层 mode 已退役，请核对原件。');
  const progress = readYaml(path.join(subjectDir, 'progress.yaml'));
  checkProgressRows(progress);
  const slug = typeof subject.slug === 'string' && subject.slug || dirName;
  const jobs = readGenerations(subjectDir);
  const phases = new Map(jobs.map(job => [job.node, ticketPhase(subjectDir, slug, job)]));

  const nodesIn = curriculum.nodes === undefined ? [] : curriculum.nodes;
  if (!Array.isArray(nodesIn)) {
    throw new Error(`curriculum.yaml 的 nodes 不是列表：${path.join(subjectDir, 'curriculum.yaml')}`);
  }
  for (const [i, node] of nodesIn.entries()) {
    if (!isPlainObject(node) || typeof node.id !== 'string' || !node.id.trim()) {
      throw new Error('curriculum.yaml 的 nodes[' + i + '].id 必须是非空字符串。');
    }
    if (node.prerequisites !== undefined && (!Array.isArray(node.prerequisites)
        || node.prerequisites.some(id => typeof id !== 'string' || !id.trim()))) {
      throw new Error('curriculum.yaml 的 nodes[' + i + '].prerequisites 必须是非空字符串组成的列表。');
    }
    checkNodeStatus(node, 'curriculum.yaml 节点 ' + (node?.id ?? i + 1));
  }
  const edgesIn = curriculum.edges === undefined ? [] : curriculum.edges;
  if (!Array.isArray(edgesIn)) throw new Error('curriculum.yaml 的 edges 不是列表。');
  const rawChapterDetails = curriculum.chapters;
  if (rawChapterDetails !== undefined && !Array.isArray(rawChapterDetails)) {
    throw new Error(`curriculum.yaml 的 chapters 不是列表：${path.join(subjectDir, 'curriculum.yaml')}`);
  }
  const chapterDetails = (rawChapterDetails || []).map((chapter: unknown, index: number) => {
    if (!isPlainObject(chapter) || chapter.number !== index + 1
        || typeof chapter.title !== 'string' || !chapter.title.trim()
        || typeof chapter.objective !== 'string' || !chapter.objective.trim()) {
      throw new Error(`curriculum.yaml 的 chapters[${index}] 缺少有效的 number、title 或 objective`);
    }
    return { number: chapter.number, title: chapter.title, objective: chapter.objective };
  });
  /* 大纲里的 edges 不再进载荷（阅读端不画连线了，`subject.edges` 没有消费方）。
     但「坏数据当场抛错、不静默降级」这条读盘纪律留着：形状不对的 edges 仍然在这里炸，
     与 `nodes` / 题库同一口径。环检测仍在 `lib/core/validate.ts`（prerequisites + edges）。 */
  for (const [i, edge] of edgesIn.entries()) {
    if (!isPlainObject(edge) || typeof edge.from !== 'string' || !edge.from.trim()
        || typeof edge.to !== 'string' || !edge.to.trim()) {
      throw new Error('curriculum.yaml 的 edges[' + i + '] 缺少 from/to 或编号无效。');
    }
  }
  const progressNodes = pick(progress, 'nodes', null) || {};
  let chapters = 0;
  const scope = { workspace, slug, phases, lessons: new Map<string, ReturnType<typeof indexLessons>>() };

  const nodes: SubjectNode[] = [];
  for (const node of nodesIn) {
    const chapter = node.chapter === undefined ? 1 : node.chapter;
    if (!Number.isSafeInteger(chapter) || chapter < 1 || chapter < chapters || chapter > chapters + 1) {
      throw new Error('curriculum.yaml 章节需要从 1 开始按顺序连续排列');
    }
    chapters = chapter;
    nodes.push(readNode(scope, subjectDir, node, chapter, progressNodes));
  }

  if (rawChapterDetails !== undefined && chapterDetails.length !== chapters) {
    throw new Error(`curriculum.yaml 的 chapters 有 ${chapterDetails.length} 项，课程实际分为 ${chapters} 章`);
  }
  const extras: { created: number; node: SubjectNode }[] = [];
  const supplementIssues: string[] = [];
  for (const id of supplementalLessons(subjectDir)) {
    try {
      const dir = path.join(subjectDir, 'supplements', id);
      const meta = supplementMeta(dir);
      if (nodes.some(item => item.id === id)) throw new Error('编号与主线重复。');
      const extraProgress = readYaml(path.join(dir, 'progress.yaml'));
      checkProgressRows(extraProgress);
      const item = readNode(scope, dir, { ...meta, status: '未开始' }, 1, extraProgress.nodes ?? {});
      if (!item.lesson) throw new Error('未找到补课正文。');
      extras.push({ created: meta.created, node: item });
    } catch (error) {
      supplementIssues.push(id + ' · ' + (error instanceof Error ? error.message : '无法读取补课。'));
    }
  }
  const supplements = extras.sort((a, b) => a.created - b.created)
    .map(({ node }, i) => ({ ...node, number: '补 ' + String(i + 1).padStart(2, '0') }));
  const stats: Record<string, number> = {};
  for (const tier of TIERS) stats[tier] = nodes.filter((node) => node.tier === tier).length;

  // 「继续学」的候选：先找学习中的，没有就找第一个未开始的，全学完则回到最后一个节点
  const current: SubjectNode | null = nodes.find((node) => node.tier === '学习中')
    || nodes.find((node) => node.tier === '未开始')
    || (nodes.length > 0 ? nodes[nodes.length - 1] : null);

  const order: Record<string, number> = {};
  nodes.forEach((node, index) => { order[node.id] = index; });

  // 参考资料：与资料收集角色同放 reference/ 的本地教材、速查页与学生自加的讲义。
  // 清单与版本号必须同源，所以一起从 lib/workspace/reference.ts 取；目录不存在时给空清单 + 空清单的
  // 版本号（**不能给空串**：空串会让「第一次往空目录里写」没法带期望版本）。
  const { entries: reference, version: reference_version } = listReference({ subjectDir });

  const misconceptions = checkMisconceptions(readYamlList(path.join(subjectDir, 'misconceptions.yaml')), misconceptionSchema);

  const mission = parseMission(readTextIfPresent(path.join(subjectDir, 'MISSION.md')) ?? '');
  const settings = readSettings(subjectDir, String(subject.goal || ''), mission.sections, curriculum);
  if (settings.saved) {
    const { why, success, constraints, exclude, style } = settings.values;
    for (const [name, value] of Object.entries({ Why: why, 'Success looks like': success,
      Constraints: constraints, 'Out of scope': exclude, 'Teaching style': style })) {
      mission.sections[name] = value ? value.split('\n') : [];
    }
  }
  // 恢复中断任务可能更新暂存文件，先完成科目只读校验。
  const supplementsInProgress = supplementJobs(subjectDir, !readOnly);
  const missing = new Set(nodes.filter(n => !n.lesson).map(n => n.id));
  const generations = jobs.flatMap(job => {
    const state = generationStatus(subjectDir, job, phases.get(job.node) ?? null, settings.version,
      missing.has(job.node) ? job.node : undefined);
    return state ? [state] : [];
  });
  const glossaryText = readTextIfPresent(path.join(subjectDir, 'GLOSSARY.md')) ?? '';
  const glossaryVersion = createHash('sha256').update(glossaryText).digest('hex');
  const cover = resolveSubjectCover(subjectDir, pick(subject, 'cover', null));
  const qa_settings = readCourseQaSettings(workspace, subjectDir);
  const usage_summary = summarizeCourseUsage(subjectDir);
  return {
    slug,
    settings,
    qa_settings,
    ...(usage_summary ? { usage_summary } : {}),
    generations,
    generation: generations.find(state => state.active) ?? generations.at(-1) ?? null,
    name: String(pick(subject, 'name', slug)),
    goal: settings.values.goal,
    status: String(pick(subject, 'status', '')),
    ...(cover ? { cover } : {}),
    created_at: pyStr(pick(subject, 'created_at', '')),
    ...(isLegacyProgress(progress) ? { legacyProgress: true } : {}),
    updated_at: pyStr(pick(progress, 'updated_at', '')),
    project: isPlainObject(progress.project) && typeof progress.project.current === 'string' ? progress.project.current : '',
    mission,
    glossary: parseGlossary(glossaryText),
    glossary_version: glossaryVersion,
    resources_md: readTextIfPresent(path.join(subjectDir, 'RESOURCES.md')) ?? '',
    reference,
    reference_version,
    misconceptions,
    misconception_library: misconceptions,
    records: readRecords(path.join(subjectDir, 'learning-records')),
    nodes,
    ...(supplements.length ? { supplements } : {}),
    ...(supplementsInProgress.length ? { supplementJobs: supplementsInProgress } : {}),
    ...(supplementIssues.length ? { supplementIssues } : {}),
    chapters,
    chapter_details: chapterDetails,
    stats,
    continue_node: current === null ? '' : current.id,
    order,
  };
}
