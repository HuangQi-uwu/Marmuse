/* 阅读端划选标注子系统单元测试：
   1. 直接导入纯函数内核 `client/src/annotations-kernel.js`（零 DOM、零 Markdown 耦合）；
   2. 测试 FNV-1a 哈希、单锚点跨块构造、四态定位与消歧（resolved / stale / ambiguous / missing）；
   3. 测试 DOM 文本提取口径（跳过代码行号槽/顶栏/公式报错；.katex / [data-tex] 不可拆分原子）；
   4. 测试 CSS Custom Highlight API 注册、highlightsFromPoint 命中与点击瞬间 getClientRects 兜底；
   5. 测试写队列、旧格式安全降级与界面组件（零覆盖层矩形、零正文行内小图标）。 */
import { buildDocModelFromBlocks } from './fixtures/annotation-model.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  fnv1a8,
  buildAnchor,
  resolveAnchor,
  annotationQuoteFor,
} from '../../client/src/annotations-kernel.js';
import { clientInternals, viewText, findByProp } from './fixtures/client_harness.mjs';

const client = clientInternals();
const { ANNOTATION_CONTEXT_LEN } = client;

/* ── 一、纯函数内核：FNV-1a、单锚点跨块构造与四态消歧 ──────────────────── */

test('fnv1a8 恒为 8 位小写十六进制且确定性稳定', () => {
  const h1 = fnv1a8('网络分四层。');
  const h2 = fnv1a8('网络分四层。');
  const h3 = fnv1a8('网络分五层。');
  assert.match(h1, /^[0-9a-f]{8}$/);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.match(fnv1a8(''), /^[0-9a-f]{8}$/);
});

test('buildAnchor 构造支持跨块的单锚点，上下文长度落在 16–32 字以内', () => {
  assert.ok(ANNOTATION_CONTEXT_LEN >= 16 && ANNOTATION_CONTEXT_LEN <= 32);
  const doc = buildDocModelFromBlocks([
    { section: '极限定义', text: '这是一段足够长的前导文字用来验证前文上下文的截取长度是否符合约定。极限描述函数趋近过程。' },
    { section: '极限定义', text: '当自变量趋近于某个点时，函数值趋近于确定常数，这是一段足够长的后续文字用来验证后文上下文长度。' },
  ]);
  const start = doc.fullText.indexOf('极限描述');
  const end = doc.fullText.indexOf('确定常数') + 4;
  const anchor = buildAnchor(doc, start, end);
  assert.ok(anchor);
  assert.equal(anchor.section, '极限定义');
  assert.equal(anchor.blockHash, doc.blocks[0].blockHash);
  assert.equal(anchor.hintOffset, start);
  assert.equal(anchor.exact, doc.fullText.slice(start, end));
  assert.ok(anchor.exact.includes('\n'), '跨块选区由单个 anchor 表达');
  assert.equal(anchor.prefix.length, ANNOTATION_CONTEXT_LEN);
  assert.equal(anchor.suffix.length, ANNOTATION_CONTEXT_LEN);

  // 立即回查必须精确 resolved 到同一区间
  const resolved = resolveAnchor(anchor, doc);
  assert.equal(resolved.state, 'resolved');
  assert.equal(resolved.start, start);
  assert.equal(resolved.end, end);
  assert.equal(resolved.blockIndex, 0);
});

test('多块同 blockHash 时，依次按 section 与距离 hintOffset 最近消歧', () => {
  const sameText = '重复出现的完全相同的定义段落内容。';
  const doc = buildDocModelFromBlocks([
    { section: '第一节', text: sameText },
    { section: '第二节', text: sameText },
    { section: '第二节', text: '中间插一段话拉开偏移距离。' },
    { section: '第二节', text: sameText },
  ]);
  const b1 = doc.blocks[1];
  const b3 = doc.blocks[3];
  const a1 = buildAnchor(doc, b1.start + 2, b1.start + 8);
  const a3 = buildAnchor(doc, b3.start + 2, b3.start + 8);

  const r1 = resolveAnchor(a1, doc);
  assert.equal(r1.state, 'resolved');
  assert.equal(r1.blockIndex, 1);

  const r3 = resolveAnchor(a3, doc);
  assert.equal(r3.state, 'resolved');
  assert.equal(r3.blockIndex, 3);
});

