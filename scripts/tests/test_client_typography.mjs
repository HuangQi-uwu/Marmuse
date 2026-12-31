/* 阅读端的排版阶梯：字号与行高成套、正文只有一档。
   ────────────────────────────────────────────────────────────────────────────────
   为什么值得一条会失败的测试：这一层的坏法全都「看起来没事」——
     · 同一屏里冒出第二种正文字号（原来是 12.5px 与 13px 并存，差半像素，截图上看不出来）；
     · 行高逐条手写（原来散着六种写法），字号一改行高不跟，字的疏密就成了偶然值；
     · 窄档的覆盖规则写在它要覆盖的基础规则**之前**（同特异度下后写的赢，那几条声明
       从来没生效过，宽窄两档量出来一模一样）；
     · 面包屑的宽度上限按 ch 算（ch 是数字 0 的宽度，中文标题下只剩一半）。
   所以判据写在这里，而不是靠人看截图。

   验证范围：
     · 阶梯**成对**：一个 --mm-fs-x 必须有一个同名的 --mm-lh-x，且行高必须是**无单位数**。
       写成 px 的话，子元素换了字号还继承父元素那个 px 高度，配对当场断掉。
     · 正文只有一档：字号**字面值**只允许出现在元信息档（≤ 12px 的角标、chip、图注、
       控件文字）。一旦出现 12.5px/13px 这种字面值，同一屏里就又可能有两种正文字号。
     · 正文那一批选择器（正文列 + 右栏题目文本）必须引 --mm-fs-body，行高引它的配对。
     · 窄档（@media）的覆盖必须写在被覆盖的基础规则之后——位置本身就是语义。
*/
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { extractCss, parseTokenBlock } from './fixtures/client-css.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');

const CSS = extractCss(fs.readFileSync(path.join(ROOT, '.build', 'dsh', 'client.js'), 'utf8'));
const TOKENS = parseTokenBlock(CSS);

/** 控件与元信息档的天花板：固定界面字号（≤ 15px，即小号正文档）允许写字面 px，超过则必须引阶梯 token。 */
const META_CEILING = 15;

/**
 * 把 CSS 拆成一条条规则。`@media` 不是丢掉而是**带着前奏递归进去**——这一层的两个判据
 * （字号字面值、窄档覆盖的先后）都要看媒体块里的规则。
 */
function scanRules(css) {
  const out = [];
  const walk = (text, media, offset) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open < 0) break;
      const prelude = text.slice(i, open).replace(/\/\*[\s\S]*?\*\//g, '').trim();
      let depth = 1;
      let j = open + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === '{') depth += 1;
        else if (text[j] === '}') depth -= 1;
        j += 1;
      }
      const body = text.slice(open + 1, j - 1);
      if (prelude.startsWith('@')) walk(body, prelude, offset + open + 1);
      else out.push({ selector: prelude, body, media, at: offset + i });
      i = j;
    }
  };
  walk(css, '', 0);
  return out;
}

const RULES = scanRules(CSS);

/** 一条规则里某个属性的值（没有就 null）。简写属性不展开——字号/行高不写简写。 */
function decl(rule, prop) {
  const clean = rule.body.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const part of clean.split(';')) {
    const at = part.indexOf(':');
    if (at < 0) continue;
    if (part.slice(0, at).trim() === prop) return part.slice(at + 1).trim();
  }
  return null;
}

/** 正文（成句的文字）那一批选择器：正文列与右栏题目文本，外加同族的 prose 块。 */
const PROSE_SELECTORS = [
  '.mm-root',                 // 正文那一档就定义在这里，全树继承
  '.mm-doc',                  // 正文列本体
  '.mm-goal',                 // 本节目标
  '.mm-quote',                // 引用块（正文里的 blockquote；面板上那条只读展示也复用它）
  '.mm-note',                 // 提示块
  '.mm-practice__head',
  '.mm-practice__body',
  '.mm-table',
  '.mm-agroup__text',         // 右栏：组标题
  '.mm-opt',                  // 右栏：选项
  '.mm-why',                  // 右栏：解析
  '.mm-ta',
  '.mm-input',
  '.mm-empty',
  // `.mm-askchip` 已统一收编进选区气泡 `.mm-selbubble`（元信息 12px 档）
  '.mm-annot-popover',
  // `.mm-askbody p` 随面板那条规则一起退役：正文交给宿主 conversation.content，
  // 排版归宿主的 --dsh-* 那一套——面板外壳再管正文字号就会两套体系打架。
  '.mm-crumb',                // 顶部面包屑
];

