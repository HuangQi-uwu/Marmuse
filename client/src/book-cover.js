import { READER_ROUTES } from './contract.js';
import { readerImage } from './reader-host.js';
import { h, useEffect, useState } from './runtime.js';

/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 精装书封组件（book-cover.js）

   支持两种互斥视觉模式：
     1. 排版组合模式（12 套出版物版式 × 9 套人文色板 × 学科线稿徽记）：
        · 自动识别中英文冒号（：/:）拆分主书名与副标题，短书名自动匹配大号书封字阶；
        · 未配置或老科目缺省时按 slug 稳定派生模板与色板，并配内置极简兜底线稿；
        · 徽记直接由白名单 AST 构造 React SVG 节点，零 dangerouslySetInnerHTML。
     2. 自选图片模式（cover.mode === 'image'）：
        · 纯净全幅呈现用户裁切后的静态封面图，绝不在封面上叠加/注入书名文字；
        · 保留 3:4.25 精装书脊折痕、纸页侧厚与书签丝带；
        · 图片加载异常时自动静默回退到排版组合封面，绝不出现裂图。
   ───────────────────────────────────────────────────────────────────────── */

export const COVER_TEMPLATE_LIST = [
  { id: 'penguin', label: '经典三段' },
  { id: 'swiss', label: '瑞士网格' },
  { id: 'oxford', label: '典藏金框' },
  { id: 'princeton', label: '几何构成' },
  { id: 'iwanami', label: '文库腰封' },
  { id: 'noir', label: '暗夜导轨' },
  { id: 'cambridge', label: '学院双线' },
  { id: 'bauhaus', label: '包豪斯色块' },
  { id: 'springer', label: '学术侧柱' },
  { id: 'blueprint', label: '工程蓝图' },
  { id: 'halfbound', label: '半革书脊' },
  { id: 'deboss', label: '极简盲压' },
];

const TEMPLATE_KEYS = COVER_TEMPLATE_LIST.map((item) => item.id);

const PALETTES = {
  pine:       { label: '松烟绿', dark: true,  bg: '#233D36', paper: '#F4EFE4', fg: '#F4EFE4', darkFg: '#1D322C', accent: '#C69A5B', aux: '#395E54' },
  navy:       { label: '普鲁士蓝', dark: true, bg: '#23344A', paper: '#EEF2F7', fg: '#ECF1F7', darkFg: '#1C2A3C', accent: '#9DB8D8', aux: '#375273' },
  ivory:      { label: '象牙纸', dark: false, bg: '#EFE9DC', paper: '#EFE9DC', fg: '#28241E', darkFg: '#28241E', accent: '#B65D43', aux: '#315059' },
  terracotta: { label: '陶土红', dark: true,  bg: '#683B33', paper: '#F6EFE8', fg: '#F6EFE8', darkFg: '#3B211C', accent: '#E1B588', aux: '#8A544A' },
  celadon:    { label: '天青釉', dark: false, bg: '#E6F0EC', paper: '#E6F0EC', fg: '#1E3530', darkFg: '#1E3530', accent: '#2C5E53', aux: '#C49E62' },
  slate:      { label: '石板灰', dark: false, bg: '#E9ECEF', paper: '#E9ECEF', fg: '#1D242E', darkFg: '#1D242E', accent: '#223144', aux: '#54708F' },
  plum:       { label: '绛梅紫', dark: true,  bg: '#443345', paper: '#F7F0F6', fg: '#F5ECF4', darkFg: '#2F2230', accent: '#D6B0C8', aux: '#634B65' },
  noir:       { label: '乌木黑', dark: true,  bg: '#1D1F23', paper: '#F3EFE8', fg: '#F0ECE3', darkFg: '#1D1F23', accent: '#CFA86E', aux: '#3A3E47' },
  sand:       { label: '羊皮沙', dark: false, bg: '#ECE4D5', paper: '#ECE4D5', fg: '#332C22', darkFg: '#332C22', accent: '#8E6137', aux: '#4A5D57' },
};

const PALETTE_KEYS = Object.keys(PALETTES);

export const COVER_PALETTE_LIST = PALETTE_KEYS.map((id) => ({
  id,
  label: PALETTES[id].label,
  bg: PALETTES[id].bg,
  accent: PALETTES[id].accent,
}));