test('blockHash 未命中（段落改写）时，优先在同 section 按上下文匹配，未中再扩至全文', () => {
  const before = buildDocModelFromBlocks([
    { section: '导数', text: '开头改写前：导数刻画瞬时变化率，是微积分核心。' },
  ]);
  const start = before.fullText.indexOf('导数刻画瞬时变化率');
  const anchor = buildAnchor(before, start, start + '导数刻画瞬时变化率'.length);

  // 段落头部改动（blockHash 必然变化），但 exact + suffix 仍在同小节内
  const afterEdited = buildDocModelFromBlocks([
    { section: '导数', text: '本段开头已经重写：导数刻画瞬时变化率，是微积分核心。' },
  ]);
  assert.notEqual(afterEdited.blocks[0].blockHash, anchor.blockHash);
  const rSameSec = resolveAnchor(anchor, afterEdited);
  assert.equal(rSameSec.state, 'resolved');
  assert.equal(afterEdited.fullText.slice(rSameSec.start, rSameSec.end), '导数刻画瞬时变化率');

  // 小节标题改名，退回全文按 prefix + exact + suffix 仍能唯一命中
  const afterRenamed = buildDocModelFromBlocks([
    { section: '导数与微分', text: '开头改写前：导数刻画瞬时变化率，是微积分核心，结尾加一句。' },
  ]);
  const rFull = resolveAnchor(anchor, afterRenamed);
  assert.equal(rFull.state, 'resolved');
  assert.equal(afterRenamed.fullText.slice(rFull.start, rFull.end), '导数刻画瞬时变化率');
});

test('无法唯一区分的多处命中判 ambiguous，绝不静默错贴', () => {
  // 两个完全对称的块，anchor 的 blockHash 已失效且 hintOffset 正好位于中点
  const doc = buildDocModelFromBlocks([
    { section: '对称', text: '前缀相同目标词后缀相同' },
    { section: '对称', text: '前缀相同目标词后缀相同' },
  ]);
  const pos0 = doc.fullText.indexOf('目标词');
  const pos1 = doc.fullText.lastIndexOf('目标词');
  const mid = (pos0 + pos1) / 2;
  const anchor = {
    section: '对称',
    blockHash: '00000000',
    hintOffset: mid,
    exact: '目标词',
    prefix: '前缀相同',
    suffix: '后缀相同',
  };
  const res = resolveAnchor(anchor, doc);
  assert.equal(res.state, 'ambiguous');
  assert.equal(res.candidates.length, 2);
});

test('均未命中时区分 stale（原位置附近改写）与 missing（整节删失）', () => {
  const before = buildDocModelFromBlocks([
    { section: '连续性', text: '连续函数在闭区间上必有最大值与最小值。' },
  ]);
  const anchor = buildAnchor(before, 0, 4);

  // 同小节仍在但正文彻底改写 → stale
  const rewritten = buildDocModelFromBlocks([
    { section: '连续性', text: '本节改为介绍一致连续与海涅定理。' },
  ]);
  assert.equal(resolveAnchor(anchor, rewritten).state, 'stale');

  // 整节已删除、内容毫不相干 → missing
  const deleted = buildDocModelFromBlocks([
    { section: '完全无关的章节', text: '这是一段全新且完全不同的内容。' },
  ]);
  assert.equal(resolveAnchor(anchor, deleted).state, 'missing');
  assert.equal(resolveAnchor(anchor, { fullText: '', blocks: [] }).state, 'missing');
  assert.deepEqual(Object.keys(client.ANNOTATION_STATE_TEXT).sort(), ['ambiguous', 'missing', 'resolved', 'stale']);
});

