import path from 'node:path';
import { localDateOf } from './local-date.ts';
import { RevisionError } from './revision-error.ts';
import { usageSnapshot } from './usage-ledger.ts';
export { recordTaskUsage, recordSessionTurns, ingestSessionUsage, buildPortableUsageLedger, snapshotCourseUsage } from './usage-ledger.ts';
export type { SessionTurnSample } from './usage-ledger.ts';
import type { SubjectCover } from '../core/cover.ts';
import { courseIndex, readArchiveManifest, readCourseMeta, resolveCourseDir } from './course-index.ts';

export type UsageKind = 'main' | 'supplement' | 'revision' | 'qa' | 'coach';
export type UsageScope = 'active' | 'archive';

export interface UsageTotals {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  turns: number;
  main: number;
  supplement: number;
  revision: number;
  dialog: number;
}

export interface UsageTaskEntry {
  id: string;
  kind: UsageKind;
  title: string;
  node?: string;
  mode?: string;
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  turns: number;
  updatedAt: string;
}

export interface CourseUsageBrief extends UsageTotals {
  itemCount: number;
}

export interface CourseUsageSummary extends UsageTotals {
  slug: string;
  name: string;
  status: string;
  cover?: SubjectCover;
  archived: boolean;
  archivedAt: string;
  updatedAt: string;
  itemCount: number;
}

export interface WorkspaceUsageOverview {
  workspace: string;
  totals: UsageTotals;
  activeCount: number;
  archivedCount: number;
  active: CourseUsageSummary[];
  archived: CourseUsageSummary[];
}

export interface CourseUsageDetail {
  workspace: string;
  course: CourseUsageSummary;
  entries: UsageTaskEntry[];
}

function emptyTotals(): UsageTotals {
  return { totalTokens: 0, inputTokens: 0, outputTokens: 0, turns: 0, main: 0, supplement: 0, revision: 0, dialog: 0 };
}

function collectCourseEntries(subjectDir: string): { entries: UsageTaskEntry[]; totals: UsageTotals; latestAt: string } {
  const { nodeTitles, tasks: taskMap, ledger } = usageSnapshot(subjectDir);
  const entries: UsageTaskEntry[] = [];
  const totals = emptyTotals();
  let latestAt = '';

  const bump = (entry: UsageTaskEntry) => {
    entries.push(entry);
    totals.totalTokens += entry.totalTokens;
    totals.inputTokens += entry.inputTokens;
    totals.outputTokens += entry.outputTokens;
    totals.turns += entry.turns;
    if (entry.kind === 'main') totals.main += entry.totalTokens;
    else if (entry.kind === 'supplement') totals.supplement += entry.totalTokens;
    else if (entry.kind === 'revision') totals.revision += entry.totalTokens;
    else totals.dialog += entry.totalTokens;
    if (entry.updatedAt && entry.updatedAt > latestAt) latestAt = entry.updatedAt;
  };

  for (const task of taskMap.values()) {
    bump({
      id: task.id,
      kind: task.kind,
      title: (task.node && nodeTitles.get(task.node)) || task.title,
      ...(task.node ? { node: task.node } : {}),
      ...(task.mode ? { mode: task.mode } : {}),
      totalTokens: task.totalTokens,
      inputTokens: task.inputTokens,
      outputTokens: task.outputTokens,
      turns: task.turns,
      updatedAt: task.updatedAt,
    });
  }

  for (const sess of Object.values(ledger.sessions)) {
    const turnValues = Object.values(sess.turns);
    if (turnValues.length === 0) continue;
    let totalTokens = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    for (const t of turnValues) {
      totalTokens += t.totalTokens;
      inputTokens += t.inputTokens;
      outputTokens += t.outputTokens;
    }
    if (totalTokens <= 0) continue;
    const title = sess.kind === 'qa'
      ? ((sess.node && nodeTitles.get(sess.node)) || sess.title || '课内答疑')
      : (sess.title || '建纲与学习总控');
    bump({
      id: sess.id,
      kind: sess.kind,
      title,
      ...(sess.node ? { node: sess.node } : {}),
      totalTokens,
      inputTokens,
      outputTokens,
      turns: turnValues.length,
      updatedAt: sess.updatedAt,
    });
  }

  entries.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '') || b.totalTokens - a.totalTokens);
  return { entries, totals, latestAt };
}

/** 轻量读取单门课程用量摘要（供大纲页底部汇总条使用；无记录时返回 undefined）。 */
export function summarizeCourseUsage(subjectDir: string): CourseUsageBrief | undefined {
  const { entries, totals } = collectCourseEntries(subjectDir);
  if (totals.totalTokens <= 0) return undefined;
  return { ...totals, itemCount: entries.length };
}

function buildCourseUsage(
  subjectDir: string,
  slug: string,
  archived: boolean,
  archivedAt: string,
  nameFallback?: string,
): { summary: CourseUsageSummary; entries: UsageTaskEntry[] } {
  const meta = readCourseMeta(subjectDir, slug);
  const { entries, totals, latestAt } = collectCourseEntries(subjectDir);
  return {
    summary: {
      slug,
      name: nameFallback || meta.name,
      status: meta.status,
      ...(meta.cover ? { cover: meta.cover } : {}),
      archived,
      archivedAt,
      updatedAt: localDateOf(latestAt) || meta.updatedAt,
      itemCount: entries.length,
      ...totals,
    },
    entries,
  };
}

function addTotals(dst: UsageTotals, src: UsageTotals): void {
  dst.totalTokens += src.totalTokens;
  dst.inputTokens += src.inputTokens;
  dst.outputTokens += src.outputTokens;
  dst.turns += src.turns;
  dst.main += src.main;
  dst.supplement += src.supplement;
  dst.revision += src.revision;
  dst.dialog += src.dialog;
}

/** 扫描整个工作区的模型用量总览（在架 + 已归档，不区分模型类别）。 */
export function inspectWorkspaceUsage(workspace: string): WorkspaceUsageOverview {
  const resolved = path.resolve(workspace);
  const totals = emptyTotals();
  const active: CourseUsageSummary[] = [];
  const archived: CourseUsageSummary[] = [];
  for (const entry of courseIndex(resolved)) {
    const { summary } = buildCourseUsage(entry.dir, entry.slug, entry.archived, entry.archivedAt, entry.name);
    (entry.archived ? archived : active).push(summary);
    addTotals(totals, summary);
  }
  return {
    workspace: resolved,
    totals,
    activeCount: active.length,
    archivedCount: archived.length,
    active,
    archived,
  };
}

/** 查询单门课程的逐任务 / 逐会话用量明细。 */
export function inspectCourseUsage(workspace: string, slug: string, scope: UsageScope): CourseUsageDetail {
  const resolved = path.resolve(workspace);
  const dir = resolveCourseDir(resolved, slug, scope);
  if (!dir) throw new RevisionError(404, 'not-found', `找不到课程：${slug}`);
  const archived = scope === 'archive';
  const manifest = archived ? readArchiveManifest(resolved) : {};
  const { summary, entries } = buildCourseUsage(dir, slug, archived, manifest[slug]?.archived_at || '', manifest[slug]?.name);
  return { workspace: resolved, course: summary, entries };
}
