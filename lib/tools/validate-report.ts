import type { StudyProblem } from '../core/validate.ts';
import type { YamlView } from '../guard/vault.ts';

// 共享的 JSON Schema 片段
export const TEXT = { type: 'string' } as const;
export const INTEGER = { type: 'integer' } as const;

export const PROBLEM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['file', 'line', 'message', 'blocking'],
  properties: {
    file: TEXT,
    line: INTEGER,
    message: TEXT,
    column: INTEGER,
    code: TEXT,
    blocking: { type: 'boolean' },
  },
};

export const REPORT_KEYS = {
  file: TEXT,
  summary: TEXT,
  blocking: { type: 'boolean' },
  blockingCount: INTEGER,
  problems: { type: 'array', items: PROBLEM_SCHEMA },
};

// 按名称缓存已加载的 schema
const schemaCache = new Map<string, unknown>();

export async function packagedSchema(name: string): Promise<unknown> {
  if (schemaCache.has(name)) {
    return schemaCache.get(name);
  }
  const loaded = (await import(`../../schemas/${name}`, {
    with: { type: 'json' },
  })) as { default: unknown };
  const schema = loaded.default;
  schemaCache.set(name, schema);
  return schema;
}

export function blockingProblem(
  file: string,
  line: number,
  message: string,
): StudyProblem {
  return { file, line, message, blocking: true };
}

export function noteProblem(
  file: string,
  line: number,
  message: string,
): StudyProblem {
  return { file, line, message, blocking: false };
}

export function yamlProblems(view: YamlView): StudyProblem[] {
  // 文件缺失优先于解析错误
  if (!view.present) {
    return [
      blockingProblem(
        view.file,
        1,
        '文件不存在（校验器要的是盘上真实存在的那一份）',
      ),
    ];
  }
  if (view.error) {
    return [
      blockingProblem(
        view.file,
        view.error.line,
        `YAML 解不开：${view.error.message}`,
      ),
    ];
  }
  return [];
}

export function conclusion(problems: StudyProblem[]): {
  blocking: boolean;
  blockingCount: number;
  summary: string;
} {
  const blockingCount = problems.filter((problem) => problem.blocking).length;
  const blocking = blockingCount > 0;
  let summary = '放行——没有问题';
  if (blocking) {
    summary = `阻断——${blockingCount} 条阻断问题（共 ${problems.length} 条）`;
  } else if (problems.length > 0) {
    summary = `放行——${problems.length} 条提示`;
  }
  return { blocking, blockingCount, summary };
}

export function reportOf(
  file: string,
  kind: string,
  problems: StudyProblem[],
): Record<string, unknown> {
  const outcome = conclusion(problems);
  return {
    file,
    kind,
    problems,
    blocking: outcome.blocking,
    blockingCount: outcome.blockingCount,
    summary: outcome.summary,
  };
}

export function totals(reports: { blockingCount: number }[]): {
  blocking: boolean;
  blockingCount: number;
  summary: string;
} {
  const blockingCount = reports.reduce(
    (sum, report) => sum + report.blockingCount,
    0,
  );
  const blocking = blockingCount > 0;
  const summary = blocking
    ? `阻断：${reports.length} 份文件里有 ${blockingCount} 条阻断问题`
    : `放行：${reports.length} 份文件都没有阻断问题`;
  return { blocking, blockingCount, summary };
}
