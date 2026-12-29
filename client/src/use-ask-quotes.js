import { encodeQuoteRef } from './ask-reference.js';
import { useCallback, useMemo, useState } from './runtime.js';

export function useAskQuotes(workspace, slug, nodeId) {
  const quoteScope = JSON.stringify([workspace, slug, nodeId]);
  // 待写入答疑草稿的引用队列：跨面板挂载保留，实际插入后由草稿接管。
  const [quotes, setQuotes] = useState([]);
  const queueQuote = useCallback((quote) => {
    const ref = encodeQuoteRef(quote);
    setQuotes((pending) => (pending.some((entry) => entry.scope === quoteScope && encodeQuoteRef(entry.quote) === ref)
      ? pending : pending.concat({ scope: quoteScope, quote })));
  }, [quoteScope]);
  const clearQuote = useCallback((ref) => {
    setQuotes((pending) => pending.filter((entry) => entry.scope !== quoteScope || encodeQuoteRef(entry.quote) !== ref));
  }, [quoteScope]);
  const scopedQuotes = useMemo(() => quotes.filter(entry => entry.scope === quoteScope).map(entry => entry.quote), [quotes, quoteScope]);
  return { queueQuote, clearQuote, scopedQuotes };
}
