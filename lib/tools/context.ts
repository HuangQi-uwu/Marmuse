/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 工具域 —— `marmuse_workspace_context`

   替掉「总控开场自己读一堆文件」：一次调用拿到**结构化摘要**——工作区路径、时区与今天、
   科目清单、学习记录、按范围过滤的个性化资料与可用能力。
   它们互相之间不越界：`subjects` 的切片里没有题库、没有课件正文（见 `vault.ts` 的逐域投影），
   真去读 pool 会当场抛 DomainViolationError。

   没工作区时**不抛**：开场问「学什么」之前工作区可能还没建，这时要给一个能读的摘要
   （`ready:false` + 一句怎么办），而不是一个异常。
   ───────────────────────────────────────────────────────────────────────── */

import { describePlan } from './dispatch.ts';
import { planCourse, type Request } from '../core/course-plan.ts';
import type { QuestionAttempts } from '../workspace/attempts.ts';
import { toTier } from '../core/rules.ts';
import { probeModel } from '../core/model.ts';
import type { ServiceReader } from '../core/model.ts';
import type { StudyToolSpec } from './define.ts';
import type { WorkspaceFacts } from '../guard/vault.ts';

/** 每个科目最多回几条学习记录：开场要的是「最近学到哪」，不是整本档案。 */
export const RECENT_RECORD_LIMIT = 5;

const TEXT = { type: 'string' } as const;
const INTEGER = { type: 'integer' } as const;

const WORKSPACE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['path', 'configFile', 'ready', 'today', 'timeZone', 'subjectsDir'],
  properties: {
    path: TEXT, configFile: TEXT, subjectsDir: TEXT, today: TEXT, timeZone: TEXT,
    ready: { type: 'boolean' },
  },
};

const NODE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'title', 'kind', 'number', 'tier', 'lesson'],
  properties: {
    id: TEXT, title: TEXT, kind: TEXT, chapter: INTEGER, number: TEXT, tier: TEXT, lesson: TEXT,
    generated: { type: 'boolean' },
    objective: TEXT,
  },
};

const RECORD_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['file', 'title', 'date', 'markdown'],
  properties: { file: TEXT, title: TEXT, date: TEXT, markdown: TEXT },
};

const SUBJECT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['slug', 'name', 'goal', 'status', 'updated_at', 'project', 'chapters',
    'tierCounts', 'current', 'nodes', 'recentRecords'],
  properties: {
    slug: TEXT, name: TEXT, goal: TEXT, status: TEXT, updated_at: TEXT, project: TEXT,
    chapters: INTEGER,
    settings: { type: 'object', properties: {
      goal: TEXT, why: TEXT, success: TEXT, constraints: TEXT, exclude: TEXT, style: TEXT,
      pace: TEXT, difficulty: TEXT, amount: TEXT, mix: TEXT, summaryDiagram: TEXT,
    }, additionalProperties: false },
    tierCounts: {
      type: 'object',
      additionalProperties: false,
      required: ['未开始', '学习中', '已学完'],
      properties: { 未开始: INTEGER, 学习中: INTEGER, 已学完: INTEGER },
    },
    // 没有节点时给 null：空对象会被读成「有一个没名字的节点」
    current: { oneOf: [NODE_SCHEMA, { type: 'null' }] },
    nodes: { type: 'array', items: NODE_SCHEMA },
    attempts: {
      type: 'object', additionalProperties: false,
      required: ['answered', 'correct', 'selfAssessed', 'drafts', 'latest', 'available'],
      properties: { answered: INTEGER, correct: INTEGER, selfAssessed: INTEGER, drafts: INTEGER,
        latest: TEXT, available: { type: 'boolean' } },
    },
    recentRecords: { type: 'array', items: RECORD_SCHEMA },
  },
};

const MEMORY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['file', 'present', 'markdown'],
  properties: { file: TEXT, present: { type: 'boolean' }, markdown: TEXT },
};

const MODEL_CAPABILITY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['available'],
  properties: {
    available: { type: 'boolean' },
    reason: TEXT,
    providers: { type: 'array', items: TEXT },
  },
};

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['workspace', 'subjects', 'memory', 'capabilities', 'notes'],
  properties: {
    workspace: WORKSPACE_SCHEMA,
    subjects: { type: 'array', items: SUBJECT_SCHEMA },
    memory: MEMORY_SCHEMA,
    personalization: TEXT,
    capabilities: {
      type: 'object',
      additionalProperties: false,
      required: ['model'],
      properties: { model: MODEL_CAPABILITY_SCHEMA },
    },
    plan: {
      type: 'object', additionalProperties: false,
      required: ['preparation', 'content', 'maxRepairs'],
      properties: { preparation: { type: 'array', items: TEXT },
        content: { type: 'array', items: TEXT }, maxRepairs: INTEGER },
    },
    notes: { type: 'array', items: TEXT },
  },
};

