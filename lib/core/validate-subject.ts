import { isPlainObject } from './schema.ts';
import { hasOuterWhitespace } from './yamlpos.ts';
import { place, pushSchemaProblems, summarize, yamlLookup } from './validate-report.ts';
import type { StudyProblem, ValidationReport, YamlDocumentInput } from './validate-report.ts';

export interface SubjectInput extends YamlDocumentInput {
  expectedSlug?: string;
}

export function validateSubject(input: SubjectInput): ValidationReport {
  const lookup = yamlLookup(input.text);
  const problems: StudyProblem[] = [];
  pushSchemaProblems(problems, input.file, lookup, input.schema, input.value);

  const fields = input.value;
  if (!isPlainObject(fields)) {
    problems.push({
      file: input.file,
      line: 1,
      message: '顶层不是 mapping：科目档案必须是含 name / slug / goal / created_at / status 的对象',
      blocking: true,
    });
    return summarize(input.file, problems);
  }

  const add = (path: readonly string[], message: string, blocking: boolean): void => {
    problems.push({
      file: input.file,
      ...place(lookup, path),
      message,
      blocking,
    });
  };

  const name = fields['name'];
  const slug = fields['slug'];
  const goal = fields['goal'];

  const checkEmpty = (field: string, value: unknown): void => {
    if (typeof value === 'string' && value.trim() === '') {
      add([field], `${field} 是空串：科目档案必须有非空的 ${field}`, true);
    }
  };

  checkEmpty('name', name);
  checkEmpty('goal', goal);

  const checkOuter = (field: string, value: unknown): void => {
    if (typeof value === 'string' && value.length > 0 && hasOuterWhitespace(value)) {
      add([field], `${field} 两端有空白，请去掉首尾多余的空白字符`, false);
    }
  };

  checkOuter('name', name);
  checkOuter('slug', slug);
  checkOuter('goal', goal);

  const expected = input.expectedSlug;
  if (expected !== undefined && typeof slug === 'string' && slug !== expected) {
    add(
      ['slug'],
      `slug「${slug}」与科目目录名「${expected}」不一致：目录名是权威，档案里的 slug 只是副本（提示，不阻断）`,
      false,
    );
  }

  return summarize(input.file, problems);
}
