import type { SchemaPath } from './schema.ts';
import type { YamlDocumentInput, ValidationReport, StudyProblem, JsonObject } from './validate-report.ts';
import { yamlLookup, pushSchemaProblems, summarize, hasOwn, withColumn, place } from './validate-report.ts';
import { isPlainObject } from './schema.ts';

type NodeEntry = {
  index: number;
  id: string;
  node: JsonObject;
  prerequisites: string[];
};

type EdgeEntry = {
  index: number;
  from: string;
  to: string;
};

function asRecord(value: unknown): JsonObject | undefined {
  return isPlainObject(value) ? (value as JsonObject) : undefined;
}

function field(record: JsonObject, key: string): unknown {
  return hasOwn(record, key) ? record[key] : undefined;
}

function isStringArray(value: unknown): value is string[] {
  if (!Array.isArray(value)) {
    return false;
  }
  for (const item of value as unknown[]) {
    if (typeof item !== 'string') {
      return false;
    }
  }
  return true;
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

export function validateCurriculum(input: YamlDocumentInput): ValidationReport {
  const { text, file, schema, value } = input;
  const lookup = yamlLookup(text);
  const problems: StudyProblem[] = [];

  // 先记录 schema 问题
  pushSchemaProblems(problems, file, lookup, schema, value);

  const root = asRecord(value);
  if (root === undefined) {
    problems.push({
      file,
      line: 1,
      message: '顶层不是 mapping：大纲必须是含 nodes / edges 的对象',
      blocking: true,
    });
    return summarize(file, problems);
  }

  const rawNodes = field(root, 'nodes');
  const rawEdges = field(root, 'edges');
  const nodes: unknown[] = Array.isArray(rawNodes) ? rawNodes : [];
  const edges: unknown[] = Array.isArray(rawEdges) ? rawEdges : [];

  const addAt = (path: SchemaPath, message: string, blocking = true): void => {
    problems.push({
      file,
      ...place(lookup, path),
      message,
      blocking,
    });
  };

  let malformed = false;

  // 结构校验
  if (!Array.isArray(rawNodes)) {
    addAt(['nodes'], 'nodes 必须是数组');
    malformed = true;
  }
  if (!Array.isArray(rawEdges)) {
    addAt(['edges'], 'edges 必须是数组');
    malformed = true;
  }

  const nodeEntries: NodeEntry[] = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const node = asRecord(nodes[i]);
    if (node === undefined) {
      addAt(['nodes', i], `nodes[${i}] 必须是对象`);
      malformed = true;
      continue;
    }

    const id = field(node, 'id');
    if (typeof id !== 'string' || id.length === 0) {
      addAt(['nodes', i, 'id'], `nodes[${i}] 缺字符串 id`);
      malformed = true;
      continue;
    }

    const rawPrerequisites = field(node, 'prerequisites');
    const prerequisites = isStringArray(rawPrerequisites) ? rawPrerequisites : [];
    if (hasOwn(node, 'prerequisites') && !isStringArray(rawPrerequisites)) {
      addAt(['nodes', i, 'prerequisites'], `${id}: prerequisites 必须是字符串数组`);
      malformed = true;
    }

    if (hasOwn(node, 'kind') && typeof field(node, 'kind') !== 'string') {
      addAt(['nodes', i, 'kind'], `${id}: kind 必须是字符串`);
      malformed = true;
    }

    nodeEntries.push({ index: i, id, node, prerequisites });
  }

  const edgeEntries: EdgeEntry[] = [];
  for (let i = 0; i < edges.length; i += 1) {
    const edge = asRecord(edges[i]);
    const message = `edges[${i}] 必须是含字符串 from / to 的对象`;

    if (edge === undefined) {
      addAt(['edges', i], message);
      malformed = true;
      continue;
    }

    const from = field(edge, 'from');
    const to = field(edge, 'to');
    if (typeof from !== 'string' || typeof to !== 'string') {
      addAt(['edges', i], message);
      malformed = true;
      continue;
    }

    edgeEntries.push({ index: i, from, to });
  }

  if (malformed) {
    return summarize(file, problems);
  }

  // 重复 id 与节点位次
  const seenIds = new Set<string>();
  const indexById = new Map<string, number>();
  const uniqueNodes: NodeEntry[] = [];
  for (const node of nodeEntries) {
    if (seenIds.has(node.id)) {
      addAt(['nodes', node.index, 'id'], `重复 id: ${node.id}`);
      continue;
    }
    seenIds.add(node.id);
    const index = uniqueNodes.length;
    indexById.set(node.id, index);
    uniqueNodes.push({ ...node, index });
  }

  // 前置节点不存在
  for (const node of uniqueNodes) {
    for (const [j, pre] of node.prerequisites.entries()) {
      if (!seenIds.has(pre)) {
        addAt(
          ['nodes', node.index, 'prerequisites', j],
          `${node.id}: prerequisites 引用了不存在的节点 ${pre}`,
        );
      }
    }
  }

  // 边端点不存在
  for (const edge of edgeEntries) {
    if (!seenIds.has(edge.from)) {
      addAt(
        ['edges', edge.index, 'from'],
        `edge ${edge.from} -> ${edge.to}: from 指向不存在的节点 ${edge.from}`,
      );
    }
    if (!seenIds.has(edge.to)) {
      addAt(
        ['edges', edge.index, 'to'],
        `edge ${edge.from} -> ${edge.to}: to 指向不存在的节点 ${edge.to}`,
      );
    }
  }

  // 位次倒挂
  const reportedPairs = new Set<string>();
  const reportInversion = (
    dependentId: string,
    dependentIndex: number,
    prerequisiteId: string,
    prerequisiteIndex: number,
  ): void => {
    const pairKey = JSON.stringify([dependentId, prerequisiteId]);
    if (reportedPairs.has(pairKey)) {
      return;
    }
    reportedPairs.add(pairKey);
    addAt(
      ['nodes', dependentIndex, 'prerequisites'],
      `${dependentId}（第 ${dependentIndex + 1} 位）依赖 ${prerequisiteId}（第 ${prerequisiteIndex + 1} 位）——nodes 顺序即教学位次，依赖只能指向前面的节点`,
    );
  };

  for (const node of uniqueNodes) {
    for (const pre of node.prerequisites) {
      const preIndex = indexById.get(pre);
      if (preIndex !== undefined && preIndex > node.index) {
        reportInversion(node.id, node.index, pre, preIndex);
      }
    }
  }

  for (const edge of edgeEntries) {
    const fromIndex = indexById.get(edge.from);
    const toIndex = indexById.get(edge.to);
    if (fromIndex === undefined || toIndex === undefined) {
      continue;
    }
    if (fromIndex > toIndex) {
      reportInversion(edge.to, toIndex, edge.from, fromIndex);
    }
  }

  // 章节连续性
  let previousChapter = 0;
  for (const node of uniqueNodes) {
    const rawChapter = field(node.node, 'chapter');
    const chapter = rawChapter === undefined ? 1 : Number(rawChapter);
    if (
      !Number.isSafeInteger(chapter) ||
      chapter < 1 ||
      chapter < previousChapter ||
      chapter > previousChapter + 1
    ) {
      const point = lookup(['nodes', node.index, 'chapter']);
      const located = withColumn(point.line, point.column);
      problems.push({
        file,
        line: located.line,
        message: '章节从 1 开始，按大纲顺序连续排列。',
        blocking: true,
      });
    }
    previousChapter = chapter;
  }

  // chapters 元数据
  const rawChapters = field(root, 'chapters');
  if (Array.isArray(rawChapters)) {
    const chapterItems: unknown[] = rawChapters;
    const chapterNumbers: number[] = [];
    let chaptersValid = true;

    for (const item of chapterItems) {
      const record = asRecord(item);
      const numberValue = record === undefined ? undefined : field(record, 'number');
      if (!isSafeInteger(numberValue)) {
        chaptersValid = false;
        break;
      }
      chapterNumbers.push(numberValue);
    }

    if (chaptersValid) {
      if (chapterNumbers.length !== previousChapter) {
        addAt(
          ['chapters'],
          `chapters 元数据有 ${chapterNumbers.length} 项，但课程实际分为 ${previousChapter} 章`,
        );
      }
      for (const [i, numberValue] of chapterNumbers.entries()) {
        if (numberValue !== i + 1) {
          addAt(
            ['chapters', i, 'number'],
            '章节元数据从 1 开始按顺序连续编号，并与课程节点分组一致',
          );
        }
      }
    }
  }

  // 依赖图与环检测
  const adjacency = new Map<string, Set<string>>();
  const indegree = new Map<string, number>();
  for (const id of seenIds) {
    adjacency.set(id, new Set<string>());
    indegree.set(id, 0);
  }

  const addGraphEdge = (from: string, to: string): void => {
    if (!seenIds.has(from) || !seenIds.has(to)) {
      return;
    }
    const targets = adjacency.get(from);
    if (targets === undefined || targets.has(to)) {
      return;
    }
    targets.add(to);
    indegree.set(to, (indegree.get(to) ?? 0) + 1);
  };

  for (const node of uniqueNodes) {
    for (const pre of node.prerequisites) {
      addGraphEdge(pre, node.id);
    }
  }
  for (const edge of edgeEntries) {
    addGraphEdge(edge.from, edge.to);
  }

  const queue: string[] = [];
  for (const id of seenIds) {
    if (indegree.get(id) === 0) {
      queue.push(id);
    }
  }

  const emitted = new Set<string>();
  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    if (current === undefined) {
      continue;
    }

    emitted.add(current);
    const targets = adjacency.get(current);
    if (targets === undefined) {
      continue;
    }

    for (const target of targets) {
      const nextDegree = (indegree.get(target) ?? 0) - 1;
      indegree.set(target, nextDegree);
      if (nextDegree === 0) {
        queue.push(target);
      }
    }
  }

  if (emitted.size < seenIds.size) {
    const stuckIds = [...seenIds].filter((id) => !emitted.has(id));
    const preview = stuckIds.slice(0, 6).join(', ');
    const suffix = stuckIds.length > 6 ? '…' : '';
    addAt(
      ['nodes'],
      `存在环：${stuckIds.length} 个节点排不出拓扑序（${preview}${suffix}）`,
    );
  }

  // 末端节点提示
  const referenced = new Set<string>();
  for (const node of uniqueNodes) {
    for (const pre of node.prerequisites) {
      referenced.add(pre);
    }
  }
  for (const edge of edgeEntries) {
    referenced.add(edge.from);
  }

  const terminals = nodeEntries
    .filter((node) => !referenced.has(node.id))
    .map((node) => node.id);
  if (terminals.length > 0) {
    const preview = terminals.slice(0, 8).join('、');
    const suffix = terminals.length > 8 ? '…' : '';
    addAt(
      ['nodes'],
      `没有被任何节点依赖的末端节点：${preview}${suffix}（提示，不阻断）`,
      false,
    );
  }

  return summarize(file, problems);
}
