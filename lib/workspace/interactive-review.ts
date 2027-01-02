import { RevisionError } from './revision-error.ts';
import { parseHtml, parseScript, type ScriptNode } from './vendor/interactive-parser.mjs';

export class InteractiveReviewError extends RevisionError {
  component: string;
  constructor(id: string, line: number, reason: string) {
    super(400, 'body-invalid', id + '.html 第 ' + line + ' 行：' + reason + '。请修正该组件后重新交稿。');
    this.component = id;
  }
}

// 只拒绝静态可识别的能力，不把脚本文本、注释或教学用字符串当成操作。
const forbidden = new Set([
  'eval', 'Function', 'AsyncFunction', 'GeneratorFunction', 'WebAssembly',
  'fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'sendBeacon',
  'RTCPeerConnection', 'Worker', 'SharedWorker', 'serviceWorker', 'importScripts',
  'postMessage', 'BroadcastChannel', 'localStorage', 'sessionStorage', 'indexedDB',
  'location', 'cookie', 'clipboard', 'getUserMedia', 'getDisplayMedia', 'showOpenFilePicker', 'showSaveFilePicker',
]);

function literal(node?: ScriptNode) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && !node.expressions?.length) return node.quasis?.[0].value.cooked;
}

function nameOf(node?: ScriptNode): string | undefined {
  if (node?.type === 'Identifier') return node.name;
  if (node?.type === 'MemberExpression') return node.computed ? literal(node.property) : node.property?.name;
}

function reviewScript(id: string, source: string, start: number, handler: boolean) {
  let tree;
  try {
    tree = parseScript(handler ? 'function handler(event){\n' + source + '\n}' : source,
      { ecmaVersion: 'latest', locations: true });
  } catch (error) {
    const line = (error as { loc?: { line: number } }).loc?.line ?? 1;
    throw new InteractiveReviewError(id, start + Math.max(0, line - (handler ? 2 : 1)), '脚本语法错误');
  }
  const stack = [tree];
  while (stack.length) {
    const node = stack.pop()!;
    const reject = (reason: string) => {
      throw new InteractiveReviewError(id, start + node.loc.start.line - (handler ? 2 : 1), reason);
    };
    const name = nameOf(node);
    if (name && forbidden.has(name)) reject('不允许使用 ' + name);
    if (node.type === 'ImportExpression') reject('不允许动态导入');
    if (node.type === 'MemberExpression' && name &&
        (['constructor', 'srcdoc'].includes(name) ||
         (['parent', 'top', 'opener'].includes(name) &&
          ['window', 'self', 'globalThis', 'document'].includes(nameOf(node.object) ?? '')))) {
      reject('不允许访问 ' + name);
    }
    const call = nameOf(node.callee);
    if (call === 'open' || call === 'write' || call === 'writeln') reject('不允许调用 ' + call);
    const first = node.arguments?.[0];
    if ((call === 'setTimeout' || call === 'setInterval') &&
        (literal(first) !== undefined || first?.type === 'TemplateLiteral')) reject('定时器必须传入回调函数');
    if (call === 'setAttribute' && /^on/i.test(literal(first) ?? '')) reject('请用 addEventListener 绑定回调函数');
    if (call === 'createElement' || call === 'createElementNS') {
      const tag = literal(node.arguments?.[call === 'createElement' ? 0 : 1]);
      if (tag && blockedTag.test(tag)) reject('不允许动态创建 ' + tag);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const item of value) if (item?.type) stack.push(item);
      } else if (value?.type) stack.push(value);
    }
  }
}

const blockedTag = /^(script|iframe|frame|object|embed|base|link)$/i;

export function reviewInteractive(id: string, html: string) {
  const stack = [parseHtml(html, { sourceCodeLocationInfo: true })];
  while (stack.length) {
    const node = stack.pop()!;
    const tag = node.tagName?.toLowerCase();
    const line = node.sourceCodeLocation?.startLine ?? 1;
    const attrs = node.attrs ?? [];
    if (tag === 'script') {
      if (!node.sourceCodeLocation?.endTag) throw new InteractiveReviewError(id, line, '缺少 </script>');
      if (attrs.length) throw new InteractiveReviewError(id, line, '仅支持内联 <script>，请移除外部依赖和脚本属性');
      reviewScript(id, node.childNodes?.map(child => child.value).join('') ?? '', line, false);
    } else if (tag && (blockedTag.test(tag) || (tag === 'meta' && attrs.some(a => a.name === 'http-equiv')))) {
      throw new InteractiveReviewError(id, line, '不允许嵌入 ' + tag);
    }
    for (const { name, value } of attrs) {
      const attrLine = node.sourceCodeLocation?.attrs?.[name]?.startLine ?? line;
      if (/^on/i.test(name)) reviewScript(id, value, attrLine, true);
      if (/^(href|src|action|formaction|poster)$/i.test(name) &&
          !/^(?:#|$|data:image\/)/i.test(value.trim())) {
        throw new InteractiveReviewError(id, attrLine, '请移除外部资源或跳转 ' + name);
      }
    }
    if (node.content) stack.push(node.content);
    for (const child of node.childNodes ?? []) stack.push(child);
  }
}
