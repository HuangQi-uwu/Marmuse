import { useEffect, useState } from './runtime.js';

// 正文、侧栏、主题、文字、高亮。色卡和实际阅读界面共用这一份定义。
export const READER_PALETTES = [
  ['white', '极简白色', 'light', 'FFFFFF F7F8FA 435266 20242B F6DD95'],
  ['amber', '松烟纸白', 'light', 'FBFAF7 F4F2EC 284B40 1F2421 F5DE96'],
  ['grey', '暖宣复古', 'light', 'F7F1E3 EFE7D6 7D4528 2B241C F0D788'],
  ['jade', '雨后青瓷', 'light', 'F3F8F6 E5F0EB 32695E 263E39 E9CB89'],
  ['mist', '雾蓝书页', 'light', 'F5F8FC E9EFF7 405E88 25354B F2C594'],
  ['lilac', '藕荷暮春', 'light', 'FBF7FA F3EAF1 795578 433543 EBC5A9'],
  ['black', '极简黑色', 'dark', '191A1D 242529 C4CAD4 ECEDEF E7C787'],
  ['ocean', '深海月光', 'dark', '152333 1D3044 96C6ED E1EAF5 F2CC87'],
  ['pine', '墨夜深色', 'dark', '191D1B 141716 7FC4A9 E5E8E3 EBC860'],
].map(([id, name, tone, hex]) => ({ id, name, tone, colors: hex.split(' ').map(c => '#' + c) }));
const PALETTE_KEY = 'marmuse.theme.v3';
const byPaletteId = id => READER_PALETTES.find(p => p.id === id);
function readPaletteChoice() {
  try {
    const current = byPaletteId(window.localStorage.getItem(PALETTE_KEY));
    if (current) return current;
    const saved = JSON.parse(window.localStorage.getItem('marmuse.theme.v2'));
    const mode = saved?.mode ?? JSON.parse(window.localStorage.getItem('marmuse.theme.v1'));
    if (mode === 'fixed') return byPaletteId(saved.fixed) || READER_PALETTES[0];
    if (mode === 'dark') return byPaletteId('black');
    if (mode === 'system') {
      // 只在升级旧偏好时读取一次当前明暗，之后始终使用固定色卡。
      const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
      return byPaletteId(dark ? saved?.dark : saved?.light) || byPaletteId(dark ? 'black' : 'white');
    }
  } catch { /* 本地偏好不可用 */ }
  return READER_PALETTES[0];
}

// 同一窗口的主页面和右栏共享选择，只刷新色卡与根容器。
let paletteChoice;
const paletteSubscribers = new Set();
let paletteStored = false;
export function usePaletteChoice() {
  const [value, update] = useState(() => (paletteChoice ??= readPaletteChoice()));
  useEffect(() => {
    paletteSubscribers.add(update);
    if (!paletteStored) {
      try { window.localStorage.setItem(PALETTE_KEY, paletteChoice.id); paletteStored = true; } catch { /* 仅本次生效 */ }
    }
    update(paletteChoice);
    return () => { paletteSubscribers.delete(update); };
  }, []);
  return value;
}
export function savePaletteChoice(next) {
  paletteChoice = next;
  try { window.localStorage.setItem(PALETTE_KEY, next.id); } catch { /* 本次打开期间仍生效 */ }
  for (const update of paletteSubscribers) update(next);
}

// ── 正文纸张质感（仅作用于 .mm-center__body，默认素面保留原始状态） ─────────
export const PAPER_TEXTURES = [
  { id: 'plain', name: '素面', desc: '保留默认纯色纸面，不叠加任何纹理。' },
  { id: 'book', name: '书纸', desc: '细腻均匀的纸张微粒，接近纸质书籍观感。' },
  { id: 'cotton', name: '棉纸', desc: '带轻柔短纤维肌理，搭暖色与护眼配色更温润。' },
  { id: 'linen', name: '细布纹', desc: '极轻横纵压纹肌理，层次克制不抢字。' },
  { id: 'dots', name: '点阵', desc: '疏朗柔和的手账点阵，像纸质学习笔记。' },
];
const PAPER_KEY = 'marmuse.paper.v1';
export const byPaperId = id => PAPER_TEXTURES.find(item => item.id === id);
function readPaperTexture() {
  try {
    const saved = window.localStorage.getItem(PAPER_KEY);
    return byPaperId(saved) || PAPER_TEXTURES[0];
  } catch { /* 本地偏好不可用 */ }
  return PAPER_TEXTURES[0];
}

let paperChoice;
const paperSubscribers = new Set();
export function usePaperTexture() {
  const [value, update] = useState(() => (paperChoice ??= readPaperTexture()));
  useEffect(() => {
    paperSubscribers.add(update);
    update(paperChoice);
    return () => { paperSubscribers.delete(update); };
  }, []);
  return value;
}
export function savePaperTexture(next) {
  paperChoice = next;
  try { window.localStorage.setItem(PAPER_KEY, next.id); } catch { /* 本次打开期间仍生效 */ }
  for (const update of paperSubscribers) update(next);
}

export function refreshPaperTexture(id) {
  if (paperChoice?.id === id) for (const update of paperSubscribers) update({ ...paperChoice });
}