/* ── 二、DOM 文本提取与公式原子性（跳过噪音、拒绝半个公式入标） ──────────── */

/** 构造轻量假 DOM 树（支持 nodeType / tagName / classList / getAttribute / childNodes / closest / contains / querySelectorAll）。 */
function makeEl(tag, opts = {}, children = []) {
  const classes = new Set((opts.className || '').split(/\s+/).filter(Boolean));
  const attrs = opts.attrs || {};
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    classList: { contains: (c) => classes.has(c) },
    getAttribute: (k) => (Object.hasOwn(attrs, k) ? attrs[k] : null),
    childNodes: [],
    parentNode: null,
    parentElement: null,
    get textContent() {
      return el.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join('');
    },
    contains(target) {
      let cur = target;
      while (cur) { if (cur === el) return true; cur = cur.parentNode; }
      return false;
    },
    closest(selector) {
      const cls = selector.startsWith('.') ? selector.slice(1) : null;
      const attr = selector.startsWith('[') && selector.endsWith(']') ? selector.slice(1, -1) : null;
      let cur = el;
      while (cur) {
        if (cls && cur.classList && cur.classList.contains(cls)) return cur;
        if (attr && cur.getAttribute && cur.getAttribute(attr) != null) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelector(selector) {
      const tagWant = selector.toUpperCase();
      for (const child of el.childNodes) {
        if (child.nodeType !== 1) continue;
        if (child.tagName === tagWant) return child;
        const hit = child.querySelector(selector);
        if (hit) return hit;
      }
      return null;
    },
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.childNodes || []) {
          if (child.nodeType !== 1) continue;
          if (selector === '[data-line]' && child.getAttribute('data-line') != null) out.push(child);
          walk(child);
        }
      };
      walk(el);
      return out;
    },
  };
  for (const child of children) {
    const node = typeof child === 'string'
      ? { nodeType: 3, nodeValue: child, parentNode: el, parentElement: el }
      : child;
    node.parentNode = el;
    node.parentElement = el;
    el.childNodes.push(node);
  }
  return el;
}

test('extractDocumentModel 跳过代码行号槽/顶栏/公式报错，且将 .katex 视为不可拆分原子取 data-tex', () => {
  const katexInnerText = { nodeType: 3, nodeValue: 'x2', parentNode: null, parentElement: null };
  const katexSpan = makeEl('span', { className: 'katex' }, [katexInnerText]);
  const mathWrap = makeEl('span', { className: 'mm-math', attrs: { 'data-tex': 'x^2' } }, [katexSpan]);
  const mathErr = makeEl('span', { className: 'mm-math__bad' }, ['公式没排出来：语法错']);
  const p = makeEl('p', { attrs: { 'data-line': '3' } }, ['计算 ', mathWrap, mathErr, ' 的值。']);

  const codeBlock = makeEl('div', { className: 'mm-code', attrs: { 'data-line': '5' } }, [
    makeEl('div', { className: 'mm-code__bar' }, ['python']),
    makeEl('div', { className: 'mm-code__gutter' }, ['1', '2']),
    makeEl('pre', {}, [makeEl('code', {}, ['print(1)'])]),
  ]);

  const section = makeEl('section', { className: 'mm-sec-block' }, [
    makeEl('h2', {}, ['二次函数']),
    p,
    codeBlock,
  ]);
  const doc = makeEl('article', { className: 'mm-doc' }, [section]);

  const model = client.extractDocumentModel(doc);
  assert.equal(model.blocks.length, 2);
  assert.equal(model.blocks[0].section, '二次函数');
  assert.equal(model.blocks[0].text, '计算 x^2 的值。', '公式取 data-tex 且跳过公式报错提示');
  assert.equal(model.blocks[1].text, 'print(1)', '跳过代码顶栏语言标签与行号槽');

  // 端点落在 .katex 内部节点上时：起点吸到公式开头、终点吸到公式末尾，绝不允许半个公式入标
  const startInsideFormula = client.offsetFromDomPoint(model, katexInnerText, 1, false);
  const endInsideFormula = client.offsetFromDomPoint(model, katexInnerText, 1, true);
  assert.equal(startInsideFormula, '计算 '.length);
  assert.equal(endInsideFormula, '计算 x^2'.length);
});

