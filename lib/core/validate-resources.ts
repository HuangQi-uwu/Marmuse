import type { StudyProblem, ValidationReport } from './validate-report.ts';
import { resourceEntries, isSourceSection } from './resources.ts';
import { summarize } from './validate-report.ts';

export interface ResourcesInput {
  file: string;
  markdown: string;
  nodeIds: readonly string[];
}

export const RESOURCE_ENTRY_LIMIT = 2;

export function validateResources(input: ResourcesInput): ValidationReport {
  const { file, markdown, nodeIds } = input;
  const knownIds = new Set(nodeIds);
  const coveredIds = new Set<string>();
  const unknownIds = new Set<string>();
  const problems: StudyProblem[] = [];
  let sourceCount = 0;
  let unmarkedCount = 0;

  // 逐条扫描来源条目，同时收集覆盖、未知节点与未标记数量
  for (const entry of resourceEntries(markdown)) {
    if (!isSourceSection(entry.heading)) {
      continue;
    }

    sourceCount += 1;

    if (entry.nodes.length === 0) {
      unmarkedCount += 1;
      continue;
    }

    for (const nodeId of entry.nodes) {
      if (knownIds.has(nodeId)) {
        coveredIds.add(nodeId);
        continue;
      }

      if (unknownIds.has(nodeId)) {
        continue;
      }

      unknownIds.add(nodeId);
      problems.push({
        file,
        line: entry.line,
        message:
          '「服务」里写了不存在的节点 id: ' +
          nodeId +
          '（节点 id 照「课程大纲」，别自己造）',
        blocking: false,
      });
    }
  }

  const nodeCount = nodeIds.length;
  const missingIds = nodeIds.filter((nodeId) => !coveredIds.has(nodeId));

  // 缺失节点先汇总再逐条展开，重复 id 保留
  if (missingIds.length > 0) {
    problems.push({
      file,
      line: 1,
      message:
        '还有 ' +
        missingIds.length +
        ' 个节点指不出一处来源（共 ' +
        nodeCount +
        ' 个节点）：' +
        missingIds.join('、'),
      blocking: false,
    });

    for (const nodeId of missingIds) {
      problems.push({
        file,
        line: 1,
        message:
          '节点 ' +
          nodeId +
          ' 指不出一处来源：清单里没有任何一条声明「服务 ' +
          nodeId +
          '」',
        blocking: false,
      });
    }
  }

  // 清单膨胀只按来源条目总数判断
  if (
    nodeCount > 0 &&
    sourceCount > nodeCount * RESOURCE_ENTRY_LIMIT
  ) {
    const ratio =
      Math.round((sourceCount * 10) / nodeCount) / 10;
    problems.push({
      file,
      line: 1,
      message:
        '清单条目 ' +
        sourceCount +
        ' 条 > 节点数 ' +
        nodeCount +
        ' × ' +
        RESOURCE_ENTRY_LIMIT +
        ' = ' +
        nodeCount * RESOURCE_ENTRY_LIMIT +
        '（' +
        ratio +
        ' 倍）：清单在膨胀——每条来源都该服务到节点，别拿条目充长度',
      blocking: false,
    });
  }

  if (unmarkedCount > 0) {
    problems.push({
      file,
      line: 1,
      message:
        unmarkedCount +
        ' 条来源条目没写「服务 <节点 id>」（条目行末加 `· 服务 node.id`，多条用「、」分隔）：它们不参与覆盖率',
      blocking: false,
    });
  }

  return summarize(file, problems);
}
