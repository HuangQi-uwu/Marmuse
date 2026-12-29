import { QUESTION_KINDS, questionKindProblem, type QuestionKindProblem } from './rules.ts';
import { indexJson, type JsonPositionIndex } from './jsonpos.ts';

export interface PoolKindIssue {
  file: string;
  line: number;
  anchor: string;
  index: number;
  code: QuestionKindProblem['code'];
  message: string;
}

export interface PoolKindReportOptions {
  poolFile?: string;
  poolRaw?: string;
  positions?: JsonPositionIndex;
}

const NON_OBJECT_MESSAGE = '每道题必须是带显式题型 kind 的对象。';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function checkPoolKinds(
  pool: Record<string, unknown>,
  options: PoolKindReportOptions = {},
): PoolKindIssue[] {
  const issues: PoolKindIssue[] = [];
  const file = options.poolFile ?? '';
  const raw = options.poolRaw;
  const position = options.positions ?? (raw ? indexJson(raw) : null);

  for (const [anchor, value] of Object.entries(pool)) {
    if (!Array.isArray(value)) continue;

    for (let index = 0; index < value.length; index += 1) {
      const item = value[index];
      if (!(index in value)) continue;

      let code: QuestionKindProblem['code'];
      let message: string;

      if (isRecord(item)) {
        const problem = questionKindProblem(item, QUESTION_KINDS);
        if (problem === null) continue;
        code = problem.code;
        message = problem.message;
      } else {
        code = 'missing-field';
        message = NON_OBJECT_MESSAGE;
      }

      const line = position?.at([anchor, index])?.line ?? 1;
      issues.push({ file, line, anchor, index, code, message });
    }
  }

  return issues;
}
