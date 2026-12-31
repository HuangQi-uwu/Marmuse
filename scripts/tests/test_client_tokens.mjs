/* token 纪律：解析九套色卡与 token 块 → 算相对亮度 → 断言每个文本 token 在每个表面上都达 WCAG AA，
   九套配色全测（目标态规格 §4.2、§10.3，对齐 F8）。
   ────────────────────────────────────────────────────────────────────────────────
   两边数据都不手抄：
     · 我们的 token 块：从 .build/dsh/client.js 的内联 CSS 里解析（scripts/tests/fixtures/client-css.mjs）；
     · 九套阅读配色：从 client/src/appearance-store.js 的 READER_PALETTES 直接解析；
     · 宿主快照：scripts/tests/fixtures/host-theme-tokens.json（若 CSS 引用了任何 --dsw-*，核对它真实存在）。
*/
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import {
  extractCss, parseTokenBlock, parseReaderPalettes, parseHostTheme, scanColorUsages, resolve, over, contrast,
} from './fixtures/client-css.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

const CSS = extractCss(fs.readFileSync(path.join(ROOT, '.build', 'dsh', 'client.js'), 'utf8'));
const TOKENS = parseTokenBlock(CSS);
const READER_PALETTES = parseReaderPalettes(fs.readFileSync(path.join(ROOT, 'client', 'src', 'appearance-store.js'), 'utf8'));
const SNAPSHOT = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'host-theme-tokens.json'), 'utf8'));
const HOST_PALETTES = { light: new Map(Object.entries(SNAPSHOT.light)), dark: new Map(Object.entries(SNAPSHOT.dark)) };

/** WCAG AA 的正文门槛。下面会断言这些 token 都用在「正常字号」上，所以是 4.5 而不是 3.0。 */
const AA_NORMAL = 4.5;

/** 当文字用的 token（从 CSS 的 `color:` 里扫出来，再逐个归类）。 */
const TEXT_TOKENS = [
  '--mm-text',            // 主文字
  '--mm-text-2',          // 次级
  '--mm-text-3',          // 三级
  '--mm-text-4',          // 四级
  '--mm-code-out',        // 代码输出档
  '--mm-code-cmt',        // 代码注释档
  '--mm-text-done',       // 语义色文字档
  '--mm-text-learning',
  '--mm-text-error',
  '--mm-text-info',
  '--mm-text-link',
  '--mm-brand',           // 品牌色文字
  '--mm-paper',           // 反色文字（压在品牌填充上，单独一条断言）
  '--mm-panel',           // 反色文字（压在品牌填充上，单独一条断言）
];

const INVERTED_TOKENS = new Set(['--mm-paper', '--mm-panel']);

/** 当表面用的 token（CSS 里做 background 的那些）。 */
const SURFACE_TOKENS = ['--mm-bg', '--mm-panel', '--mm-raise', '--mm-fill'];

/** 为指定色卡拼装完整解算表：宿主的 --dsw-* + 本色卡五色 + CSS token 推导式。 */
function paletteFor(theme) {
  const palette = new Map(HOST_PALETTES[theme.tone]);
  ['paper', 'pane', 'accent', 'ink', 'highlight'].forEach((key, i) => {
    palette.set('--mm-' + key, theme.colors[i]);
  });
  for (const [name, spec] of TOKENS) {
    if (palette.has(name)) continue;
    palette.set(name, spec.alias
      ? `var(${spec.alias}${spec.fallback ? `, ${spec.fallback}` : ''})`
      : String(spec.fallback));
  }
  return palette;
}

/** 把 token 名在指定色卡下解成具体颜色；解不出来就抛，别让 null 混进对比度算式。 */
function color(name, theme) {
  const palette = paletteFor(theme);
  const direct = resolve(`var(${name})`, palette, 0, theme.tone);
  if (!direct) throw new Error(`${theme.id}（${theme.tone}）：${name} 解不出颜色`);
  return direct;
}