/** 兜底极简单色线稿（科目未提供 cover-motif.svg 时按模板选用）。 */
const FALLBACK_MOTIFS = {
  penguin: {
    viewBox: '0 0 120 52',
    elements: [
      { tag: 'circle', attrs: { cx: '16', cy: '26', r: '4.5' } },
      { tag: 'circle', attrs: { cx: '58', cy: '11', r: '4.5' } },
      { tag: 'circle', attrs: { cx: '58', cy: '41', r: '4.5' } },
      { tag: 'circle', attrs: { cx: '102', cy: '26', r: '5.5' } },
      { tag: 'path', attrs: { d: 'M20.5 24.5L53.5 12.5M20.5 27.5L53.5 39.5M62.5 12.5L96.5 24.5M62.5 39.5L96.5 27.5' } },
    ],
  },
  swiss: {
    viewBox: '0 0 120 56',
    elements: [
      { tag: 'path', attrs: { d: 'M14 10H106M14 28H106M14 46H106M26 4V52M60 4V52M94 4V52', opacity: '0.55' } },
      { tag: 'rect', attrs: { x: '26', y: '10', width: '34', height: '18', fill: 'currentColor', 'fill-opacity': '0.18' } },
      { tag: 'rect', attrs: { x: '60', y: '28', width: '34', height: '18', fill: 'currentColor', 'fill-opacity': '0.18' } },
    ],
  },
  noir: {
    viewBox: '0 0 120 68',
    elements: [
      { tag: 'ellipse', attrs: { cx: '60', cy: '34', rx: '46', ry: '20' } },
      { tag: 'ellipse', attrs: { cx: '60', cy: '34', rx: '32', ry: '26', opacity: '0.7' } },
      { tag: 'line', attrs: { x1: '10', y1: '34', x2: '110', y2: '34', opacity: '0.5' } },
      { tag: 'line', attrs: { x1: '60', y1: '4', x2: '60', y2: '64', opacity: '0.5' } },
      { tag: 'circle', attrs: { cx: '88', cy: '22', r: '3', fill: 'currentColor' } },
    ],
  },
  cambridge: {
    viewBox: '0 0 120 56',
    elements: [
      { tag: 'path', attrs: { d: 'M6 48C26 48 38 10 60 10C82 10 94 48 114 48' } },
      { tag: 'line', attrs: { x1: '60', y1: '10', x2: '60', y2: '48', 'stroke-dasharray': '2 3', opacity: '0.55' } },
      { tag: 'line', attrs: { x1: '6', y1: '48', x2: '114', y2: '48', opacity: '0.45' } },
    ],
  },
  springer: {
    viewBox: '0 0 120 60',
    elements: [
      { tag: 'circle', attrs: { cx: '60', cy: '10', r: '4' } },
      { tag: 'circle', attrs: { cx: '34', cy: '32', r: '4' } },
      { tag: 'circle', attrs: { cx: '86', cy: '32', r: '4' } },
      { tag: 'circle', attrs: { cx: '20', cy: '52', r: '3.5' } },
      { tag: 'circle', attrs: { cx: '48', cy: '52', r: '3.5' } },
      { tag: 'circle', attrs: { cx: '86', cy: '52', r: '3.5' } },
      { tag: 'path', attrs: { d: 'M57 13L37 29M63 13L83 29M32 36L22 49M36 36L46 49M86 36V48.5' } },
    ],
  },
  blueprint: {
    viewBox: '0 0 120 64',
    elements: [
      { tag: 'path', attrs: { d: 'M60 8L104 26L60 44L16 26Z' } },
      { tag: 'path', attrs: { d: 'M16 36L60 54L104 36', opacity: '0.75' } },
      { tag: 'path', attrs: { d: 'M16 45L60 63L104 45', opacity: '0.45' } },
    ],
  },
  halfbound: {
    viewBox: '0 0 120 64',
    elements: [
      { tag: 'circle', attrs: { cx: '48', cy: '32', r: '22' } },
      { tag: 'circle', attrs: { cx: '72', cy: '32', r: '22', opacity: '0.72' } },
      { tag: 'circle', attrs: { cx: '60', cy: '32', r: '9', opacity: '0.5' } },
    ],
  },
  deboss: {
    viewBox: '0 0 120 52',
    elements: [
      { tag: 'path', attrs: { d: 'M4 26Q20 6 36 26T68 26T100 26T116 26' } },
      { tag: 'path', attrs: { d: 'M4 26Q20 42 36 26T68 26T100 26T116 26', opacity: '0.5' } },
      { tag: 'line', attrs: { x1: '4', y1: '26', x2: '116', y2: '26', 'stroke-dasharray': '2 3', opacity: '0.45' } },
    ],
  },
};

