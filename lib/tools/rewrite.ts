// 工具层只负责定位科目、核对可写范围并执行已经通过检查的计划。
import fs from 'node:fs';
import path from 'node:path';

import { planEmptyReasons, planRenames, type Rename } from '../core/lesson-maintenance.ts';
import { writeAtomicFile } from '../workspace/atomic-file.ts';
import { joinPath, pathFactsOf, subjectDirOf } from './paths.ts';
import type { DomainAccess } from '../guard/access.ts';
import type { StudyProblem } from '../core/validate.ts';
import type { StudyToolSpec } from './define.ts';
import type { YamlView } from '../guard/vault.ts';

const TEXT = { type: 'string' } as const;
const INTEGER = { type: 'integer' } as const;

const PROBLEM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['file', 'line', 'message', 'blocking'],
  properties: { file: TEXT, line: INTEGER, message: TEXT, blocking: { type: 'boolean' } },
};

const LESSONS = 'lessons';
const NUM_WIDTH = 4;
function blocking(file: string, line: number, message: string): StudyProblem {
  return { file, line, message, blocking: true };
}

/** 大纲的 `nodes:` 顺序 → {节点 id: 1 起位次}；读不了或节点不在里面都回报给调用方。 */
function lessonOrder(
  access: DomainAccess, subjectDir: string,
): { order: Map<string, number>; problems: StudyProblem[] } {
  const file = joinPath(subjectDir, 'curriculum.yaml');
  const view = access.read<YamlView>('curriculum', file);
  if (!view.present) {
    return { order: new Map(), problems: [blocking(file, 1, '找不到 curriculum.yaml：位次就是 `nodes:` 的顺序')] };
  }
  if (view.error) {
    return { order: new Map(), problems: [blocking(file, view.error.line, `大纲读不出来：${view.error.message}`)] };
  }
  const nodes = (view.value as { nodes?: unknown } | null)?.nodes;
  if (!Array.isArray(nodes)) {
    return { order: new Map(), problems: [blocking(file, 1, 'curriculum.yaml 里没有 nodes: 列表')] };
  }
  const order = new Map<string, number>();
  nodes.forEach((node, index) => {
    const record = (node ?? {}) as Record<string, unknown>;
    if (typeof record.id === 'string' && !order.has(record.id)) order.set(record.id, index + 1);
  });
  return { order, problems: [] };
}

// 目标文件名含节点 id，不会与另一节点形成交换环。发生异常时逆序回退已完成的改名。
function applyRenames(access: DomainAccess, lessonsDir: string, renames: Rename[]): string | null {
  const pathOf = (name: string): string => joinPath(lessonsDir, name);
  const done: [string, string][] = [];
  try {
    for (const item of renames) {
      // 每一次真实的文件系统动作都过 guard：声明里没有 `lessons/*` 就在这里抛
      access.write('lessons', `${LESSONS}/${item.to}`, () => {
        fs.renameSync(pathOf(item.from), pathOf(item.to));
      });
      done.push([item.to, item.from]);
    }
  } catch (error) {
    const failed: string[] = [];
    for (const [current, original] of [...done].reverse()) {
      try {
        fs.renameSync(pathOf(current), pathOf(original));
      } catch {
        failed.push(current + ' → ' + original);
      }
    }
    if (failed.length) return '重编号失败，以下文件未能恢复：' + failed.join('、');
    return (error as Error).message;
  }
  return null;
}

