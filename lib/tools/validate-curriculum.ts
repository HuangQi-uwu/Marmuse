import path from 'node:path';
import type { DomainAccess } from '../guard/access.ts';
import type { YamlView } from '../guard/vault.ts';
import { joinPath, pathFactsOf, resolveGiven } from './paths.ts';
import { validateResources, validateCurriculum, validateProgress, validateSubject } from '../core/validate.ts';
import {
  reportOf, blockingProblem, yamlProblems, packagedSchema, TEXT, REPORT_KEYS, INTEGER, totals,
} from './validate-report.ts';
import type { ValidationReport, StudyProblem } from '../core/validate.ts';
import type { StudyToolSpec } from './define.ts';

type ResourceView = {
  file: string;
  present: boolean;
  markdown: string;
};

type ProgressView = YamlView & {
  curriculum: unknown;
};

type SubjectView = YamlView & {
  subjectDir: string | null;
};

type RenderResult = {
  summary: string;
  reports: Array<{ problems: StudyProblem[] }>;
};

const DATA_FILES = ['curriculum.yaml', 'progress.yaml', 'subject.yaml'] as const;

const UNKNOWN_FILE_MESSAGE =
  '认不出这份文件该按哪类校验——数据层只有 curriculum.yaml / progress.yaml / subject.yaml 三份与 RESOURCES.md（也可以直接给科目目录）';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 只提取 nodes 里的字符串 id，保持原顺序
function nodeIdsOf(outline: unknown): string[] {
  if (!isRecord(outline) || !Array.isArray(outline.nodes)) return [];
  const ids: string[] = [];
  for (const node of outline.nodes) {
    if (isRecord(node) && typeof node.id === 'string') ids.push(node.id);
  }
  return ids;
}

async function curriculumReport(access: DomainAccess, file: string): Promise<Record<string, unknown>> {
  const view = access.read<YamlView>('curriculum', file);
  const syntax = yamlProblems(view);
  if (syntax.length > 0) return reportOf(file, 'curriculum', syntax);
  const schema = await packagedSchema('curriculum.schema.json');
  const { problems } = validateCurriculum({
    file: view.file,
    value: view.value,
    text: view.text,
    schema,
  });
  return reportOf(file, 'curriculum', problems);
}

async function progressReport(access: DomainAccess, file: string): Promise<Record<string, unknown>> {
  const view = access.read<ProgressView>('progress', file);
  const syntax = yamlProblems(view);
  if (syntax.length > 0) return reportOf(file, 'progress', syntax);
  const schema = await packagedSchema('progress.schema.json');
  const { problems } = validateProgress({
    file: view.file,
    value: view.value,
    text: view.text,
    schema,
    knownNodeIds: nodeIdsOf(view.curriculum),
  });
  return reportOf(file, 'progress', problems);
}

async function subjectReport(access: DomainAccess, file: string): Promise<Record<string, unknown>> {
  const view = access.read<SubjectView>('subjects', file);
  const syntax = yamlProblems(view);
  if (syntax.length > 0) return reportOf(file, 'subject', syntax);
  const schema = await packagedSchema('subject.schema.json');
  const { problems } = validateSubject({
    file: view.file,
    value: view.value,
    text: view.text,
    schema,
    expectedSlug: view.subjectDir === null ? '' : path.basename(view.subjectDir),
  });
  return reportOf(file, 'subject', problems);
}

export function resourcesReport(access: DomainAccess, file: string, dir = path.dirname(file)): Record<string, unknown> | null {
  const resourceView = access.read<ResourceView>('resources', file);
  if (!resourceView.present) return null;
  const outline = access.read<YamlView>('curriculum', joinPath(dir, 'curriculum.yaml'));
  if (!outline.present) return null;
  const nodeIds = nodeIdsOf(outline.value);
  if (nodeIds.length === 0) return null;
  const { problems } = validateResources({
    file: resourceView.file,
    markdown: resourceView.markdown,
    nodeIds,
  });
  return reportOf(resourceView.file, 'resources', problems);
}

export async function validateOneDataFile(access: DomainAccess, file: string): Promise<Record<string, unknown>> {
  const name = path.basename(file);
  if (name === 'curriculum.yaml') return curriculumReport(access, file);
  if (name === 'progress.yaml') return progressReport(access, file);
  if (name === 'subject.yaml') return subjectReport(access, file);
  if (name === 'RESOURCES.md') {
    return resourcesReport(access, file) ?? reportOf(file, 'resources', []);
  }
  return reportOf(file, 'unknown', [
    blockingProblem(file, 1, UNKNOWN_FILE_MESSAGE),
  ]);
}

export function validateCurriculumTool(): StudyToolSpec {
  return {
    name: 'marmuse_validate_curriculum',
    description: '校验科目数据文件（大纲、进度、科目档案）与「资源清单」对节点的覆盖率，逐条回报文件、行号与是否阻断。',
    reads: ['workspace', 'curriculum', 'progress', 'subjects', 'resources'],
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['paths'],
      properties: {
        paths: {
          type: 'array',
          items: TEXT,
          description: '数据文件或科目目录；给目录就校验它的三份数据文件。',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['reports', 'blocking', 'blockingCount', 'summary'],
        properties: {
          reports: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['file', 'kind', 'summary', 'blocking', 'blockingCount', 'problems'],
              properties: {
                file: REPORT_KEYS.file,
                kind: TEXT,
                summary: REPORT_KEYS.summary,
                blocking: REPORT_KEYS.blocking,
                blockingCount: REPORT_KEYS.blockingCount,
                problems: REPORT_KEYS.problems,
              },
            },
          },
          blocking: { type: 'boolean' },
          blockingCount: INTEGER,
          summary: TEXT,
        },
      },
      // 摘要置首，问题按报告与出现顺序展开
      render: (_args, output: unknown) => {
        const result = output as RenderResult;
        const lines = [result.summary];
        for (const report of result.reports) {
          for (const problem of report.problems) {
            const level = problem.blocking ? '阻断' : '提示';
            lines.push(`${level} ${problem.file}:${problem.line} ${problem.message}`);
          }
        }
        return [{ type: 'text', text: lines.join('\n') }];
      },
    },
    // 目录目标先集中报告缺失文件，再校验已存在的文件
    execute: async (input: unknown, run: unknown) => {
      const { paths } = input as { paths: string[] };
      const { access } = run as { access: DomainAccess };
      const reports: Record<string, unknown>[] = [];
      for (const target of paths) {
        const resolved = resolveGiven(access, target);
        if (resolved.kind !== 'dir') {
          const report = await validateOneDataFile(access, resolved.path);
          reports.push(report);
          continue;
        }
        const dir = resolved.path;
        const entries = DATA_FILES.map(name => {
          const candidate = joinPath(dir, name);
          return {
            name,
            candidate,
            exists: pathFactsOf(access, candidate).kind === 'file',
          };
        });
        for (const entry of entries) {
          if (entry.exists) continue;
          const message = `${entry.name} 不存在：科目目录里缺这一份`;
          reports.push(reportOf(entry.candidate, 'missing', [
            blockingProblem(entry.candidate, 1, message),
          ]));
        }
        for (const entry of entries) {
          if (!entry.exists) continue;
          const report = await validateOneDataFile(access, entry.candidate);
          reports.push(report);
        }
        const resourceReport = resourcesReport(access, joinPath(dir, 'RESOURCES.md'));
        if (resourceReport !== null) {
          reports.push(resourceReport);
        }
      }
      return { reports, ...totals(reports.map(report => ({ blockingCount: Number(report.blockingCount) }))) };
    },
  };
}
