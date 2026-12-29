/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 主题变量、排版阶梯与窄档覆盖（styles-tokens.js）

   职责边界：
     · 阅读端九套配色、语义文字色与代码三档色；
     · 成对字号/行高阶梯（`--mm-fs-*` + `--mm-lh-*`）与四档缩放（`data-font`）；
     · 中文排版缩进（首行 2em、列表每级 2em）与窄轨宽唯一定义（`--mm-rail`）；
     · `< 900px` 窄屏与右栏容器共用的覆盖片段 `NARROW_CSS`（由 `styles.js` 放在文末）。
   ───────────────────────────────────────────────────────────────────────── */

export const NARROW_CSS = `
  .mm-wrap { padding: 16px 14px 90px; }
  .mm-topbar {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "crumbs" "tools";
    grid-template-rows: minmax(var(--mm-topbar-row), auto) minmax(30px, auto);
    padding: 8px 12px;
  }
  .mm-topbar__tools { flex-wrap: wrap; justify-self: stretch; justify-content: flex-end; gap: 6px; }
  .mm-crumb { max-width: 16em; }
  .mm-desk__grid { grid-template-columns: minmax(0, 1fr); gap: 22px; }
  .mm-desk__book { max-width: 185px; margin: 0 auto; }
  .mm-blank-course { grid-template-columns: minmax(0, 1fr); gap: 24px; }
  .mm-blank-course__aside { max-width: 190px; margin: 0 auto; }
  .mm-plan-modes { grid-template-columns: minmax(0, 1fr); }
  .mm-ready-banner { flex-direction: column; align-items: flex-start; }
  .mm-continue__bar { flex-wrap: wrap; }
  .mm-continue__bar .mm-progressbar { width: 100%; }
  .mm-courses { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 18px; }
  .mm-shelf__head { flex-wrap: wrap; }
  .mm-subhead { flex-direction: column; align-items: flex-start; gap: 16px; }
  .mm-subhead__cover { width: 108px; }
  .mm-map__chapter { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .mm-map__legend { flex-wrap: wrap; }
  .mm-card { flex-direction: column; gap: 10px; }
  .mm-card__side { width: 100%; flex-direction: row; align-items: center; justify-content: space-between; min-width: 0; }
  .mm-card__goal { padding-left: 0; }
  .mm-seglegend { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .mm-crow { grid-template-columns: minmax(0, 1fr); }
  .mm-crow__meter { flex-direction: row; align-items: center; justify-content: space-between; }
  .mm-ce-layout { grid-template-columns: minmax(0, 1fr); }
  .mm-ce-stage { max-width: 196px; margin: 0 auto; }
`;