test('字号与行高成对：每个 --mm-fs-* 都有一个同名的 --mm-lh-*', () => {
  const sizes = [...TOKENS.keys()].filter((name) => name.startsWith('--mm-fs-'));
  const lines = [...TOKENS.keys()].filter((name) => name.startsWith('--mm-lh-'));
  assert.ok(sizes.length >= 4, `阶梯只有 ${sizes.length} 档，是不是被删空了：${sizes.join('、')}`);
  const orphanSizes = sizes.filter((name) => !TOKENS.has(name.replace('--mm-fs-', '--mm-lh-')));
  const orphanLines = lines.filter((name) => !TOKENS.has(name.replace('--mm-lh-', '--mm-fs-')));
  assert.deepEqual(orphanSizes, [], `这些字号没有配对的行高：${orphanSizes.join('、')}`);
  assert.deepEqual(orphanLines, [], `这些行高没有配对的字号：${orphanLines.join('、')}`);
});

test('行高是无单位数（px 行高会把配对断在继承上）', () => {
  const bad = [];
  for (const name of TOKENS.keys()) {
    if (!name.startsWith('--mm-lh-')) continue;
    const value = TOKENS.get(name).fallback;
    if (!/^\d+(\.\d+)?$/.test(String(value))) bad.push(`${name}: ${value}`);
  }
  assert.deepEqual(bad, [],
    `行高要写成无单位数（乘在字号上），别写 px：\n  ${bad.join('\n  ')}`);
});

test('字号字面值只出现在控件/元信息档：超过界面基线必须引 token', () => {
  const bad = [];
  for (const rule of RULES) {
    const value = decl(rule, 'font-size');
    if (!value || value.startsWith('var(--mm-fs-') || value === 'var(--mm-chat-size)' || /(em|%)$/.test(value)) continue;
    const px = /^([\d.]+)px$/.exec(value);
    if (!px) { bad.push(`${rule.selector} → ${value}（只认 px 或阶梯 token）`); continue; }
    if (Number(px[1]) > META_CEILING) bad.push(`${rule.selector} → ${value}（超过控件/元信息档 ${META_CEILING}px 就得引阶梯）`);
  }
  assert.deepEqual(bad, [],
    `这些字号是字面值、又超过界面基线——同一屏里会冒出失控字号：\n  ${bad.join('\n  ')}`);
});

test('正文那一批选择器引的是 --mm-fs-body 与它配对的行高', () => {
  const bySelector = new Map();
  for (const rule of RULES) {
    if (rule.media) continue;                       // 窄档只调布局，不另立一档字号
    if (!PROSE_SELECTORS.includes(rule.selector)) continue;
    bySelector.set(rule.selector, Object.assign(bySelector.get(rule.selector) || {}, {
      size: decl(rule, 'font-size'),
      line: decl(rule, 'line-height'),
    }));
  }
  const missing = PROSE_SELECTORS.filter((sel) => !bySelector.has(sel));
  assert.deepEqual(missing, [], `这些正文选择器在 CSS 里找不到了（改名了？）：${missing.join('、')}`);

  const bad = [];
  for (const [selector, one] of bySelector) {
    if (one.size && one.size !== 'var(--mm-fs-body)' && !/(em|%)$/.test(one.size)) {
      bad.push(`${selector} 的字号是 ${one.size}`);
    }
    if (one.line && one.line !== 'var(--mm-lh-body)' && !/^\d/.test(one.line)) {
      bad.push(`${selector} 的行高是 ${one.line}`);
    }
    if (one.line && /^\d/.test(one.line) && one.size === 'var(--mm-fs-body)') {
      bad.push(`${selector} 引了正文那一档字号，却自己手写了行高 ${one.line}`);
    }
  }
  assert.deepEqual(bad, [],
    `正文只有一档（--mm-fs-body / --mm-lh-body），这些地方各写各的：\n  ${bad.join('\n  ')}`);
});

test('窄档（@media）的覆盖写在被覆盖的基础规则之后', () => {
  const lastBase = new Map();
  for (const rule of RULES) {
    if (rule.media) continue;
    lastBase.set(rule.selector, Math.max(lastBase.get(rule.selector) ?? -1, rule.at));
  }
  const dead = [];
  for (const rule of RULES) {
    if (!rule.media) continue;
    const base = lastBase.get(rule.selector);
    if (base !== undefined && base > rule.at) dead.push(`${rule.selector}（基础规则在 ${base}，覆盖在 ${rule.at}）`);
  }
  assert.deepEqual(dead, [],
    `这些窄档声明写在基础规则之前，同特异度下后者赢——它们是死声明：\n  ${dead.join('\n  ')}`);
});