/* ── 三、CSS Custom Highlight API 与点击命中（highlightsFromPoint + 兜底） ── */

test('hitTestAnnotationAt 优先走 CSS.highlights.highlightsFromPoint，不支持时点击瞬间用 getClientRects 兜底', () => {
  const rangeA = {
    getClientRects: () => [{ left: 10, top: 20, right: 110, bottom: 40, width: 100, height: 20 }],
  };
  const rangeB = {
    getClientRects: () => [{ left: 10, top: 60, right: 110, bottom: 80, width: 100, height: 20 }],
  };
  const entries = [
    { id: 'an-1', range: rangeA, item: { id: 'an-1', note: '一' } },
    { id: 'an-2', range: rangeB, item: { id: 'an-2', note: '二' } },
  ];

  // 1. 兜底路径（Node 环境无 CSS.highlights）：点击瞬间命中 rect
  assert.equal(client.hitTestAnnotationAt(50, 30, entries)?.id, 'an-1');
  assert.equal(client.hitTestAnnotationAt(50, 70, entries)?.id, 'an-2');
  assert.equal(client.hitTestAnnotationAt(50, 50, entries), null);

  // 2. 原生 CSS.highlights.highlightsFromPoint 路径
  let calledPoint = null;
  const fakeCss = {
    highlights: {
      highlightsFromPoint(x, y) {
        calledPoint = [x, y];
        return [{ highlight: {}, ranges: [rangeB] }];
      },
    },
  };
  const hit = client.hitTestAnnotationAt(12, 65, entries, fakeCss);
  assert.deepEqual(calledPoint, [12, 65]);
  assert.equal(hit?.id, 'an-2');
});

test('旧版手写覆盖层与正文行内小图标已彻底移除，改为原生 ::highlight() 样式', () => {
  assert.equal(client.measureAnnotationLayout, undefined);
  assert.equal(client.useAnnotationLayout, undefined);
  assert.equal(client.inlinePlainText, undefined);
  assert.equal(client.blockPlainText, undefined);
  assert.equal(client.HIGHLIGHT_NAME, 'marmuse-annotations');
  assert.equal(client.HIGHLIGHT_ACTIVE_NAME, 'marmuse-annotation-active');
});

/* ── 四、多选引用拼装、同构回执与面板组件 ──────────────────────────────── */

test('annotationQuoteFor 直接从 anchor.exact + note 拼出答疑引用，不依赖 Markdown 解析器', () => {
  const quote = annotationQuoteFor([
    { id: 'a-1', note: '为何要分四层', updatedAt: '2026-12-16T00:00:00Z', anchor: { section: '分层', blockHash: 'a1b2c3d4', hintOffset: 0, exact: '网络分四层', prefix: '', suffix: '' } },
    { id: 'a-2', note: '', updatedAt: '2026-12-16T00:00:00Z', anchor: { section: '封装', blockHash: '11223344', hintOffset: 20, exact: '每层加首部', prefix: '', suffix: '' } },
  ], { lesson: 'demo/0001-net.layers.md' });
  assert.ok(quote);
  assert.equal(quote.anchor.lesson, 'demo/0001-net.layers.md');
  assert.equal(quote.anchor.sectionTitle, '分层');
  assert.match(quote.text, /网络分四层/);
  assert.match(quote.text, /为何要分四层/);
  assert.match(quote.text, /每层加首部/);
});

