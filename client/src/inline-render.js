import { h } from './runtime.js';
import { MathSpan } from './math.js';
import { codeReferenceFor } from './code-render.js';

// 链接安全校验
const inlineRenderUnsafeRe = /[\u0000-\u001f\\]/;
const inlineRenderSchemeRe = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;

// 行内标记
export const INLINE = /(`[^`]+`|\\\$|\^[^\s^]+\^|~[^\s~]+~|\*\*[^\n]+?\*\*|\*[^\s*](?:[^*]*[^\s*])?\*|\$[^$\n]+\$|\[[^\]]+\]\([^)\s]+\))/g;
const inlineRenderCodeRe = /(`[^`]+`)/g;
const inlineRenderQuizMathRe = /(\$\$[\s\S]+?\$\$)/g;

// 块级规则
const inlineRenderFenceRe = /^\s*```/;
const inlineRenderSoloMathRe = /^\s*\$\$\s*$/;
const inlineRenderUlRe = /^\s*[-*•]\s+(.+)$/;
const inlineRenderOlRe = /^\s*([0-9]{1,2})[.)、]\s+(.+)$/;

export function allowedLink(href) {
  if (typeof href !== 'string' && !(href instanceof String)) {
    return false;
  }
  if (inlineRenderUnsafeRe.test(href)) {
    return false;
  }
  const match = inlineRenderSchemeRe.exec(href.trim());
  if (!match) {
    return true;
  }
  const scheme = match[1].toLowerCase();
  return scheme === 'http' || scheme === 'https' || scheme === 'mailto';
}

function inlineRenderCodeNode(codeText, key, codeCtx) {
  if (!codeCtx) {
    return h('code', { key: key }, codeText);
  }
  const target = codeReferenceFor(codeCtx.codeExamples, codeText);
  if (!target) {
    return h('code', { key: key }, codeText);
  }
  const focus = codeCtx.codeFocus;
  const active = Boolean(
    focus &&
    focus.anchor &&
    focus.origin === codeCtx.origin &&
    focus.occurrence === key,
  );
  return h('button', {
    key: key,
    type: 'button',
    className: 'mm-code-ref',
    'data-proto': 'code-reference',
    'aria-label': '对照 ' + codeText + ' 的代码',
    'aria-expanded': active ? 'true' : 'false',
    onClick: (event) => {
      if (active) {
        codeCtx.onCodeFocus(null);
      } else {
        codeCtx.onCodeFocus({
          ...target,
          origin: codeCtx.origin,
          occurrence: key,
          anchor: event.currentTarget,
        });
      }
    },
  }, h('code', null, codeText));
}

function inlineRenderInline(text, keyPrefix, codeCtx) {
  const pieces = text.split(INLINE);
  const out = [];
  let index = 0;
  for (let i = 0; i < pieces.length; i += 1) {
    const piece = pieces[i];
    if (!piece) {
      continue;
    }
    if (i % 2 === 0) {
      out.push(piece);
      index += 1;
      continue;
    }
    const key = `${keyPrefix}-${index}`;
    index += 1;
    const first = piece[0];
    if (first === '`') {
      const codeText = piece.slice(1, -1);
      out.push(inlineRenderCodeNode(codeText, key, codeCtx));
    } else if (first === '\\') {
      out.push('$');
    } else if (first === '^') {
      out.push(h('sup', { key: key }, ...inlineNodes(piece.slice(1, -1), key, codeCtx)));
    } else if (first === '~') {
      out.push(h('sub', { key: key }, ...inlineNodes(piece.slice(1, -1), key, codeCtx)));
    } else if (first === '*' && piece[1] === '*') {
      out.push(h('strong', { key: key }, ...inlineNodes(piece.slice(2, -2), key, codeCtx)));
    } else if (first === '*') {
      out.push(h('em', { key: key }, ...inlineNodes(piece.slice(1, -1), key, codeCtx)));
    } else if (first === '$') {
      out.push(h(MathSpan, { key: key, tex: piece.slice(1, -1) }));
    } else if (first === '[') {
      const splitAt = piece.indexOf('](');
      const label = piece.slice(1, splitAt);
      const href = piece.slice(splitAt + 2, -1);
      if (allowedLink(href)) {
        out.push(h('a', {
          key: key,
          href: href,
          target: '_blank',
          rel: 'noreferrer',
        }, ...inlineNodes(label, key, codeCtx)));
      } else {
        out.push(piece);
      }
    }
  }
  return out;
}

