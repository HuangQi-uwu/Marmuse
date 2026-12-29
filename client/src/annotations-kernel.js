/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 阅读端标注锚点纯函数内核（零 DOM / 零 React 依赖）

   职责：
     1. FNV-1a 8 位十六进制块哈希（`fnv1a8`）；
     2. 由文档块模型构造跨块单锚点 `{ section, blockHash, hintOffset, exact, prefix, suffix }`；
     3. 四态定位与消歧（`resolved` / `stale` / `ambiguous` / `missing`）；
     4. 多选标注拼装答疑引用（`annotationQuoteFor`）。

   文本提取口径由浏览器端 DOM walker 按渲染后正文产出（跳过代码行号槽、顶栏与公式错误提示，
   `.katex` / `[data-tex]` 视为不可拆分原子并取 `data-tex`），本内核不耦合任何 Markdown 解析器。
   ───────────────────────────────────────────────────────────────────────── */

const ANNOTATION_CONTEXT_LEN = 24;
/** FNV-1a 32-bit 哈希，返回固定 8 位小写十六进制串。 */
export function fnv1a8(text) {
  const str = String(text == null ? '' : text);
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}


/** 找到包含 `pos` 的块下标（越界或落在换行分隔符上时取最近块）。 */
export function blockIndexAtOffset(blocks, pos) {
  if (!blocks || !blocks.length) return -1;
  for (let i = 0; i < blocks.length; i += 1) {
    if (pos >= blocks[i].start && pos <= blocks[i].end) return i;
  }
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < blocks.length; i += 1) {
    const dist = pos < blocks[i].start ? blocks[i].start - pos : pos - blocks[i].end;
    if (dist < bestDist) { bestDist = dist; best = i; }
  }
  return best;
}

/**
 * 由文档模型与全文偏移区间 `[startOffset, endOffset)` 构造跨块单锚点。
 * 空白或无效选区返回 `null`。
 */
export function buildAnchor(docModel, startOffset, endOffset) {
  if (!docModel || typeof docModel.fullText !== 'string') return null;
  const fullText = docModel.fullText;
  const len = fullText.length;
  const start = Math.max(0, Math.min(len, Math.floor(Number(startOffset) || 0)));
  const end = Math.max(0, Math.min(len, Math.floor(Number(endOffset) || 0)));
  if (end <= start) return null;
  const exact = fullText.slice(start, end);
  if (exact.trim() === '') return null;
  const blocks = docModel.blocks || [];
  const blockIndex = blockIndexAtOffset(blocks, start);
  const startBlock = blockIndex >= 0 ? blocks[blockIndex] : null;
  return {
    section: startBlock ? startBlock.section : '',
    blockHash: startBlock ? startBlock.blockHash : fnv1a8(''),
    hintOffset: start,
    exact,
    prefix: fullText.slice(Math.max(0, start - ANNOTATION_CONTEXT_LEN), start),
    suffix: fullText.slice(end, Math.min(len, end + ANNOTATION_CONTEXT_LEN)),
  };
}

/** 在 `[fromIndex, toIndex)` 范围内寻找 `needle` 的全部起始偏移（允许跨过 `toIndex` 延伸）。 */
function findOccurrencesInRange(fullText, needle, fromIndex, toIndex) {
  const found = [];
  if (!needle) return found;
  const lo = Math.max(0, fromIndex);
  const hi = Math.min(fullText.length, toIndex);
  let cursor = lo;
  while (cursor < hi) {
    const at = fullText.indexOf(needle, cursor);
    if (at < 0 || at >= hi) break;
    found.push(at);
    cursor = at + 1;
  }
  return found;
}

/** 评估 `pos` 处与 `prefix` / `suffix` 的上下文匹配程度。 */
function scoreContext(fullText, pos, exactLen, prefix, suffix) {
  const preLen = prefix.length;
  const sufLen = suffix.length;
  const before = fullText.slice(Math.max(0, pos - preLen), pos);
  const after = fullText.slice(pos + exactLen, Math.min(fullText.length, pos + exactLen + sufLen));

  const expectedBefore = preLen > 0 ? prefix.slice(preLen - before.length) : '';
  const expectedAfter = sufLen > 0 ? suffix.slice(0, after.length) : '';
  const strictPrefix = preLen === 0 || (before.length > 0 && before === expectedBefore);
  const strictSuffix = sufLen === 0 || (after.length > 0 && after === expectedAfter);

  let prefixMatched = 0;
  for (let i = 1; i <= Math.min(before.length, preLen); i += 1) {
    if (before[before.length - i] !== prefix[preLen - i]) break;
    prefixMatched += 1;
  }
  let suffixMatched = 0;
  for (let i = 0; i < Math.min(after.length, sufLen); i += 1) {
    if (after[i] !== suffix[i]) break;
    suffixMatched += 1;
  }

  return {
    strict: strictPrefix && strictSuffix,
    strictPrefix,
    strictSuffix,
    prefixMatched,
    suffixMatched,
    score: prefixMatched + suffixMatched,
  };
}

