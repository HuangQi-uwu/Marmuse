/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 课件正文排版样式（styles-doc.js）

   职责边界：
     · 正文列测宽、段落首行缩进/两端对齐及块内复位规则；
     · 数学公式（短行内不拆、长行内可折、块级公式彻底去滚动条并支持折行/微缩）；
     · 代码块（防竖滚、行号对齐、一键复制）、宽表格（表头自然换行、防竖滚）、
       配图、提示卡、引用块、练习块与题目标记。
   ───────────────────────────────────────────────────────────────────────── */

export const DOC_CSS = `
/* ── 正文列与精装专著排版 ───────────────────────────────────────────────── */
/* 用整张课件画布确定可读行宽。开栏先消耗留白，只有中栏放不下时才重新折行。 */
.mm-doc { position: relative; max-width: 900px; max-width: clamp(760px, 66cqi, 900px); margin: 0 auto; padding: 28px 32px 128px; overflow-wrap: anywhere; }
.mm-doc h1 { margin: 0 0 8px; font-family: var(--mm-serif); font-size: var(--mm-fs-h1); font-weight: 700; letter-spacing: -.015em; line-height: var(--mm-lh-h1); }
.mm-doc__head { margin: 6px 0 26px; padding-bottom: 20px; border-bottom: 1px solid var(--mm-line); }
.mm-doc__head h1 { margin: 4px 0 8px; font-family: var(--mm-serif); font-size: var(--mm-fs-h1); font-weight: 700; letter-spacing: -.015em; line-height: var(--mm-lh-h1); }
.mm-doc__chips { display: flex; flex-wrap: wrap; gap: var(--mm-space-sm); margin-bottom: 10px; }
.mm-goal {
  margin: 14px 0 0; padding: 12px 16px; border-radius: 0 var(--mm-radius-card) var(--mm-radius-card) 0;
  border-left: 2.5px solid var(--mm-brand);
  background: color-mix(in srgb, var(--mm-brand) 5%, var(--mm-raise));
  color: var(--mm-text-2); font-size: var(--mm-fs-body);
}
.mm-sec-block { display: flow-root; scroll-margin-top: 18px; }
/* 节点与 Range 始终留在文档里，浏览器只跳过远处小节的排版与绘制。 */
@media screen {
  .mm-sec-block[data-measured] { content-visibility: auto; }
}
.mm-doc h2 {
  margin: 38px 0 14px; padding-bottom: 7px;
  border-bottom: 1px solid color-mix(in srgb, var(--mm-line) 65%, transparent);
  font-family: var(--mm-serif); font-size: var(--mm-fs-h2); font-weight: 650;
  letter-spacing: -.01em; line-height: var(--mm-lh-h2);
}
.mm-doc h3 { margin: 26px 0 10px; font-family: var(--mm-serif); font-size: var(--mm-fs-lead); font-weight: 600; line-height: var(--mm-lh-lead); }
.mm-doc p {
  margin: 13px 0;
  text-indent: var(--mm-indent-first);
  text-align: justify;
  text-justify: inter-ideograph;
}
/* 块容器/列表/引用/浮层内的段落复位（必须写在 .mm-doc p 之后） */
.mm-doc .mm-hero__eyebrow, .mm-doc .mm-goal,
.mm-doc .mm-note p, .mm-doc .mm-practice p, .mm-doc .mm-code__caption,
.mm-doc .mm-annot-popover p, .mm-doc .mm-quote p, .mm-doc li p {
  text-indent: 0; text-align: left;
}
/* 块级公式后紧跟的续接段落按数学排版习惯顶格 */
.mm-doc .mm-math-block + p { text-indent: 0; }
.mm-doc ul, .mm-doc ol { margin: 12px 0; padding-left: var(--mm-indent-step); }
.mm-doc li { margin: 4px 0; }
.mm-doc li > ul, .mm-doc li > ol { margin: 3px 0; }
.mm-doc a { color: var(--mm-text-link); text-underline-offset: 3px; }
.mm-doc strong { font-weight: 650; }
.mm-doc code {
  font-family: var(--mm-mono); font-size: .88em; padding: .12em .4em; border-radius: 5px;
  background: var(--mm-fill); border: 1px solid color-mix(in srgb, var(--mm-line) 65%, transparent);
}

/* ── 数学公式（零滚动条：短行内不拆、长行内与块级公式允许在顶层运算符自然折行） ── */
.mm-math { font-family: "Latin Modern Math", "Cambria Math", var(--mm-mono); font-style: italic; text-indent: 0; }
.mm-math .katex { white-space: nowrap; }
.mm-math--wrap .katex { white-space: normal; }
.mm-math-block {
  margin: 14px 0; padding: 6px 0; text-align: center; text-indent: 0;
  font-family: "Latin Modern Math", "Cambria Math", var(--mm-mono);
  overflow: visible;
}
.mm-math-block .katex-display { margin: 0; }
.mm-math-block .katex-display > .katex { white-space: normal; }
.mm-math__bad {
  display: block; margin: 6px 0 0; font-family: var(--mm-mono); font-style: normal;
  font-size: 13.5px; line-height: 1.5; text-align: left; color: var(--mm-text-4);
}
.mm-math > .mm-math__bad { display: inline; margin: 0 0 0 .5em; }

/* ── 代码块与终端块（保留三圆点，精修外框、行号分隔与复制反馈） ─────────── */
.mm-code {
  margin: 18px 0; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-card);
  overflow: hidden; background: var(--mm-raise);
  box-shadow: 0 2px 10px -4px rgb(0 0 0 / 6%);
}
.mm-code__bar {
  display: flex; align-items: center; gap: var(--mm-space-md); padding: 7px 14px;
  border-bottom: 1px solid var(--mm-line);
  background: color-mix(in srgb, var(--mm-raise) 75%, var(--mm-panel));
  font-family: var(--mm-mono); font-size: 13px;
}
.mm-code__dots { display: inline-flex; align-items: center; gap: 5px; }
.mm-code__dot { width: 8px; height: 8px; border-radius: 50%; background: var(--mm-text-4); opacity: .7; }
.mm-code__dot:nth-child(2) { opacity: .45; }
.mm-code__dot:nth-child(3) { opacity: .25; }
.mm-code__lang { margin-left: auto; color: var(--mm-text-3); font-weight: 550; letter-spacing: .02em; }
.mm-code__copy {
  padding: 2px 9px; border: 1px solid var(--mm-line-strong); border-radius: 6px;
  background: var(--mm-panel); color: var(--mm-text-2);
  font-family: inherit; font-size: 12.5px; line-height: 1.45; cursor: pointer;
  transition: border-color var(--mm-motion), color var(--mm-motion), background var(--mm-motion);
}
.mm-code__copy:hover { border-color: var(--mm-brand); color: var(--mm-brand); }
.mm-code__copy[data-state="copied"] { border-color: var(--mm-done); color: var(--mm-text-done); }
.mm-code__copy[data-state="failed"] { border-color: var(--mm-learning); color: var(--mm-text-learning); }
.mm-code__body { --mm-code-marker-space: 9px; display: flex; align-items: stretch; }
.mm-code__gutter {
  flex: 0 0 auto; min-width: calc(2.5ch + var(--mm-code-marker-space));
  padding: 11px var(--mm-code-marker-space) 11px 14px; text-align: right; user-select: none;
  border-right: 1px solid color-mix(in srgb, var(--mm-line) 65%, transparent);
  white-space: nowrap;
  font-family: var(--mm-mono); font-size: var(--mm-fs-code); line-height: var(--mm-lh-code);
  color: var(--mm-text-4);
}
.mm-code__ln { display: block; }
.mm-code pre code { display: block; padding: 0; background: none; border: 0; font-size: var(--mm-fs-code); }
.mm-code pre {
  flex: 1 1 auto; min-width: 0; margin: 0; padding: 11px 16px;
  overflow-x: auto; overflow-y: hidden;
  padding-inline-start: calc(16px - var(--mm-code-marker-space));
  font-family: var(--mm-mono); font-size: var(--mm-fs-code); line-height: var(--mm-lh-code);
}
.mm-code__line { display: block; width: max-content; min-width: 100%; min-height: calc(var(--mm-fs-code) * var(--mm-lh-code)); }
.mm-code__line--cmd { color: var(--mm-text); background: var(--mm-hover); }
.mm-code__line--cmt { color: var(--mm-code-cmt); }
.mm-code__line--out { color: var(--mm-code-out); }
.mm-code > .mm-code__caption {
  margin: 0; padding: 9px 14px; border-top: 1px solid var(--mm-line);
  background: color-mix(in srgb, var(--mm-raise) 55%, var(--mm-panel));
  color: var(--mm-text-2); font-size: var(--mm-fs-body); line-height: var(--mm-lh-body);
}

/* ── 表格、配图、提示卡、引用块与练习块 ─────────────────────────────────── */
.mm-table-wrap {
  margin: 18px 0; overflow-x: auto; overflow-y: hidden;
  border: 1px solid var(--mm-line); border-radius: var(--mm-radius-card);
  background: var(--mm-panel); box-shadow: 0 1px 4px rgb(0 0 0 / 3%);
}
.mm-table { width: 100%; border-collapse: collapse; font-size: var(--mm-fs-body); overflow-wrap: break-word; }
.mm-table th, .mm-table td { padding: 9px 13px; text-align: left; border-bottom: 1px solid var(--mm-line); vertical-align: top; }
.mm-table th { background: var(--mm-raise); color: var(--mm-text-2); font-weight: 600; vertical-align: middle; white-space: normal; word-break: keep-all; }
.mm-table tbody tr:hover td { background: color-mix(in srgb, var(--mm-raise) 60%, transparent); }
.mm-table tr:last-child td { border-bottom: 0; }

.mm-figure { margin: 20px 0; }
.mm-figure__frame {
  padding: 16px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-panel);
  background: var(--mm-panel); color: var(--mm-text-2);
  box-shadow: 0 2px 12px -6px rgb(0 0 0 / 7%);
}
.mm-figure__svg { width: 100%; }
.mm-figure__frame img { display: block; max-width: 100%; height: auto; }
.mm-figure figcaption { margin-top: 8px; text-align: center; font-size: 13.5px; color: var(--mm-text-4); }

.mm-boundary { flex-direction: column; align-items: flex-start; }
.mm-boundary__why { font: 500 13.5px/1.5 var(--mm-font-mono, ui-monospace, monospace); color: var(--mm-text-4); word-break: break-word; }
.mm-boundary__retry {
  margin-top: 8px; padding: 4px 12px; border-radius: var(--mm-radius-button); cursor: pointer;
  border: 1px solid var(--mm-line-strong); background: var(--mm-panel); color: var(--mm-text-2); font-size: 14px;
}
.mm-boundary__retry:hover { border-color: var(--mm-brand); color: var(--mm-brand); }

.mm-quote {
  margin: 16px 0; padding: 10px 16px;
  border-left: 2.5px solid var(--mm-brand); border-radius: 0 var(--mm-radius-card) var(--mm-radius-card) 0;
  background: color-mix(in srgb, var(--mm-brand) 4%, var(--mm-raise));
  color: var(--mm-text-2); font-size: var(--mm-fs-body);
}

.mm-related__link {
  border: 0; background: transparent; color: var(--mm-brand); font: inherit;
  padding: 0; cursor: pointer; text-align: left;
  text-decoration: underline; text-underline-offset: 3px;
}
.mm-related__link:hover { text-decoration-thickness: 2px; }
.mm-practice {
  margin: 20px 0; border: 1px solid var(--mm-line); border-left: 3px solid var(--mm-info);
  border-radius: var(--mm-radius-panel); background: var(--mm-panel); overflow: hidden;
  box-shadow: 0 2px 10px -5px rgb(0 0 0 / 6%);
}
.mm-practice__head {
  display: flex; align-items: center; gap: var(--mm-space-md); padding: 9px 15px;
  border-bottom: 1px solid var(--mm-line);
  background: color-mix(in srgb, var(--mm-info) 6%, var(--mm-panel));
  font-size: var(--mm-fs-body); font-weight: 600;
}
.mm-practice__head span { color: var(--mm-text-4); font-weight: 400; }
.mm-practice__body { padding: 13px 15px; font-size: var(--mm-fs-body); }
.mm-practice__body > *:first-child { margin-top: 0; }

.mm-quiz__pair { display: flex; align-items: center; gap: var(--mm-space-md); flex-wrap: wrap; margin-top: 6px; }
.mm-quiz__pair code { font-family: var(--mm-mono); font-size: 13.5px; background: var(--mm-fill); padding: 2px 6px; border-radius: 4px; }
.mm-quiz__keys { margin: 6px 0 0; padding-left: 1.2em; font-size: 13.5px; }
.mm-quiz__keys code { font-family: var(--mm-mono); background: var(--mm-fill); padding: 1px 5px; border-radius: 4px; }
.mm-labfiles { display: flex; flex-wrap: wrap; gap: var(--mm-space-sm); margin-top: 6px; }
.mm-labfiles code { font-family: var(--mm-mono); font-size: 13.5px; background: var(--mm-fill); padding: 2px 7px; border-radius: 4px; }

/* 正文里的题目标记条（轻抬卡片 + 箭头右滑反馈，点击展开右栏定位） */
.mm-qmark {
  display: flex; align-items: center; gap: 10px; width: 100%;
  margin: 22px 0; padding: 11px 15px;
  border: 1px solid var(--mm-line); border-left: 3px solid var(--mm-brand);
  border-radius: var(--mm-radius-panel);
  background: color-mix(in srgb, var(--mm-brand) 4%, var(--mm-panel));
  color: inherit; font: inherit; text-align: left; cursor: pointer;
  box-shadow: 0 1px 4px rgb(0 0 0 / 4%);
  transition: border-color var(--mm-motion), background var(--mm-motion), transform var(--mm-motion), box-shadow var(--mm-motion);
}
.mm-qmark:hover {
  transform: translateY(-1px);
  border-color: color-mix(in srgb, var(--mm-brand) 55%, var(--mm-line));
  background: color-mix(in srgb, var(--mm-brand) 8%, var(--mm-panel));
  box-shadow: 0 8px 20px -10px rgb(0 0 0 / 16%);
}
.mm-qmark[data-state="missing"], .mm-qmark[data-state="ambiguous"], .mm-qmark[data-state="stale"] {
  border-left-color: var(--mm-learning);
}
.mm-qmark__badge {
  flex: none; padding: 1px 8px; border-radius: 99px; font-size: 12.5px; font-weight: 550;
  background: color-mix(in srgb, var(--mm-brand) 10%, var(--mm-panel)); color: var(--mm-brand);
}
.mm-qmark__no {
  flex: none; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%;
  background: var(--mm-panel); border: 1px solid var(--mm-line-strong);
  font-family: var(--mm-mono); font-size: 12px; color: var(--mm-text-2);
  transition: background var(--mm-motion), border-color var(--mm-motion), color var(--mm-motion);
}
.mm-qmark:hover .mm-qmark__no { background: var(--mm-brand); border-color: var(--mm-brand); color: var(--mm-paper); }
.mm-qmark__text {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-weight: 550; font-size: var(--mm-fs-body);
}
.mm-qmark__n { flex: none; font-size: 13px; color: var(--mm-text-4); font-family: var(--mm-mono); }
.mm-qmark__n--warn { color: var(--mm-text-learning); }
.mm-qmark__go { flex: none; color: var(--mm-brand); transition: transform var(--mm-motion); }
.mm-qmark:hover .mm-qmark__go { transform: translateX(3px); }
.mm-navfoot { display: flex; align-items: center; justify-content: space-between; gap: var(--mm-space-lg); margin-top: 28px; padding-top: 18px; border-top: 1px solid var(--mm-line); }
`;
