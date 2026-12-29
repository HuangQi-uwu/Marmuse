const readingMetric = (value) => (Number.isFinite(value) ? value : 0);

const resolveReadingDocument = (scroller, fresh, within) => {
  if (!fresh && within && within.isConnected) return within;
  if (typeof scroller.querySelector === 'function') {
    const found = scroller.querySelector('.mm-doc');
    if (found) return found;
  }
  return scroller.firstElementChild ?? null;
};

// 测量滚动容器及其中所有章节的文档坐标
export function measureReadingScroller(scroller, fresh, within) {
  if (!scroller) return null;
  const doc = resolveReadingDocument(scroller, fresh, within);
  const frame =
    typeof scroller.getBoundingClientRect === 'function'
      ? scroller.getBoundingClientRect()
      : {};
  const top = readingMetric(frame.top);
  const viewport = Math.max(0, readingMetric(frame.height));
  const maxScroll = Math.max(
    0,
    readingMetric(scroller.scrollHeight) - readingMetric(scroller.clientHeight),
  );
  const scrollTop = readingMetric(scroller.scrollTop);
  const sections = [];
  if (typeof scroller.querySelectorAll === 'function') {
    for (const element of scroller.querySelectorAll('[data-section]')) {
      const parsed = Number(element.dataset?.section);
      const index = Number.isFinite(parsed) ? parsed : 0;
      const rect =
        typeof element.getBoundingClientRect === 'function'
          ? element.getBoundingClientRect()
          : {};
      sections.push({
        index,
        id: element.id == null ? '' : String(element.id),
        top: readingMetric(rect.top) - top + scrollTop,
        bottom: readingMetric(rect.bottom) - top + scrollTop,
      });
    }
  }
  sections.sort((left, right) => left.index - right.index);
  return { doc, top, viewport, maxScroll, sections };
}