export function renumberLessonsTool(): StudyToolSpec {
  return {
    name: 'marmuse_renumber_lessons',
    description: '按大纲的 nodes 顺序重排 lessons/ 里课件文件名的四位位次，回报受影响的节点。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['subject'],
      properties: {
        subject: { type: 'string', description: '科目目录，或科目 slug。' },
        dryRun: { type: 'boolean', description: '只算不改，回报将要改的名。' },
      },
    },
    reads: ['workspace', 'curriculum', 'lessons'],
    writes: { lessons: [`${LESSONS}/*`] },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['subject', 'dryRun', 'ok', 'renames', 'changedNodes', 'duplicates',
          'untouched', 'summary', 'problems'],
        properties: {
          subject: TEXT,
          dryRun: { type: 'boolean' },
          ok: { type: 'boolean' },
          renames: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['node', 'ext', 'from', 'to', 'applied'],
              properties: {
                node: TEXT, ext: TEXT, from: TEXT, to: TEXT, applied: { type: 'boolean' },
              },
            },
          },
          changedNodes: { type: 'array', items: TEXT },
          duplicates: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['node', 'ext', 'files'],
              properties: { node: TEXT, ext: TEXT, files: { type: 'array', items: TEXT } },
            },
          },
          untouched: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['file', 'reason'],
              properties: { file: TEXT, reason: TEXT },
            },
          },
          summary: TEXT,
          problems: { type: 'array', items: PROBLEM_SCHEMA },
        },
      },
      render: (_args, value: any) => [{
        type: 'text',
        text: [
          value.summary,
          ...value.renames.map((item: any) => `${item.from} → ${item.to}`),
          ...value.untouched.map((item: any) => `未处理 ${item.file} —— ${item.reason}`),
          ...value.problems.map((problem: any) => `${problem.file}:${problem.line} ${problem.message}`),
        ].join('\n'),
      }],
    },
    execute: async (args: { subject: string; dryRun?: boolean }, run) => {
      const dryRun = args.dryRun === true;
      const located = subjectDirOf(run.access, args.subject);
      const empty = {
        subject: args.subject, dryRun, ok: false, renames: [], changedNodes: [],
        duplicates: [], untouched: [], problems: [] as StudyProblem[],
      };
      if (located.dir === null) {
        return {
          ...empty,
          summary: '阻断：找不到科目目录',
          problems: [blocking(args.subject, 1,
            `找不到科目目录（试过 ${located.tried.join('、')}）——给绝对路径、相对工作区的路径，或科目 slug`)],
        };
      }
      const subjectDir = located.dir;
      const lessonsDir = joinPath(subjectDir, LESSONS);
      const directory = pathFactsOf(run.access, lessonsDir);
      if (directory.kind !== 'dir') {
        return {
          ...empty, subject: subjectDir,
          summary: '阻断：找不到课件目录',
          problems: [blocking(lessonsDir, 1, `找不到课件目录（科目目录 ${subjectDir} 里应有 ${LESSONS}/）`)],
        };
      }

      const { order, problems } = lessonOrder(run.access, subjectDir);
      if (problems.length > 0) return { ...empty, subject: subjectDir, summary: '阻断：大纲读不出来', problems };

      const entries = directory.entries.map(name => ({
        name, kind: pathFactsOf(run.access, joinPath(lessonsDir, name)).kind,
      }));
      const plan = planRenames(entries, order);
      for (const duplicate of plan.duplicates) {
        problems.push(blocking(joinPath(lessonsDir, duplicate.files[0]), 1,
          `节点 ${duplicate.node} 的 .${duplicate.ext} 有 ${duplicate.files.length} 份`
          + `（${duplicate.files.join('、')}）——一个节点一件，分不清该改哪份（先删掉多余的那份再重跑）`));
      }
      if (plan.renames.length) {
        const labs = pathFactsOf(run.access, joinPath(subjectDir, 'lab')).entries;
        const moving = plan.renames.find(item => labs.some(name =>
          name.startsWith(item.from.slice(0, 5)) || name.startsWith(item.to.slice(0, 5))));
        if (moving) problems.push(blocking(lessonsDir, 1, '位次涉及实操目录，请调整插课位置并保留原实操位次。'));
        if (run.access.read<boolean>('lessons', subjectDir, 'publication-lock')) {
          problems.push(blocking(lessonsDir, 1, '本科目正在制作或修订，请完成后再重排。'));
        }
      }
      for (const item of plan.renames) {
        const target = joinPath(lessonsDir, item.to);
        if (pathFactsOf(run.access, target).lexists) {
          problems.push(blocking(target, 1,
            `目标名已存在，且它不是本次要改走的文件——先处理它再重跑（\`${item.from}\` 要改成它）`));
        }
      }

      const changedNodes = [...new Set(plan.renames.map(item => item.node))];

      if (problems.length > 0) {
        return {
          ...empty, subject: subjectDir, renames: [], changedNodes: [],
          duplicates: plan.duplicates, untouched: plan.untouched,
          summary: `阻断：${problems.length} 条问题，一个文件都没动`, problems,
        };
      }

      let failure: string | null = null;
      if (!dryRun && plan.renames.length > 0) {
        failure = applyRenames(run.access, lessonsDir, plan.renames);
      }
      if (failure !== null) {
        return {
          ...empty, subject: subjectDir, changedNodes: [], duplicates: plan.duplicates,
          untouched: plan.untouched, summary: '阻断：改名中途出错（已尽力改回去）',
          problems: [blocking(lessonsDir, 1, `改名中途出错：${failure}——已经改的已尽力改回去，`
            + '请按上面的清单核对后重跑')],
        };
      }

      const applied = !dryRun && plan.renames.length > 0;
      return {
        subject: subjectDir,
        dryRun,
        ok: true,
        renames: plan.renames.map((item) => ({ ...item, applied })),
        changedNodes,
        duplicates: plan.duplicates,
        untouched: plan.untouched,
        summary: `改了 ${changedNodes.length} 个节点的 ${plan.renames.length} 个文件`
          + `${dryRun ? '（dry-run，一个字都没动盘）' : ''}`
          + `${plan.untouched.length > 0 ? `；${plan.untouched.length} 个文件没被接管` : ''}`,
        problems: [],
      };
    },
  };
}

/* ══════════════════════════════════════════════════════════════════════════
   二、marmuse_apply_empty_reasons
   ══════════════════════════════════════════════════════════════════════════ */