test('annotationsFromPayload / annotationsFromReceipt 识别新格式并安全丢弃旧格式', () => {
  const goodItem = {
    id: 'a-1', note: '笔记', updatedAt: '2026-12-16T00:00:00Z',
    anchor: { section: '一', blockHash: 'a1b2c3d4', hintOffset: 0, exact: '正文', prefix: '', suffix: '' },
  };
  const legacyItem = { id: 'old', note: '旧', ranges: [{ line: 1, kind: 'para', hash: 'h', start: 0, end: 1 }] };

  const fromPayload = client.annotationsFromPayload({
    annotations: { present: true, version: 'abc123', items: [goodItem, legacyItem] },
  });
  assert.equal(fromPayload.present, true);
  assert.equal(fromPayload.version, 'abc123');
  assert.equal(fromPayload.items.length, 1);
  assert.equal(fromPayload.items[0].id, 'a-1');

  const fromReceipt = client.annotationsFromReceipt('net.layers', {
    ok: true, version: 'def456',
    annotations: { node: 'net.layers', operationId: 'op-1', updatedAt: '2026-12-16T00:00:00Z', items: [goodItem] },
  });
  assert.equal(fromReceipt.present, true);
  assert.equal(fromReceipt.version, 'def456');
  assert.equal(fromReceipt.items.length, 1);
});

test('AnnotationsPane（左栏独立面板）支持空态与多条标注展示', () => {
  const emptyTree = client.AnnotationsPane({
    annotations: { items: [] },
    resolutions: [],
    selected: new Set(),
    error: '',
    hasSelection: false,
    onToggleSelect: () => {},
    onJump: () => {},
    onReassign: () => {},
    onEdit: () => {},
    onAsk: () => {},
    subtitle: '第 1 课',
  });
  assert.match(viewText(emptyTree), /本页注释/);
  assert.match(viewText(emptyTree), /0 条/);
  assert.match(viewText(emptyTree), /这一页还没有注释/);

  const items = [
    { id: 'a-1', note: '左栏注释', updatedAt: '2026-12-16T00:00:00Z', anchor: { section: '一', blockHash: 'a1b2c3d4', hintOffset: 0, exact: '正常原文', prefix: '', suffix: '' } },
  ];
  const filledTree = client.AnnotationsPane({
    annotations: { items },
    resolutions: [{ state: 'resolved', start: 0, end: 4 }],
    selected: new Set(['a-1']),
    error: '',
    hasSelection: false,
    onToggleSelect: () => {},
    onJump: () => {},
    onReassign: () => {},
    onEdit: () => {},
    onAsk: () => {},
    subtitle: '第 1 课',
  });
  const text = viewText(filledTree);
  assert.match(text, /本页注释/);
  assert.match(text, /1 条/);
  assert.match(text, /左栏注释/);
  assert.doesNotMatch(text, /原文已对上/);
  const highlight = client.AnnotationsPane({ annotations: { items: [{ ...items[0], note: '  ' }] },
    resolutions: [{ state: 'resolved' }], selected: new Set() });
  assert.doesNotMatch(viewText(highlight), /没有注释|原文已对上/);
  assert.match(viewText(highlight), /正常原文/);
  assert.match(text, /带着 1 条注释提问/);
});

