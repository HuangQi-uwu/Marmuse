// 构建脚本所暴露的运行时 API 子集。只读取语法树，不执行自定义标签。
export interface Token {
  type: string;
  offset: number;
  source?: string;
  items?: { start: Token[]; sep?: Token[] }[];
}
export interface SyntaxNode {
  range: [number, number, number];
  type?: string;
  anchor?: string;
  tag?: string;
  source?: string;
  flow?: boolean;
  srcToken?: Token;
}
export class LineCounter {
  linePos(offset: number): { line: number; col: number };
}
export function parseDocument(text: string, options: {
  schema: 'failsafe'; lineCounter: LineCounter; keepSourceTokens: true;
  uniqueKeys: false; prettyErrors: false; resolveKnownTags: false;
}): { contents: SyntaxNode | null; errors: { code: string; pos: [number, number]; message: string }[] };
export function isScalar(value: SyntaxNode): value is SyntaxNode & { value: string };
export function isAlias(value: SyntaxNode): boolean;
export function isMap(value: SyntaxNode): value is SyntaxNode & { items: { key: SyntaxNode; value: SyntaxNode | null }[] };
export function isSeq(value: SyntaxNode): value is SyntaxNode & { items: (SyntaxNode | null)[] };