const EMPTY_REASON = 'empty_reason';
export function applyEmptyReasonsTool(): StudyToolSpec {
  return {
    name: 'marmuse_apply_empty_reasons',
    description: '把出题角色给的无题理由按锚点打进课件内容文件的 empty_reason 字段，回报打进的位置。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['subject', 'node', 'reasons'],
      properties: {
        subject: { type: 'string', description: '科目目录，或科目 slug。' },
        node: { type: 'string', description: '节点 id（内容文件名按它的位次算）。' },
        reasons: {
          type: 'array',
          description: '每项一个锚点与它的理由；锚点与正文逐字匹配。',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['anchor', 'reason'],
            properties: { anchor: TEXT, reason: TEXT },
          },
        },
        dryRun: { type: 'boolean', description: '只算不改，回报将插入的行与位置。' },
      },
    },
    reads: ['workspace', 'curriculum', 'lessons'],
    writes: { lessons: [`${LESSONS}/*#${EMPTY_REASON}`] },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['subject', 'node', 'file', 'dryRun', 'ok', 'inserted', 'summary', 'problems'],
        properties: {
          subject: TEXT,
          node: TEXT,
          file: TEXT,
          dryRun: { type: 'boolean' },
          ok: { type: 'boolean' },
          inserted: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['anchor', 'reason', 'line'],
              properties: { anchor: TEXT, reason: TEXT, line: INTEGER },
            },
          },
          summary: TEXT,
          problems: { type: 'array', items: PROBLEM_SCHEMA },
        },
      },
      render: (_args, value: any) => [{
        type: 'text',
        text: [
          value.summary,
          ...value.inserted.map((item: any) =>
            `插入了 ${EMPTY_REASON}: ${item.anchor} → ${value.file}:${item.line}`),
          ...value.problems.map((problem: any) => `${problem.file}:${problem.line} ${problem.message}`),
        ].join('\n'),
      }],
    },
    execute: async (args: {
      subject: string; node: string; reasons: { anchor: string; reason: string }[]; dryRun?: boolean;
    }, run) => {
      const dryRun = args.dryRun === true;
      const empty = {
        subject: args.subject, node: args.node, file: '', dryRun, ok: false,
        inserted: [], summary: '', problems: [] as StudyProblem[],
      };
      const located = subjectDirOf(run.access, args.subject);
      if (located.dir === null) {
        return { ...empty, summary: '阻断：找不到科目目录', problems: [blocking(args.subject, 1,
          `找不到科目目录（试过 ${located.tried.join('、')}）——给绝对路径、相对工作区的路径，或科目 slug`)] };
      }
      const subjectDir = located.dir;
      const { order, problems } = lessonOrder(run.access, subjectDir);
      const index = order.get(args.node);
      if (problems.length === 0 && index === undefined) {
        problems.push(blocking(joinPath(subjectDir, 'curriculum.yaml'), 1,
          `节点 ${args.node} 不在 curriculum.yaml 的 nodes: 里——内容文件名与序号都按它算`
          + '（核对节点 id 是否写对）'));
      }
      if (problems.length > 0) return { ...empty, subject: subjectDir, summary: '阻断：大纲读不出来', problems };

      const mdFile = joinPath(joinPath(subjectDir, LESSONS),
        `${String(index).padStart(NUM_WIDTH, '0')}-${args.node}.md`);
      const view = run.access.read<{ file: string; present: boolean; text: string }>('lessons', mdFile);
      if (!view.present) {
        return { ...empty, subject: subjectDir, file: mdFile, summary: '阻断：找不到内容文件',
          problems: [blocking(mdFile, 1, `找不到内容文件（节点 ${args.node} 在大纲里的位次是 `
            + `${String(index).padStart(NUM_WIDTH, '0')}）——先让讲解角色产出这一课的 .md`)] };
      }

      const plan = planEmptyReasons(view.text, args.reasons);
      const result = { ...empty, subject: subjectDir, file: mdFile };
      if (plan.issues.length) {
        return { ...result, summary: `阻断：${plan.issues.length} 条问题，一个文件都没改`,
          problems: plan.issues.map(item => blocking(mdFile, item.line, item.message)) };
      }
      if (!dryRun && plan.inserted.length) {
        const field = `${LESSONS}/${path.basename(mdFile)}#${EMPTY_REASON}`;
        const failure = run.access.write('lessons', field, () => {
          try {
            writeAtomicFile(mdFile, plan.text);
            return null;
          } catch (error) {
            return error instanceof Error ? error.message : String(error);
          }
        });
        if (failure !== null) return { ...result, summary: '阻断：写盘失败',
          problems: [blocking(mdFile, 1, '写盘失败：' + failure)] };
      }
      return { ...result, ok: true, inserted: plan.inserted,
        summary: `打进 ${plan.inserted.length} 处 empty_reason` + (dryRun ? '（dry-run，一个字都没改）' : '') };
    },
  };
}
