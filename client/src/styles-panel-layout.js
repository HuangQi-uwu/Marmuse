export const PANEL_LAYOUT_CSS = `/* ── 三栏壳、窄轨、抽屉、拖拽把手与悬浮问答板 ───────────────────────────── */
.mm-scroll { flex: 1; min-height: 0; overflow-x: hidden; overflow-y: auto; }
.mm-wrap { max-width: 960px; margin: 0 auto; padding: 22px 26px 90px; }
.mm-lesson { display: flex; flex: 1; min-height: 0; min-width: 0; position: relative; container-type: inline-size; }

.mm-railbar {
  flex: none; width: var(--mm-rail); display: flex; flex-direction: column; align-items: center; gap: 6px;
  padding: 10px 0; border-right: 1px solid var(--mm-line); background: var(--mm-panel);
}
.mm-railbar--right { border-right: 0; border-left: 1px solid var(--mm-line); }
.mm-rail {
  position: relative;
  display: flex; flex-direction: column; align-items: center; gap: var(--mm-space-sm);
  width: 30px; padding: 9px 0; border: 1px solid transparent; border-radius: 9px;
  background: transparent; color: var(--mm-text-3); font: inherit; font-size: 13px; cursor: pointer;
  transition: background var(--mm-motion), color var(--mm-motion), border-color var(--mm-motion);
}
.mm-rail:hover { background: var(--mm-hover); color: var(--mm-text); }
.mm-rail:not([data-proto="toggle-float-ask"])[aria-expanded="true"] {
  background: color-mix(in srgb, var(--mm-brand) 11%, var(--mm-panel));
  border-color: color-mix(in srgb, var(--mm-brand) 24%, transparent);
  color: var(--mm-brand); font-weight: 550;
}
.mm-rail:not([data-proto="toggle-float-ask"])[aria-expanded="true"]::before {
  content: ""; position: absolute; top: 8px; bottom: 8px; left: -5px; width: 2.5px;
  border-radius: 99px; background: var(--mm-brand);
}
.mm-railbar--right .mm-rail:not([data-proto="toggle-float-ask"])[aria-expanded="true"]::before { left: auto; right: -5px; }
.mm-rail[data-proto="toggle-float-ask"][aria-expanded="true"] {
  background: color-mix(in srgb, var(--mm-brand) 9%, var(--mm-panel));
  border-color: color-mix(in srgb, var(--mm-brand) 36%, transparent);
  color: var(--mm-brand);
}
.mm-rail__ico { display: inline-flex; align-items: center; justify-content: center; font-size: var(--mm-fs-body); line-height: 1; }
.mm-rail__svg { width: var(--mm-icon-rail); height: var(--mm-icon-rail); display: block; flex: none; }
.mm-rail__label { writing-mode: vertical-rl; letter-spacing: .16em; }
.mm-rail__count {
  display: grid; place-items: center; min-width: 16px; height: 16px; padding: 0 3px;
  border-radius: 99px; background: var(--mm-fill); font-size: 11.5px; font-family: var(--mm-mono); color: var(--mm-text-3);
  transition: background var(--mm-motion), color var(--mm-motion);
}
.mm-rail[aria-expanded="true"] .mm-rail__count {
  background: color-mix(in srgb, var(--mm-brand) 18%, var(--mm-panel)); color: var(--mm-brand);
}
.mm-rail-hints { position: absolute; inset: 0; pointer-events: none; z-index: var(--mm-layer-hints); overflow: hidden; visibility: hidden; opacity: 0; }
.mm-rail-hints[data-visible] { visibility: visible; opacity: 1; }
.mm-rail__shortcut { position: absolute; transform: translateY(-50%); white-space: nowrap; user-select: none;
  background: color-mix(in srgb, var(--mm-panel) 84%, var(--mm-text)); color: var(--mm-text); border: 1px solid var(--mm-line-strong);
  box-shadow: 0 2px 8px rgb(0 0 0 / 13%); border-radius: var(--mm-radius-button); padding: 4px 7px; font: 14px/1.3 var(--mm-mono); }
.mm-settings-trigger { display: inline-grid; place-items: center; flex: none; width: 30px; height: 30px; padding: 0;
  border: none; background: transparent; color: var(--mm-text-2); }
.mm-settings-layer:not([popover]) { display: contents; }
.mm-settings-layer:popover-open {
  position: fixed; inset: 0; margin: 0; width: 100%; height: 100%; max-width: none; max-height: none;
  padding: 0; border: 0; overflow: hidden; overscroll-behavior: contain;
  color: inherit; background: rgb(14 18 26 / 36%);
}
.mm-settings-layer:popover-open > .mm-pref { position: absolute; inset: 0; }
.mm-pref { margin: auto; width: min(1040px,94vw); height: min(720px,90vh); max-width: 94vw; max-height: 90vh;
  padding: 0; border: 1px solid var(--mm-line); border-radius: 20px; overflow: hidden;
  color: var(--mm-text); background: var(--mm-panel); box-shadow: 0 18px 48px rgb(0 0 0 / 24%);
  line-height: 1.55; font-family: "Segoe UI", "Microsoft YaHei", sans-serif; font-size: var(--mm-fs-body);
  --mm-paper-img: none; isolation: isolate; contain: layout style; will-change: transform; }

.mm-pref::backdrop { background: rgb(14 18 26 / 36%); }
.mm-pref[open] { animation: mm-pref-enter 190ms cubic-bezier(.2,.75,.25,1); }
@keyframes mm-pref-enter { from { opacity: 0; transform: translateY(8px) scale(.99); } to { opacity: 1; transform: translateY(0) scale(1); } }
.mm-pref-grid { display: grid; grid-template-columns: clamp(128px,22%,212px) minmax(0,1fr); height: 100%; grid-template-rows: minmax(0,1fr); }
.mm-settings__nav { padding: 28px 10px; overflow: auto; background: var(--mm-raise); }
.mm-pref .mm-settings__body .mm-wrap { margin: 0; padding: 0; }
.mm-settings__group { display: grid; gap: 3px; margin-bottom: 24px; }
.mm-settings__group b { padding: 4px 9px; color: var(--mm-text-3); font-size: 14px; }
.mm-settings__group button, .mm-settings__choices button, .mm-settings__shortcut button, .mm-settings__reset, .mm-settings__close {
  border: 0; border-radius: 9px; padding: 8px 10px; color: inherit; background: transparent; font: inherit; text-align: left; cursor: pointer; }
.mm-settings__group button { display: flex; align-items: center; gap: 10px; padding: 10px 12px; }
.mm-settings__group svg { color: var(--mm-text-2); flex: none; }
.mm-settings__group button:hover, .mm-settings__close:hover, .mm-settings__reset:hover { background: var(--mm-hover); }
.mm-settings__group button[aria-current] { background: color-mix(in srgb, var(--mm-text) 9%, transparent); font-weight: 600; }
.mm-settings__body { min-width: 0; padding: 38px clamp(20px,5vw,54px); overflow: auto; contain: layout paint; will-change: scroll-position; }
.mm-settings__body h1 { font-size: var(--mm-fs-h2); font-weight: 600; margin: 0 0 8px; }
.mm-settings__body .mm-profile { padding: 0; }
.mm-settings__hint { color: var(--mm-text-3); margin: 0 0 16px; }
.mm-pref-list { border: 1px solid var(--mm-line); border-radius: 16px; margin-bottom: 18px; }
.mm-settings__card, .mm-settings__shortcut { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--mm-space-md); padding: 14px 18px; }
.mm-settings__card { padding: 18px 20px; }
.mm-settings__card strong { font-weight: 500; }
.mm-settings__desc { flex-basis: 100%; margin: 2px 0 0; color: var(--mm-text-2); font-size: 13.5px; line-height: 1.5; }
.mm-settings__shortcut { padding: 9px 16px; }
.mm-settings__body h3 { font-size: var(--mm-fs-body); margin: 24px 0 4px; }
.mm-pref-list > div + div { border-top: 1px solid var(--mm-line); }
.mm-settings__choices { display: flex; flex-wrap: wrap; padding: 3px; background: var(--mm-raise); border-radius: 18px; }
.mm-settings__choices button { display: inline-flex; align-items: center; justify-content: center; gap: var(--mm-space-sm); min-width: 46px; padding: 5px 12px; border-radius: 16px; }
.mm-settings__choices button[aria-pressed=true] { background: var(--mm-panel); box-shadow: 0 1px 4px rgb(0 0 0 / 18%); font-weight: 500; }
.mm-settings__shortcut button { background: var(--mm-raise); font: var(--mm-fs-body)/1.4 var(--mm-mono); padding: 5px 10px; }
.mm-settings__shortcut button[aria-pressed=true] { outline: var(--mm-focus-ring); }
.mm-settings__close { position: absolute; right: 14px; top: 12px; z-index: 2; color: var(--mm-text-2); font-size: var(--mm-fs-hero); line-height: 1; }
.mm-pref[open]::backdrop { animation: mm-fade 160ms ease-out; }
.mm-pref .mm-settings__body:focus, .mm-root .mm-pref .mm-settings__body:focus, .mm-root .mm-pref:focus, .mm-root .mm-floatask:focus { outline: none; }
.mm-settings__error { color: var(--mm-text-error); flex-basis: 100%; }
.mm-settings__reset { border: 1px solid var(--mm-line); }

.mm-pref .mm-appearance .mm-settings__card { padding: 9px 14px; }
.mm-palettes__grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 9px; padding: 4px 14px 14px; }
.mm-palette { display: grid; position: relative; cursor: pointer; color: var(--mm-text);
  background: var(--mm-panel); border: 1px solid var(--mm-line-strong); border-radius: 10px;
  gap: 6px; font: inherit; font-size: 14px; line-height: 1.4; padding: 6px; min-width: 0; }
.mm-palette__strip { display: grid; grid-template-columns: repeat(5, 1fr); height: 28px;
  border-radius: 5px; overflow: hidden; border: 1px solid var(--mm-line); }
.mm-palette__name { text-align: center; overflow-wrap: anywhere; }
.mm-palette:hover { background: var(--mm-hover); border-color: var(--mm-brand); }
.mm-palette[aria-pressed=true] { border-color: var(--mm-brand); box-shadow: 0 0 0 1px var(--mm-brand); font-weight: 600; }
.mm-palette__check { position: absolute; top: 10px; right: 10px; width: 20px; height: 20px; line-height: 20px;
  text-align: center; font-size: 13px; border-radius: 50%; background: var(--mm-brand); color: var(--mm-panel);
  box-shadow: 0 0 0 1px var(--mm-panel); }
.mm-palettes__hint { color: var(--mm-text-2); font-size: 14px; margin: 0; }
@media (max-width: 560px) {
  .mm-palettes__grid { gap: 6px; padding: 4px 6px 10px; }
  .mm-palette { padding: 3px; font-size: 13px; }
  .mm-palette__check { right: 6px; top: 7px; }
}

@media (max-width: 560px) {
  .mm-settings__body { padding: 45px 10px 16px; }
  .mm-settings__nav { padding-inline: 4px; }
  .mm-settings__group button { padding: 9px 5px; font-size: 15px; }
  .mm-settings__group svg, .mm-settings__choices svg { display: none; }
  .mm-settings__choices button { min-width: 0; }
  .mm-settings__card, .mm-settings__shortcut { padding: 10px; }
  .mm-settings__choices button { padding: 5px 6px; font-size: var(--mm-fs-body); }
}


.mm-floatask {
  transform-origin: top right;
  position: absolute; z-index: var(--mm-layer-float); display: flex; flex-direction: column;
  min-width: 0; min-height: 0; overflow: hidden;
  border: 1px solid var(--mm-line-strong); border-radius: var(--mm-radius-dialog);
  background: var(--mm-panel); color: var(--mm-text);
  box-shadow: 0 22px 54px -12px rgb(0 0 0 / 28%), 0 2px 10px rgb(0 0 0 / 8%), 0 0 0 1px var(--mm-line);
}
.mm-drag-outline {
  position: absolute; z-index: var(--mm-layer-resize); display: none; pointer-events: none; box-sizing: border-box;
  border: 2px solid #101114; border-radius: 11px; box-shadow: inset 0 0 0 1px rgb(255 255 255 / 85%);
  background: transparent; contain: strict;
}
.mm-drag-outline--pane { top: 0; bottom: 0; border-radius: 2px; }
.mm-floatask__head[data-dragging="1"], .mm-annot-editor__head[data-dragging="1"] {
  cursor: grabbing; box-shadow: inset 0 -2px var(--mm-brand);
}
.mm-annot-editor__head, .mm-resize-handle, .mm-panehandle { user-select: none; touch-action: none; }
.mm-floatask__head {
  display: flex; align-items: center; gap: var(--mm-space-sm); flex: none;
  padding: 7px 10px 7px 12px; border-bottom: 1px solid var(--mm-line);
  background: var(--mm-raise); user-select: none; touch-action: none; cursor: grab;
}
.mm-floatask__head:active { cursor: grabbing; }
.mm-floatask__grip { color: var(--mm-text-4); font-size: 14px; letter-spacing: -1px; }
.mm-floatask__title { font-size: var(--mm-fs-body); font-weight: 600; color: var(--mm-text); }
.mm-floatask__body { flex: 1; min-height: 0; min-width: 0; padding: 12px; display: flex; flex-direction: column; overflow: hidden; }

.mm-resize-handle { position: absolute; z-index: 4; touch-action: none; }
.mm-resize-handle--n { top: 0; left: 10px; right: 10px; height: 9px; cursor: ns-resize; }
.mm-resize-handle--s { bottom: 0; left: 10px; right: 10px; height: 9px; cursor: ns-resize; }
.mm-resize-handle--w { left: 0; top: 10px; bottom: 10px; width: 9px; cursor: ew-resize; }
.mm-resize-handle--e { right: 0; top: 10px; bottom: 10px; width: 9px; cursor: ew-resize; }
.mm-resize-handle--n:hover::after, .mm-resize-handle--s:hover::after {
  content: ''; position: absolute; left: 16%; right: 16%; height: 2px; border-radius: 99px;
  background: color-mix(in srgb, var(--mm-brand) 65%, transparent);
}
.mm-resize-handle--n:hover::after { top: 1px; }
.mm-resize-handle--s:hover::after { bottom: 1px; }
.mm-resize-handle--w:hover::after, .mm-resize-handle--e:hover::after {
  content: ''; position: absolute; top: 16%; bottom: 16%; width: 2px; border-radius: 99px;
  background: color-mix(in srgb, var(--mm-brand) 65%, transparent);
}
.mm-resize-handle--w:hover::after { left: 1px; }
.mm-resize-handle--e:hover::after { right: 1px; }
.mm-resize-handle--nw { top: 0; left: 0; width: 18px; height: 18px; cursor: nwse-resize; }
.mm-resize-handle--ne { top: 0; right: 0; width: 18px; height: 18px; cursor: nesw-resize; }
.mm-resize-handle--sw { bottom: 0; left: 0; width: 18px; height: 18px; cursor: nesw-resize; }
.mm-resize-handle--se { right: 0; bottom: 0; width: 18px; height: 18px; cursor: nwse-resize; }
.mm-floatask__resize--br::after, .mm-annot-editor .mm-resize-handle--se::after {
  content: ''; position: absolute; right: 3px; bottom: 3px; width: 6px; height: 6px;
  border-right: 1.5px solid var(--mm-text-4); border-bottom: 1.5px solid var(--mm-text-4);
  border-radius: 0 0 2px 0; opacity: .7;
}

.mm-term__head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--mm-space-sm); }
.mm-glossary-hit { background: color-mix(in srgb, var(--mm-brand) 24%, transparent); color: inherit; border-radius: 3px; padding: 0 2px; }
.mm-glossary-ask {
  display: flex; flex-direction: column; align-items: flex-start; gap: var(--mm-space-sm);
  margin-top: 12px; padding: 10px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-control); background: var(--mm-raise);
}
.mm-glossary-ask[data-empty="1"] { border-color: color-mix(in srgb, var(--mm-brand) 40%, var(--mm-line)); background: color-mix(in srgb, var(--mm-brand) 7%, var(--mm-panel)); }
.mm-glossary-ask__btn { width: 100%; justify-content: center; }
.mm-find-ask { margin: 8px 10px 0; justify-content: center; }
.mm-find-result {
  display: block; width: 100%; padding: 8px; text-align: left; border: 0; border-radius: 6px;
  font: inherit; font-size: var(--mm-fs-body); line-height: var(--mm-lh-body); color: var(--mm-text); background: transparent;
  cursor: pointer; white-space: normal; overflow-wrap: anywhere;
}
.mm-find-result:hover { background: var(--mm-hover); }
.mm-find-result[aria-current=true] {
  background: color-mix(in srgb, var(--mm-find-accent) 9%, var(--mm-panel)); box-shadow: inset 3px 0 var(--mm-find-accent);
}
.mm-find-hit, .mm-doc[data-finding]::highlight(marmuse-find) {
  background-color: transparent; text-decoration: underline dashed var(--mm-find-accent) 2px;
}
.mm-find-hit { color: inherit; }
.mm-find-result[aria-current=true] .mm-find-hit, .mm-doc[data-finding]::highlight(marmuse-find-current) {
  background-color: var(--mm-find-focus); color: var(--mm-text);
  text-decoration: underline double var(--mm-find-accent);
}
.mm-doc [data-find-match] { outline: 1.5px dashed var(--mm-find-accent); outline-offset: 1px; }
.mm-doc [data-find-current] { outline: 3px double var(--mm-find-accent); }
.mm-find-pages { display: flex; justify-content: space-between; align-items: center; padding: 4px 8px; }

/* 动态近距感应调宽把手：15px 隐形感应区，静息保持 1px 细线，靠近或拖动时展宽为 4px 品牌柱+中段微抓手。 */
.mm-panehandle { position: absolute; top: 0; bottom: 0; width: 15px; z-index: 9; cursor: col-resize; touch-action: none; }
.mm-panehandle[data-side="left"] { transform: translateX(-7px); }
.mm-panehandle[data-side="right"] { transform: translateX(7px); }
.mm-panehandle > i {
  position: absolute; top: 0; bottom: 0; left: 7px; width: 1px; background: var(--mm-line); border-radius: 99px;
  transition: width 160ms cubic-bezier(.22,1,.36,1), left 160ms cubic-bezier(.22,1,.36,1), background 160ms ease, box-shadow 160ms ease;
}
.mm-panehandle > i::after {
  content: ""; position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%) scaleY(.4);
  width: 4px; height: 34px; border-radius: 99px; background: var(--mm-brand); opacity: 0;
  transition: opacity 150ms ease, transform 180ms cubic-bezier(.22,1,.36,1);
}
.mm-panehandle:hover > i, .mm-panehandle:focus-visible > i, .mm-panehandle[data-dragging="1"] > i {
  left: 5px; width: 4px;
  background: color-mix(in srgb, var(--mm-brand) 78%, transparent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--mm-brand) 14%, transparent);
}
.mm-panehandle:hover > i::after, .mm-panehandle:focus-visible > i::after, .mm-panehandle[data-dragging="1"] > i::after {
  opacity: 1; transform: translate(-50%, -50%) scaleY(1);
}
.mm-panehandle:focus-visible { outline: none; }

.mm-drawer {
  position: absolute; top: 0; bottom: 0; z-index: 8; display: flex; flex-direction: column;
  min-width: 0; background: var(--mm-panel);
  box-shadow: 0 0 0 1px var(--mm-line), 0 10px 30px rgba(0, 0, 0, .18);
}
.mm-drawer--left { left: var(--mm-rail); }
.mm-drawer--right { right: var(--mm-rail); }
.mm-drawer__note {
  display: flex; align-items: center; gap: var(--mm-space-md); padding: 8px 12px; flex: none;
  border-bottom: 1px solid var(--mm-line); background: var(--mm-raise); font-size: 14px; color: var(--mm-text-2);
}
.mm-drawer__note b { flex: none; color: var(--mm-text); font-weight: 600; }
.mm-drawer__note .mm-btn { margin-left: auto; flex: none; }
.mm-drawer__body { display: flex; flex: 1; min-width: 0; min-height: 0; }
.mm-drawer--right .mm-drawer__body > * { flex: 1; min-width: 0; min-height: 0; }
.mm-drawer--left .mm-drawer__body { flex-direction: column; }

@keyframes mm-fade { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .mm-pref[open], .mm-pref[open]::backdrop { animation: none; } }
.mm-lesson > .mm-left, .mm-lesson > .mm-right { flex: none; min-width: 0; }
/* 只移动面板，正文宽度一次确定。查找输入框直接就位。 */
@keyframes mm-slide-left { from { transform: translateX(-14px); opacity: .72; } }
@keyframes mm-slide-right { from { transform: translateX(14px); opacity: .72; } }
@media (prefers-reduced-motion: no-preference) {
  .mm-lesson > .mm-left:not([data-panel="find"]) { animation: mm-slide-left var(--mm-motion) ease-out; }
  .mm-lesson > .mm-right { animation: mm-slide-right var(--mm-motion) ease-out; }
}
.mm-lesson > .mm-center { position: relative; flex: 1; min-width: 0; }

`;
