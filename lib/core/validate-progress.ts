import type { YamlDocumentInput, ValidationReport, StudyProblem } from './validate-report.ts';
import { yamlLookup, pushSchemaProblems, summarize, place, hasOwn } from './validate-report.ts';
import { isPlainObject } from './schema.ts';
import { hasOuterWhitespace } from './yamlpos.ts';

export interface ProgressInput extends YamlDocumentInput {
  knownNodeIds?: readonly string[];
}

const TOP_LEVEL_MESSAGE = '顶层不是 mapping：进度必须是含 updated_at / nodes / project 的对象';
const UPDATED_AT_MESSAGE = 'updated_at 两端有空白：日期时间写成了带空白的字符串，比较时会不等';
const EMPTY_NODES_MESSAGE = 'nodes 是空的：这份进度里没有任何节点状态（提示，不阻断）';
const MISSING_PREFIX = '大纲里有、进度里没有的节点：';
const MISSING_SUFFIX = '（提示，不阻断）';
const MISSING_LIMIT = 8;

export function validateProgress(input: ProgressInput): ValidationReport {
  const lookup = yamlLookup(input.text);
  const problems: StudyProblem[] = [];

  // 先追加 schema 问题，保持既有顺序。
  pushSchemaProblems(problems, input.file, lookup, input.schema, input.value);

  const root = input.value;
  if (!isPlainObject(root)) {
    // 顶层结构错误固定定位在第 1 行，并终止后续检查。
    problems.push({
      file: input.file,
      line: 1,
      message: TOP_LEVEL_MESSAGE,
      blocking: true,
    });
    return summarize(input.file, problems);
  }

  const updatedAt = root['updated_at'];
  if (typeof updatedAt === 'string' && hasOuterWhitespace(updatedAt)) {
    problems.push({
      file: input.file,
      ...place(lookup, ['updated_at']),
      message: UPDATED_AT_MESSAGE,
      blocking: false,
    });
  }

  // 仅当自有 nodes 为普通对象时检查节点状态。
  if (hasOwn(root, 'nodes')) {
    const nodes = root['nodes'];
    if (isPlainObject(nodes)) {
      const nodeKeys = Object.keys(nodes);
      if (nodeKeys.length === 0) {
        problems.push({
          file: input.file,
          ...place(lookup, ['nodes']),
          message: EMPTY_NODES_MESSAGE,
          blocking: false,
        });
      }

      const knownIds = input.knownNodeIds;
      if (knownIds) {
        const knownSet = new Set(knownIds);
        for (const key of nodeKeys) {
          if (!knownSet.has(key)) {
            problems.push({
              file: input.file,
              ...place(lookup, ['nodes', key]),
              message: `进度里出现大纲没有的节点 ${key}：这条状态不会被任何一节课读到`,
              blocking: true,
            });
          }
        }

        const missingIds = knownIds.filter((id) => !hasOwn(nodes, id));
        if (missingIds.length > 0) {
          const listed = missingIds.slice(0, MISSING_LIMIT).join('、');
          const overflow = missingIds.length > MISSING_LIMIT ? '…' : '';
          problems.push({
            file: input.file,
            ...place(lookup, ['nodes']),
            message: `${MISSING_PREFIX}${listed}${overflow}${MISSING_SUFFIX}`,
            blocking: false,
          });
        }
      }
    }
  }

  return summarize(input.file, problems);
}