/** 从一组候选起始偏移中按上下文与 `hintOffset` 选出唯一落点或判 `ambiguous`。 */
function selectCandidate(positions, anchor, fullText, blocks, requireContext) {
  if (!positions.length) return null;
  const exactLen = anchor.exact.length;
  const prefix = String(anchor.prefix || '');
  const suffix = String(anchor.suffix || '');
  const hint = typeof anchor.hintOffset === 'number' && Number.isFinite(anchor.hintOffset)
    ? anchor.hintOffset : null;

  const scored = positions.map((pos) => ({
    pos,
    ctx: scoreContext(fullText, pos, exactLen, prefix, suffix),
    dist: hint === null ? 0 : Math.abs(pos - hint),
  }));

  // 1. 优先精确命中 prefix + exact + suffix
  let pool = scored.filter((item) => item.ctx.strict);
  if (!pool.length) {
    if (requireContext && (prefix.length > 0 || suffix.length > 0)) {
      const minPre = Math.min(prefix.length, 4);
      const minSuf = Math.min(suffix.length, 4);
      const minBoth = Math.min(prefix.length + suffix.length, 6);
      pool = scored.filter((item) => (
        (minPre > 0 && item.ctx.prefixMatched >= minPre)
        || (minSuf > 0 && item.ctx.suffixMatched >= minSuf)
        || (minBoth > 0 && item.ctx.score >= minBoth)
      ));
      if (!pool.length) return null;
    } else {
      pool = scored;
    }
  }

  // 2. 取上下文得分最高的一批
  let maxScore = -1;
  for (const item of pool) if (item.ctx.score > maxScore) maxScore = item.ctx.score;
  let best = pool.filter((item) => item.ctx.score === maxScore);

  if (best.length === 1) {
    const win = best[0];
    return {
      state: 'resolved',
      start: win.pos,
      end: win.pos + exactLen,
      blockIndex: blockIndexAtOffset(blocks, win.pos),
    };
  }

  // 3. 多处命中时按距离 hintOffset 就近消歧；无法唯一区分判 ambiguous
  if (hint !== null) {
    let minDist = Infinity;
    for (const item of best) if (item.dist < minDist) minDist = item.dist;
    best = best.filter((item) => item.dist === minDist);
    if (best.length === 1) {
      const win = best[0];
      return {
        state: 'resolved',
        start: win.pos,
        end: win.pos + exactLen,
        blockIndex: blockIndexAtOffset(blocks, win.pos),
      };
    }
  }

  return {
    state: 'ambiguous',
    start: -1,
    end: -1,
    blockIndex: -1,
    candidates: best.map((item) => ({ start: item.pos, end: item.pos + exactLen })),
  };
}

/** 检测原位置附近是否存在改写信号（区分 `stale` 与 `missing`）。 */
function hasNearbyRewrite(anchor, docModel) {
  const fullText = docModel.fullText;
  const blocks = docModel.blocks || [];
  if (!fullText || !blocks.length) return false;

  const section = String(anchor.section || '');
  const hint = typeof anchor.hintOffset === 'number' && Number.isFinite(anchor.hintOffset)
    ? anchor.hintOffset : -1;

  // 若所属小节仍在且该小节非空，说明原位置所在小节被改写
  if (section) {
    const inSection = blocks.filter((b) => b.section === section && b.text.trim() !== '');
    if (inSection.length > 0) return true;
  }

  // 无小节或小节改名时，检查 hintOffset 附近是否有上下文残片保留
  if (hint >= 0 && hint < fullText.length) {
    const winStart = Math.max(0, hint - 120);
    const winEnd = Math.min(fullText.length, hint + Math.max(anchor.exact.length, 40) + 120);
    const local = fullText.slice(winStart, winEnd);
    const pre = String(anchor.prefix || '').trim();
    const suf = String(anchor.suffix || '').trim();
    const preProbe = pre.length >= 3 ? pre.slice(-Math.min(pre.length, 6)) : '';
    const sufProbe = suf.length >= 3 ? suf.slice(0, Math.min(suf.length, 6)) : '';
    if ((preProbe && local.includes(preProbe)) || (sufProbe && local.includes(sufProbe))) {
      return true;
    }
  }

  return false;
}

/**
 * 四态定位与消歧：
 *   1. 按 `blockHash` 定位起始块（多块同哈希依次按 `section`、`hintOffset` 消歧），
 *      在起始块及后续文本中匹配 `prefix + exact + suffix`；
 *   2. `blockHash` 未命中时，先在同 `section` 匹配 `prefix + exact + suffix`，
 *      未中再扩至全文，多处命中按 `hintOffset` 就近消歧，无法唯一区分判 `ambiguous`；
 *   3. 均未命中时，原位置附近有改写判 `stale`，否则判 `missing`。
 */
