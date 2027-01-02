// 仅描述静态校验使用的 HTML 和 ESTree 节点。
export interface HtmlNode {
  tagName?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: HtmlNode[];
  content?: HtmlNode;
  value?: string;
  sourceCodeLocation?: { startLine: number; endTag?: object; attrs?: Record<string, { startLine: number }> };
}
export interface ScriptNode {
  type: string;
  name?: string;
  value?: unknown;
  computed?: boolean;
  object?: ScriptNode;
  property?: ScriptNode;
  callee?: ScriptNode;
  arguments?: ScriptNode[];
  expressions?: ScriptNode[];
  quasis?: { value: { cooked: string } }[];
  loc: { start: { line: number } };
}
export function parseHtml(text: string, options: { sourceCodeLocationInfo: true }): HtmlNode;
export function parseScript(text: string, options: { ecmaVersion: 'latest'; locations: true }): ScriptNode;
