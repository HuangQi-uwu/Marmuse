import { checkedComponents, packInteractive } from '../workspace/interactive.ts';
import path from 'node:path';
import type { DomainAccess } from '../guard/access.ts';
import type { YamlView } from '../guard/vault.ts';
import { joinPath, lessonFilesUnder, resolveGiven } from './paths.ts';
import { FormatProblems, decodeImageSrc } from '../core/format.ts';
import type { StudyProblem } from '../core/validate.ts';
import { blockingProblem, noteProblem, conclusion, TEXT, REPORT_KEYS, INTEGER, totals } from './validate-report.ts';
import { poolJsonError, reportPoolShape, parseLesson } from '../core/lesson.ts';
import { isWithin } from '../workspace/paths.ts';
import { renderMathError } from '../workspace/math.ts';
import type { StudyToolSpec } from './define.ts';

type OutlineNode = {
  id: string;
  title: string;
  number: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asRecord = (value: unknown): Record<string, unknown> =>
  isRecord(value) ? value : {};

export function outlineNodes(access: DomainAccess, subjectDir: string | null): OutlineNode[] {
  if (subjectDir === null) {
    return [];
  }
  const view = access.read<YamlView>('curriculum', joinPath(subjectDir, 'curriculum.yaml'));
  const raw = view.value;
  const nodes = isRecord(raw) && Array.isArray(raw.nodes) ? raw.nodes : [];
  return nodes.map((item, index) => {
    const node = asRecord(item);
    return {
      id: typeof node.id === 'string' ? node.id : '',
      title: typeof node.title === 'string' ? node.title : '',
      number: String(index + 1).padStart(4, '0'),
    };
  });
}

export function validateOneLesson(
  access: DomainAccess,
  file: string,
  subjectDir: string | null,
  staged?: { interactive?: string; pool: string; images: string },
) {
  const view = access.read<{ file: string; present: boolean; text: string }>('lessons', file);
  if (!view.present) {
    return {
      file: view.file,
      blocking: true,
      blockingCount: 1,
      summary: '阻断——1 条阻断问题（共 1 条）',
      problems: [blockingProblem(view.file, 1, '课件内容文件不存在（校验器要的是盘上真实存在的那一份）')],
      anchors: [],
      orphans: [],
    };
  }

  const poolFile = staged?.pool ?? view.file.replace(/\.md$/, '.quiz.json');
  const poolView = access.read<{ file: string; present: boolean; text: string; value: unknown; error: Error | null }>('pool', poolFile);
  const poolPresent = poolView.present;
  const problems = new FormatProblems();
  let pool: Record<string, unknown> | null = null;
  if (poolPresent) {
    if (poolView.error) {
      poolJsonError(poolView.text, poolView.error, poolView.file, problems);
    } else if (!isRecord(poolView.value)) {
      reportPoolShape(poolView.file, problems);
    } else {
      pool = poolView.value;
    }
  }

  const stem = path.basename(view.file).replace(/\.md$/, '');
  const node = outlineNodes(access, subjectDir).find(
    (item) => item.id !== '' && `${item.number}-${item.id}` === stem,
  ) ?? null;

  const checkFigureSrc = (src: string): string | null => {
    const base = staged?.images ?? path.dirname(view.file);
    const decoded = path.resolve(base, decodeImageSrc(src));
    if (subjectDir && !isWithin(subjectDir, decoded)) {
      return '图片必须位于当前科目内。';
    }
    const asset = access.read<{ file: string; present: boolean }>('assets', decoded);
    if (asset.present) {
      return null;
    }
    return `图片文件不存在：${src}（解析到 ${decoded}）——从科目图片库 本地生成，或从 assets/img/pool/ 复用，确需真实照片才采集`;
  };

  const result = parseLesson(view.text, view.file, {
    pool,
    poolFile: poolView.file,
    poolPresent,
    poolRaw: poolPresent ? poolView.text : undefined,
    outlineTitle: node?.title,
    nodeId: node?.id,
    checkFigureSrc,
    checkMath: renderMathError,
  });

  if (view.text.includes('interactive')) {
    const read = (name: string) => access.read<{ text: string; present: boolean }>('lessons', name);
    try {
      if (staged?.interactive) {
        packInteractive(view.text, id => read(path.join(staged.interactive!, id + '.html')).text);
      } else {
        const resource = read(view.file.replace(/\.md$/, '.interactive.json'));
        checkedComponents(view.text, resource.present ? resource.text : '');
      }
    } catch (error) { problems.add(view.file, 1, (error as Error).message, 'interactive-invalid'); }
  }
  const merged = new Map<string, StudyProblem>();
  for (const problem of [...problems.errors, ...result.errors]) {
    const key = `${problem.file}\n${problem.line}\n${problem.message}`;
    merged.set(key, { ...problem, blocking: true });
  }
  const allProblems: StudyProblem[] = [...merged.values()];
  for (const note of result.notes) {
    allProblems.push(noteProblem(note.file, note.line, note.message));
  }

  const anchors = (result.reconciliation?.anchors ?? []).map(({ text, resolution, line, keys }) =>
    ({ text, resolution, line, keys }));
  const orphans = (result.reconciliation?.orphans ?? []).map(({ key, line, count }) =>
    ({ key, line, count }));
  return {
    file: view.file,
    node: node ? { id: node.id, title: node.title, number: node.number } : null,
    poolFile: poolView.file,
    poolPresent,
    ...conclusion(allProblems),
    problems: allProblems,
    anchors,
    orphans,
  };
}

export function validateLessonTool(): StudyToolSpec {
  return {
    name: 'marmuse_validate_lesson',
    description: '校验课件内容文件与题库：格式、锚点四态对账、图片存在性，逐条回报行号与是否阻断。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['paths'],
      properties: {
        paths: {
          type: 'array',
          items: TEXT,
          description: '课件内容文件（.md）、lessons 目录或科目目录。',
        },
        subject: { type: 'string', description: '科目目录，用来取大纲里这一课的 title。' },
      },
    },
    reads: ['workspace', 'curriculum', 'lessons', 'pool', 'assets'],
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
              required: ['file', 'summary', 'blocking', 'blockingCount', 'problems'],
              properties: {
                ...REPORT_KEYS,
                poolFile: TEXT,
                poolPresent: { type: 'boolean' },
                node: {
                  oneOf: [{
                    type: 'object',
                    additionalProperties: false,
                    required: ['id', 'title', 'number'],
                    properties: { id: TEXT, title: TEXT, number: TEXT },
                  }, { type: 'null' }],
                },
                anchors: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['text', 'resolution', 'line', 'keys'],
                    properties: {
                      text: TEXT, line: INTEGER,
                      resolution: { type: 'string', enum: ['resolved', 'stale', 'ambiguous', 'missing'] },
                      keys: { type: 'array', items: TEXT },
                    },
                  },
                },
                orphans: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['key', 'line', 'count'],
                    properties: { key: TEXT, line: INTEGER, count: INTEGER },
                  },
                },
              },
            },
          },
          blocking: { type: 'boolean' },
          blockingCount: INTEGER,
          summary: TEXT,
        },
      },
      render: (_args, value: any) => [{
        type: 'text',
        text: [
          value.summary,
          ...value.reports.flatMap((report: any) => report.problems
            .map((problem: any) => `${problem.blocking ? '阻断' : '提示'} `
              + `${problem.file}:${problem.line} ${problem.message}`)),
        ].join('\n'),
      }],
    },
    execute: async (args: { paths: string[]; subject?: string }, run) => {
      const reports = [];
      for (const target of args.paths) {
        for (const file of lessonFilesUnder(run.access, target)) {
          const facts = resolveGiven(run.access, file);
          const subjectDir = (typeof args.subject === 'string' && args.subject.trim() !== ''
            ? resolveGiven(run.access, args.subject).path
            : facts.subjectDir);
          reports.push(validateOneLesson(run.access, facts.path, subjectDir));
        }
      }
      return { reports, ...totals(reports) };
    },
  };
}