test('面包屑的宽度上限按全角字算（em），不按 ch', () => {
  // 同时检查基础和窄屏规则，避免依赖 CSS 声明顺序。
  const widthRules = RULES.filter((rule) => rule.selector === '.mm-crumb' && decl(rule, 'max-width'));
  assert.ok(widthRules.length >= 2,
    `面包屑应该有一条基础宽度上限 + 一条窄档覆盖，实际 ${widthRules.length} 条`);
  const bad = [];
  for (const rule of widthRules) {
    const value = decl(rule, 'max-width');
    if (/ch$/.test(value)) bad.push(`${rule.media || '宽档'}：${value}——ch 是数字 0 的宽，中文标题下只剩一半`);
    else if (!/em$/.test(value)) bad.push(`${rule.media || '宽档'}：${value}——宽度上限要按全角字算（em）`);
  }
  assert.deepEqual(bad, [], bad.join('\n  '));

  const ellipsis = RULES.find((rule) => rule.selector === '.mm-crumb'
    && decl(rule, 'text-overflow') === 'ellipsis' && decl(rule, 'white-space') === 'nowrap');
  assert.ok(ellipsis, '面包屑的省略要靠 text-overflow: ellipsis + white-space: nowrap，这两条别丢');
});

/* ── 中文正文的段落缩进与对齐 ──────────────────────────────────────────────
   为什么值得会失败的测试：这一层坏了**全都「看着还成」**。
     · 首行缩进退化成 px，字号一换档（顶栏四档）就不是「两格」了，短一截或长一截；
     · 从属层级各写各的，二级比一级还窄，读者反而看不出谁是谁的下级；
     · 复位规则漏掉一类容器，提示卡与列表项里的字跟着正文一起缩进，层级叠成三级；
     · 复位规则写在 `.mm-doc p` **前面**——同特异度下后写的赢，那几条从来没生效过。
   这四条都是**取值与位置**，静态读 CSS 就读得出来，所以断在这里，不靠人看截图。
   取值口径（首行 2 字符、每级 2 字符）的出处写在 `.build/dsh/client.js` 的 token 块里：
   Word 的 `firstLineChars="200"` 与列表族 `left="360"/"720"/"1080"` 指向同一个数。 */

/** 取一条 token 的字面值（没有这个 token 直接判失败——它是缩进的唯一落点）。 */
function tokenValue(name) {
  const entry = TOKENS.get(name);
  assert.ok(entry, `token ${name} 没了（中文正文缩进的唯一落点）`);
  return String(entry.fallback ?? '').trim();
}

/** 按选择器取**最后一条**基础规则（同选择器写了两遍时，后写的那条才是生效的）。 */
function lastRule(selector) {
  const found = RULES.filter((rule) => !rule.media && rule.selector === selector);
  return found.length ? found[found.length - 1] : null;
}

test('首行缩进是 2 个字符，写成 em 不写 px', () => {
  const value = tokenValue('--mm-indent-first');
  assert.equal(value, '2em',
    `首行缩进要正好两个字（2em）：现在是 ${value}。写 px 只在某一个字号下对，换档之后就不是两格了`);
  const rule = lastRule('.mm-doc p');
  assert.ok(rule, '找不到 .mm-doc p 这条规则（正文段落的唯一落点）');
  assert.equal(decl(rule, 'text-indent'), 'var(--mm-indent-first)',
    `正文段落要引 --mm-indent-first，不要就地写数字：现在是 ${decl(rule, 'text-indent')}`);
});

test('从属层级每级缩进 2 个字符，且只有一个出处', () => {
  assert.equal(tokenValue('--mm-indent-step'), '2em',
    `每级缩进要正好两个字（2em）：现在是 ${tokenValue('--mm-indent-step')}`);
  // 选择器要连「挂在 <li> 里的子列表」一起收：`.mm-doc li > ul` 也在这条判据管的范围里，
  // 只写 `/\.mm-doc (ul|ol)/` 会让 `li >` 那一层溜过去——将来谁在那里手写一个 px 缩进，
  // 门禁不会红。`\s+` 容忍换行/缩进，`li\s*>\s*` 覆盖组合器的任意空白写法。
  const listRules = RULES.filter((rule) => /\.mm-doc\s+(?:li\s*>\s*)?(?:ul|ol)\b/.test(rule.selector));
  assert.ok(listRules.length >= 1, '找不到 .mm-doc ul / ol 的规则');
  const bad = [];
  for (const rule of listRules) {
    const value = decl(rule, 'padding-left');
    if (value === null) continue;               // 只调 margin 的那几条（li > ul）不算
    if (value !== 'var(--mm-indent-step)') bad.push(`${rule.selector} → padding-left: ${value}`);
  }
  assert.deepEqual(bad, [],
    `列表的层级缩进只许引 --mm-indent-step（原来那处写死 1.4em，与「一级两个字」对不上）：\n  ${bad.join('\n  ')}`);
});

