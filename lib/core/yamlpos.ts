import { isMap, isSeq, isScalar, type SyntaxNode } from './vendor/yaml.mjs';
import { yamlKey, yamlSyntax } from './yaml.ts';
import { pyStrip } from './text.ts';

export type Path = readonly (string | number)[];
export interface Position {
  line: number;
  column: number;
}
export interface PositionHit extends Position {
  exact: boolean;
}
export interface YamlPositionIndex {
  at(path: Path): PositionHit;
  readonly size: number;
}

type PathSegment = string | number;
type Locator = (offset: number) => Position;

// 路径索引节点
interface IndexNode {
  position: Position;
  children: Map<PathSegment, IndexNode>;
}

function missingHit(): PositionHit {
  return { line: 1, column: 1, exact: false };
}

function toPosition(locate: Locator, offset: number): Position {
  const hit = locate(offset);
  return { line: hit.line, column: hit.column };
}

function nodeStart(node: SyntaxNode): number | undefined {
  const start = node.range?.[0];
  return typeof start === 'number' ? start : undefined;
}

function isNodeObject(value: unknown): value is SyntaxNode {
  return typeof value === 'object' && value !== null;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value as readonly unknown[];
}

// 读取块式序列的短横线偏移
function seqMarkerOffset(node: SyntaxNode, index: number): number | undefined {
  const record = asRecord(node);
  if (!record) {
    return undefined;
  }
  const srcToken = asRecord(record['srcToken']);
  if (!srcToken) {
    return undefined;
  }
  const items = asArray(srcToken['items']);
  if (!items) {
    return undefined;
  }
  const item = asRecord(items[index]);
  if (!item) {
    return undefined;
  }
  const start = asArray(item['start']);
  if (!start) {
    return undefined;
  }
  for (const token of start) {
    const tokenRecord = asRecord(token);
    if (!tokenRecord) {
      continue;
    }
    if (tokenRecord['type'] !== 'seq-item-ind') {
      continue;
    }
    const offset = tokenRecord['offset'];
    if (typeof offset === 'number') {
      return offset;
    }
  }
  return undefined;
}

export function indexYaml(input: string): YamlPositionIndex {
  const { doc, locate } = yamlSyntax(input);
  const root = doc.contents;
  if (!isNodeObject(root)) {
    return {
      size: 0,
      at(_path: Path): PositionHit {
        return missingHit();
      },
    };
  }

  const rootNode: IndexNode = {
    position: toPosition(locate, nodeStart(root) ?? 0),
    children: new Map(),
  };
  let size = 1;

  const attach = (parent: IndexNode, segment: PathSegment, offset: number): IndexNode => {
    const child: IndexNode = {
      position: toPosition(locate, offset),
      children: new Map(),
    };
    parent.children.set(segment, child);
    return child;
  };

  const fill = (node: SyntaxNode, current: IndexNode): void => {
    if (isMap(node)) {
      for (const item of node.items) {
        const keyNode = item.key;
        if (!keyNode || !isScalar(keyNode)) {
          continue;
        }
        size += 1;
        const keyOffset = nodeStart(keyNode) ?? 0;
        const child = attach(current, yamlKey(keyNode), keyOffset);
        const value = item.value;
        if (!value || !isNodeObject(value)) {
          continue;
        }
        fill(value, child);
      }
      return;
    }
    if (isSeq(node)) {
      const seqOffset = nodeStart(node) ?? 0;
      const items = node.items;
      for (let index = 0; index < items.length; index += 1) {
        size += 1;
        const element = items[index];
        const markerOffset = seqMarkerOffset(node, index);
        const elementOffset = isNodeObject(element) ? nodeStart(element) : undefined;
        const offset = markerOffset ?? elementOffset ?? seqOffset;
        const child = attach(current, index, offset);
        if (isNodeObject(element)) {
          fill(element, child);
        }
      }
    }
  };

  fill(root, rootNode);

  return {
    size,
    at(path: Path): PositionHit {
      let current = rootNode;
      for (const segment of path) {
        const next = current.children.get(segment);
        if (!next) {
          return {
            line: current.position.line,
            column: current.position.column,
            exact: false,
          };
        }
        current = next;
      }
      return {
        line: current.position.line,
        column: current.position.column,
        exact: true,
      };
    },
  };
}

export function hasOuterWhitespace(text: string): boolean {
  return text !== pyStrip(text);
}
