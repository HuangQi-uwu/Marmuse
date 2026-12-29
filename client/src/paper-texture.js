import { refreshPaperTexture } from './appearance-store.js';

// 确定性伪随机（xorshift32），保证同档位纹理稳定且零闪烁。
function makePrng(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

// 生成 3×3 环形平滑后的无缝灰度噪点场（[-1, 1]），避免高频电子雪花感。
function smoothNoiseField(size, seed) {
  const rand = makePrng(seed);
  const raw = new Float32Array(size * size);
  for (let i = 0; i < raw.length; i++) raw[i] = rand() * 2 - 1;
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const ym = ((y - 1 + size) % size) * size;
    const y0 = y * size;
    const yp = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const avg = (raw[ym + xm] + raw[ym + x] + raw[ym + xp]
        + raw[y0 + xm] + raw[y0 + xp]
        + raw[yp + xm] + raw[yp + x] + raw[yp + xp]) / 8;
      out[y0 + x] = raw[y0 + x] * 0.45 + avg * 0.55;
    }
  }
  return out;
}

function paintGrain(ctx, size, seed, dark, strength = 1) {
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const field = smoothNoiseField(size, seed);
  const darkAlpha = (dark ? 15 : 12) * strength;
  const lightAlpha = (dark ? 8 : 13) * strength;
  for (let i = 0; i < field.length; i++) {
    const v = field[i];
    const p = i * 4;
    if (v >= 0) {
      data[p] = dark ? 236 : 255;
      data[p + 1] = dark ? 241 : 253;
      data[p + 2] = dark ? 248 : 246;
      data[p + 3] = Math.round(v * lightAlpha);
    } else {
      data[p] = dark ? 0 : 84;
      data[p + 1] = dark ? 0 : 72;
      data[p + 2] = dark ? 0 : 54;
      data[p + 3] = Math.round(-v * darkAlpha);
    }
  }
  ctx.putImageData(img, 0, 0);
}

function paintLinen(ctx, size, dark) {
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const field = smoothNoiseField(size, 0x4c494e45);
  const randH = makePrng(0x202601);
  const randV = makePrng(0x202602);
  const rowTone = Float32Array.from({ length: size }, (_, y) => ((y % 4) < 2 ? 1 : -1) * (0.65 + randH() * 0.35));
  const colTone = Float32Array.from({ length: size }, (_, x) => ((x % 4) < 2 ? 1 : -1) * (0.65 + randV() * 0.35));
  const darkAlpha = dark ? 14 : 11;
  const lightAlpha = dark ? 7 : 12;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const v = Math.max(-1, Math.min(1, rowTone[y] * 0.42 + colTone[x] * 0.42 + field[idx] * 0.36));
      const p = idx * 4;
      if (v >= 0) {
        data[p] = dark ? 232 : 255;
        data[p + 1] = dark ? 238 : 254;
        data[p + 2] = dark ? 246 : 248;
        data[p + 3] = Math.round(v * lightAlpha);
      } else {
        data[p] = dark ? 0 : 78;
        data[p + 1] = dark ? 0 : 72;
        data[p + 2] = dark ? 0 : 62;
        data[p + 3] = Math.round(-v * darkAlpha);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

function paintCotton(ctx, size, dark) {
  paintGrain(ctx, size, 0x434f5454, dark, 0.55);
  const rand = makePrng(0x50415045);
  ctx.lineCap = 'round';
  for (let i = 0; i < 110; i++) {
    const x0 = rand() * size;
    const y0 = rand() * size;
    const angle = rand() * Math.PI * 2;
    const len = 9 + rand() * 14;
    const x1 = x0 + Math.cos(angle) * len;
    const y1 = y0 + Math.sin(angle) * len;
    const bend = (rand() - 0.5) * 6;
    const cx = (x0 + x1) / 2 - Math.sin(angle) * bend;
    const cy = (y0 + y1) / 2 + Math.cos(angle) * bend;
    const light = rand() > 0.55;
    ctx.lineWidth = 0.6 + rand() * 0.55;
    ctx.strokeStyle = dark
      ? (light ? 'rgba(226, 234, 242, 0.036)' : 'rgba(0, 0, 0, 0.062)')
      : (light ? 'rgba(255, 252, 244, 0.085)' : 'rgba(104, 88, 66, 0.052)');
    // 九宫格偏移环绕绘制，确保任意跨边纤维平铺零接缝。
    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        ctx.beginPath();
        ctx.moveTo(x0 + ox, y0 + oy);
        ctx.quadraticCurveTo(cx + ox, cy + oy, x1 + ox, y1 + oy);
        ctx.stroke();
      }
    }
  }
}