test('成段正文两端对齐', () => {
  const rule = lastRule('.mm-doc p');
  assert.ok(rule, '找不到 .mm-doc p 这条规则（正文段落的唯一落点）');
  assert.equal(decl(rule, 'text-align'), 'justify',
    `中文正文右边缘要齐平（行尾不参差）：现在是 ${decl(rule, 'text-align')}`);
});

test('块内的段落被拉回「不缩进、不对齐」，且这条复位写在正文规则之后', () => {
  // 反向判据：没有这一条，提示卡与列表项里的字会跟着正文一起首行缩进——容器自己的边框/边距
  // 上再叠两格，层级反而看不出来；两端对齐在短句上还会拉出难看的字间距。
  const reset = RULES.find((rule) => !rule.media
    && decl(rule, 'text-indent') === '0' && decl(rule, 'text-align') === 'left');
  assert.ok(reset, '找不到「块内段落不缩进」那条复位规则（.mm-doc li p / .mm-note p …）');
  const selectors = reset.selector.replace(/\s+/g, ' ');
  for (const needed of ['.mm-note p', '.mm-practice p', '.mm-goal', '.mm-hero__eyebrow',
    '.mm-code__caption', '.mm-annot-popover p', '.mm-quote p', '.mm-doc li p']) {
    assert.ok(selectors.includes(needed),
      `复位规则里少了 ${needed}——它里面的字会跟着正文首行缩进：${selectors}`);
  }
  // 位置即语义：复位规则必须写在 `.mm-doc p` 之后。写在前面的话同特异度下被后者盖掉，
  // 那几条声明等于没写（这正是「看着有、其实没生效」的那种坏法）。
  const base = lastRule('.mm-doc p');
  assert.ok(base, '找不到 .mm-doc p 这条规则');
  assert.ok(reset.at > base.at,
    `复位规则写在正文规则之前（复位在 ${reset.at}，正文在 ${base.at}）——同特异度下后者赢，它是死声明`);
});

test('块级公式与引用块不出滚动条，表格/代码块显式关闭竖滚，按钮不引用未定义字体变量', () => {
  const mathBlock = lastRule('.mm-math-block');
  assert.ok(mathBlock, '找不到 .mm-math-block');
  assert.equal(decl(mathBlock, 'overflow'), 'visible', '块级公式必须是 overflow: visible，不得出现滚动条');
  assert.equal(decl(mathBlock, 'overflow-x'), null, '块级公式不得写 overflow-x: auto（会顺带触发竖向滚动条）');

  const mathWrap = lastRule('.mm-math-block .katex-display > .katex');
  assert.ok(mathWrap && decl(mathWrap, 'white-space') === 'normal', '块级公式需允许在顶层运算符处自然折行');

  const quote = lastRule('.mm-quote');
  assert.ok(quote, '找不到 .mm-quote');
  assert.equal(decl(quote, 'max-height'), null, '正文引用块不得被 max-height 截断');
  assert.equal(decl(quote, 'overflow-y'), null, '正文引用块不得出现内部竖向滚动条');

  const tableWrap = lastRule('.mm-table-wrap');
  assert.ok(tableWrap && decl(tableWrap, 'overflow-y') === 'hidden', '.mm-table-wrap 需显式关闭 overflow-y');
  const codePre = lastRule('.mm-code pre');
  assert.ok(codePre && decl(codePre, 'overflow-y') === 'hidden', '.mm-code pre 需显式关闭 overflow-y');
  const scrollWrap = lastRule('.mm-scroll');
  assert.ok(scrollWrap && decl(scrollWrap, 'overflow-x') === 'hidden', '.mm-scroll 需显式关闭 overflow-x，防止大纲页出现整页横向滚动条');

  const copyBtn = lastRule('.mm-code__copy');
  assert.ok(copyBtn && !String(decl(copyBtn, 'font-family') || '').includes('--mm-sans'),
    '.mm-code__copy 不得引用未定义的 --mm-sans 变量');

  const mathInline = lastRule('.mm-math');
  assert.equal(decl(mathInline, 'text-indent'), '0', '行内公式须归零 text-indent，避免 inline-block 高亮时继承段落首行 2em 缩进');
  const mathAnnot = lastRule('.mm-math[data-annot-color]');
  assert.equal(decl(mathAnnot, 'text-indent'), '0', '高亮行内公式须显式归零 text-indent');
  assert.equal(decl(mathBlock, 'text-indent'), '0', '块级公式须显式归零 text-indent');
});