/** 一套色卡下的所有「表面实例」：四个表面，各自再叠一层 hover 底色。 */
function surfaces(theme) {
  const out = [];
  for (const name of SURFACE_TOKENS) {
    const base = color(name, theme);
    out.push({ name, bg: base });
    out.push({ name: name + '+hover', bg: over(color('--mm-hover', theme), base) });
  }
  return out;
}

/* ── 快照与源码的一致性 ─────────────────────────────────────────────────── */

test('token 块与九套色卡解析得出来：四个文本档与亮暗色卡都在', () => {
  for (const name of ['--mm-text', '--mm-text-2', '--mm-text-3', '--mm-text-4']) {
    assert.ok(TOKENS.has(name), `token 块里没有 ${name}`);
  }
  assert.equal(READER_PALETTES.length, 9, `应定义九套配色，实际 ${READER_PALETTES.length}`);
  assert.ok(READER_PALETTES.some((p) => p.tone === 'light'), '缺少浅色配色');
  assert.ok(READER_PALETTES.some((p) => p.tone === 'dark'), '缺少深色配色');
  assert.ok(SNAPSHOT._source && SNAPSHOT._source.version, '宿主快照缺 _source（出处要能追溯）');
});

test('宿主快照的 token 数量与形状（亮暗两套都在）', () => {
  assert.equal(Object.keys(SNAPSHOT.light).length, Object.keys(SNAPSHOT.dark).length);
  assert.ok(Object.keys(SNAPSHOT.light).length > 100, '宿主 --dsw-* 定义点应该上百个');
  for (const name of ['--dsw-alias-bg-base', '--dsw-alias-label-primary', '--dsw-static-neutral-bluish-00']) {
    assert.ok(SNAPSHOT.light[name], `快照亮色缺 ${name}`);
    assert.ok(SNAPSHOT.dark[name], `快照暗色缺 ${name}`);
  }
});

