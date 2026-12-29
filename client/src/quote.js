/* 划词引用在选取时保存课件路径、小节与上下文，供答疑面板使用。 */

/** 划中多短才算数（按**码位**数）：单字即可弹出气泡菜单主动提问，仅过滤纯空白与纯标点。 */
const QUOTE_MIN = 1;

// 判断选区是否包含可引用字符
function isMeaningfulSelection(text) {
  if (typeof text !== 'string') return false;
  return text.length >= QUOTE_MIN && /[\p{L}\p{N}\p{Sm}\\$]/u.test(text);
}

export function captureQuote(prev, sel, body, lesson, annotAnchor = null) {
  let selected, start;
  try {
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return prev;
    const range = sel.getRangeAt(0);
    if (!range || range.collapsed) return prev;
    start = range.startContainer;
    if (!start || !body.contains(start) || (range.endContainer && !body.contains(range.endContainer))) return prev;
    const exact = typeof annotAnchor?.exact === 'string' ? annotAnchor.exact.trim() : '';
    selected = exact || String(sel).trim();
  } catch { return prev; }
  if (!isMeaningfulSelection(selected)) return prev;

  let section = '';
  let sectionTitle = annotAnchor?.section || '';
  for (let node = start; node && node !== body; node = node.parentElement || node.parentNode) {
    if (node.getAttribute?.('data-section') == null) continue;
    section = node.id || '';
    sectionTitle = node.querySelector?.('h2')?.textContent?.trim() || sectionTitle;
    break;
  }
  const rawPrefix =
    typeof annotAnchor?.prefix === 'string' ? annotAnchor.prefix : '';
  const rawSuffix =
    typeof annotAnchor?.suffix === 'string' ? annotAnchor.suffix : '';
  const prefix = rawPrefix.split(/\r\n|\r|\n/).pop().slice(-16);
  const suffix = rawSuffix.split(/\r\n|\r|\n/)[0].slice(0, 16);

  const quote = {
    text: selected,
    anchor: {
      lesson: lesson == null ? '' : String(lesson),
      section,
      sectionTitle,
    },
  };
  if (prefix || suffix) quote.context = { prefix, suffix };
  return quote;
}

export function quoteSource(quote) {
  const anchor = quote?.anchor;
  if (!anchor) return '';
  const title =
    (typeof anchor.sectionTitle === 'string' ? anchor.sectionTitle.trim() : '') ||
    (typeof anchor.section === 'string' ? anchor.section.trim() : '');
  const lesson = anchor.lesson == null ? '' : String(anchor.lesson);
  const parts = [];
  if (title) parts.push(`小节「${title}」`);
  if (lesson) parts.push(lesson);
  return parts.join(' · ');
}
