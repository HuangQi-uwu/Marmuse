export const PANEL_NAVIGATION_CSS = `
/* ── 左栏、控件与附件列表 ───────────────────────────────────────────────── */
.mm-left {
  display: flex; flex-direction: column; min-width: 0; min-height: 0;
  border-right: 1px solid var(--mm-line); background: var(--mm-panel);
}
.mm-left__head { display: flex; align-items: center; gap: var(--mm-space-md); padding: 11px 14px; border-bottom: 1px solid var(--mm-line); }
.mm-left__body { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 8px 24px; }
.mm-left__title {
  display: flex; align-items: center; gap: var(--mm-space-sm);
  padding: 4px 8px; font-size: 12.5px; letter-spacing: .05em;
  color: var(--mm-text-4); text-transform: uppercase;
}
.mm-left__title b { font-weight: 600; }
.mm-left__title--plain { text-transform: none; }
.mm-left__foot { padding: 9px 14px; border-top: 1px solid var(--mm-line); color: var(--mm-text-4); font-size: 12.5px; }

.mm-supplement { padding: 14px; margin-bottom: 16px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-panel); min-width: 0; overflow-wrap: anywhere; }
.mm-supplement .mm-meta { margin: 6px 0; }
.mm-supplement .mm-asksession { height: clamp(280px, 60vh, 540px); margin-top: 12px; }
.mm-settings { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,280px),1fr)); gap: 14px; margin: 16px 0; }
.mm-settings > div { min-width: 0; }
.mm-settings .mm-btnrow { margin: 0 0 6px; }
.mm-editor { box-sizing: border-box; width: min(760px,94vw); max-height: 90vh; margin: auto; padding: clamp(14px,3vw,28px); border-radius: var(--mm-radius-dialog); border: 1px solid var(--mm-line); color: var(--mm-text); background: var(--mm-bg); }
.mm-application textarea { height: clamp(130px, 28vh, 290px); }
.mm-application__bottom { align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--mm-space-xl); }
.mm-application__option { display: grid; grid-template-columns: auto 1fr; gap: 5px 9px; flex: 1 1 240px; cursor: pointer; }
.mm-application__option .mm-meta { grid-column: 2; }
.mm-application__option input { appearance: none; width: 32px; height: 18px; margin: 1px 0; border-radius: var(--mm-radius-panel); background: var(--mm-text-4); cursor: pointer; }
.mm-application__option input::before { content: ""; display: block; width: 14px; height: 14px; margin: 2px; border-radius: 50%; background: white; }
.mm-application__option input:checked { background: var(--mm-done); }
.mm-application__option input:checked::before { transform: translateX(14px); }
.mm-review { border-top: 1px solid var(--mm-line); padding-top: 14px; margin-top: 16px; }
.mm-review p { white-space: pre-wrap; line-height: 1.6; }
.mm-review textarea { display: block; margin: 8px 0 14px; }
.mm-editor::backdrop { background: rgb(0 0 0 / 42%); }
.mm-editor textarea { display: block; height: min(52vh,480px); line-height: 1.7; margin: 14px 0; }
.mm-generation { margin: 14px 0; padding: 12px 16px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-panel); overflow-wrap: anywhere; }
.mm-generation strong { color: var(--mm-text-info); }
.mm-generation p { margin: 6px 0 0; }
.mm-generation .mm-next { display: flex; gap: var(--mm-space-md); flex-wrap: wrap; position: relative; }
.mm-generation .mm-next__notice { position: static; }
.mm-generation .mm-btnrow:empty { display: none; }
.mm-next { flex: none; white-space: nowrap; }
.mm-next__notice { position: absolute; top: 100%; right: 8px; z-index: 10; background: var(--mm-bg); color: inherit; max-width: min(360px,90%); border: 1px solid var(--mm-line); white-space: normal; padding: 10px; border-radius: var(--mm-radius-control); cursor: pointer; }

.mm-spacer { flex: 1; }

.mm-chapter { margin: 8px 0 4px; }
.mm-chapter__label { padding: 4px 10px 5px; font-size: 12px; font-weight: 600; color: var(--mm-text-4); overflow-wrap: anywhere; }
.mm-chapter__title { color: var(--mm-text-3); font-weight: 500; }
.mm-node {
  display: flex; align-items: center; gap: 8px; width: 100%;
  padding: 6px 10px; margin-bottom: 2px;
  border: 0; border-radius: var(--mm-radius-button);
  background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
  transition: background var(--mm-motion), color var(--mm-motion);
}
.mm-node:hover { background: var(--mm-hover); }
.mm-node[aria-current="true"] {
  background: color-mix(in srgb, var(--mm-brand) 10%, var(--mm-panel));
  box-shadow: inset 2.5px 0 0 var(--mm-brand);
}
.mm-node__no { font-family: var(--mm-mono); font-size: 13px; color: var(--mm-text-4); flex: none; min-width: 2ch; font-variant-numeric: tabular-nums; }
.mm-node__title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-node__none { font-size: 13px; color: var(--mm-text-4); flex: none; }
.mm-node[aria-current="true"] .mm-node__title { font-weight: 600; }
.mm-node-preview {
  position: fixed; inset: auto; margin: 0; z-index: 1005; width: min(334px, 100vw - 24px);
  max-height: calc(100vh - 24px); overflow-y: auto; overscroll-behavior: contain;
  padding: 14px 16px; border: 1px solid var(--mm-line-strong); border-radius: var(--mm-radius-card);
  --mm-text: var(--mm-bg);
  background: var(--mm-ink); color: var(--mm-text); box-shadow: 0 12px 28px rgb(0 0 0 / 24%);
  animation: mm-node-preview-enter 150ms ease-out both;
}
.mm-node-preview__title { display: block; font-size: var(--mm-fs-lead); line-height: 1.35; overflow-wrap: anywhere; }
.mm-node-preview__kind { display: block; margin-top: 6px; opacity: .78; font-size: 14px; }
.mm-node-preview__objective { margin: 10px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.55; }
@keyframes mm-node-preview-enter { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }

.mm-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--mm-todo); }
.mm-dot--未开始 { background: var(--mm-todo); }
.mm-dot--学习中 { background: var(--mm-learning); }
.mm-dot--已学完 { background: var(--mm-done); }

.mm-term { padding: 9px 6px; border-bottom: 1px solid var(--mm-line); }
.mm-left__body .mm-term, .mm-left__body .mm-annotitem { content-visibility: auto; contain-intrinsic-block-size: auto 80px; }
.mm-term:last-child { border-bottom: 0; }
.mm-term b { font-weight: 600; }
.mm-term p { margin: 2px 0 0; color: var(--mm-text-2); font-size: 14px; }
.mm-term i { display: block; margin-top: 2px; color: var(--mm-text-4); font-size: 13px; font-style: normal; }
.mm-glossary-add { min-height: var(--mm-control-compact); padding: 2px 5px; }
.mm-term__ops { display: inline-flex; align-items: center; gap: 2px; margin-left: auto; opacity: .35; transition: opacity var(--mm-motion); }
.mm-term:hover .mm-term__ops, .mm-term:focus-within .mm-term__ops { opacity: 1; }
.mm-term__op { min-height: 22px; padding: 2px 4px; color: var(--mm-text-3); }
.mm-term__op--danger:hover { color: var(--mm-text-error); }
.mm-term__meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 5px; }
.mm-term__jump {
  display: inline-flex; align-items: center; max-width: 100%; padding: 1px 7px;
  border: 1px solid var(--mm-line); border-radius: 99px; background: var(--mm-raise);
  color: var(--mm-text-link); font: inherit; font-size: 12px; cursor: pointer;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.mm-term__jump:hover { border-color: var(--mm-brand); background: var(--mm-hover); }
.mm-term__source { font-size: 12px; color: var(--mm-text-4); }
.mm-term__form { display: grid; gap: 6px; padding: 8px; margin: 4px 0 8px; border: 1px solid var(--mm-line-strong); border-radius: var(--mm-radius-control); background: var(--mm-raise); }
.mm-term__input { padding: 5px 8px; font-size: 13.5px; }
.mm-term__textarea { padding: 6px 8px; font-size: 13.5px; min-height: 62px; }
.mm-term__form-actions { display: flex; justify-content: flex-end; gap: 6px; }
.mm-term__confirm { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 6px; padding: 6px 8px; border-radius: var(--mm-radius-button); background: var(--mm-raise); border: 1px solid var(--mm-line-strong); font-size: 12.5px; color: var(--mm-text-2); }
.mm-term__confirm-ops { display: inline-flex; gap: 4px; flex: none; }
.mm-term__error { margin: 4px 0 8px; padding: 6px 8px; border-radius: var(--mm-radius-button); font-size: 13px; color: var(--mm-text-error); background: color-mix(in srgb, var(--mm-text-error) 8%, var(--mm-panel)); border: 1px solid color-mix(in srgb, var(--mm-text-error) 30%, var(--mm-line)); }

/* ── 中栏头与滚动区 ─────────────────────────────────────────────────────── */
.mm-center { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.mm-center__head {
  display: flex; align-items: center; gap: var(--mm-space-md); flex-wrap: wrap;
  padding: 7px 18px;
  border-bottom: 1px solid color-mix(in srgb, var(--mm-line) 75%, transparent);
  background: color-mix(in srgb, var(--mm-panel) 82%, var(--mm-bg));
}
.mm-center__name { font-weight: 600; font-size: 14px; }
.mm-center__no { font-family: var(--mm-mono); font-size: 12.5px; color: var(--mm-text-4); }
.mm-secs { display: flex; align-items: center; gap: 3px; flex-wrap: wrap; min-width: 0; }
.mm-sec {
  padding: 3px 10px; border: 0; border-radius: 99px; background: transparent;
  color: var(--mm-text-3); font: inherit; font-size: 13px; cursor: pointer; white-space: nowrap;
  transition: background var(--mm-motion), color var(--mm-motion);
}
.mm-sec:hover { background: var(--mm-hover); color: var(--mm-text); }
.mm-sec[aria-current="true"] {
  background: color-mix(in srgb, var(--mm-brand) 12%, var(--mm-panel));
  color: var(--mm-brand); font-weight: 600;
}
/* 正文由 useReadingPosition 按小节校正，避免浏览器再按另一段内容移动一次。 */
.mm-center__body { flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; scroll-behavior: smooth; }

/* ── 路线图：横条状书页目录、徽标与进度切换条 ───────────────────────────── */
.mm-map { position: relative; padding: 14px 0 24px; }
.mm-map__legend { display: flex; align-items: center; gap: 16px; margin-bottom: 20px; font-size: 13.5px; color: var(--mm-text-3); }
.mm-map__legend span { display: flex; align-items: center; gap: 6px; }
.mm-map__cols { position: relative; display: flex; flex-direction: column; gap: 32px; }
.mm-map__chapter {
  display: grid; grid-template-columns: minmax(150px, 215px) minmax(0, 1fr); gap: 26px;
  padding-top: 20px; border-top: 1px solid var(--mm-line);
}
.mm-map__chaptername { padding-top: 4px; color: var(--mm-text-3); overflow-wrap: anywhere; }
.mm-map__chapterhead { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.mm-map__chapternum { font-family: var(--mm-serif); font-size: var(--mm-fs-hero); line-height: 1; font-weight: 400; color: var(--mm-text-4); }
.mm-map__chapterlabel { font-size: 13px; color: var(--mm-text-4); }
.mm-map__chaptertitle { margin-top: 6px; font-family: var(--mm-serif); font-size: var(--mm-fs-lead); font-weight: 700; line-height: var(--mm-lh-lead); }
.mm-map__chaptergoal { margin-top: 6px; font-size: 13px; line-height: 1.55; color: var(--mm-text-3); }
.mm-map__cards { display: flex; flex-direction: column; min-width: 0; border-top: 1px solid var(--mm-line); }
.mm-card {
  position: relative; display: flex; align-items: flex-start; justify-content: space-between; gap: 18px;
  padding: 15px 14px 15px 16px;
  border-bottom: 1px solid var(--mm-line); border-left: 3px solid transparent;
  background: transparent; color: inherit; font: inherit;
  transition: background var(--mm-motion), border-color var(--mm-motion);
}
.mm-card:hover { background: var(--mm-raise); }
.mm-card--实操 { border-left-color: color-mix(in srgb, var(--mm-brand) 68%, transparent); }
.mm-card--apply {
  margin: 0 0 8px; border: 1px dashed color-mix(in srgb, var(--mm-brand) 42%, var(--mm-line));
  border-radius: var(--mm-radius-card); background: color-mix(in srgb, var(--mm-brand) 4%, var(--mm-paper));
}
.mm-card--apply:hover { border-color: var(--mm-brand); background: color-mix(in srgb, var(--mm-brand) 8%, var(--mm-paper)); }
.mm-card--apply .mm-card__title { color: var(--mm-brand); }
.mm-card__open {
  flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: stretch; gap: 5px;
  padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.mm-card__open--static { cursor: default; }
.mm-card__open:focus-visible, .mm-card__status:focus-visible { outline: var(--mm-focus-ring); outline-offset: -2px; }
.mm-card__open:not(.mm-card__open--static)::after { content: ""; position: absolute; inset: 0; border-radius: inherit; }
.mm-card__head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.mm-card__title { font-family: var(--mm-serif); font-size: var(--mm-fs-h2); font-weight: 600; line-height: var(--mm-lh-h2); }
.mm-card__goal { padding-left: 24px; color: var(--mm-text-3); font-size: 13px; line-height: 1.55; }
.mm-card--apply .mm-card__goal, .mm-card--supplement-job .mm-card__goal { padding-left: 0; }
.mm-card__side {
  position: relative; z-index: 2; flex: none;
  display: flex; flex-direction: column; align-items: flex-end; gap: 8px; min-width: 96px;
}
.mm-card__status { position: relative; z-index: 2; }
.mm-card__state { font-size: 13px; color: var(--mm-text-3); white-space: nowrap; }
/* 让操作按钮高于整条点击层，其余区域仍可打开课程。 */
.mm-card__foot .mm-next { position: relative; z-index: 2; display: flex; gap: 5px; flex-wrap: wrap; justify-content: flex-end; max-width: 100%; }
.mm-card__foot .mm-next__notice { position: static; overflow-wrap: anywhere; }
.mm-card__foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--mm-space-sm); font-size: 13px; color: var(--mm-text-4); }


.mm-progress-bar {
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;
  margin: 32px 0 16px; padding: 12px 16px;
  border: 1px solid var(--mm-line); border-radius: var(--mm-radius-panel); background: var(--mm-raise);
}
.mm-progress-bar__label { font-size: 14px; font-weight: 600; color: var(--mm-text-2); }
.mm-progress-bar__err { color: var(--mm-text-learning); }
.mm-tier-switch {
  display: inline-flex; align-items: center; gap: 2px; padding: 3px;
  border-radius: 99px; background: var(--mm-panel); border: 1px solid var(--mm-line);
}
.mm-tier-btn {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px;
  border: 1px solid transparent; border-radius: 99px;
  background: transparent; color: var(--mm-text-3); font: inherit; font-size: 13.5px; cursor: pointer;
  transition: border-color var(--mm-motion), background var(--mm-motion), color var(--mm-motion), box-shadow var(--mm-motion);
}
.mm-tier-btn:hover:not(:disabled) { color: var(--mm-text); }
.mm-tier-btn:disabled { opacity: .6; cursor: progress; }
.mm-tier-btn[data-active="1"] { background: var(--mm-raise); font-weight: 600; box-shadow: 0 1px 3px rgb(0 0 0 / 8%); }
.mm-tier-btn--已学完[data-active="1"] { color: var(--mm-text-done); background: color-mix(in srgb, var(--mm-done) 11%, var(--mm-panel)); border-color: color-mix(in srgb, var(--mm-done) 35%, transparent); }
.mm-tier-btn--学习中[data-active="1"] { color: var(--mm-text-learning); background: color-mix(in srgb, var(--mm-learning) 11%, var(--mm-panel)); border-color: color-mix(in srgb, var(--mm-learning) 35%, transparent); }
.mm-tier-btn--未开始[data-active="1"] { color: var(--mm-text); border-color: var(--mm-line); }

`;
