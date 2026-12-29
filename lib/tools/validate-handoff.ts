import path from 'node:path';
import { createAccess, type DomainAccess } from '../guard/access.ts';
import type { StudyProblem } from '../core/validate.ts';
import { parseGlossaryDelta } from '../core/glossary.ts';
import { blockingProblem, TEXT, INTEGER, PROBLEM_SCHEMA, packagedSchema } from './validate-report.ts';
import { isDeepStrictEqual } from 'node:util';
import { createWorkspaceVault, type StageView } from '../guard/vault.ts';
import { resourcesReport, validateOneDataFile } from './validate-curriculum.ts';
import { outlineNodes, validateOneLesson } from './validate-lesson.ts';
import type { StudyToolSpec } from './define.ts';
import { validateHandoff } from '../core/validate.ts';
import { checkTicket } from '../core/course-plan.ts';

/* ══════════════════════════════════════════════════════════════════════════
   四、marmuse_validate_handoff —— 交接门禁
   ══════════════════════════════════════════════════════════════════════════ */

interface HandoffArgs {
  stage: string;
  role: string;
  subject?: string;
  node?: string;
  task?: 'bundle' | 'quiz';
}

/** 加练只允许追加。复制中断时正式文件可能已与交件相同，此时允许重验。 */
function checkQuizAppend(access: DomainAccess, previous: string, next: string, copying: boolean): StudyProblem[] {
  type Pool = { present: boolean; value: Record<string, unknown> | null };
  const original = access.read<Pool>('pool', previous);
  const candidate = access.read<Pool>('pool', next).value;
  if (!original.present) return [];
  const old = original.value;
  if (!old || typeof old !== 'object' || Array.isArray(old) || !candidate) {
    return [blockingProblem(previous, 1, '原题库无法比对，保留原件并核对')];
  }
  for (const [anchor, items] of Object.entries(old)) {
    const updated = candidate[anchor];
    if (!Array.isArray(items) || !Array.isArray(updated) ||
        !isDeepStrictEqual(items, updated.slice(0, items.length))) {
      return [blockingProblem(next, 1, '加练必须保留原题及顺序，检查锚点 ' + anchor)];
    }
  }
  if (!copying && isDeepStrictEqual(old, candidate)) {
    return [blockingProblem(next, 1, '加练没有新增题目')];
  }
  return [];
}

/** 只检查本批次将搬入的文件，正式目录里的旧题库不能替新稿补缺。 */
async function inspectDelivery(
  access: DomainAccess, view: StageView, args: HandoffArgs, dir: string, files: string[],
): Promise<StudyProblem[]> {
  const fail = (message: string) => [blockingProblem(view.manifest.file, 1, message)];
  const deliver = path.join(view.stage, 'deliver');
  const data = args.role === 'curriculum-designer' ? 'curriculum.yaml'
    : args.role === 'resource-scout' ? 'RESOURCES.md' : null;
  if (data) {
    if (args.node !== undefined || args.task || files.length !== 1 || files[0] !== data) {
      return fail('科目级任务只能交付 ' + data);
    }
    const file = path.join(deliver, data);
    if (data === 'RESOURCES.md') {
      const resource = access.read<{ markdown: string }>('resources', file);
      if (!resource.markdown.trim()) return fail('资源清单为空');
      return (resourcesReport(access, file, dir)?.problems ?? []) as StudyProblem[];
    }
    const problems = (await validateOneDataFile(access, file)).problems as StudyProblem[];
    if (!problems.some(p => p.blocking) && !outlineNodes(access, deliver).length) return fail('课程大纲没有可用节点');
    return problems;
  }
  const nodes = outlineNodes(access, dir).filter(n => n.id && n.id === args.node);
  if (nodes.length !== 1 || !['概念', '实操', '实验'].includes(nodes[0].kind)) {
    return fail('节点不存在、重复或课型无效，请核对正式大纲和派工节点');
  }
  const node = nodes[0];
  const quizOnly = args.task === 'quiz';
  if (quizOnly && args.role !== 'practice-evaluator') return fail('单独补题由出题评估交付');
  const stem = node.number + '-' + node.id;
  const lesson = 'lessons/' + stem + '.md';
  const pool = 'lessons/' + stem + '.quiz.json';
  const glossaryDelta = 'lessons/' + stem + '.glossary.json';
  const required = new Set<string>();
  if (!quizOnly) required.add(lesson);
  required.add(pool);
  const lab = node.kind !== '概念' && !quizOnly;
  const solution = 'lab/solutions/' + stem + '/';
  if (lab) {
    required.add('lab/README.md');
    required.add('lab/' + stem + '/任务单.md');
    if (!files.some(file => file.startsWith(solution))) return fail('缺少本节点参考答案 ' + solution);
  }
  for (const file of required) if (!files.includes(file)) return fail('缺少本次交付文件 ' + file);
  for (const file of files) {
    if (required.has(file)) continue;
    if (!quizOnly && file === glossaryDelta) continue;
    if (lab && (file.startsWith(solution) || file.startsWith('lab/' + stem + '/'))) continue;
    return fail('超出本次节点的交付范围 ' + file);
  }
  const report = validateOneLesson(access, path.join(quizOnly ? dir : deliver, lesson), dir,
    { pool: path.join(deliver, pool), images: path.join(dir, 'lessons') });
  const problems: StudyProblem[] = report.problems;
  if (!quizOnly && files.includes(glossaryDelta)) {
    const deltaPath = path.join(deliver, glossaryDelta);
    const deltaCheck = parseGlossaryDelta(access.read<{ text: string }>('lessons', deltaPath).text);
    if (!deltaCheck.ok) problems.push(blockingProblem(deltaPath, 1, deltaCheck.error));
  }
  if (!report.anchors.some(anchor => anchor.resolution === 'resolved')) {
    problems.push(...fail('每课至少需要一个有题的锚点'));
  }
  if (quizOnly && !problems.some(problem => problem.blocking)) {
    problems.push(...checkQuizAppend(access, path.join(dir, pool), path.join(deliver, pool),
      JSON.parse(view.ticket).phase === 'copying'));
  }
  return problems;
}