test('标注摘录与注释支持 KaTeX 公式渲染及前后语境展示', () => {
  assert.equal(client.looksLikeBareTex('T(\\beta_j)'), true);
  assert.equal(client.looksLikeBareTex('x^2 + 1'), true);
  assert.equal(client.looksLikeBareTex('线性变换'), false);

  const docModel = {
    fullText: '每个像 T(\\beta_j) 仍在 V 中。',
    blocks: [],
    segments: [
      { node: {}, isAtomic: false, start: 0, end: 4, text: '每个像 ', blockIndex: 0 },
      { node: {}, isAtomic: true, start: 4, end: 14, text: 'T(\\beta_j)', blockIndex: 0 },
      { node: {}, isAtomic: false, start: 14, end: 22, text: ' 仍在 V 中。', blockIndex: 0 },
    ],
  };
  const item = {
    id: 'an-math',
    note: '这里 $T(\\beta_j)$ 是基的像',
    updatedAt: '2026-12-18T00:00:00Z',
    anchor: { section: '矩阵', blockHash: 'a1b2c3d4', hintOffset: 4, exact: 'T(\\beta_j)', prefix: '每个像 ', suffix: ' 仍在 V 中。' },
  };
  const nodes = client.renderAnchorExcerpt(item, { state: 'resolved', start: 4, end: 14 }, docModel, 't', 10);
  const fullText = viewText(nodes);
  assert.match(fullText, /每个像/);
  assert.match(fullText, /仍在 V 中/);
  // 确认公式段被包装为 MathSpan（组件函数）而不是裸文本字符串
  const hasMathSpan = (node) => {
    if (!node) return false;
    if (Array.isArray(node)) return node.some(hasMathSpan);
    if (typeof node === 'object') {
      if (node.type === client.MathSpan) return true;
      return hasMathSpan(node.children) || hasMathSpan(node.props && node.props.children);
    }
    return false;
  };
  assert.equal(hasMathSpan(nodes), true, 'resolved 公式摘录应产出 MathSpan');

  // 失效态裸公式也能自动识别并用 MathSpan 渲染
  const fallbackNodes = client.renderAnchorExcerpt(item, { state: 'stale' }, null, 'f', 10);
  assert.equal(hasMathSpan(fallbackNodes), true, 'stale 裸 TeX 摘录也应产出 MathSpan');
});

test('resizeBoxWithAnchor 八向缩放锁定对边，绝不漂移', () => {
  const start = { left: 200, top: 150, width: 360, height: 320 };
  const bounds = { w: 1200, h: 800, rightRail: 38 };
  const limits = { minW: 280, minH: 260, pad: 12 };

  // 向左拖西边：right 保持 200+360=560 不变
  const wRes = client.resizeBoxWithAnchor(start, 'w', -60, 0, bounds, limits);
  assert.equal(wRes.left + wRes.width, 560);
  assert.equal(wRes.width, 420);

  // 向上拖北边：bottom 保持 150+320=470 不变
  const nRes = client.resizeBoxWithAnchor(start, 'n', 0, -50, bounds, limits);
  assert.equal(nRes.top + nRes.height, 470);
  assert.equal(nRes.height, 370);

  // 向内猛缩西边不超过最小宽，且右边界不漂移
  const clamped = client.resizeBoxWithAnchor(start, 'w', 500, 0, bounds, limits);
  assert.equal(clamped.width, 280);
  assert.equal(clamped.left + clamped.width, 560);
});

test('文内查找使用字面匹配，按原文排列，保留跨格式、公式与空白的原始偏移', () => {
  const p = makeEl('p', { attrs: { 'data-line': '1' } }, [
    'Aa  ', makeEl('b', {}, ['Bb']), ' Aa Bb ',
    makeEl('span', { attrs: { 'data-tex': '\\lambda + x^{2}' } }, ['λ']),
  ]);
  const model = client.extractDocumentModel(makeEl('article', {}, [p]));
  const find = text => client.findLessonMatches(model, text);
  assert.deepEqual(Array.from(find('aa bb'), hit => [hit.start, hit.end]), [[0, 6], [7, 12]]);
  assert.equal(find('\\lambda + x^{2}').length, 1);
  assert.equal(find('λ').length, 0);
  assert.equal(find('.*').length, 0);
  assert.equal(find(' ').length, 0);
  assert.equal(find('[').length, 0);
});

