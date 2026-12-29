/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 浮层、代码引用与标注样式（styles-overlays.js）

   职责边界：
     · 正文代码名称引用高亮与浮窗预览（`.mm-code-ref` / `.mm-code-peek`）；
     · CSS Custom Highlight API 标注绘色、划选胶囊气泡、可拖动缩放注释编辑卡、
       点击弹层与左栏本页注释列表（已清理旧折叠面板的无效选择器）。
   ───────────────────────────────────────────────────────────────────────── */

export const OVERLAYS_CSS = `
/* ── 正文代码引用与预览浮窗 ─────────────────────────────────────────────── */
.mm-code-ref { appearance: none; border: 0; padding: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
.mm-code-ref code { text-decoration: underline solid var(--mm-brand); text-decoration-thickness: 1px; text-underline-offset: .2em; }
.mm-code-ref[aria-expanded="true"] code { outline: 1px solid var(--mm-brand); }
.mm-code-match { background: color-mix(in srgb, var(--mm-brand) 22%, var(--mm-panel)); color: var(--mm-text); }
.mm-code__ln--match { position: relative; }
.mm-code__ln--match::after {
  content: ''; position: absolute; inset-block: 1px; inset-inline-start: calc(100% + 5px);
  inline-size: 3px; border-radius: 2px; background: var(--mm-brand);
}
.mm-code-peek {
  position: fixed; inset: auto; top: 0; left: 0; z-index: var(--mm-layer-popover); margin: 0; padding: 0;
  width: min(36rem, calc(100vw - 16px)); max-height: calc(100vh - 16px); box-sizing: border-box;
  visibility: hidden; overflow: auto; border: 1px solid var(--mm-brand); border-radius: var(--mm-radius-control);
  background: var(--mm-panel); color: var(--mm-text); box-shadow: 0 10px 30px rgba(0, 0, 0, .18);
}
.mm-code-peek__head { overflow-wrap: anywhere; display: flex; flex-wrap: wrap; align-items: center; gap: var(--mm-space-md); padding: 8px 12px; }
.mm-code-peek pre { margin: 0; padding: 10px 12px; max-height: 18rem; overflow: auto; font: var(--mm-fs-code)/var(--mm-lh-code) var(--mm-mono); }
.mm-code-peek pre code { padding: 0; background: none; font: inherit; }
.mm-code-peek__line { display: block; width: max-content; min-width: 100%; white-space: pre; }
.mm-code-peek__no { display: inline-block; min-width: 3ch; margin-right: 2ch; text-align: right; user-select: none; color: var(--mm-text-4); }
.mm-code-peek__no::before { content: attr(data-no); }

/* 高亮从正文根节点继承。全局 ::highlight 会让宿主与 KaTeX 子树也计算每一种笔色。 */
/* ── 标注高亮（5 档柔和荧光笔 + KaTeX 公式整块柔和包裹）、气泡、编辑卡与左栏列表 ── */
.mm-doc[data-annotated]::highlight(marmuse-annotations) { background-color: var(--mm-hl-yellow); }
.mm-doc[data-annotated]::highlight(marmuse-annotation-active) { background-color: var(--mm-hl-yellow-active); }
.mm-doc[data-annotated]::highlight(marmuse-annotations-green) { background-color: var(--mm-hl-green); }
.mm-doc[data-annotated]::highlight(marmuse-annotation-active-green) { background-color: var(--mm-hl-green-active); }
.mm-doc[data-annotated]::highlight(marmuse-annotations-blue) { background-color: var(--mm-hl-blue); }
.mm-doc[data-annotated]::highlight(marmuse-annotation-active-blue) { background-color: var(--mm-hl-blue-active); }
.mm-doc[data-annotated]::highlight(marmuse-annotations-pink) { background-color: var(--mm-hl-pink); }
.mm-doc[data-annotated]::highlight(marmuse-annotation-active-pink) { background-color: var(--mm-hl-pink-active); }
.mm-doc[data-annotated]::highlight(marmuse-annotations-underline) {
  background-color: transparent;
  text-decoration: underline 1.5px solid var(--mm-hl-underline-accent);
  text-underline-offset: 3px;
}
.mm-doc[data-annotated]::highlight(marmuse-annotation-active-underline) {
  background-color: var(--mm-hl-underline-active);
  text-decoration: underline 2px solid var(--mm-hl-underline-accent);
  text-underline-offset: 3px;
}

/* 公式整块高亮：不钻入 .katex 内部切碎字形，行内用圆角柔色底，块级用柔色卡片 + 左竖条 */
.mm-math[data-annot-color] {
  display: inline-block; padding: 0 4px; border-radius: 5px; text-indent: 0;
  transition: background-color var(--mm-motion);
}
.mm-math--wrap[data-annot-color] {
  display: inline; padding: 1px 4px;
  -webkit-box-decoration-break: clone; box-decoration-break: clone;
}
.mm-math-block[data-annot-color] {
  padding: 8px 12px; border-radius: var(--mm-radius-control); border-left: 3px solid transparent; text-indent: 0;
  transition: background-color var(--mm-motion), border-color var(--mm-motion);
}
.mm-math[data-annot-color="yellow"], .mm-math-block[data-annot-color="yellow"] { background-color: var(--mm-hl-yellow); }
.mm-math[data-annot-color="yellow"][data-annot-active="1"], .mm-math-block[data-annot-color="yellow"][data-annot-active="1"] { background-color: var(--mm-hl-yellow-active); }
.mm-math-block[data-annot-color="yellow"] { border-left-color: var(--mm-hl-yellow-accent); }

.mm-math[data-annot-color="green"], .mm-math-block[data-annot-color="green"] { background-color: var(--mm-hl-green); }
.mm-math[data-annot-color="green"][data-annot-active="1"], .mm-math-block[data-annot-color="green"][data-annot-active="1"] { background-color: var(--mm-hl-green-active); }
.mm-math-block[data-annot-color="green"] { border-left-color: var(--mm-hl-green-accent); }

.mm-math[data-annot-color="blue"], .mm-math-block[data-annot-color="blue"] { background-color: var(--mm-hl-blue); }
.mm-math[data-annot-color="blue"][data-annot-active="1"], .mm-math-block[data-annot-color="blue"][data-annot-active="1"] { background-color: var(--mm-hl-blue-active); }
.mm-math-block[data-annot-color="blue"] { border-left-color: var(--mm-hl-blue-accent); }

.mm-math[data-annot-color="pink"], .mm-math-block[data-annot-color="pink"] { background-color: var(--mm-hl-pink); }
.mm-math[data-annot-color="pink"][data-annot-active="1"], .mm-math-block[data-annot-color="pink"][data-annot-active="1"] { background-color: var(--mm-hl-pink-active); }
.mm-math-block[data-annot-color="pink"] { border-left-color: var(--mm-hl-pink-accent); }

.mm-math[data-annot-color="underline"] {
  background-color: transparent; border-radius: 0; padding: 0 2px 1px;
  border-bottom: 1.5px solid var(--mm-hl-underline-accent);
}
.mm-math[data-annot-color="underline"][data-annot-active="1"] { background-color: var(--mm-hl-underline-active); border-radius: 4px; }
.mm-math-block[data-annot-color="underline"] {
  background-color: transparent; border-left: 0; border-radius: 0; padding: 6px 8px;
  border-bottom: 2px solid var(--mm-hl-underline-accent);
}
.mm-math-block[data-annot-color="underline"][data-annot-active="1"] { background-color: var(--mm-hl-underline-active); border-radius: var(--mm-radius-control); }

/* 5 色圆点选择器（编辑器 / 弹层 / 就地编辑共用） */
.mm-hl-swatches { display: inline-flex; align-items: center; gap: 5px; flex: none; }
.mm-hl-dot {
  position: relative; display: inline-flex; align-items: center; justify-content: center;
  width: 15px; height: 15px; padding: 0; border-radius: 50%;
  border: 1.5px solid var(--mm-line-strong); background: var(--mm-panel);
  color: var(--mm-text-2); font: inherit; font-size: 11px; font-weight: 650; line-height: 1;
  cursor: pointer; transition: transform var(--mm-motion), box-shadow var(--mm-motion), border-color var(--mm-motion);
}
.mm-hl-dot:hover { transform: scale(1.12); }
.mm-hl-dot[aria-pressed="true"] { border-color: var(--mm-text); box-shadow: 0 0 0 1.5px var(--mm-panel), 0 0 0 3px var(--mm-text); }
.mm-hl-dot--yellow { background: var(--mm-hl-yellow-accent); border-color: transparent; }
.mm-hl-dot--green { background: var(--mm-hl-green-accent); border-color: transparent; }
.mm-hl-dot--blue { background: var(--mm-hl-blue-accent); border-color: transparent; }
.mm-hl-dot--pink { background: var(--mm-hl-pink-accent); border-color: transparent; }
.mm-hl-dot--underline { background: var(--mm-panel); border-color: var(--mm-hl-underline-accent); }
.mm-hl-dot__u { text-decoration: underline 1.5px; text-underline-offset: 1px; }
.mm-annot { position: absolute; pointer-events: none; z-index: 5; }
.mm-selbubble {
  pointer-events: auto; transform: translateX(-50%);
  display: inline-flex; align-items: stretch; overflow: hidden;
  border: 1px solid var(--mm-line-strong); border-radius: 999px;
  background: var(--mm-panel); color: var(--mm-text);
  box-shadow: 0 8px 24px -6px rgba(0, 0, 0, .2), 0 1px 3px rgba(0, 0, 0, .08);
  animation: mm-fade var(--mm-motion) ease-out;
}
.mm-selbubble__btn {
  display: inline-flex; align-items: center; justify-content: center;
  padding: 6px 13px; border: 0; background: transparent; color: var(--mm-text);
  font: inherit; font-size: 14px; font-weight: 500; line-height: 1.2;
  white-space: nowrap; cursor: pointer;
  transition: background var(--mm-motion), color var(--mm-motion);
}
.mm-selbubble__btn + .mm-selbubble__btn { border-left: 1px solid var(--mm-line); }
.mm-selbubble__btn:disabled { opacity: .5; cursor: default; }
.mm-selbubble__btn:enabled:hover, .mm-selbubble__btn:focus-visible { background: var(--mm-hover); color: var(--mm-brand); outline: none; }

.mm-annot-editor {
  pointer-events: auto; display: flex; flex-direction: column; overflow: hidden;
  padding: 0; border-radius: var(--mm-radius-panel);
  background: var(--mm-panel); border: 1px solid var(--mm-line-strong);
  box-shadow: 0 20px 48px -12px rgb(0 0 0 / 26%), 0 2px 10px rgb(0 0 0 / 8%);
  color: var(--mm-text); font-size: var(--mm-fs-body); line-height: var(--mm-lh-body);
}
.mm-annot-editor__head {
  display: flex; align-items: center; gap: var(--mm-space-sm); flex: none;
  padding: 6px 8px 6px 10px; border-bottom: 1px solid var(--mm-line);
  background: var(--mm-raise); user-select: none; cursor: grab;
}
.mm-annot-editor__head:active { cursor: grabbing; }
.mm-annot-editor__title { font-size: 14px; font-weight: 600; color: var(--mm-text); }
.mm-annot-editor__preview {
  flex: none; padding: 5px 10px; border-bottom: 1px solid var(--mm-line);
  background: var(--mm-fill); color: var(--mm-text-2); font-size: 13.5px; line-height: 1.45;
  max-height: 44px; overflow: hidden; overflow-wrap: anywhere;
}
.mm-annot-editor__text {
  flex: 1 1 auto; width: 100%; box-sizing: border-box; min-height: 60px;
  border: 0; border-radius: 0; margin: 0; padding: 8px 10px; resize: none; background: var(--mm-panel);
}
.mm-annot-editor__text:focus { outline: none; }
.mm-annot-editor__foot { flex: none; margin: 0; padding: 6px 10px 8px; border-top: 1px solid var(--mm-line); background: var(--mm-panel); }

.mm-annot-popover {
  pointer-events: auto; width: 300px; max-width: 100%; padding: 12px; border-radius: var(--mm-radius-panel);
  background: var(--mm-panel); border: 1px solid var(--mm-line-strong);
  box-shadow: 0 18px 42px -10px rgb(0 0 0 / 24%), 0 2px 8px rgb(0 0 0 / 8%);
  color: var(--mm-text); font-size: var(--mm-fs-body); line-height: var(--mm-lh-body);
}
.mm-annot-popover__head { display: flex; align-items: center; gap: var(--mm-space-sm); }
.mm-annot-popover__excerpt { margin: 6px 0; color: var(--mm-text-2); font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; }
.mm-annot-popover__note { margin: 6px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.mm-annot-exact { background: var(--mm-hl-yellow); color: var(--mm-text); border-radius: 3px; padding: 0 3px; font-weight: 500; }
.mm-annot-exact[data-color="green"] { background: var(--mm-hl-green); }
.mm-annot-exact[data-color="blue"] { background: var(--mm-hl-blue); }
.mm-annot-exact[data-color="pink"] { background: var(--mm-hl-pink); }
.mm-annot-exact[data-color="underline"] { background: transparent; border-radius: 0; border-bottom: 1.5px solid var(--mm-hl-underline-accent); padding: 0 1px; }
.mm-annot-ctx__dots { color: var(--mm-text-4); }
.mm-annot__error { margin: 6px 10px 0; color: var(--mm-text-learning); font-size: 13.5px; }

.mm-annotpanel {
  flex: none; margin: 0 16px 8px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-card);
  background: var(--mm-raise); color: var(--mm-text); font-size: var(--mm-fs-body); line-height: var(--mm-lh-body);
}
.mm-annotpanel--pane { flex: 1; margin: 0; border: 0; border-radius: 0; background: transparent; }
.mm-annotpanel__ask { display: flex; align-items: center; gap: var(--mm-space-md); padding-top: 8px; border-top: 1px solid var(--mm-line); flex-wrap: wrap; }
.mm-annotpanel__ask--pane { padding-top: 0; border-top: 0; }
.mm-annotlist { margin: 0; padding: 0; list-style: none; }
.mm-annotitem {
  display: flex; align-items: flex-start; flex-wrap: wrap; gap: var(--mm-space-md); padding: 14px 0;
}
.mm-annotitem + .mm-annotitem { border-top: 1px solid var(--mm-line); }
.mm-annotitem__pick { flex: none; padding-top: 3px; }
.mm-annotitem__main {
  flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px;
  border: 0; background: transparent; color: var(--mm-text); font: inherit;
  font-size: var(--mm-fs-body); text-align: left; cursor: pointer;
}
.mm-annotitem__note { font-weight: 550; overflow-wrap: anywhere; }
.mm-annotitem__excerpt { overflow-wrap: anywhere; line-height: 1.6; }
.mm-annotitem__note + .mm-annotitem__excerpt { color: var(--mm-text-2); font-size: 13.5px; line-height: 1.5; overflow-wrap: anywhere; }
.mm-annotitem__editor { flex: 1 0 100%; margin-top: 6px; padding-top: 6px; border-top: 1px dashed var(--mm-line); }
.mm-annotitem__editor-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--mm-space-md); margin-bottom: 6px; }
.mm-annotitem__editor .mm-annot-editor__text {
  border: 1px solid var(--mm-line-strong); border-radius: var(--mm-radius-control); background: var(--mm-raise);
  margin-bottom: 6px; resize: vertical;
}
`;