interface SubjectFact {
  slug: string;
  name: string;
  goal: string;
  status: string;
  updated_at: string;
  project: string;
  chapters: number;
  continue_node: string;
  [key: string]: unknown;
}

interface CurriculumFact {
  slug: string;
  nodes: Record<string, any>[];
}

interface ProgressFact {
  slug: string;
  updated_at: string;
  project: string;
  nodes: Record<string, any>[];
}

interface RecordFact {
  file: string;
  title: string;
  date: string;
  markdown: string;
}

interface AttemptView {
  present: boolean;
  questions: Record<string, QuestionAttempts>;
  drafts: Record<string, { 文本: string }>;
}

function summarizeAttempts(view: AttemptView | null) {
  const stats = { available: !!view?.present, answered: 0, correct: 0, selfAssessed: 0, drafts: 0, latest: '' };
  if (!view?.present) return stats;
  for (const question of Object.values(view.questions)) {
    const last = question.作答历史.at(-1);
    if (!last) continue;
    stats.answered++;
    if (last.选 === null) stats.selfAssessed++;
    else if (last.对) stats.correct++;
    if (Number.isFinite(Date.parse(last.时)) && (!stats.latest || Date.parse(last.时) > Date.parse(stats.latest))) {
      stats.latest = last.时;
    }
  }
  stats.drafts = Object.values(view.drafts).filter(draft => draft.文本.trim()).length;
  return stats;
}

function tierCounts(nodes: Record<string, any>[]): Record<string, number> {
  const counts = { 未开始: 0, 学习中: 0, 已学完: 0 } as Record<string, number>;
  for (const node of nodes) {
    const tier = toTier(node.tier);
    counts[tier] = (counts[tier] ?? 0) + 1;
  }
  return counts;
}

function nodeLine(
  node: Record<string, any>, tier: string, fact?: { lesson?: unknown; objective?: unknown },
): Record<string, unknown> {
  const generated = typeof fact?.lesson === 'string' && fact.lesson !== '';
  const objective = typeof node.objective === 'string' && node.objective !== ''
    ? node.objective
    : (typeof fact?.objective === 'string' ? fact.objective : '');
  return {
    id: String(node.id ?? ''),
    title: String(node.title ?? ''),
    kind: String(node.kind ?? ''),
    chapter: node.chapter ?? 1,
    number: String(node.number ?? ''),
    tier,
    lesson: node.lesson === undefined ? lessonFile(node) : String(node.lesson ?? ''),
    generated,
    ...(objective !== '' ? { objective } : {}),
  };
}

/** 课件文件名：`<4 位序号>-<节点id>.md`，与 `lessonfile` 同一口径（位次来自大纲）。 */
function lessonFile(node: Record<string, any>): string {
  const number = String(node.number ?? '');
  return number === '' ? '' : `${number}-${String(node.id ?? '')}.md`;
}

function recentRecords(records: RecordFact[]): RecordFact[] {
  // 倒着取：`readLibrary` 按文件名码位排，最新的一课在最后
  return records.slice(-RECENT_RECORD_LIMIT).map((record) => ({
    file: record.file, title: record.title, date: record.date, markdown: record.markdown,
  }));
}

/**
 * 把三门域拼成一份摘要：`subjects` 给科目档案、`curriculum` 给节点与位次、
 * `progress` 给三档状态。**不**从 `subjects` 切片里取 fold 好的节点——那份是给阅读端的
 * 整份快照，这里按域现拼，读域与用到的数据才对得上。
 */