export function resolveAnchor(anchor, docModel) {
  const current = locateAnchor(anchor, docModel);
  if (!anchor?.exact || !docModel?.blocks || (current.state === 'resolved' && current.start === anchor.hintOffset)) return current;
  // 旧版正文模型不含二级标题。仅在原偏移发生变化时按旧口径复核，映回当前坐标，不重写存档。
  const old = bodyWithoutHeadings(docModel);
  if (!old) return current;
  const hit = locateAnchor(anchor, old);
  if (hit.state !== 'resolved' || (current.state === 'resolved' && hit.start !== anchor.hintOffset)) return current;
  const first = old.blocks[hit.blockIndex];
  const last = old.blocks[blockIndexAtOffset(old.blocks, hit.end - 1)];
  return { state: 'resolved', blockIndex: first.source.index, legacy: true,
    start: first.source.start + hit.start - first.start, end: last.source.start + hit.end - last.start };
}

const legacyModels = new WeakMap();
function bodyWithoutHeadings(model) {
  if (legacyModels.has(model)) return legacyModels.get(model);
  let legacy = null;
  if (model.blocks.some(b => b.sectionHeading)) {
    let offset = 0;
    const blocks = model.blocks.filter(b => !b.sectionHeading).map((source, index) => {
      const start = offset;
      offset += source.text.length + 1;
      return { ...source, source, index, start, end: offset - 1 };
    });
    legacy = { blocks, fullText: blocks.map(b => b.text).join('\n') };
  }
  legacyModels.set(model, legacy);
  return legacy;
}

function locateAnchor(anchor, docModel) {
  if (!anchor || typeof anchor !== 'object' || typeof anchor.exact !== 'string' || anchor.exact === '') {
    return { state: 'missing', start: -1, end: -1, blockIndex: -1 };
  }
  if (!docModel || typeof docModel.fullText !== 'string' || docModel.fullText === '') {
    return { state: 'missing', start: -1, end: -1, blockIndex: -1 };
  }

  const fullText = docModel.fullText;
  const blocks = docModel.blocks || [];
  const exact = anchor.exact;
  const section = String(anchor.section || '');
  const hash = String(anchor.blockHash || '');
  const hint = typeof anchor.hintOffset === 'number' && Number.isFinite(anchor.hintOffset)
    ? anchor.hintOffset : null;

  // 第一步：按 blockHash 定位起始块
  if (hash) {
    let hashBlocks = blocks.filter((b) => b.blockHash === hash);
    if (hashBlocks.length > 1 && section) {
      const sameSec = hashBlocks.filter((b) => b.section === section);
      if (sameSec.length > 0) hashBlocks = sameSec;
    }
    if (hashBlocks.length > 1 && hint !== null) {
      let minDist = Infinity;
      for (const b of hashBlocks) {
        const d = Math.abs(b.start - hint);
        if (d < minDist) minDist = d;
      }
      hashBlocks = hashBlocks.filter((b) => Math.abs(b.start - hint) === minDist);
    }
    if (hashBlocks.length > 0) {
      const positions = [];
      for (const b of hashBlocks) {
        const hits = findOccurrencesInRange(fullText, exact, b.start, b.end);
        for (const p of hits) positions.push(p);
      }
      if (positions.length > 0) {
        const picked = selectCandidate(positions, anchor, fullText, blocks, false);
        if (picked) return picked;
      }
    }
  }

  // 第二步：blockHash 未命中（或跨块后半已变），先搜同 section，再扩至全文
  if (section) {
    const secBlocks = blocks.filter((b) => b.section === section);
    if (secBlocks.length > 0) {
      const secPositions = [];
      for (const b of secBlocks) {
        const hits = findOccurrencesInRange(fullText, exact, b.start, b.end);
        for (const p of hits) secPositions.push(p);
      }
      const picked = selectCandidate(secPositions, anchor, fullText, blocks, true);
      if (picked) return picked;
    }
  }

  const allPositions = findOccurrencesInRange(fullText, exact, 0, fullText.length);
  const pickedAll = selectCandidate(allPositions, anchor, fullText, blocks, true);
  if (pickedAll) return pickedAll;

  // 第三步：均未命中，区分 stale 与 missing
  if (hasNearbyRewrite(anchor, docModel)) {
    return { state: 'stale', start: -1, end: -1, blockIndex: -1 };
  }
  return { state: 'missing', start: -1, end: -1, blockIndex: -1 };
}

/**
 * 把多选的标注拼成一条送进答疑会话的引用对象 `{ text, anchor }`。
 * 不依赖 Markdown 解析器，直接读取 `item.anchor.exact` 与 `item.note`。
 */
export function annotationQuoteFor(items, options) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!list.length) return null;
  const lesson = String((options && options.lesson) || (options && options.path) || '');
  const parts = [];
  let firstSection = '';
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    const anchor = item.anchor || {};
    const exact = String(anchor.exact || '').trim();
    const note = String(item.note || '').trim();
    const sec = String(anchor.section || '').trim();
    if (!firstSection && sec) firstSection = sec;
    const header = list.length > 1 ? `标注 ${i + 1}` + (sec ? `（${sec}）` : '') : (sec ? `标注（${sec}）` : '标注');
    const lines = [header];
    if (exact) lines.push(`原文：「${exact}」`);
    if (note) lines.push(`注释：${note}`);
    parts.push(lines.join('\n'));
  }
  const text = parts.join('\n\n').trim();
  if (!text) return null;
  return {
    text,
    anchor: {
      lesson,
      section: firstSection,
      sectionTitle: firstSection,
    },
  };
}
