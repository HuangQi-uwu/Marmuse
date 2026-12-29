// 仅导出公开常量与纯扫描函数。客户端不加载 Node 或宿主模块。
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { COURSE_BASE, READER_ROUTES, LIMITS, ASK_TITLE, RECORD_ERRORS, normalizeAskTitle } from '../lib/core/contracts.ts';
import { TIERS, QUESTION_KINDS } from '../lib/core/rules.ts';
import { SINGLE_BLOCK_MATH_RE, fenceMarker, splitPipeCells, COLORED_LANGS, PLAIN_LANGS, DIRECTIVE_RE, HEADING_RE, UL_RE, ORDERED_RE } from '../lib/core/format.ts';

import { PY_WS } from '../lib/core/text.ts';
import { frontMatterEnd, headerField, scanDirectiveBody } from '../lib/core/format-lex.ts';

const target = new URL('../client/src/contract.js', import.meta.url);

export function readerContractSource() {
  const values = {
    COURSE_BASE, READER_ROUTES, LIMITS, ASK_TITLE, RECORD_ERRORS, TIERS, QUESTION_KINDS,
    FENCE_LANGS: ['', ...COLORED_LANGS, ...PLAIN_LANGS],
    BLOCK_PATTERNS: { math: SINGLE_BLOCK_MATH_RE.source, directive: DIRECTIVE_RE.source, heading: HEADING_RE.source, unordered: UL_RE.source, ordered: ORDERED_RE.source },
  };
  // Node 原生擦除 TS 类型。显式提供扫描器用到的词法规则。
  const scanner = fn => fn.toString().replaceAll('\r\n', '\n')
    .replace(/^( +(?:const|let) \w+) + =/gm, '$1 =')
    .replace(/^[^\n]+/,
      signature => signature.replace(/ +(?=[,)])/g, '').replace(/ {2,}(?=\{)/g, ' '));
  return [
    '// 由 npm run sync:contract 生成。请修改 lib/core 中对应的规则或契约。',
    ...Object.entries(values).map(([name, value]) => 'export const ' + name + ' = ' + JSON.stringify(value, null, 2) + ';'),
    '', 'export ' + scanner(normalizeAskTitle), '', 'export ' + scanner(fenceMarker), '', 'export ' + scanner(splitPipeCells), '',
    'const DIRECTIVE_RE = new RegExp(BLOCK_PATTERNS.directive);',
    'const headerSpaces = ' + new RegExp('^[' + PY_WS + ']+|[' + PY_WS + ']+$', 'g') + ';',
    "const pyStrip = text => text.replace(headerSpaces, '');",
    ...[frontMatterEnd, headerField, scanDirectiveBody].map(fn => 'export ' + scanner(fn)), '',
  ].join('\n');
}

export function checkReaderContract() {
  if (fs.readFileSync(target, 'utf8').replaceAll('\r\n', '\n') !== readerContractSource()) {
    throw new Error('阅读端契约与宿主不一致，请运行 npm run sync:contract 并检查差异。');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fs.writeFileSync(target, readerContractSource());
}
