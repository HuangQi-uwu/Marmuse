// JSON 语法和值交给运行时。对合法输入只做位置标注，保留原始键出现的顺序。
import type { Path, Position, PositionHit } from './yamlpos.ts';

export interface JsonDuplicateKey extends Position { path: Path; key: string }
export interface JsonPositionIndex {
  readonly value: unknown;
  readonly size: number;
  readonly duplicates: readonly JsonDuplicateKey[];
  at(path: Path): PositionHit;
}

export class JsonSyntaxError extends Error {
  readonly line: number;
  readonly column: number;
  constructor(reason: string, line: number, column: number) {
    super('第 ' + line + ' 行第 ' + column + ' 列：' + reason);
    this.name = 'JsonSyntaxError';
    this.line = line;
    this.column = column;
  }
}

// 不把运行时错误中的原文片段回传给界面。
const diagnostics: [RegExp, string][] = [
  [/^Expected ':'/, '键后面缺少冒号'],
  [/^Expected ',' or '}'|^Unexpected number/, '对象里期待 , 或 }'],
  [/^Expected ',' or '\]'/, '数组里期待 , 或 ]'],
  [/^Expected .*property name/, '对象的键必须是双引号字符串'],
  [/^Bad control/, '字符串里不能出现未转义的控制字符'],
  [/^Bad Unicode/, '\\u 后面需要 4 位十六进制'],
  [/^Bad escaped/, '不认识的转义'],
  [/^Unterminated string/, '字符串没有闭合'],
  [/^Unexpected non-whitespace/, '文档结束后还有多余内容'],
  [/^(No number|Unterminated fractional|Exponent)/, '数字格式非法'],
  [/^Unexpected end/, '值不完整'],
];

function syntaxFailure(raw: string, message: string) {
  const offset = / at position (\d+)(?: \(line \d+ column \d+\))?$/.exec(message);
  let end = offset ? Number(offset[1]) : raw.length;
  // 某些 V8 版本仅报告 unexpected token，没有行列。跳过字符串里的标点。
  if (!offset && message.startsWith('Unexpected token')) {
    let needValue = true;
    for (const token of raw.matchAll(/"(?:\\.|[^"\\])*"|true|false|null|-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?|[^\s]/g)) {
      const part = token[0];
      if ((needValue && /^[}\],:]/.test(part)) || !/^["{}\[\],:\d-]|^(true|false|null)$/.test(part)) {
        end = token.index;
        break;
      }
      needValue = part === ':' || part === ',';
    }
  }
  const lines = raw.slice(0, end).split(/\r\n?|\n/);
  const reason = raw.trim() ? diagnostics.find(([pattern]) => pattern.test(message))?.[1] ?? '不认识的值起始字符'
    : '文件是空的：JSON 文档至少要有一个值';
  return new JsonSyntaxError(reason, lines.length, lines.at(-1)!.length + 1);
}

type Entry = Position & { children?: Map<string | number, Entry> };
type Frame = { entry: Entry; next: number; key?: string; seen?: Set<string> };

export function indexJson(text: string): JsonPositionIndex {
  let value: unknown;
  try { value = JSON.parse(text); }
  catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw syntaxFailure(text, error.message);
  }

  const root: Entry = { line: 1, column: 1 };
  const duplicates: JsonDuplicateKey[] = [];
  const stack: Frame[] = [];
  const path: (string | number)[] = [];
  let line = 1, start = 0, size = 1;
  // 每个对象独立记录重名。树形索引区分数字下标、字符串键和包含斜线的键。
  const tokens = /\r\n?|\n|"(?:\\.|[^"\\])*"|[{}\[\]]|[^"\s{}\[\],:]+/g;
  for (const token of text.matchAll(tokens)) {
    const word = token[0];
    if (word[0] === '\n' || word[0] === '\r') {
      line++;
      start = token.index + word.length;
      continue;
    }
    if (word === ']' || word === '}') {
      stack.pop();
      path.pop();
      continue;
    }
    const column = token.index - start + 1;
    const parent = stack.at(-1);
    let entry = root;
    if (!parent) {
      root.line = line;
      root.column = column;
    } else if (parent.seen && parent.key === undefined) {
      const key: string = JSON.parse(word);
      if (parent.seen.has(key)) duplicates.push({ path: [...path, key], key, line, column });
      parent.seen.add(key);
      parent.key = key;
      const children = parent.entry.children ??= new Map();
      if (!children.has(key)) { children.set(key, { line, column }); size++; }
      continue;
    } else {
      const segment = parent.key ?? parent.next++;
      parent.key = undefined;
      const children = parent.entry.children ??= new Map();
      if (!children.has(segment)) { children.set(segment, { line, column }); size++; }
      entry = children.get(segment)!;
      if (word === '{' || word === '[') path.push(segment);
    }
    if (word === '{' || word === '[') {
      stack.push({ entry, next: 0, seen: word === '{' ? new Set() : undefined });
    }
  }

  return {
    value, size, duplicates,
    at(segments) {
      let cursor = root;
      for (const segment of segments) {
        const next = cursor.children?.get(segment);
        if (!next) return { line: cursor.line, column: cursor.column, exact: false };
        cursor = next;
      }
      return { line: cursor.line, column: cursor.column, exact: true };
    },
  };
}
