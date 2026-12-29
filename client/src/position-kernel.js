/* -- MARMUSE_POSITION_KERNEL_START -- */
// 位置内核：解析阅读位置与目标层级。

function pkZero(value) {
  return Number.isFinite(value) ? value : 0;
}

function pkField(item, key) {
  return item == null ? undefined : item[key];
}

function pkIdOf(value) {
  return value == null ? '' : String(value);
}

function pkSections(value) {
  return Array.isArray(value) ? value : [];
}

function pkSource(saved) {
  return saved !== null && typeof saved === 'object' ? saved : {};
}

// 为阅读位置挑选章节下标
const POSITION_TIERS = ['section', 'offset', 'progress'];

function topmostSectionIndex(sections, viewportTop, viewport) {
  const list = pkSections(sections);
  const top = pkZero(viewportTop);
  const threshold = viewport > 0 && Number.isFinite(viewport) ? viewport / 2 : 0.5;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const item = list[i];
    const secTop = pkZero(pkField(item, 'top'));
    const secBottom = pkZero(pkField(item, 'bottom'));
    if (secTop <= top + 1 && secBottom - secTop >= threshold) {
      return i;
    }
  }
  for (let i = 0; i < list.length; i += 1) {
    if (pkZero(pkField(list[i], 'bottom')) > top) {
      return i;
    }
  }
  return list.length > 0 ? 0 : -1;
}

// 按章节标识查找首个匹配项
function pkFindSectionIndex(list, sectionId) {
  for (let i = 0; i < list.length; i += 1) {
    if (pkIdOf(pkField(list[i], 'id')) === sectionId) {
      return i;
    }
  }
  return -1;
}

export function activeSectionIndex(sections, viewportTop, maxScroll) {
  const list = pkSections(sections);
  if (list.length === 0) {
    return -1;
  }
  const top = pkZero(viewportTop);
  const limit = pkZero(maxScroll);
  if (limit > 0 && top >= limit - 4) {
    return list.length - 1;
  }
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (pkZero(pkField(list[i], 'top')) <= top + 32) {
      return i;
    }
  }
  for (let i = 0; i < list.length; i += 1) {
    if (pkZero(pkField(list[i], 'bottom')) > top) {
      return i;
    }
  }
  return 0;
}

export function readingPositionOf(sections, scrollTop, maxScroll) {
  const list = pkSections(sections);
  const top = Math.max(0, pkZero(scrollTop));
  const limit = pkZero(maxScroll);
  const index = topmostSectionIndex(list, top, 1);
  let sectionId = '';
  let offset = 0;
  if (index >= 0) {
    const item = list[index];
    const secTop = pkZero(pkField(item, 'top'));
    const height = Math.max(0, pkZero(pkField(item, 'bottom')) - secTop);
    offset = Math.min(height, Math.max(0, top - secTop));
    sectionId = pkIdOf(pkField(item, 'id'));
  }
  const progress = limit > 0 ? Math.min(1, Math.max(0, top / limit)) : 0;
  return {
    sectionId,
    offset,
    scrollTop: top,
    progress,
  };
}

export function resolveReadingTargets(saved, sections, maxScroll) {
  const list = pkSections(sections);
  const limit = Math.max(0, pkZero(maxScroll));
  const source = pkSource(saved);

  // 章节层级优先
  const sectionId = pkIdOf(source.sectionId);
  if (sectionId !== '') {
    const index = pkFindSectionIndex(list, sectionId);
    if (index >= 0) {
      const item = list[index];
      const rawTop = pkField(item, 'top');
      const rawBottom = pkField(item, 'bottom');
      if (Number.isFinite(rawTop) && Number.isFinite(rawBottom)) {
        const secTop = pkZero(rawTop);
        const secEnd = Math.max(secTop, pkZero(rawBottom));
        const offset = pkZero(source.offset);
        const aim = Math.max(0, Math.min(secEnd, Math.max(secTop, secTop + offset)));
        return {
          tier: POSITION_TIERS[0],
          top: Math.min(aim, limit),
          aim,
          section: index,
        };
      }
    }
  }

  // 滚动偏移层级
  if (Number.isFinite(source.scrollTop) && source.scrollTop > 0) {
    const aim = Math.max(0, source.scrollTop);
    return {
      tier: POSITION_TIERS[1],
      top: Math.min(aim, limit),
      aim,
      section: -1,
    };
  }

  // 进度比例层级
  if (Number.isFinite(source.progress) && source.progress > 0) {
    const aim = Math.max(0, Math.min(1, source.progress) * limit);
    return {
      tier: POSITION_TIERS[2],
      top: Math.min(aim, limit),
      aim,
      section: -1,
    };
  }

  return {
    tier: '',
    top: 0,
    aim: 0,
    section: -1,
  };
}

export function readingPositionSettled(aim, scrollTop, wait) {
  if (wait) {
    return false;
  }
  return Math.abs(pkZero(aim) - pkZero(scrollTop)) <= 24;
}
/* -- MARMUSE_POSITION_KERNEL_END -- */
