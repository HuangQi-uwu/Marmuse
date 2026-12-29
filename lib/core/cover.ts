/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 精装封面契约与学科徽记 SVG 白名单解析（lib/core/cover.ts）

   纯函数域（零 node:* / 外部依赖）：
     · 定义 12 套经典出版物封面模板枚举与 9 套人文色板枚举；
     · 对科目目录内的 `cover-motif.svg` 做严格白名单解析，产出结构化 SVG AST；
     · 阅读端按 AST 直接用 React 创建 SVG 节点，杜绝 dangerouslySetInnerHTML 与 XSS；
     · 任何非法标签、事件属性、外链、超长或坏格式均静默降级返回 null，绝不坏科目。
   ───────────────────────────────────────────────────────────────────────── */

export const COVER_TEMPLATES = [
  'penguin',
  'swiss',
  'oxford',
  'princeton',
  'iwanami',
  'noir',
  'cambridge',
  'bauhaus',
  'springer',
  'blueprint',
  'halfbound',
  'deboss',
] as const;

export const COVER_PALETTES = [
  'pine',
  'navy',
  'ivory',
  'terracotta',
  'celadon',
  'slate',
  'plum',
  'noir',
  'sand',
] as const;

export type CoverTemplate = (typeof COVER_TEMPLATES)[number];
export type CoverPalette = (typeof COVER_PALETTES)[number];

export const COVER_MOTIF_FILE = 'cover-motif.svg';
export const COVER_PREF_FILE = 'cover-preference.json';
export const COVER_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const COVER_MOTIF_MAX_BYTES = 4096;
export const COVER_MOTIF_MAX_ELEMENTS = 24;

export type CoverMode = 'preset' | 'image';
export type CoverMotifMode = 'auto' | 'none';
export type CoverImageExt = 'png' | 'jpg' | 'webp';

export interface CoverMotifElement {
  tag: 'path' | 'circle' | 'ellipse' | 'line' | 'rect' | 'polyline' | 'polygon';
  attrs: Record<string, string>;
}

export interface CoverMotifData {
  viewBox: string;
  elements: CoverMotifElement[];
}

export interface SubjectCover {
  mode?: CoverMode;
  template?: CoverTemplate;
  palette?: CoverPalette;
  motif?: CoverMotifData;
  motifMode?: CoverMotifMode;
  image?: string;
  imageVersion?: string;
  custom?: boolean;
}

/**
 * 严格按真实文件头魔数（Magic Bytes）校验静态位图，绝不信任扩展名与 Content-Type，
 * 且天然阻断 SVG / HTML / 脚本载荷伪装。
 */