const FALLBACK_MOTIF_LIST = Object.values(FALLBACK_MOTIFS);

const SVG_ATTR_MAP = {
  'stroke-width': 'strokeWidth',
  'stroke-dasharray': 'strokeDasharray',
  'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin',
  'fill-opacity': 'fillOpacity',
  'stroke-opacity': 'strokeOpacity',
};

function toReactSvgProps(attrs, key) {
  const props = { key };
  for (const [k, v] of Object.entries(attrs || {})) {
    props[SVG_ATTR_MAP[k] || k] = v;
  }
  return props;
}

function renderMotif(motif, color, className = 'mm-book__motif') {
  if (!motif || !Array.isArray(motif.elements) || !motif.elements.length) return null;
  return h('svg', {
    className,
    viewBox: motif.viewBox || '0 0 120 64',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.25,
    style: color ? { color } : undefined,
    'aria-hidden': true,
  }, motif.elements.map((el, i) => h(el.tag, toReactSvgProps(el.attrs, i))));
}

function hashKey(text) {
  const s = String(text || '');
  let hVal = 2166136261;
  for (let i = 0; i < s.length; i++) {
    hVal ^= s.charCodeAt(i);
    hVal = Math.imul(hVal, 16777619);
  }
  return hVal >>> 0;
}

export function resolveCover(subject) {
  const seed = hashKey(subject?.slug || subject?.name || 'marmuse');
  const raw = subject?.cover;
  const template = raw?.template && TEMPLATE_KEYS.includes(raw.template)
    ? raw.template
    : TEMPLATE_KEYS[seed % TEMPLATE_KEYS.length];
  const paletteKey = raw?.palette && PALETTES[raw.palette]
    ? raw.palette
    : PALETTE_KEYS[(seed >>> 4) % PALETTE_KEYS.length];
  const palette = PALETTES[paletteKey];
  const motifMode = raw?.motifMode === 'none' ? 'none' : 'auto';
  const fallbackMotif = FALLBACK_MOTIF_LIST[(seed >>> 8) % FALLBACK_MOTIF_LIST.length] || null;
  const motif = motifMode === 'none' ? null : (raw?.motif || fallbackMotif);
  const mode = raw?.mode === 'image' && (raw?.image || raw?.previewUrl) ? 'image' : 'preset';
  let imageUrl = '';
  if (mode === 'image') {
    if (raw?.previewUrl) {
      imageUrl = raw.previewUrl;
    } else if (raw?.image && subject?.slug) {
      imageUrl = READER_ROUTES.asset.path
        + '?subject=' + encodeURIComponent(subject.slug)
        + '&path=' + encodeURIComponent(raw.image)
        + (raw.imageVersion ? '&v=' + encodeURIComponent(raw.imageVersion) : '');
    }
  }
  return {
    mode,
    template,
    paletteKey,
    palette,
    motifMode,
    motif,
    imageUrl,
  };
}

function splitBookTitle(rawTitle) {
  const text = String(rawTitle || '').trim();
  if (!text) return { main: '', sub: '' };
  const match = /^([^：:]+)[：:]\s*(.+)$/.exec(text);
  if (match && match[1].trim() && match[2].trim()) {
    return { main: match[1].trim(), sub: match[2].trim() };
  }
  return { main: text, sub: '' };
}