test('术语表复合词拆解与四档分层检索（含中英双语、顺序子序列、实义字共现、高亮联动）', () => {
  const groups = [
    {
      title: '核心概念',
      terms: [
        { term: '特征值和特征向量', def: '满足 $Av = \\lambda v$ 的标量 $\\lambda$ 与非零向量 $v$。' },
        { term: '线性变换（linear transformation）', def: '保持向量加法与数乘的映射 $T: V \\to V$，可借特征值分析。' },
        { term: '有序（Sorted）', def: '数组里的数按从小到大排好顺序，后一个不小于前一个。' },
        { term: '同构（Isomorphism）', def: '保持结构的双射映射。' },
        { term: '求和（Summation）', def: '把多个数累加在一起。' },
      ],
    },
  ];

  // 1. 复合词条并列拆解 + 排序：「特征值」「特征向量」高分居首，括号中英双语均可精确命中
  const eig = client.searchGlossary(groups, '特征值');
  assert.equal(eig.items[0].term.term, '特征值和特征向量');
  assert.ok(eig.items[0].score > eig.items[1].score);
  assert.ok(eig.items[0].highlightTokens.includes('特征值'));

  const eigVec = client.searchGlossary(groups, '特征向量');
  assert.equal(eigVec.items[0].term.term, '特征值和特征向量');
  assert.equal(client.searchGlossary(groups, 'Linear Transformation').items[0]?.term.term, '线性变换（linear transformation）');
  assert.equal(client.searchGlossary(groups, 'Isomorphism').items[0]?.term.term, '同构（Isomorphism）');

  // 3. 2 字顺序子序列：搜「排序」命中「有序（排好顺序）」并带出高亮字
  const sortRes = client.searchGlossary(groups, '排序');
  assert.equal(sortRes.items[0]?.term.term, '有序（Sorted）');
  assert.ok(sortRes.items[0].highlightTokens.includes('排') && sortRes.items[0].highlightTokens.includes('序'));

  // 4. 多词 + 2-gram + 实义字共现兜底
  const multi = client.searchGlossary(groups, '加法 映射');
  assert.equal(multi.items[0].term.term, '线性变换（linear transformation）');

  const bigram = client.searchGlossary(groups, '双射结构');
  assert.ok(bigram.items.some((one) => one.term.term === '同构（Isomorphism）'), '2-gram/共现应能命中「同构」');

  const miss = client.searchGlossary(groups, '完全不存在的概念xyz');
  assert.equal(miss.items.length, 0);
});