export const TOKENS_CSS = `
.mm-rightbar-host { flex: 1; min-width: 0; min-height: 0; position: relative; container: marmuse-rightbar / inline-size; }

.mm-root {
  --mm-space-xs: 4px;
  --mm-space-sm: 6px;
  --mm-space-md: 8px;
  --mm-space-lg: 12px;
  --mm-space-xl: 16px;
  --mm-radius-button: 7px;
  --mm-radius-control: 8px;
  --mm-radius-card: 10px;
  --mm-radius-panel: 12px;
  --mm-radius-dialog: 14px;
  --mm-icon-rail: 15px;
  --mm-control-height: 28px;
  --mm-control-compact: 24px;
  --mm-focus-ring: 2px solid var(--mm-brand);
  --mm-layer-float: 12;
  --mm-layer-resize: 20;
  --mm-layer-popover: 50;
  --mm-layer-hints: 100;
  --mm-text-error: color-mix(in srgb, var(--mm-error) 54%, var(--mm-text));
  /* 代码块的输出与注释逐级向背景混色。 */
  --mm-code-out: color-mix(in srgb, var(--mm-text) 86%, var(--mm-bg));
  --mm-code-cmt: color-mix(in srgb, var(--mm-text) 78%, var(--mm-bg));
  --mm-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  --mm-serif: "Songti SC", "Noto Serif SC", "Source Han Serif SC", "STSong", "SimSun", Georgia, serif;

  /* 界面固定用小档。课件和题目正文字号依次为 15、17、20、23 px，行高为无单位倍数。 */
  --mm-fs-body: 15px;
  --mm-fs-lead: 17px;
  --mm-fs-h2: 20px;
  --mm-fs-hero: 21px;
  --mm-fs-h1: 29px;
  --mm-fs-code: 14px;
  --mm-fs-book-shelf: 20px;
  --mm-fs-book-short: 24px;
  --mm-fs-book-hero: 24px;
  --mm-fs-book-hero-short: 28px;
  --mm-lh-body: 1.65; --mm-lh-lead: 1.45; --mm-lh-h2: 1.35;
  --mm-lh-hero: 1.35; --mm-lh-h1: 1.25; --mm-lh-code: 1.6;
  --mm-lh-book-shelf: 1.3; --mm-lh-book-short: 1.22;
  --mm-lh-book-hero: 1.26; --mm-lh-book-hero-short: 1.18;

  /* 中文段落与列表缩进（用 em 随字号档等比缩放） */
  --mm-indent-first: 2em;
  --mm-indent-step: 2em;
  --mm-motion: 140ms;
  --mm-topbar-row: max(32px, calc(var(--mm-fs-body) * var(--mm-lh-body) + 8px));
  /* 窄轨宽唯一出处：脚本侧实测渲染宽度，不在 JS 中重复硬编码 */
  --mm-rail: 40px;
  /* 查找独用紫色和线型，普通结果保留已有注释底色。 */
  --mm-find-accent: light-dark(#6d28d9, #c4a1ff);
  --mm-find-focus: light-dark(#dfccff, #523788);

  /* 划选标注 5 档荧光色盘（4 色柔和荧光底 + 仅下划线，亮暗主题双适配；正文文字保持原色） */
  --mm-hl-green: rgba(52, 211, 153, .24);
  --mm-hl-green-active: rgba(52, 211, 153, .42);
  --mm-hl-green-accent: rgba(16, 163, 108, .75);
  --mm-hl-blue: rgba(96, 165, 250, .24);
  --mm-hl-blue-active: rgba(96, 165, 250, .42);
  --mm-hl-blue-accent: rgba(37, 121, 224, .75);
  --mm-hl-pink: rgba(251, 113, 133, .22);
  --mm-hl-pink-active: rgba(251, 113, 133, .40);
  --mm-hl-pink-accent: rgba(225, 72, 104, .75);
  --mm-hl-underline-active: rgba(100, 116, 139, .14);
  --mm-hl-underline-accent: rgba(100, 116, 139, .78);

  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--mm-bg);
  color: var(--mm-text);
  font-size: var(--mm-fs-body);
  line-height: var(--mm-lh-body);
  text-align: left;
}
/* 配色只作用于阅读端。色卡指定明暗，宿主和系统不参与切换。 */
.mm-root[data-reader-theme] {
  --mm-bg: var(--mm-pane);
  --mm-panel: var(--mm-paper);
  --mm-text: var(--mm-ink);
  --mm-brand: var(--mm-accent);
  --mm-text-link: var(--mm-accent);
  --mm-text-2: color-mix(in srgb, var(--mm-ink) 85%, var(--mm-paper));
  --mm-text-3: color-mix(in srgb, var(--mm-ink) 80%, var(--mm-paper));
  --mm-text-4: var(--mm-text-3);
  --mm-raise: color-mix(in srgb, var(--mm-ink) 6%, var(--mm-paper));
  --mm-fill: color-mix(in srgb, var(--mm-ink) 8%, var(--mm-paper));
  --mm-hover: color-mix(in srgb, var(--mm-accent) 12%, var(--mm-paper));
  --mm-line: color-mix(in srgb, var(--mm-ink) 16%, var(--mm-paper));
  --mm-line-strong: color-mix(in srgb, var(--mm-ink) 27%, var(--mm-paper));
  --mm-hl-yellow: light-dark(color-mix(in srgb, var(--mm-highlight) 58%, transparent), color-mix(in srgb, var(--mm-highlight) 25%, transparent));
  --mm-hl-yellow-active: light-dark(color-mix(in srgb, var(--mm-highlight) 85%, transparent), color-mix(in srgb, var(--mm-highlight) 36%, transparent));
  --mm-hl-yellow-accent: var(--mm-highlight);
  --mm-done: light-dark(#168044, #60da91);
  --mm-learning: light-dark(#916000, #ecc068);
  --mm-error: light-dark(#bc3832, #ff8984);
  --mm-info: light-dark(#4456b3, #acbaff);
  --mm-todo: var(--mm-text-3);
  --mm-text-done: color-mix(in srgb, var(--mm-done) 60%, var(--mm-ink));
  --mm-text-learning: color-mix(in srgb, var(--mm-learning) 60%, var(--mm-ink));
  --mm-text-info: color-mix(in srgb, var(--mm-info) 70%, var(--mm-ink));
}
.mm-root[data-reader-theme="light"] { color-scheme: light; }
.mm-root[data-reader-theme="dark"] { color-scheme: dark; }
.mm-root .mm-center { background: var(--mm-paper); }
.mm-root .mm-scroll { background: var(--mm-paper); }
.mm-root[data-paper-texture]:not([data-paper-texture="plain"]) .mm-center__body {
  background-image: var(--mm-paper-img);
  background-repeat: repeat;
  background-size: var(--mm-paper-size, 160px 160px);
  background-attachment: local;
}
.mm-root[data-paper-texture]:not([data-paper-texture="plain"]) .mm-scroll {
  background-image: var(--mm-paper-img);
  background-repeat: repeat;
  background-size: var(--mm-paper-size, 160px 160px);
  background-attachment: local;
}
.mm-root .mm-left, .mm-root .mm-right, .mm-root .mm-railbar { background: var(--mm-pane); }
.mm-root::selection { background: var(--mm-highlight); color: #292922; }
.mm-asksession::selection { background: Highlight; color: HighlightText; }
.mm-root .mm-figure__frame img { filter: none; }
.mm-root[data-reader-theme="dark"] .mm-figure__frame img { filter: brightness(.85); }
.mm-root[data-reader-theme="dark"] .mm-figure__frame img.mm-figure__svg { filter: invert(.88) hue-rotate(180deg) brightness(1.04); }
.mm-root *, .mm-root *::before, .mm-root *::after { box-sizing: border-box; }

.mm-root[data-font="medium"] :is(.mm-doc, .mm-q, .mm-agroup__text) {
  font-size: var(--mm-fs-body);
  --mm-fs-body: 17px;
  --mm-fs-lead: 20px;
  --mm-fs-h2: 22px;
  --mm-fs-hero: 24px;
  --mm-fs-h1: 33px;
  --mm-fs-code: 16px;
}
.mm-root[data-font="large"] :is(.mm-doc, .mm-q, .mm-agroup__text) {
  font-size: var(--mm-fs-body);
  --mm-fs-body: 20px;
  --mm-fs-lead: 23px;
  --mm-fs-h2: 26px;
  --mm-fs-hero: 28px;
  --mm-fs-h1: 38px;
  --mm-fs-code: 18px;
}
.mm-root[data-font="xlarge"] :is(.mm-doc, .mm-q, .mm-agroup__text) {
  font-size: var(--mm-fs-body);
  --mm-fs-body: 23px;
  --mm-fs-lead: 27px;
  --mm-fs-h2: 30px;
  --mm-fs-hero: 32px;
  --mm-fs-h1: 44px;
  --mm-fs-code: 21px;
}

/* 动态变宽细滚动条：静息时呈现 4px 轻盈丝带（占 14px 透明槽），鼠标靠近或悬停时展宽至 10px 方便抓拖且零布局抖动。 */
.mm-root ::-webkit-scrollbar, .mm-pref ::-webkit-scrollbar { width: 14px; height: 14px; }
.mm-root ::-webkit-scrollbar-track, .mm-pref ::-webkit-scrollbar-track { background: transparent; }
.mm-root ::-webkit-scrollbar-corner, .mm-pref ::-webkit-scrollbar-corner { background: transparent; }
.mm-root ::-webkit-scrollbar-thumb, .mm-pref ::-webkit-scrollbar-thumb {
  background-color: color-mix(in srgb, var(--mm-text) 16%, transparent);
  border-radius: 99px;
  border: 5px solid transparent;
  background-clip: content-box;
  min-height: 36px;
}
.mm-root *:hover::-webkit-scrollbar-thumb, .mm-pref *:hover::-webkit-scrollbar-thumb {
  background-color: color-mix(in srgb, var(--mm-text) 24%, transparent);
  border-width: 4px;
}
.mm-root ::-webkit-scrollbar-thumb:hover, .mm-pref ::-webkit-scrollbar-thumb:hover {
  background-color: color-mix(in srgb, var(--mm-text) 40%, transparent);
  border-width: 2px;
}
.mm-root ::-webkit-scrollbar-thumb:active, .mm-pref ::-webkit-scrollbar-thumb:active {
  background-color: color-mix(in srgb, var(--mm-brand) 68%, var(--mm-text-3));
  border-width: 2px;
}
/* 正文可接收快捷键焦点，滚动时不为整篇文章描边。 */
.mm-root .mm-doc:focus { outline: none; }
.mm-root :focus-visible:where(:not(.mm-doc, .mm-asksession, .mm-asksession *)) { outline: var(--mm-focus-ring); outline-offset: -2px; border-radius: 6px; }
.mm-root:focus { outline: none; }
.mm-root [data-pointer-focus]:focus:where(:not(.mm-asksession *)) { outline: none; }
`;