function renderBookTitle(rawTitle) {
  const { main, sub } = splitBookTitle(rawTitle);
  const units = [...main].length;
  const lenCls = units <= 5
    ? 'mm-book__title mm-book__title--short'
    : units <= 10
      ? 'mm-book__title'
      : 'mm-book__title mm-book__title--long';
  return h('div.mm-book__titlewrap', null,
    h('div', { className: lenCls }, main),
    sub ? h('div.mm-book__subtitle', null, sub) : null);
}

function princetonArtwork(p) {
  return h('svg.mm-book__geo', { viewBox: '0 0 180 110', preserveAspectRatio: 'none', 'aria-hidden': true },
    h('circle', { cx: 134, cy: 96, r: 68, fill: p.aux, opacity: 0.88 }),
    h('circle', { cx: 60, cy: 102, r: 48, fill: p.accent, opacity: 0.86 }),
    h('circle', { cx: 134, cy: 96, r: 36, fill: 'none', stroke: p.bg, strokeWidth: 1.2, opacity: 0.5 }),
    h('line', { x1: 16, y1: 22, x2: 164, y2: 22, stroke: p.fg, strokeWidth: 0.8, opacity: 0.22 }));
}

/**
 * 3:4.25 精装立体书封。
 *
 * @param {{ subject: object, size?: 'hero'|'shelf'|'small', ribbon?: boolean, clickable?: boolean }} props
 */