export function inlineNodes(text, keyPrefix, codeCtx = null) {
  const source = text == null ? '' : String(text);
  return inlineRenderInline(source, keyPrefix, codeCtx);
}

export function quizInline(text, keyPrefix) {
  const source = text == null ? '' : String(text);
  if (!source.includes('$$')) {
    return inlineNodes(source, keyPrefix);
  }
  const out = [];
  const codeParts = source.split(inlineRenderCodeRe);
  for (let i = 0; i < codeParts.length; i += 1) {
    const part = codeParts[i];
    if (!part) {
      continue;
    }
    if (i % 2 === 1) {
      out.push(h('code', { key: `${keyPrefix}-c${i}` }, part.slice(1, -1)));
      continue;
    }
    const subParts = part.split(inlineRenderQuizMathRe);
    let subIndex = 0;
    for (let j = 0; j < subParts.length; j += 1) {
      const sub = subParts[j];
      if (!sub) {
        continue;
      }
      const key = `${keyPrefix}-${i}-${subIndex}`;
      subIndex += 1;
      if (j % 2 === 1) {
        out.push(h(MathSpan, {
          key: key,
          tex: sub.slice(2, -2).trim(),
          block: true,
        }));
      } else {
        out.push(...inlineNodes(sub, key));
      }
    }
  }
  return out;
}

function inlineRenderListItems(items, listKey) {
  const children = [];
  for (let i = 0; i < items.length; i += 1) {
    const itemKey = `${listKey}-${i}`;
    children.push(h('li', { key: itemKey }, ...quizInline(items[i], itemKey)));
  }
  return children;
}

export function quizRichBlocks(text, keyPrefix) {
  const source = text == null ? '' : String(text);
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (inlineRenderFenceRe.test(line)) {
      let j = i + 1;
      while (j < lines.length && !inlineRenderFenceRe.test(lines[j])) {
        j += 1;
      }
      const body = lines.slice(i + 1, j).join('\n');
      const key = `${keyPrefix}-pre-${out.length}`;
      out.push(h('pre', { key: key, className: 'mm-q-code' }, h('code', null, body)));
      i = j < lines.length ? j + 1 : j;
      continue;
    }
    if (inlineRenderSoloMathRe.test(line)) {
      let j = i + 1;
      while (j < lines.length && !inlineRenderSoloMathRe.test(lines[j])) {
        j += 1;
      }
      const inner = lines.slice(i + 1, j).join('\n').trim();
      if (inner) {
        const key = `${keyPrefix}-m-${out.length}`;
        out.push(h(MathSpan, {
          key: key,
          tex: inner,
          block: true,
        }));
      }
      i = j < lines.length ? j + 1 : j;
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 5 && !/[\u2028\u2029]/.test(trimmed)) {
      const inner = trimmed.slice(2, -2).trim();
      if (inner) {
        const key = `${keyPrefix}-m-${out.length}`;
        out.push(h(MathSpan, {
          key: key,
          tex: inner,
          block: true,
        }));
      }
      i += 1;
      continue;
    }
    if (!trimmed) {
      i += 1;
      continue;
    }
    const ulMatch = inlineRenderUlRe.exec(line);
    if (ulMatch) {
      const items = [ulMatch[1]];
      let j = i + 1;
      while (j < lines.length) {
        const match = inlineRenderUlRe.exec(lines[j]);
        if (!match) {
          break;
        }
        items.push(match[1]);
        j += 1;
      }
      const listKey = `${keyPrefix}-ul-${out.length}`;
      const children = inlineRenderListItems(items, listKey);
      out.push(h('ul', { key: listKey, className: 'mm-q-list' }, ...children));
      i = j;
      continue;
    }
    const olMatch = inlineRenderOlRe.exec(line);
    if (olMatch) {
      const startNumber = parseInt(olMatch[1], 10);
      const items = [olMatch[2]];
      let j = i + 1;
      while (j < lines.length) {
        const match = inlineRenderOlRe.exec(lines[j]);
        if (!match) {
          break;
        }
        items.push(match[2]);
        j += 1;
      }
      const listKey = `${keyPrefix}-ol-${out.length}`;
      const children = inlineRenderListItems(items, listKey);
      const props = { key: listKey, className: 'mm-q-list' };
      if (startNumber && startNumber !== 1) {
        props.start = startNumber;
      }
      out.push(h('ol', props, ...children));
      i = j;
      continue;
    }
    const pKey = `${keyPrefix}-p-${out.length}`;
    out.push(h('p', { key: pKey }, ...quizInline(line, pKey)));
    i += 1;
  }
  return out;
}