function summarize(input: {
  subjects: SubjectFact[];
  curriculum: Map<string, CurriculumFact>;
  progress: Map<string, ProgressFact>;
  records: Map<string, RecordFact[]>;
  wanted: string;
}): Record<string, unknown>[] {
  return input.subjects
    .filter((subject) => input.wanted === '' || subject.slug === input.wanted)
    .map((subject) => {
      const curriculum = input.curriculum.get(subject.slug);
      const progress = input.progress.get(subject.slug);
      const tiers = new Map<string, string>();
      for (const node of progress?.nodes ?? []) {
        tiers.set(String(node.id ?? ''), toTier(node.tier));
      }
      const factsById = new Map<string, { lesson?: unknown; objective?: unknown }>();
      for (const item of Array.isArray(subject.nodes) ? (subject.nodes as Record<string, unknown>[]) : []) {
        factsById.set(String(item.id ?? ''), item);
      }
      const nodes = (curriculum?.nodes ?? []) as Record<string, any>[];
      const lines = nodes.map((node) => nodeLine(
        node, toTier(tiers.get(String(node.id ?? ''))), factsById.get(String(node.id ?? '')),
      ));
      const currentId = subject.continue_node;
      const current = lines.find((line) => line.id === currentId) ?? null;
      return {
        slug: subject.slug,
        name: subject.name,
        goal: subject.goal,
        status: subject.status,
        updated_at: String(progress?.updated_at ?? subject.updated_at ?? ''),
        project: String(progress?.project ?? subject.project ?? ''),
        chapters: subject.chapters,
        ...(subject.settings ? { settings: subject.settings } : {}),
        tierCounts: tierCounts(lines),
        current,
        nodes: lines,
        recentRecords: recentRecords(input.records.get(subject.slug) ?? []),
      };
    });
}

// 保留工作区摘要空间，按码点限制个性化片段。
export const MEMORY_RENDER_BUDGET = 2048;
function renderMemory(text: string): string[] {
  if (!text) return [];
  const chars = [...text];
  return ['', chars.length > MEMORY_RENDER_BUDGET ? chars.slice(0, MEMORY_RENDER_BUDGET).join('') + '…（已截断）' : text];
}

