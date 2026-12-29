import { parseDocument, LineCounter, isScalar, isAlias, isMap, isSeq, type SyntaxNode } from './vendor/yaml.mjs';
import { resolvePlainScalar } from './yaml-scalars.ts';
import { YamlParseError, type YamlParseOptions } from './yaml-context.ts';
export { YamlParseError } from './yaml-context.ts';
export type { YamlTags, YamlParseOptions } from './yaml-context.ts';
export { resolvePlainScalar } from './yaml-scalars.ts';
export { pyStrip } from './text.ts';

// 语法、转义和折行由 yaml 处理。仅取语法树，避免自动解析日期、执行标签或展开别名。
export function yamlSyntax(input: string) {
  const text = input.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, {
    schema: 'failsafe', keepSourceTokens: true, lineCounter,
    uniqueKeys: false, prettyErrors: false, resolveKnownTags: false,
  });
  function locate(offset: number) {
    const { line, col } = lineCounter.linePos(offset);
    return { line, column: col };
  }
  return { text, doc, locate };
}

export function findKeyColon(text: string): number {
  const token = yamlSyntax(text).doc.contents?.srcToken;
  return token?.items?.[0]?.sep?.find(t => t.type === 'map-value-ind')?.offset ?? -1;
}

export function yamlKey(key: SyntaxNode): string {
  const source = key.source ?? '';
  return String(key.type === 'PLAIN' ? resolvePlainScalar(source) : source);
}

export function parseYaml(input: string, options: YamlParseOptions = {}): unknown {
  if (typeof input !== 'string') throw new TypeError('parseYaml 只接受字符串');
  const { text, doc, locate } = yamlSyntax(input);
  const fail = (offset: number, message: string): never => {
    const { line, column } = locate(Math.max(0, offset));
    throw new YamlParseError(options.file || '<yaml>', line, column, text.split('\n')[line - 1], message);
  };
  const directive = /^%/m.exec(text);
  if (directive) fail(directive.index, '不支持 YAML 指令');
  const marker = /^(?:---|\.\.\.)(?=\s|$)/m.exec(text);
  if (marker && !options.documentMarkers) fail(marker.index, '不支持多文档分隔符');
  const issue = doc.errors[0];
  if (issue) {
    const at = issue.pos[0];
    if (/Flow .*end with|Missing .* at end of flow/i.test(issue.message)) {
      fail(at, '流式集合缺少闭合');
    }
    if (issue.code === 'TAB_AS_INDENT') fail(at, '缩进里出现了制表符');
    if (issue.code === 'MULTIPLE_DOCS') fail(at, '不支持多文档分隔符');
    if (/Missing closing .*quote/.test(issue.message)) {
      const opening = [...text.matchAll(/(?:^|:\s+|-\s+)(["'])/gm)].at(-1);
      fail(opening ? opening.index + opening[0].length - 1 : at, '引号没有闭合');
    }
    if (issue.code === 'BLOCK_AS_IMPLICIT_KEY') {
      if (text[at] === '?') fail(at, '不支持显式键');
      if (doc.errors.some(e => e.code === 'MULTILINE_IMPLICIT_KEY')) {
        fail(text.indexOf('\n', at) + 1, options.plainScalarContinuation ? '续行里出现映射键' : '同级键必须对齐');
      }
      fail(at, 'plain 标量里出现冒号和空格');
    }
    if (issue.code === 'MISSING_CHAR') fail(at, '这一行既不是 key: value 也不是列表项');
    fail(at, '多余内容或格式错误：' + issue.message);
  }

  function guard(node: SyntaxNode) {
    const offset = node.range[0];
    if (node.anchor) fail(text.lastIndexOf('&', offset), '不支持锚点 &');
    if (isAlias(node)) fail(offset, '不支持别名 *');
    if (node.tag && !(options.tags && isScalar(node) && ['!js', 'tag:yaml.org,2002:js'].includes(node.tag))) {
      fail(offset, '不支持标签');
    }
    if (node.flow && !doc.contents?.flow && !options.flowCollectionContinuation && text.slice(offset, node.range[1]).includes('\n')) {
      fail(offset, '流式集合缺少闭合');
    }
  }

  function read(node: SyntaxNode | null): unknown {
    if (!node) return null;
    guard(node);
    const [start, end] = node.range;
    if (isSeq(node)) return node.items.map(read);
    if (isMap(node)) {
      for (const pair of node.srcToken?.items ?? []) {
        const explicit = pair.start.find(t => t.type === 'explicit-key-ind');
        if (explicit) fail(explicit.offset, '不支持显式键');
      }
      const result: Record<string, unknown> = {};
      for (const pair of node.items) {
        const key = pair.key;
        if (!key || !isScalar(key) || key.tag || key.anchor) fail(key?.range[0] ?? start, '不支持显式键或特殊键');
        if (key.type === 'PLAIN' && ['', '<<', '='].includes(key.source ?? '')) fail(key.range[0], '不支持 YAML 合并键 / 特殊键');
        const name = yamlKey(key);
        if (options.rejectDuplicateKeys && Object.hasOwn(result, name)) fail(key.range[0], '重复键 ' + name);
        // __proto__ 等用户键也只作为普通数据写入。
        Object.defineProperty(result, name, { value: read(pair.value), enumerable: true, configurable: true, writable: true });
      }
      return result;
    }
    if (!isScalar(node)) return fail(start, '不支持的 YAML 节点');
    let value = node.source ?? '';
    if (node.type?.startsWith('BLOCK_')) {
      if (!options.blockScalars) fail(start, '不支持块标量');
      if (end === text.length && !text.endsWith('\n')) value = value.replace(/\n$/, '');
    } else if (node.type === 'PLAIN') {
      if (!options.plainScalarContinuation && text.slice(start, end).includes('\n')) fail(start, '不支持多行 plain 标量');
      if (!node.tag) return resolvePlainScalar(value);
    } else if (!options.quotedScalarContinuation && text.slice(start, end).includes('\n')) {
      fail(start, '引号没有闭合');
    }
    return node.tag && options.tags === 'expression' ? { __jsExpr: value } : value;
  }
  return read(doc.contents);
}

export default parseYaml;
