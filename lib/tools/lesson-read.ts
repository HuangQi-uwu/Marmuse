/* 答疑预设的只读课件工具，由 lib/tools/qa-preset.ts 注册。
   读取前必须校验会话、工作区和科目权限。跨科目查询需要当前会话
   已获得目标科目的授权。无效的节点或科目标识返回结构化的缺失结果。
   通过 run.access 读取课件、题库和作答记录。仅在请求 includeSubjectContext
   时附加科目上下文。 */

import { subjectDecision } from '../guard/subject-policy.ts';
import type { StudyToolSpec } from './define.ts';
import { getQaCapability, resolveQaCapability } from '../workspace/qa-capability.ts';
import { resolveWorkspace } from '../workspace/workspace.ts';

export const LESSON_READ_TOOL_NAME = 'marmuse_lesson_read';

const TEXT = { type: 'string' } as const;

/** `vault.ts` 的 `lessons` 域整体视图里的一行（逐域投影，只挑这里要的字段）。
    `file` 是 `<slug>/<文件名>`（vault 用的是 library 的 `node.lesson`），所以下面要切一刀。 */
interface LessonRow {
  slug: string;
  node: string;
  file: string;
  markdown: string;
}

/** `vault.ts` 的 `pool` 域整体视图里的一行。`pool` 是题库 JSON 的解析结果。 */
interface PoolRow {
  slug: string;
  node: string;
  pool: unknown;
}

/** `vault.ts` 的 `attempts` 域读法返回值。 */
interface AttemptsView {
  present?: boolean;
  questions?: Record<string, unknown>;
}

/** 题库的形状是「锚点文本 → 题目数组」（`schemas/question.schema.json` 描述数组里的一项）。 */
function questionGroups(pool: unknown): { anchor: string; questions: unknown[] }[] {
  if (!pool || typeof pool !== 'object' || Array.isArray(pool)) return [];
  return Object.entries(pool as Record<string, unknown>)
    .map(([anchor, questions]) => ({
      anchor,
      questions: Array.isArray(questions) ? questions : [],
    }));
}

const QUESTION_GROUP_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['anchor', 'questions'],
  properties: {
    anchor: TEXT,
    // 题目字段的形状归 `schemas/question.schema.json`（只转述，不在这里收口第二份）
    questions: { type: 'array', items: { type: 'object' } },
  },
};

/** `vault.ts` 的 `subjects` 域整体视图里的一行（只取同科术语与目录摘要，不跨科）。 */
interface SubjectSummaryRow {
  slug: string;
  glossary?: { title?: string; terms?: { term?: string; def?: string }[] }[];
  nodes?: { id?: string; number?: string; title?: string; objective?: string }[];
}

const GLOSSARY_ITEM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['term', 'def'],
  properties: { term: TEXT, def: TEXT },
};

const OUTLINE_ITEM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'number', 'title', 'objective'],
  properties: { id: TEXT, number: TEXT, title: TEXT, objective: TEXT },
};

const FOUND_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['found', 'node', 'subject', 'file', 'markdown', 'questions', 'attempts', 'glossary', 'outline', 'alsoIn'],
  properties: {
    // `type` 不能省：宿主那条子集里「有 const/enum/properties… 但既没有 type 也没有
    // oneOf」是硬违规（`…const requires type or oneOf`），整条预设都会注册不上。
    found: { type: 'boolean', const: true },
    node: TEXT,
    subject: TEXT,
    /** `lessons/` 下的文件名；空串=这一课还没有正文文件。 */
    file: TEXT,
    markdown: TEXT,
    questions: { type: 'array', items: QUESTION_GROUP_SCHEMA },
    /** 本节点的学生作答记录（题 id → 最近作答与历史）；未作答过为空对象。 */
    attempts: { type: 'object' },
    /** 本科目 GLOSSARY.md 的术语条目（仅同科目）。 */
    glossary: { type: 'array', items: GLOSSARY_ITEM_SCHEMA },
    /** 本科目大纲节点目录（仅同科目，供按需回查前置课 nodeId）。 */
    outline: { type: 'array', items: OUTLINE_ITEM_SCHEMA },
    /** 别的科目里也有同一个节点 id 时列在这里（节点 id 只在科目内唯一）。 */
    alsoIn: { type: 'array', items: TEXT },
  },
};