test('五档高亮色盘与 KaTeX 公式整块分离（不让 ::highlight 钻进公式内部）', () => {
  assert.deepEqual(client.ANNOTATION_COLORS, ['yellow', 'green', 'blue', 'pink', 'underline']);
  assert.equal(client.normalizeAnnotationColor(undefined), 'yellow');
  assert.equal(client.normalizeAnnotationColor('invalid'), 'yellow');
  assert.equal(client.normalizeAnnotationColor('green'), 'green');
  assert.equal(client.highlightNameFor('yellow'), 'marmuse-annotations');
  assert.equal(client.highlightNameFor('green'), 'marmuse-annotations-green');
  assert.equal(client.highlightActiveNameFor('underline'), 'marmuse-annotation-active-underline');

  // 构造「中文 + 原子公式 + 中文」段落，验证 buildAnnotationVisuals 将纯文本与公式元素拆分
  const attrs = new Map();
  const mathEl = {
    nodeType: 1,
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
    getBoundingClientRect: () => ({ left: 100, top: 40, right: 240, bottom: 90, width: 140, height: 50 }),
  };
  const textA = { nodeType: 3, nodeValue: '设矩阵 ' };
  const textB = { nodeType: 3, nodeValue: ' 可逆' };
  const parent = { childNodes: [textA, mathEl, textB] };
  textA.parentNode = parent;
  mathEl.parentNode = parent;
  textB.parentNode = parent;

  const docModel = {
    fullText: '设矩阵 A^2 可逆',
    blocks: [],
    segments: [
      { node: textA, isAtomic: false, start: 0, end: 4, text: '设矩阵 ', blockIndex: 0 },
      { node: mathEl, isAtomic: true, start: 4, end: 7, text: 'A^2', blockIndex: 0 },
      { node: textB, isAtomic: false, start: 7, end: 10, text: ' 可逆', blockIndex: 0 },
    ],
  };
  const fakeDoc = {
    createRange: () => ({
      setStart(n, o) { this.startContainer = n; this.startOffset = o; },
      setEnd(n, o) { this.endContainer = n; this.endOffset = o; },
    }),
  };

  const visuals = client.buildAnnotationVisuals(docModel, 0, 10, fakeDoc);
  assert.equal(visuals.textRanges.length, 2, '公式前后拆成两段纯文本 Range');
  assert.deepEqual(visuals.mathEls, [mathEl], '原子公式元素单独收集，不进 CSS.highlights');

  // syncCssHighlights 给公式挂整块 data-annot-color / data-annot-active，文本按色入 CSS.highlights
  const prevHighlight = globalThis.Highlight;
  globalThis.Highlight = class FakeHighlight { constructor(...ranges) { this.ranges = ranges; } };
  const registered = new Map();
  const fakeCss = {
    highlights: {
      set: (name, hl) => registered.set(name, hl),
      delete: (name) => registered.delete(name),
    },
  };
  const entry = {
    id: 'an-green',
    item: { id: 'an-green', color: 'green', note: '公式整块高亮' },
    range: visuals.range,
    textRanges: visuals.textRanges,
    mathEls: visuals.mathEls,
  };
  try {
    client.syncCssHighlights([entry], 'an-green', fakeCss);
    assert.equal(attrs.get('data-annot-color'), 'green');
    assert.equal(attrs.get('data-annot-active'), '1');
    assert.equal(registered.get('marmuse-annotations-green')?.ranges.length, 2);
    assert.equal(registered.get('marmuse-annotation-active-green')?.ranges.length, 2);
    assert.equal(registered.has('marmuse-annotations'), false);

    // 点击公式整块区域也能精准命中对应标注
    assert.equal(client.hitTestAnnotationAt(160, 60, [entry], fakeCss)?.id, 'an-green');

    // clearCssHighlights 彻底清理全部命名高亮与公式属性
    client.clearCssHighlights(fakeCss);
    assert.equal(attrs.has('data-annot-color'), false);
    assert.equal(attrs.has('data-annot-active'), false);
    assert.equal(registered.size, 0);
  } finally {
    if (prevHighlight === undefined) delete globalThis.Highlight;
    else globalThis.Highlight = prevHighlight;
  }
});

test('小标题保留正文行号，新标题和旧跨节标注可同时解析', () => {
  const { sections } = client.parseLesson('甲\n\n## 小标题\n\n乙');
  assert.equal(sections[0].line, undefined);
  assert.equal(sections[1].line, 3);
  const old = buildDocModelFromBlocks([{ text: '甲' }, { text: '乙' }]);
  const [title] = findByProp(client.LessonSections({ sections }), 'data-line', 3);
  assert.equal(title.type, 'h2');
  const h2 = makeEl('h2', { attrs: title.props }, ['小标题']);
  const article = makeEl('article', {}, [
    makeEl('p', { attrs: { 'data-line': 1 } }, ['甲']), h2,
    makeEl('p', { attrs: { 'data-line': 5 } }, ['乙']),
  ]);
  const doc = client.extractDocumentModel(article);
  const text = h2.childNodes[0];
  const selection = client.readAnnotationSelection({ rangeCount: 1, getRangeAt: () => ({
    startContainer: text, startOffset: 0, endContainer: text, endOffset: 3,
  }) }, article);
  assert.equal(selection.anchor.exact, '小标题');
  const heading = resolveAnchor(selection.anchor, doc);
  assert.equal(heading.blockIndex, 1);
  const hit = resolveAnchor(buildAnchor(old, 0, 3), doc);
  assert.equal(hit.legacy, true);
  assert.equal(hit.start, 0);
  assert.equal(hit.end, doc.fullText.length);
});