test('CSS 里引到的每个 --dsw-* 宿主都真的有定义', () => {
  const referenced = new Set();
  for (const match of CSS.matchAll(/var\(\s*(--dsw-[\w-]+)/g)) referenced.add(match[1]);
  const missing = [];
  for (const name of referenced) {
    for (const mode of ['light', 'dark']) {
      if (!HOST_PALETTES[mode].has(name)) missing.push(`${name}（${mode}）`);
    }
  }
  assert.deepEqual(missing, [], `CSS 引了宿主没有定义的 token：\n  ${missing.join('\n  ')}`);
});

test('宿主快照没有过期（设了 MARMUSE_DSH_PACKAGE 时才核对）', (t) => {
  const pkgRoot = process.env.MARMUSE_DSH_PACKAGE;
  if (!pkgRoot) return t.skip('未指定 MARMUSE_DSH_PACKAGE：跳过与真实宿主的核对');
  const relative = 'dsh-client-ui-theme/lib/client.js';
  const themeFile = [path.join(pkgRoot, 'node_modules', '@deepseek-ai', relative), path.join(pkgRoot, '..', relative)]
    .find(file => fs.existsSync(file)) ?? relative;
  if (!fs.existsSync(themeFile)) return t.skip(`没找到宿主主题文件：${themeFile}`);
  const live = parseHostTheme(fs.readFileSync(themeFile, 'utf8'));
  const drift = [];
  for (const mode of ['light', 'dark']) {
    for (const [name, value] of live[mode]) {
      if (SNAPSHOT[mode][name] !== value) drift.push(`${mode} ${name}: 快照 ${SNAPSHOT[mode][name]} ≠ 宿主 ${value}`);
    }
  }
  assert.deepEqual(drift, [], `宿主 token 变了，重新生成 scripts/tests/fixtures/host-theme-tokens.json：\n  ${drift.join('\n  ')}`);
});

/* ── 主断言：九套配色 × 文本 token × 表面 ──────────────────────────────── */

test('每个文本 token 在每个表面上都达 WCAG AA，九套配色全测', () => {
  const failures = [];
  const summary = [];
  for (const theme of READER_PALETTES) {
    const themeSurfaces = surfaces(theme);
    for (const token of TEXT_TOKENS) {
      if (INVERTED_TOKENS.has(token)) continue;
      const fg = color(token, theme);
      let worst = { ratio: Infinity, surface: '' };
      for (const { name: surface, bg } of themeSurfaces) {
        const ratio = contrast(over(fg, bg), bg);
        if (ratio < worst.ratio) worst = { ratio, surface };
        if (ratio < AA_NORMAL) {
          failures.push(`${theme.id}：${token} 压在 ${surface} 上只有 ${ratio.toFixed(2)}:1（要 ≥ ${AA_NORMAL}:1）`);
        }
      }
      summary.push(`${theme.id} ${token} 最低 ${worst.ratio.toFixed(2)}:1 @${worst.surface}`);
    }
  }
  assert.deepEqual(failures, [], `对比度不达 AA：\n  ${failures.join('\n  ')}\n全部最低值：\n  ${summary.join('\n  ')}`);
});

test('反色文字压在品牌填充与选区高亮上达 AA（九套配色全测）', () => {
  const selectionFg = resolve('#292922', new Map());
  for (const theme of READER_PALETTES) {
    const fill = color('--mm-brand', theme);
    for (const inv of INVERTED_TOKENS) {
      const text = color(inv, theme);
      const ratio = contrast(over(text, fill), fill);
      assert.ok(ratio >= AA_NORMAL,
        `${theme.id}：${inv} 压在 --mm-brand 填充上只有 ${ratio.toFixed(2)}:1`);
    }
    const hl = color('--mm-highlight', theme);
    const selRatio = contrast(selectionFg, hl);
    assert.ok(selRatio >= AA_NORMAL,
      `${theme.id}：选区文字 #292922 压在 --mm-highlight 上只有 ${selRatio.toFixed(2)}:1`);
  }
});

test('这些文本档都用在「正常字号」上，所以门槛是 4.5 而不是 3.0', () => {
  const big = [];
  for (const match of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const body = match[2];
    if (!/color\s*:\s*var\(--mm-(text|brand)/.test(body)) continue;
    const literal = /font-size\s*:\s*([\d.]+)px/.exec(body);
    const token = /font-size\s*:\s*var\((--mm-fs-[\w-]+)\)/.exec(body);
    const weight = /font-weight\s*:\s*([\d.]+)/.exec(body);
    let px = literal ? Number(literal[1]) : null;
    if (px === null && token) {
      const spec = TOKENS.get(token[1]);
      const value = spec && /^([\d.]+)px$/.exec(String(spec.fallback));
      if (!value) { big.push(`${match[1].trim().slice(0, 60)} → ${token[1]} 解不出 px`); continue; }
      px = Number(value[1]);
    }
    if (px === null) continue;
    const bold = weight ? Number(weight[1]) >= 700 : false;
    if (px >= 24 || (bold && px >= 18.66)) big.push(`${match[1].trim().slice(0, 60)} → ${px}px`);
  }
  assert.deepEqual(big, [], `这些地方用文本 token 排大号字，AA 门槛本可降到 3.0（要么改这条断言，要么改字号）：\n  ${big.join('\n  ')}`);
});

test('CSS 里当文字用的 token 全部在契约表里（不许有漏网的）', () => {
  const used = new Set();
  for (const { token, value, selector } of scanColorUsages(CSS)) {
    if (!token) {
      if (selector.includes('::selection') && ['#292922', 'HighlightText'].includes(value)) continue;
      assert.ok(value === 'inherit' || /^var\(/.test(value),
        `${selector} 的 color 是写死的值：${value}——颜色只许引 token`);
      continue;
    }
    used.add(token);
  }
  const unclassified = [...used].filter((name) => !TEXT_TOKENS.includes(name));
  assert.deepEqual(unclassified, [],
    `这些 token 当文字用，却不在 TEXT_TOKENS 里（漏一个就等于放它一条生路）：\n  ${unclassified.join('\n  ')}`);
});