export function detectCoverImageFormat(bytes: Uint8Array): { ext: CoverImageExt; mime: string } | null {
  if (!bytes || bytes.byteLength < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return { ext: 'png', mime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // WebP: RIFF....WEBP
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

const TEMPLATE_SET = new Set<string>(COVER_TEMPLATES);
const PALETTE_SET = new Set<string>(COVER_PALETTES);

const ALLOWED_TAGS = new Set<CoverMotifElement['tag']>([
  'path',
  'circle',
  'ellipse',
  'line',
  'rect',
  'polyline',
  'polygon',
]);

const FORBIDDEN_PATTERNS = [
  /<\s*(?:script|style|foreignObject|image|img|iframe|object|embed|text|tspan|use|animate|set|filter|defs|linearGradient|radialGradient|pattern|clipPath|mask)\b/i,
  /\bon[a-z]+\s*=/i,
  /javascript\s*:/i,
  /data\s*:/i,
  /url\s*\(/i,
  /xlink\s*:/i,
  /href\s*=/i,
];

const SAFE_NUM = /^-?(?:\d+\.?\d*|\.\d+)$/;
const SAFE_UNIT_NUM = /^-?(?:\d+\.?\d*|\.\d+)(?:%|px)?$/;
const SAFE_PATH_D = /^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\sEe]+$/;
const SAFE_POINTS = /^[0-9.,+\-\s]+$/;
const SAFE_DASH = /^(?:none|[0-9.,\s]+)$/;
const SAFE_TRANSFORM = /^(?:(?:translate|rotate|scale)\(\s*-?(?:\d+\.?\d*|\.\d+)(?:[\s,]+-?(?:\d+\.?\d*|\.\d+)){0,2}\s*\)\s*)+$/;
const SAFE_VIEWBOX = /^\s*(-?(?:\d+\.?\d*|\.\d+))[\s,]+(-?(?:\d+\.?\d*|\.\d+))[\s,]+(\d+\.?\d*)[\s,]+(\d+\.?\d*)\s*$/;

const ATTR_RULES: Record<string, (val: string) => string | null> = {
  d: (v) => (v.length <= 1200 && SAFE_PATH_D.test(v) ? v : null),
  points: (v) => (v.length <= 600 && SAFE_POINTS.test(v) ? v : null),
  cx: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  cy: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  r: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  rx: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  ry: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  x: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  y: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  x1: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  y1: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  x2: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  y2: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  width: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  height: (v) => (SAFE_UNIT_NUM.test(v) ? v : null),
  opacity: (v) => {
    if (!SAFE_NUM.test(v)) return null;
    const n = Number(v);
    return n >= 0 && n <= 1 ? String(n) : null;
  },
  'fill-opacity': (v) => {
    if (!SAFE_NUM.test(v)) return null;
    const n = Number(v);
    return n >= 0 && n <= 1 ? String(n) : null;
  },
  'stroke-opacity': (v) => {
    if (!SAFE_NUM.test(v)) return null;
    const n = Number(v);
    return n >= 0 && n <= 1 ? String(n) : null;
  },
  'stroke-width': (v) => {
    if (!SAFE_NUM.test(v)) return null;
    const n = Number(v);
    return n >= 0.4 && n <= 4 ? String(n) : null;
  },
  'stroke-dasharray': (v) => (SAFE_DASH.test(v) ? v : null),
  'stroke-linecap': (v) => (/^(?:butt|round|square)$/.test(v) ? v : null),
  'stroke-linejoin': (v) => (/^(?:miter|round|bevel)$/.test(v) ? v : null),
  transform: (v) => (SAFE_TRANSFORM.test(v) ? v : null),
  fill: (v) => {
    const lower = v.toLowerCase();
    if (lower === 'none' || lower === 'transparent') return 'none';
    return 'currentColor';
  },
  stroke: (v) => {
    const lower = v.toLowerCase();
    if (lower === 'none' || lower === 'transparent') return 'none';
    return 'currentColor';
  },
};

function parseAttrs(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const attrRe = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(raw)) !== null) {
    const key = match[1].toLowerCase();
    const val = (match[2] ?? match[3] ?? '').trim();
    const check = ATTR_RULES[key];
    if (!check) continue;
    const clean = check(val);
    if (clean !== null) out[key] = clean;
  }
  return out;
}

/**
 * 严格白名单解析单色学科线稿 SVG：
 * 仅提取安全的 viewBox 与基础矢量图元，将颜色统一归一化为 currentColor/none。
 */
export function parseCoverMotifSvg(rawSvg: unknown): CoverMotifData | null {
  if (typeof rawSvg !== 'string') return null;
  const trimmed = rawSvg.replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!trimmed || trimmed.length > COVER_MOTIF_MAX_BYTES) return null;
  for (const bad of FORBIDDEN_PATTERNS) {
    if (bad.test(trimmed)) return null;
  }

  const openSvg = /<svg\b([^>]*)>/i.exec(trimmed);
  const closeSvg = /<\/svg\s*>$/i.exec(trimmed);
  if (!openSvg || !closeSvg) return null;

  const vbMatch = /\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(openSvg[1]);
  const rawVb = (vbMatch?.[1] ?? vbMatch?.[2] ?? '0 0 120 64').trim();
  const vbParsed = SAFE_VIEWBOX.exec(rawVb);
  if (!vbParsed) return null;
  const vbW = Number(vbParsed[3]);
  const vbH = Number(vbParsed[4]);
  if (!(vbW > 0 && vbW <= 1000 && vbH > 0 && vbH <= 1000)) return null;
  const viewBox = `${vbParsed[1]} ${vbParsed[2]} ${vbParsed[3]} ${vbParsed[4]}`;

  const inner = trimmed.slice(openSvg.index + openSvg[0].length, closeSvg.index);
  const elements: CoverMotifElement[] = [];
  const tagRe = /<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(inner)) !== null) {
    const closing = match[1] === '/';
    const tag = match[2].toLowerCase();
    if (tag === 'g' || tag === 'title') continue;
    if (closing) continue;
    if (!ALLOWED_TAGS.has(tag as CoverMotifElement['tag'])) return null;
    if (elements.length >= COVER_MOTIF_MAX_ELEMENTS) return null;
    const attrs = parseAttrs(match[3] || '');
    elements.push({ tag: tag as CoverMotifElement['tag'], attrs });
  }

  if (elements.length === 0) return null;
  return { viewBox, elements };
}

/**
 * 归一化科目封面声明：无效枚举或损坏徽记一律静默丢弃，绝不阻断科目读取。
 */
export function normalizeCover(rawCover: unknown, rawMotifSvg?: unknown): SubjectCover | null {
  const out: SubjectCover = {};
  if (rawCover && typeof rawCover === 'object' && !Array.isArray(rawCover)) {
    const record = rawCover as Record<string, unknown>;
    if (typeof record.template === 'string' && TEMPLATE_SET.has(record.template)) {
      out.template = record.template as CoverTemplate;
    }
    if (typeof record.palette === 'string' && PALETTE_SET.has(record.palette)) {
      out.palette = record.palette as CoverPalette;
    }
    if (rawMotifSvg == null && typeof record.motif_svg === 'string') {
      rawMotifSvg = record.motif_svg;
    }
  }
  const motif = parseCoverMotifSvg(rawMotifSvg);
  if (motif) out.motif = motif;
  return out.template || out.palette || out.motif ? out : null;
}