export function BookCover({ subject, size = 'shelf', ribbon = false, clickable = true }) {
  const { mode, template, palette: p, motif, imageUrl } = resolveCover(subject);
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => { setImgFailed(false); }, [imageUrl]);

  const titleEl = renderBookTitle(subject?.name || '');
  const ribbonEl = ribbon ? h('span.mm-book__ribbon', { 'aria-hidden': true }) : null;

  // 自选图片封面：纯净画幅，绝不叠加任何课名文字；异常时静默回退组合封面
  if (mode === 'image' && imageUrl && !imgFailed) {
    const photoCls = 'mm-book mm-book--' + size + ' mm-book--photo' + (clickable ? ' mm-book--clickable' : '');
    return h('div', { className: photoCls, style: { background: p.bg } },
      ribbonEl,
      h(readerImage(imageUrl), {
        className: 'mm-book__photo',
        src: imageUrl,
        alt: '',
        draggable: false,
        onError: () => setImgFailed(true),
      }));
  }

  const cls = 'mm-book mm-book--' + size + ' mm-book--' + template + (clickable ? ' mm-book--clickable' : '');

  if (template === 'penguin') {
    const bandBg = p.dark ? p.paper : p.accent;
    const bandFg = p.dark ? p.darkFg : '#FFFFFF';
    return h('div', { className: cls, style: { background: p.bg, color: p.fg } },
      ribbonEl,
      h('div.mm-book__tri-top'),
      h('div.mm-book__tri-band', { style: { background: bandBg, color: bandFg, borderTopColor: p.accent, borderBottomColor: p.accent } },
        titleEl),
      h('div.mm-book__tri-foot', null, renderMotif(motif, p.dark ? p.accent : p.paper, 'mm-book__motif mm-book__motif--wide')));
  }

  if (template === 'swiss') {
    const topBg = p.dark ? p.paper : p.bg;
    const topFg = p.dark ? p.darkFg : p.fg;
    const botBg = p.dark ? p.bg : p.accent;
    return h('div', { className: cls, style: { background: topBg, color: topFg } },
      ribbonEl,
      h('div.mm-book__swiss-top', null,
        h('span.mm-book__swiss-line', { style: { background: p.accent }, 'aria-hidden': true }),
        h('div.mm-book__swiss-text', null, titleEl)),
      h('div.mm-book__swiss-bot', { style: { background: botBg } },
        renderMotif(motif, '#FFFFFF', 'mm-book__motif mm-book__motif--swiss')));
  }

  if (template === 'oxford') {
    return h('div', { className: cls, style: { background: p.bg, color: p.fg } },
      ribbonEl,
      h('div.mm-book__frame', { style: { borderColor: p.accent } },
        titleEl,
        h('span.mm-book__rule', { style: { background: p.accent }, 'aria-hidden': true }),
        motif ? h('div.mm-book__oxford-motif', null, renderMotif(motif, p.accent)) : null));
  }

  if (template === 'princeton') {
    return h('div', { className: cls, style: { background: p.bg, color: p.fg } },
      ribbonEl,
      h('div.mm-book__head', null, titleEl),
      h('div.mm-book__bottom', null, princetonArtwork(p)));
  }

  if (template === 'iwanami') {
    const obiBg = p.dark ? p.paper : p.accent;
    const obiFg = p.dark ? p.darkFg : '#F5F7F6';
    return h('div', { className: cls, style: { background: p.bg, color: p.fg } },
      ribbonEl,
      h('div.mm-book__head', null, titleEl),
      h('div.mm-book__obi', { style: { background: obiBg, color: obiFg, borderTopColor: p.dark ? p.accent : p.aux } },
        h('span.mm-book__obi-blank', { 'aria-hidden': true })));
  }

  if (template === 'noir') {
    return h('div', { className: cls, style: { background: p.bg, color: p.fg } },
      ribbonEl,
      h('div.mm-book__noir-body', null,
        h('div.mm-book__noir-rail', { style: { borderLeftColor: p.accent } }, titleEl),
        h('div.mm-book__corner-motif', null, renderMotif(motif, p.accent))));
  }

  if (template === 'cambridge') {
    return h('div', { className: cls, style: { background: p.bg, color: p.fg } },
      ribbonEl,
      h('div.mm-book__cambridge', null,
        h('span.mm-book__bar', { style: { background: p.accent }, 'aria-hidden': true }),
        h('div.mm-book__cambridge-mid', null, titleEl),
        motif ? h('div.mm-book__cambridge-motif', null, renderMotif(motif, p.accent)) : null,
        h('span.mm-book__bar', { style: { background: p.accent }, 'aria-hidden': true })));
  }

  if (template === 'bauhaus') {
    return h('div', { className: cls, style: { background: p.bg, color: p.fg } },
      ribbonEl,
      h('div.mm-book__bauhaus-top', null, titleEl),
      h('div.mm-book__bauhaus-bot', { 'aria-hidden': true },
        h('span.mm-book__bauhaus-a', { style: { background: p.accent } }),
        h('span.mm-book__bauhaus-b', { style: { background: p.aux } }),
        h('span.mm-book__bauhaus-c', { style: { background: p.dark ? p.paper : '#2A2723' } },
          h('i', { style: { background: p.bg } }))));
  }

  if (template === 'springer') {
    const bodyBg = p.dark ? p.paper : p.bg;
    const bodyFg = p.dark ? p.darkFg : p.fg;
    const barBg = p.dark ? p.bg : p.accent;
    return h('div', { className: cls, style: { background: bodyBg, color: bodyFg } },
      ribbonEl,
      h('div.mm-book__split-row', null,
        h('span.mm-book__pillar', { style: { background: barBg }, 'aria-hidden': true }),
        h('div.mm-book__pillar-body', null,
          h('div', null,
            h('span.mm-book__bar', { style: { background: barBg, marginBottom: 10 }, 'aria-hidden': true }),
            titleEl),
          h('div.mm-book__corner-motif', null, renderMotif(motif, barBg)))));
  }

  if (template === 'blueprint') {
    return h('div', { className: cls, style: { backgroundColor: p.bg, color: p.fg } },
      ribbonEl,
      h('div.mm-book__blueprint', null,
        h('div', null, titleEl),
        h('div.mm-book__blueprint-motif', null, renderMotif(motif, p.accent))));
  }

  if (template === 'halfbound') {
    const spineBg = p.dark ? p.bg : p.accent;
    return h('div', { className: cls, style: { background: p.paper, color: p.darkFg } },
      ribbonEl,
      h('div.mm-book__split-row', null,
        h('span.mm-book__half-spine', { style: { background: spineBg, borderRightColor: p.accent }, 'aria-hidden': true }),
        h('div.mm-book__pillar-body', null,
          h('div', null, titleEl),
          h('div.mm-book__corner-motif', null, renderMotif(motif, spineBg)))));
  }

  // deboss（极简盲压画册）
  return h('div', { className: cls, style: { background: p.bg, color: p.fg } },
    ribbonEl,
    h('div.mm-book__head', null, titleEl),
    h('div.mm-book__deboss-motif', null, renderMotif(motif, p.fg)));
}