const handoffReads = ['handoff', 'workspace', 'curriculum', 'resources', 'lessons', 'pool', 'assets'] as const;

async function reviewHandoff(access: DomainAccess, args: HandoffArgs) {
  const view = access.read<StageView>('handoff', args.stage);
  const workspace = access.read<{ subjectsDir: string }>('workspace');
  const dir = path.dirname(path.dirname(view.stage));
  const slug = path.basename(dir);
  const subject = args.subject ?? slug;
  const verdict = validateHandoff({
    stagePath: view.stage,
    manifestText: view.manifest.text,
    entries: view.entries,
    expectedSubject: subject,
    expectedRole: args.role,
    expectedNode: args.node ?? null,
    schema: await packagedSchema('agent-handoff.schema.json'),
  });
  const problems = verdict.problems;
  if (!workspace.subjectsDir || !subject.trim() || subject !== slug ||
    path.relative(workspace.subjectsDir, dir) !== slug || path.basename(path.dirname(view.stage)) !== '.stage') {
    problems.push(blockingProblem(view.stage, 1, '科目错配，必须使用指定科目 .stage 下的独立批次'));
  }
  const ticketError = checkTicket(view.ticket, { ...args, batch: path.basename(view.stage), subject });
  if (ticketError) problems.push(blockingProblem(path.join(view.stage, 'task.json'), 1, ticketError));
  const files = view.entries.filter(entry => entry.kind === 'file' && entry.path.startsWith('deliver/'))
    .map(entry => entry.path.slice('deliver/'.length));
  if (!problems.some(problem => problem.blocking)) {
    problems.push(...await inspectDelivery(access, view, args, dir, files));
  }
  const blockingCount = problems.filter(problem => problem.blocking).length;
  const blocking = blockingCount > 0;
  const report = {
    stage: verdict.stagePath, role: verdict.role, outputs: verdict.outputs,
    verdict: blocking ? 'block' : 'pass', blocking, blockingCount, problems,
    files: blocking ? [] : files,
    summary: blocking ? `阻断 ${blockingCount} 项。不复制、不删 stage，保留原批次。`
      : `放行 ${files.length} 个文件，按清单原样搬入 ${dir}，完成后仅清理本批次。`,
  };
  return { view, report };
}

// 发布端只接收已核验的批次和正式课件复验函数。宿主工具的输出不携带内部快照。
export async function reviewLessonDelivery(args: Required<HandoffArgs>) {
  const access = createAccess({ tool: '课程交付', declaration: { reads: handoffReads } }, createWorkspaceVault().load);
  const { report, view } = await reviewHandoff(access, args);
  if (report.blocking || !report.files.length) {
    throw new Error(report.problems.find(p => p.blocking)?.message || report.summary);
  }
  const hashes = new Map(view.entries.map(entry => [entry.path, entry.sha256]));
  return {
    files: report.files, ticket: view.ticket, manifest: view.manifest.text,
    digest: (file: string) => hashes.get('deliver/' + file),
    verify(file: string, dir: string) {
      const result = validateOneLesson(access, file, dir);
      if (result.blocking) throw new Error(result.problems.find(p => p.blocking)?.message || result.summary);
    },
  };
}

export function validateHandoffTool(): StudyToolSpec {
  return {
    name: 'marmuse_validate_handoff',
    description: '核对 task.json、handoff.json 与 deliver/ 并按任务预验内容，给出明确的放行或阻断结论。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['stage', 'role'],
      properties: {
        subject: { type: 'string', description: '派工的科目 slug，省略则从暂存路径取。' },
        task: { type: 'string', enum: ['bundle', 'quiz'], description: '节点默认整课，只有追加题库用 quiz。' },
        stage: { type: 'string', description: '暂存目录，绝对路径或相对工作区。' },
        role: { type: 'string', description: '期望交付的角色名，例如 curriculum-designer。' },
        node: { type: 'string', description: '节点级任务给节点 id；科目级任务省略。' },
      },
    },
    reads: handoffReads,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['stage', 'verdict', 'blocking', 'blockingCount', 'role', 'outputs',
          'summary', 'problems', 'files'],
        properties: {
          files: { type: 'array', items: TEXT },
          stage: TEXT,
          verdict: { type: 'string', enum: ['pass', 'block'] },
          blocking: { type: 'boolean' },
          blockingCount: INTEGER,
          role: { oneOf: [TEXT, { type: 'null' }] },
          outputs: INTEGER,
          summary: TEXT,
          problems: { type: 'array', items: PROBLEM_SCHEMA },
        },
      },
      render: (_args, value: any) => [{
        type: 'text',
        text: [
          `交接门禁：${value.verdict === 'pass' ? '放行' : '阻断'}（${value.stage}）`,
          value.summary,
          ...value.files,
          ...value.problems.map((problem: any) => `${problem.file}:${problem.line} ${problem.message}`),
        ].join('\n'),
      }],
    },
    execute: async (args: HandoffArgs, run) => (await reviewHandoff(run.access, args)).report,
  };
}
