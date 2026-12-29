import { QUOTE_LABEL_MAX, QUOTE_REF_KIND } from './constants.js';
import { quoteSource } from './quote.js';

// 课内输入与原生引用使用同一个可逆编码，保留来源与短词语境。

/** 「文本 + 来源锚点」→ `ref`。短词/公式引用附带前后文上下文（最多 16 字），让模型知晓语境。 */
const ASK_REFERENCE_CONTEXT_POINTS = 16;

// 只遍历需要的码点，返回 UTF-16 切片位置，长选区无需构造整段字符数组。
function quotePrefixEnd(text, limit) {
  let end = 0;
  for (let count = 0; count < limit && end < text.length; count++) {
    end += text.codePointAt(end) > 0xffff ? 2 : 1;
  }
  return end;
}

export function encodeQuoteRef(quote) {
  const text = quote?.text;
  if (typeof text !== 'string' || text.length === 0) return '';
  const anchor = quote?.anchor || {};
  const data = {
    v: 1,
    kind: QUOTE_REF_KIND,
    text,
    lesson: anchor.lesson == null ? '' : String(anchor.lesson),
    section: anchor.section == null ? '' : String(anchor.section),
    sectionTitle: anchor.sectionTitle == null ? '' : String(anchor.sectionTitle),
  };
  if (quote.context && quotePrefixEnd(text, ASK_REFERENCE_CONTEXT_POINTS) === text.length) {
    const prefix =
      typeof quote?.context?.prefix === 'string'
        ? quote.context.prefix.slice(-16)
        : '';
    const suffix =
      typeof quote?.context?.suffix === 'string'
        ? quote.context.suffix.slice(0, 16)
        : '';
    // 旧会话的 v1 引用把语境保存在顶层。
    if (prefix) data.prefix = prefix;
    if (suffix) data.suffix = suffix;
  }
  return JSON.stringify(data);
}

export function decodeQuoteRef(ref) {
  if (typeof ref !== 'string' || !ref) return null;
  let data;
  try {
    data = JSON.parse(ref);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (data.kind !== QUOTE_REF_KIND) return null;
  if (typeof data.text !== 'string' || data.text.length === 0) return null;

  const quote = {
    text: data.text,
    anchor: {
      lesson: data.lesson == null ? '' : String(data.lesson),
      section: data.section == null ? '' : String(data.section),
      sectionTitle:
        data.sectionTitle == null ? '' : String(data.sectionTitle),
    },
  };

  const prefix = typeof data.prefix === 'string' ? data.prefix : '';
  const suffix = typeof data.suffix === 'string' ? data.suffix : '';
  if (prefix || suffix) quote.context = { prefix, suffix };
  return quote;
}

export function shortQuote(text, max) {
  const flat = (typeof text === 'string' ? text : text == null ? '' : String(text))
    .replace(/\s+/g, ' ')
    .trim();
  const limit = max || QUOTE_LABEL_MAX;
  const end = quotePrefixEnd(flat, limit);
  return end === flat.length ? flat : flat.slice(0, end) + '…';
}

export function quoteForModel(ref, quote = decodeQuoteRef(ref)) {
  if (!quote) return String(ref ?? '');
  const source = quoteSource(quote);
  let out = '【引用】';
  if (source) out += source + '\n';
  out += quote.text;
  if (quote.context) {
    const { prefix, suffix } = quote.context;
    out += `\n上下文：${prefix ? `…${prefix}` : ''}【${quote.text}】${suffix ? `${suffix}…` : ''}`;
  }
  return out;
}