const MISSING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['found', 'node', 'reason'],
  properties: {
    found: { type: 'boolean', const: false },
    node: TEXT,
    reason: TEXT,
  },
};

function missing(node: string, reason: string): { found: false; node: string; reason: string } {
  return { found: false, node, reason };
}

/** 节点 id 的合法性：它要能当文件名后缀用，所以路径分隔符与 `..` 一律当「没有这个节点」。 */
function looksLikeNodeId(node: string): boolean {
  return node !== '' && !node.includes('/') && !node.includes('\\') && !node.includes('..');
}

export function lessonReadTool(): StudyToolSpec {
  return {
    name: LESSON_READ_TOOL_NAME,
    description: '按节点 id（可选已授权科目 slug）取正文、题库与最新作答，可附带同科目术语表和目录；只读。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['node'],
      properties: {
        node: { type: 'string', description: '大纲里的节点 id，例如 net.ip。' },
        includeSubjectContext: { type: 'boolean', description: '仅需同科术语或目录时设为 true，默认不附带。' },
        subject: { type: 'string', description: '可选：科目目录 slug，跨科目同名节点消歧用。' },
      },
    },
    reads: ['lessons', 'pool', 'attempts', 'subjects'],
    output: {
      schema: { oneOf: [FOUND_SCHEMA, MISSING_SCHEMA] },
      render: (_args, value: any) => {
        if (!value || value.found !== true) {
          return [{ type: 'text', text: `没有：${value?.reason ?? '读不到这一课'}（节点 ${value?.node ?? '（空）'}）` }];
        }
        const head = `课件 ${value.file || '（还没有正文文件）'}`
          + `（科目 ${value.subject} · 节点 ${value.node}）`
          + `${value.alsoIn.length > 0 ? `；同样的节点 id 也在：${value.alsoIn.join('、')}` : ''}`;
        let questionNo = 0;
        const questions = value.questions.length === 0
          ? ['这一节点还没有题。']
          : ['## 这一节点的题', ...value.questions.flatMap((group: any) => [
            `锚点：${group.anchor}`,
            ...(Array.isArray(group.questions) ? group.questions.map((item: any) => {
              questionNo += 1;
              return `Q${questionNo}: ${JSON.stringify(item, null, 2)}`;
            }) : []),
          ])];
        const attemptEntries = value.attempts && typeof value.attempts === 'object'
          ? Object.entries(value.attempts)
          : [];
        const attempts = attemptEntries.length === 0
          ? []
          : ['', '## 学生在本节点的作答', JSON.stringify(value.attempts, null, 2)];
        const glossary = Array.isArray(value.glossary) && value.glossary.length > 0
          ? ['', '## 本科目术语表', ...value.glossary.map((item: any) =>
            `- **${item.term}**：${item.def}`)]
          : [];
        const outline = Array.isArray(value.outline) && value.outline.length > 0
          ? ['', '## 本科目目录（仅同科回查用）', ...value.outline.map((item: any) =>
            `- ${item.number ? `${item.number} · ` : ''}\`${item.id}\` · ${item.title}${item.objective ? `：${item.objective}` : ''}`)]
          : [];
        return [{
          type: 'text',
          text: [head, '', value.markdown || '（这一课还没有正文）', '', ...questions, ...attempts, ...glossary, ...outline].join('\n'),
        }];
      },
    },
    execute: async (args: { node?: unknown; subject?: unknown; includeSubjectContext?: boolean }, run) => {
      const node = typeof args?.node === 'string' ? args.node.trim() : '';
      const subjectArg = typeof args?.subject === 'string' ? args.subject.trim() : '';
      if (node === '') return missing(node, '要给出大纲里的节点 id，例如 net.ip。');
      if (!looksLikeNodeId(node)) {
        return missing(node, `「${node}」不像一个节点 id（带了路径分隔符或 ..）——没有这个节点。`);
      }
      if (subjectArg !== '' && !looksLikeNodeId(subjectArg)) {
        return missing(node, `「${subjectArg}」不像一个科目 slug（带了路径分隔符或 ..）——没有这个科目。`);
      }
      if (run.agent) await resolveQaCapability(run.agent);
      // 恢复期间可能发生切库或授权撤销，读取前只认仍在登记的会话。
      const capability = run.agent ? getQaCapability(run.agent) : null;
      if (!capability) return missing(node, '无法确认这条答疑会话的原始科目，请在本课点「新对话」。');
      const current = resolveWorkspace();
      switch (subjectDecision(capability, current, subjectArg)) {
        case 'workspace': return missing(node, '答疑会话对应的学习工作区已切换，请重新打开答疑。');
        case 'subject': return missing(node, `跨科目读取 ${subjectArg} 需要学生明确授权，当前答疑会话未获得授权。`);
      }
      const requestedSubject = subjectArg || capability.subject;
      const allowed = new Set([capability.subject, ...capability.extraSubjects]);
      let lessons: LessonRow[];
      let pools: PoolRow[];
      try {
        // 读了域拿不到东西（没工作区、盘上读不了）也给「没有」，不把一个异常丢回会话
        lessons = run.access.read<LessonRow[]>('lessons', undefined, allowed);
        pools = run.access.read<PoolRow[]>('pool', undefined, allowed);
      } catch (error) {
        return missing(node, `读不到课件：${error instanceof Error ? error.message : String(error)}`);
      }
      const allHits = lessons.filter((row) => row.node === node)
        .filter((row) => allowed.has(row.slug))
        .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
      const lesson = allHits.find(row => !requestedSubject || row.slug === requestedSubject);
      if (!lesson) {
        return missing(node, subjectArg !== ''
          ? `科目 ${subjectArg} 里没有节点：${node}。`
          : `没有任何科目有这个节点：${node}。`);
      }
      if (!lesson.file) {
        return missing(node, `节点 ${node} 在科目 ${lesson.slug} 的大纲里，但它的正文文件还没有落盘。`);
      }
      const pool = pools.find((row) => row.slug === lesson.slug && row.node === node);
      let attemptQuestions: Record<string, unknown> = {};
      try {
        const view = run.access.read<AttemptsView>('attempts', lesson.slug, { node });
        if (view && view.present && view.questions && typeof view.questions === 'object' && !Array.isArray(view.questions)) {
          attemptQuestions = view.questions;
        }
      } catch {
        attemptQuestions = {};
      }
      let subjectInfo: SubjectSummaryRow | undefined;
      if (args.includeSubjectContext === true) {
        try {
          const subjects = run.access.read<SubjectSummaryRow[]>('subjects', undefined, allowed);
          if (Array.isArray(subjects)) subjectInfo = subjects.find(row => row.slug === lesson.slug);
        } catch { /* 可选摘要不可用时仍返回课件与作答。 */ }
      }
      const glossary = (subjectInfo?.glossary ?? []).flatMap((group) =>
        (Array.isArray(group?.terms) ? group.terms : []).map((item) => ({
          term: String(item?.term ?? ''),
          def: String(item?.def ?? ''),
        })).filter((item) => item.term !== ''));
      const outline = (subjectInfo?.nodes ?? []).map((item) => ({
        id: String(item?.id ?? ''),
        number: String(item?.number ?? ''),
        title: String(item?.title ?? ''),
        objective: String(item?.objective ?? ''),
      })).filter((item) => item.id !== '');
      return {
        found: true,
        node,
        subject: lesson.slug,
        // vault 给的是 `<slug>/<文件名>`；对外用 `lessons/` 下的文件名（与 readLessonFromWorkspace 同一写法）
        file: lesson.file.startsWith(`${lesson.slug}/`)
          ? lesson.file.slice(lesson.slug.length + 1)
          : lesson.file,
        markdown: lesson.markdown,
        questions: questionGroups(pool?.pool),
        attempts: attemptQuestions,
        glossary,
        outline,
        alsoIn: allHits.filter((row) => row.slug !== lesson.slug).map((row) => row.slug),
      };
    },
  };
}