function paintDots(ctx, size, dark) {
  paintGrain(ctx, size, 0x444f5453, dark, 0.35);
  ctx.fillStyle = dark ? 'rgba(212, 222, 236, 0.16)' : 'rgba(88, 96, 110, 0.21)';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 1.35, 0, Math.PI * 2);
  ctx.fill();
}

const paperTileCache = new Map();
const paperObjectUrls = new Set();

function releasePaperObjectUrls() {
  if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
  for (const url of paperObjectUrls) URL.revokeObjectURL(url);
  paperObjectUrls.clear();
  for (const [key, tile] of paperTileCache) {
    if (tile && tile.url && tile.url.startsWith('blob:')) paperTileCache.delete(key);
  }
}

let surfaceCount = 0;
export function mountPaperCache() {
  if (++surfaceCount === 1) window.addEventListener('pagehide', releasePaperObjectUrls);
  return () => {
    if (--surfaceCount > 0) return;
    window.removeEventListener('pagehide', releasePaperObjectUrls);
    releasePaperObjectUrls();
    paperTileCache.clear();
  };
}

// 离屏 Canvas 一次性烘焙无缝位图 tile；浏览器环境异步升级为极短 blob: URL，避免大段 Base64 挂在根节点样式上全树继承。
export function bakePaperTile(id, tone) {
  if (!id || id === 'plain') return null;
  const cacheKey = id + ':' + tone;
  if (paperTileCache.has(cacheKey)) return paperTileCache.get(cacheKey);
  const doc = (typeof document !== 'undefined' && document) || (typeof globalThis !== 'undefined' ? globalThis.document : null);
  if (!doc || typeof doc.createElement !== 'function') return null;
  try {
    const dark = tone === 'dark';
    const spec = id === 'dots'
      ? { px: 44, css: 22 }
      : id === 'cotton'
        ? { px: 192, css: 192 }
        : id === 'linen'
          ? { px: 128, css: 128 }
          : { px: 160, css: 160 };
    const canvas = doc.createElement('canvas');
    canvas.width = spec.px;
    canvas.height = spec.px;
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return null;
    if (id === 'book') paintGrain(ctx, spec.px, 0x424f4f4b, dark, 1);
    else if (id === 'cotton') paintCotton(ctx, spec.px, dark);
    else if (id === 'linen') paintLinen(ctx, spec.px, dark);
    else if (id === 'dots') paintDots(ctx, spec.px, dark);
    else return null;
    const url = canvas.toDataURL('image/png');
    if (!url || !url.startsWith('data:image/')) return null;
    const tile = { url, size: spec.css };
    paperTileCache.set(cacheKey, tile);
    if (typeof canvas.toBlob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      canvas.toBlob(blob => {
        if (!blob || paperTileCache.get(cacheKey) !== tile) return;
        const blobUrl = URL.createObjectURL(blob);
        paperObjectUrls.add(blobUrl);
        paperTileCache.set(cacheKey, { url: blobUrl, size: spec.css });
        refreshPaperTexture(id);
      }, 'image/png');
    }
    return tile;
  } catch {
    return null;
  }
}
