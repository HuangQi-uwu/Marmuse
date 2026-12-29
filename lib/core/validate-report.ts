import type { SchemaPath } from './schema.ts';
import type { PositionHit } from './yamlpos.ts';
import { indexYaml } from './yamlpos.ts';
import { validateAgainstSchema, pointerOf } from './schema.ts';

// 输入与报告类型
export interface YamlDocumentInput {
  file: string;
  value: unknown;
  text?: string;
  schema: unknown;
}

export interface StudyProblem {
  file: string;
  line: number;
  column?: number;
  message: string;
  blocking: boolean;
}

export interface ValidationReport {
  file: string;
  problems: StudyProblem[];
  blocking: boolean;
  blockingCount: number;
  summary: string;
}

export type JsonObject = Record<string, unknown>;

export type Lookup = (path: SchemaPath) => PositionHit;

// 自有属性判断
export function hasOwn(value: JsonObject, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

// 汇总校验报告
export function summarize(file: string, problems: StudyProblem[]): ValidationReport {
  let blockingCount = 0;
  for (const problem of problems) {
    if (problem.blocking) {
      blockingCount += 1;
    }
  }

  const blocking = blockingCount > 0;
  let summary: string;

  if (blockingCount > 0) {
    summary = `${file}：阻断——${blockingCount} 条阻断问题（共 ${problems.length} 条）`;
  } else if (problems.length > 0) {
    summary = `${file}：放行——${problems.length} 条提示`;
  } else {
    summary = `${file}：放行——没有问题`;
  }

  return { file, problems, blocking, blockingCount, summary };
}

// 生成带可选列号的位置
export function withColumn(line: number, column: number | undefined): {
  line: number;
  column?: number;
} {
  if (column === undefined) {
    return { line };
  }

  return { line, column };
}

export function place(lookup: Lookup, path: SchemaPath): {
  line: number;
  column?: number;
} {
  const hit = lookup(path);
  return withColumn(hit.line, hit.column);
}

// 创建 YAML 位置查找器
export function yamlLookup(text: string | undefined): Lookup {
  if (typeof text !== 'string' || text === '') {
    return () => ({ line: 1, column: 1, exact: false });
  }

  const index = indexYaml(text);
  return (path) => index.at(path);
}

// 追加 schema 校验问题
export function pushSchemaProblems(
  out: StudyProblem[],
  file: string,
  lookup: Lookup,
  schema: unknown,
  value: unknown,
): void {
  for (const issue of validateAgainstSchema(value, schema)) {
    const path = issue.path;
    const position = place(lookup, path);
    const pointer = pointerOf(path);
    const suffix = pointer === '' ? '' : `（位置 ${pointer}）`;

    out.push({
      file,
      ...position,
      message: `${issue.message}${suffix}`,
      blocking: true,
    });
  }
}