export function workspaceContextTool(ctx: ServiceReader): StudyToolSpec {
  return {
    name: 'marmuse_workspace_context',
    description: '读取科目进度与当前课作答摘要，新建课程可同时提供 course 获取派工方案。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        course: {
          type: 'object', additionalProperties: false, required: ['lessons'],
          description: '按需收集资料，delegateOutline 决定是否单派课设，省略时按课数与项目需求推荐。',
          properties: { lessons: INTEGER, delegateOutline: { type: 'boolean' },
            research: { type: 'boolean' },
            project: { type: 'boolean' }, materials: { type: 'boolean' } },
        },
        subject: { type: 'string', description: '只看这个科目的 slug；省略就是全部科目。' },
      },
    },
    reads: ['workspace', 'memory', 'learning-memory', 'subjects', 'curriculum', 'progress', 'records', 'attempts'],
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value: any) => {
        const lines = value.subjects.flatMap((subject: any) => {
          const current = subject.current === null
            ? '没有节点'
            : `当前节点 ${subject.current.number} ${subject.current.title}（${subject.current.tier}，id=${subject.current.id}）`;
          const evidence = subject.attempts;
          const checked = !evidence ? '' : !evidence.available ? '；当前课未读到作答文件'
            : `；当前课已答 ${evidence.answered} 题（客观正确 ${evidence.correct}，自评 ${evidence.selfAssessed}），草稿 ${evidence.drafts} 份`
              + (evidence.latest ? `，最近提交 ${evidence.latest}` : '');
          const header = `- ${subject.name}（${subject.slug}）：${subject.nodes.length} 个节点，`
            + `${current}；记录 ${subject.recentRecords.length} 条${checked}`
            + (subject.settings ? `；大纲页已确认预设（学习偏好数据）：${JSON.stringify(subject.settings)}` : '');
          const nodeLines = (subject.nodes || []).map((node: any, idx: number) =>
            `  · [第${node.chapter ?? 1}章] ${node.number || String(idx + 1).padStart(4, '0')} ${node.title}（${node.kind}｜${node.tier}｜${node.generated ? '已生成' : '未生成'}｜id=${node.id}）`
            + (node.objective ? `：${node.objective}` : ''));
          return [header, ...nodeLines];
        });
        const model = value.capabilities.model.available
          ? `模型可用（${(value.capabilities.model.providers || []).join('、')}）`
          : `模型不可用：${value.capabilities.model.reason}`;
        return [{
          type: 'text',
          text: [
            `工作区：${value.workspace.path || '（还没配置）'}；今天 ${value.workspace.today}`
              + `（${value.workspace.timeZone}）；${model}`,
            ...(value.plan ? [describePlan(value.plan)] : []),
            ...renderMemory(value.personalization),
            ...(lines.length > 0 ? lines : ['（还没有科目）']),
            ...value.notes,
          ].join('\n'),
        }];
      },
    },
    execute: async (args: { subject?: string; course?: Request }, run) => {
      const facts = run.access.read<WorkspaceFacts>('workspace');
      const capabilities = { model: probeModel(ctx) };
      if (!facts.ready) {
        return {
          workspace: facts,
          subjects: [],
          memory: { file: '', present: false, markdown: '' },
          capabilities,
          notes: [facts.path === ''
            ? `还没配置学习工作区：${facts.configFile} 里没有 workspace——请在栖白插件设置中选择学习工作区。`
            : `工作区 ${facts.path} 里还没有 .learning/subjects/——还没有科目，先建一个。`],
        };
      }

      const notes: string[] = [];
      let subjects: SubjectFact[] = [];
      const curriculum = new Map<string, CurriculumFact>();
      const progress = new Map<string, ProgressFact>();
      const records = new Map<string, RecordFact[]>();
      try {
        subjects = run.access.read<SubjectFact[]>('subjects');
        for (const entry of run.access.read<CurriculumFact[]>('curriculum')) {
          curriculum.set(entry.slug, entry);
        }
        for (const entry of run.access.read<ProgressFact[]>('progress')) {
          progress.set(entry.slug, entry);
        }
        for (const entry of run.access.read<{ slug: string; records: RecordFact[] }[]>('records')) {
          records.set(entry.slug, entry.records);
        }
      } catch (error) {
        // 科目清单读不出来（坏 YAML 之类）就照实说，不崩
        notes.push(`科目清单读不出来：${(error as Error).message}`);
      }
      /* 读得出来、但一个可用科目都没有（`subjects/` 下只有建课建到一半的目录）：
         这也是「还没有科目」，要照实说一句并给出下一步——只留一行「（还没有科目）」
         学生不知道是没建还是没读出来。`lib/workspace/library.ts` 对这种工作区给的是**空清单**
         而不是抛错，所以这句话只能在这里补。 */
      if (subjects.length === 0 && notes.length === 0) {
        notes.push(`工作区 ${facts.path} 里还没有可用科目（建课建到一半、大纲里一个节点都没有的目录不算）——先建一个。`);
      }

      const raw = run.access.read<{
        file: string; present: boolean; markdown: string;
      }>('memory');
      // 保留旧契约的文件信息，绝不转交未确认的历史画像。
      const memory = { file: raw.file, present: raw.present, markdown: '' };
      const wanted = typeof args.subject === 'string' ? args.subject.trim() : '';
      const selected = summarize({ subjects, curriculum, progress, records, wanted });
      const activeSubject = subjects.some(item => item.slug === wanted) ? wanted : '';
      const focusTarget = selected.length === 1 ? selected[0] : null;
      const focusNode = focusTarget?.current as { title?: string } | null | undefined;
      const focusText = [
        typeof focusTarget?.name === 'string' ? focusTarget.name : '',
        typeof focusNode?.title === 'string' ? focusNode.title : '',
      ].filter(Boolean).join(' ');
      let personalization = '';
      try {
        personalization = run.access.read<string>(
          'learning-memory',
          activeSubject,
          focusText ? { focusText } : undefined,
        );
      } catch { notes.push('个性化资料暂不可读，请在个人档案页面检查，原文件未改动。'); }
      for (const subject of selected) {
        if (wanted && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(wanted)) {
          try {
            if (run.access.read<boolean>('subjects', '.learning/subjects/' + wanted, 'publication-lock')) {
              notes.push('本科目正在制作、修订或等待完成发布。仅讨论补课方案，暂时不要调整大纲。');
            }
          } catch { notes.push('无法核对本科目的制作状态，请先暂停大纲调整。'); }
        }
        const current = subject.current as { id: string } | null;
        if (current) subject.attempts = summarizeAttempts(run.access.read<AttemptView | null>(
          'attempts', String(subject.slug), { node: current.id, view: 'summary' },
        ));
      }
      if (wanted !== '' && selected.length === 0) {
        notes.push(`没有 slug 为「${wanted}」的科目；现有的是 `
          + `${subjects.map((subject) => subject.slug).join('、') || '（一个都没有）'}。`);
      }
      return { workspace: facts, subjects: selected, memory, capabilities, notes, personalization,
        ...(args.course ? { plan: planCourse(args.course) } : {}) };
    },
  };
}
