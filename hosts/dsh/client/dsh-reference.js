import { QUOTE_SOURCE_NAME, QUOTE_TRIGGER } from '../../../client/src/constants.js';
import { encodeQuoteRef, decodeQuoteRef, shortQuote, quoteForModel } from '../../../client/src/ask-reference.js';
import { quoteSource } from '../../../client/src/quote.js';

// 同一份短标题用于输入框和剪贴板。只有读取已有引用时才需要解码。
function quotePresentation(quote) {
  const source = quoteSource(quote);
  const label = shortQuote(quote.text);
  const clipboardText = '【引用】' + label + (source ? '（' + source + '）' : '');
  return { label, clipboardText };
}

function quoteForClipboard(ref) {
  const quote = decodeQuoteRef(ref);
  return quote ? quotePresentation(quote).clipboardText : String(ref ?? '');
}

export function referenceInsertFor(quote) {
  const ref = encodeQuoteRef(quote);
  return ref ? { source: QUOTE_SOURCE_NAME, ref, ...quotePresentation(quote) } : null;
}

export const quoteSlots = new Map();

export function quoteReferenceSource() {
  return {
    trigger: QUOTE_TRIGGER,
    name: QUOTE_SOURCE_NAME,
    showGroupTitle: false,
    async candidates(session, req) {
      const entries = quoteSlots.get(session?.sessionId) || [];
      return entries.map((entry, index) => {
        const quote = entry?.quote;
        return {
          name: `quote-${index}`,
          label: shortQuote(quote?.text),
          description: quoteSource(quote),
          value: entry?.ref,
          section: '当前的引用',
        };
      });
    },
    onPick(pick) {
      const quote = decodeQuoteRef(pick?.candidate?.value);
      if (!quote) return undefined;
      return { insert: referenceInsertFor(quote) };
    },
    codec: {
      clipboardText: quoteForClipboard,
      async serialize(ref) {
        const quote = decodeQuoteRef(ref);
        if (!quote) return String(ref ?? '');
        return `${quoteForModel(ref, quote)}\n【引用结束】`;
      },
    },
  };
}
