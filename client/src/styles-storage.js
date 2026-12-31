/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 书库存储、归档折叠、课纲管理菜单与会话清理样式（styles-storage.js）

   严格遵守全仓 CSS 纪律：
     · 文字色仅使用 inherit 或 TEXT_TOKENS，零硬编码十六进制文字色；
     · 禁止字面 font-size > 15px，大字号走阶梯 token（--mm-fs-h2 / --mm-fs-lead）；
     · 大号加粗标题不叠写 color，自然继承容器主文字色；
     · 窄屏覆盖集中归入 styles-tokens.js 的 NARROW_CSS。
   ───────────────────────────────────────────────────────────────────────── */

export const STORAGE_CSS = `
.mm-num { font-variant-numeric: tabular-nums; font-family: var(--mm-mono); }

/* ── 首页底部极克制「已归档」折叠区 ── */
.mm-archfold { margin-top: 40px; padding-top: 14px; border-top: 1px solid var(--mm-line); }
.mm-archfold__toggle {
  display: flex; align-items: center; justify-content: space-between; width: 100%;
  border: 0; border-radius: var(--mm-radius-button); padding: 7px 6px;
  background: transparent; color: var(--mm-text-3); font: inherit; font-size: 13.5px; cursor: pointer;
  transition: background var(--mm-motion), color var(--mm-motion);
}
.mm-archfold__toggle:hover { background: var(--mm-hover); color: var(--mm-text); }
.mm-archfold__list { display: grid; gap: 8px; margin-top: 10px; }
.mm-archfold__row {
  display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;
  padding: 10px 14px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-card);
  background: var(--mm-panel);
}
.mm-archfold__left { display: flex; align-items: center; gap: 12px; min-width: 0; }
.mm-archfold__name { font-weight: 550; color: var(--mm-text-2); }
.mm-archfold__meta { font-size: 12.5px; color: var(--mm-text-3); }

/* ── 课纲扉页右上角「···」管理菜单 ── */
.mm-subhead__toprow { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.mm-subhead__morewrap { position: relative; flex: none; }
.mm-subhead__morebtn {
  display: inline-grid; place-items: center; width: 34px; height: 32px; padding: 0;
  border: 1px solid var(--mm-line-strong); border-radius: var(--mm-radius-button);
  background: var(--mm-panel); color: var(--mm-text-2); cursor: pointer;
  transition: background var(--mm-motion), border-color var(--mm-motion), color var(--mm-motion);
}
.mm-subhead__morebtn:hover, .mm-subhead__morebtn[aria-expanded="true"] {
  background: var(--mm-hover); border-color: var(--mm-text-3); color: var(--mm-text);
}
.mm-subhead__menu {
  position: absolute; right: 0; top: calc(100% + 6px); z-index: var(--mm-layer-popover);
  min-width: 196px; padding: 6px; border: 1px solid var(--mm-line-strong);
  border-radius: var(--mm-radius-panel); background: var(--mm-panel);
  box-shadow: 0 12px 32px rgb(0 0 0 / 16%);
}
.mm-subhead__menu button {
  display: flex; align-items: center; gap: 8px; width: 100%;
  border: 0; border-radius: var(--mm-radius-button); padding: 8px 10px;
  background: transparent; color: inherit; font: inherit; font-size: 13.5px; text-align: left; cursor: pointer;
}
.mm-subhead__menu button:hover:not(:disabled) { background: var(--mm-hover); }
.mm-subhead__menu button:disabled { opacity: .45; cursor: not-allowed; }
.mm-subhead__menu hr { border: 0; border-top: 1px solid var(--mm-line); margin: 5px 4px; }
.mm-subhead__menu .mm-subhead__danger { color: var(--mm-text-error); }
.mm-subhead__menu .mm-subhead__danger:hover:not(:disabled) { background: color-mix(in srgb, var(--mm-text-error) 10%, transparent); }

/* ── 全局底部撤销提示 Toast ── */
.mm-toast {
  position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: var(--mm-layer-hints);
  display: inline-flex; align-items: center; gap: 12px; max-width: min(520px, 92vw);
  padding: 10px 16px; border-radius: 99px;
  background: var(--mm-ink); color: var(--mm-panel);
  box-shadow: 0 12px 30px rgb(0 0 0 / 24%); font-size: 13.5px;
}
.mm-toast__undo {
  border: 0; border-radius: 99px; padding: 3px 10px;
  background: color-mix(in srgb, var(--mm-panel) 18%, transparent);
  color: inherit; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer;
}
.mm-toast__undo:hover { background: color-mix(in srgb, var(--mm-panel) 28%, transparent); }

/* ── 设置页：书库管理 & 存储 & 会话管理 ── */
.mm-storage { overflow-wrap: anywhere; }

/* ── 统一轻盈刷新图标按钮 ── */
.mm-refresh-btn {
  display: inline-grid; place-items: center; width: 30px; height: 30px; min-height: 30px; padding: 0;
  border-radius: 999px; color: var(--mm-text-2); flex: none;
}
.mm-refresh-btn:hover:not(:disabled) { color: var(--mm-text); }

/* ── 设置页：书库 Hero 卡、抽屉与书库清单 ── */
.mm-lib-hero {
  border: 1px solid var(--mm-line); border-radius: 14px; padding: 18px 20px 16px; margin-bottom: 20px;
  background: linear-gradient(135deg, color-mix(in srgb, var(--mm-brand) 5%, var(--mm-raise)), var(--mm-panel) 68%);
}
.mm-lib-hero--broken {
  border-color: color-mix(in srgb, var(--mm-learning) 40%, var(--mm-line));
  background: linear-gradient(135deg, color-mix(in srgb, var(--mm-learning) 10%, var(--mm-panel)), var(--mm-panel) 68%);
}
.mm-lib-hero__top { display: flex; align-items: flex-start; gap: 14px; }
.mm-lib-emblem {
  width: 42px; height: 42px; border-radius: 11px; flex: none; display: grid; place-items: center; margin-top: 2px;
  background: color-mix(in srgb, var(--mm-brand) 10%, var(--mm-panel));
  border: 1px solid color-mix(in srgb, var(--mm-brand) 25%, var(--mm-line));
  color: var(--mm-brand);
}
.mm-lib-hero--broken .mm-lib-emblem {
  background: color-mix(in srgb, var(--mm-learning) 12%, var(--mm-panel));
  border-color: color-mix(in srgb, var(--mm-learning) 32%, var(--mm-line));
  color: var(--mm-text-learning);
}
.mm-lib-hero__main { flex: 1; min-width: 0; }
.mm-lib-hero__kicker {
  display: inline-flex; align-items: center; gap: 7px; font-size: 12px; color: var(--mm-text-3); margin-bottom: 2px;
}
.mm-lib-dot { width: 6px; height: 6px; border-radius: 99px; background: var(--mm-done); display: inline-block; }
.mm-lib-hero--broken .mm-lib-dot { background: var(--mm-learning); }
.mm-lib-hero__titlerow { display: flex; align-items: center; gap: 8px; min-height: 32px; }
.mm-lib-hero__name {
  margin: 0; font-family: var(--mm-serif); font-size: var(--mm-fs-h2); line-height: var(--mm-lh-h2);
  font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.mm-lib-hero__editrow { display: flex; align-items: center; gap: 8px; width: 100%; max-width: 440px; }
.mm-lib-hero__editrow .mm-field { flex: 1; min-width: 0; height: 32px; font-family: var(--mm-serif); font-weight: 600; }
.mm-lib-hero__meta {
  margin-top: 4px; font-size: 12.5px; color: var(--mm-text-2);
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
}
.mm-lib-hero__sep { color: var(--mm-text-3); opacity: .6; }
.mm-lib-hero__pathbar {
  margin-top: 13px; padding: 7px 9px 7px 12px; border-radius: 9px;
  background: color-mix(in srgb, var(--mm-raise) 78%, var(--mm-panel));
  border: 1px solid var(--mm-line);
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
}
.mm-lib-hero__path {
  font-family: var(--mm-mono); font-size: 12px; color: var(--mm-text-2);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0;
}

.mm-lib-sechead {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 11px;
}
.mm-lib-sechead h2 { margin: 0; font-size: 14.5px; font-weight: 650; }
.mm-lib-sechead__ops { display: inline-flex; align-items: center; gap: 8px; }

.mm-lib-drawer {
  border: 1px solid color-mix(in srgb, var(--mm-brand) 28%, var(--mm-line));
  border-radius: 14px; background: color-mix(in srgb, var(--mm-brand) 4%, var(--mm-panel));
  padding: 15px 17px; margin-bottom: 14px; display: grid; gap: 12px;
}
.mm-lib-drawer__head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.mm-lib-drawer__head h3 { margin: 0; font-size: 14px; font-weight: 650; }
.mm-lib-field { display: grid; gap: 5px; }
.mm-lib-field label { font-size: 12.5px; font-weight: 500; color: var(--mm-text-2); }
.mm-lib-pathrow { display: flex; align-items: center; gap: 8px; }
.mm-lib-pathrow .mm-field { flex: 1; min-width: 0; }
.mm-lib-preview {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
  padding: 7px 10px; border-radius: 8px; background: var(--mm-raise); font-size: 12px; color: var(--mm-text-3);
}
.mm-lib-preview code { font-family: var(--mm-mono); color: var(--mm-text-2); word-break: break-all; }
.mm-lib-link {
  border: 0; padding: 0; background: transparent; color: var(--mm-brand);
  font: inherit; font-size: 12px; font-weight: 550; cursor: pointer;
}
.mm-lib-link:hover { text-decoration: underline; }
.mm-lib-probe {
  padding: 9px 12px; border-radius: 9px; font-size: 12.5px; border: 1px solid var(--mm-line);
  background: var(--mm-raise); color: var(--mm-text-2);
}
.mm-lib-probe--ok {
  border-color: color-mix(in srgb, var(--mm-done) 35%, transparent);
  background: color-mix(in srgb, var(--mm-done) 10%, var(--mm-panel));
  color: var(--mm-text-done);
}
.mm-lib-probe--warn {
  border-color: color-mix(in srgb, var(--mm-learning) 38%, transparent);
  background: color-mix(in srgb, var(--mm-learning) 10%, var(--mm-panel));
  color: var(--mm-text-learning);
}
.mm-lib-drawer__foot {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding-top: 2px;
}
.mm-lib-drawer__note { font-size: 12px; color: var(--mm-text-3); }
.mm-lib-drawer__btns { display: inline-flex; align-items: center; gap: 8px; }

.mm-lib-row {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center;
  gap: 12px; padding: 12px 15px; border-bottom: 1px solid var(--mm-line);
}
.mm-lib-row:last-child { border-bottom: 0; }
.mm-lib-row:hover { background: var(--mm-raise); }
.mm-lib-row--active { background: color-mix(in srgb, var(--mm-brand) 5%, var(--mm-panel)); }
.mm-lib-row__left { display: flex; align-items: center; gap: 11px; min-width: 0; }
.mm-lib-spine { width: 4px; height: 28px; border-radius: 99px; flex: none; background: var(--mm-fill); }
.mm-lib-row--active .mm-lib-spine { background: var(--mm-brand); }
.mm-lib-row--missing .mm-lib-spine { background: color-mix(in srgb, var(--mm-learning) 65%, transparent); }
.mm-lib-row__info { min-width: 0; flex: 1; }
.mm-lib-row__titleline { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.mm-lib-row__name { font-weight: 600; font-size: 14px; }
.mm-lib-row--missing .mm-lib-row__name { color: var(--mm-text-3); }
.mm-lib-row__path {
  margin-top: 2px; font-family: var(--mm-mono); font-size: 11.5px; color: var(--mm-text-3);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.mm-lib-row__ops { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.mm-lib-iconbtn {
  display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0;
  border: 0; border-radius: 7px; background: transparent; color: var(--mm-text-3); cursor: pointer;
}
.mm-lib-iconbtn:hover { background: var(--mm-hover); color: var(--mm-text); }
.mm-lib-iconbtn--danger:hover { background: color-mix(in srgb, var(--mm-text-error) 10%, transparent); color: var(--mm-text-error); }
.mm-ledger {
  padding: 18px 20px; border: 1px solid var(--mm-line); border-radius: 16px;
  background: var(--mm-raise); margin-bottom: 14px;
}
.mm-ledger__top {
  display: flex; align-items: baseline; justify-content: space-between;
  flex-wrap: wrap; gap: 10px; margin-bottom: 12px;
}
.mm-ledger__total { display: flex; align-items: baseline; gap: 8px; }
.mm-ledger__total strong { font-size: var(--mm-fs-h2); line-height: var(--mm-lh-h2); font-weight: 700; }
.mm-ledger__total span { font-size: 13px; color: var(--mm-text-3); }
.mm-ledger__subtotal { font-size: var(--mm-fs-lead); line-height: var(--mm-lh-lead); font-weight: 650; }
.mm-ledger__summary { font-size: 13px; color: var(--mm-text-2); }

.mm-segbar {
  display: flex; gap: 2px; height: 7px; border-radius: 99px; overflow: hidden;
  background: var(--mm-fill); margin-bottom: 12px;
}
.mm-segbar__piece { height: 100%; min-width: 3px; border-radius: 2px; transition: width 260ms ease; }
.mm-segbar__ref { background: color-mix(in srgb, var(--mm-learning) 78%, var(--mm-error)); }
.mm-segbar__lesson { background: var(--mm-brand); }
.mm-segbar__record { background: var(--mm-info); }
.mm-segbar__cache { background: color-mix(in srgb, var(--mm-text-3) 45%, var(--mm-fill)); }

.mm-seglegend { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.mm-seglegend__item { display: grid; gap: 2px; min-width: 0; }
.mm-seglegend__head { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--mm-text-3); }
.mm-segswatch { width: 8px; height: 8px; border-radius: 2px; flex: none; display: inline-block; }
.mm-seglegend__val { font-size: 13px; font-weight: 600; padding-left: 14px; }

.mm-reclaim {
  margin-bottom: 16px; padding: 12px 16px; border-radius: 14px;
  border: 1px solid color-mix(in srgb, var(--mm-brand) 28%, var(--mm-line));
  background: color-mix(in srgb, var(--mm-brand) 5%, var(--mm-panel));
}
.mm-reclaim__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.mm-reclaim__text { font-size: 13px; color: var(--mm-text-2); flex: 1 1 240px; }
.mm-reclaim__drawer { display: grid; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--mm-line); }
.mm-reclaim__row {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  padding: 8px 10px; border: 1px solid var(--mm-line); border-radius: 10px;
  background: var(--mm-panel); cursor: pointer;
}
.mm-reclaim__left { display: flex; align-items: flex-start; gap: 9px; min-width: 0; }
.mm-reclaim__left input { margin-top: 3px; accent-color: var(--mm-brand); }
.mm-reclaim__title { font-size: 13px; font-weight: 550; }
.mm-reclaim__desc { font-size: 12px; color: var(--mm-text-3); margin-top: 1px; }
.mm-reclaim__size { font-size: 12.5px; color: var(--mm-text-2); white-space: nowrap; }
.mm-reclaim__foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 2px; }
.mm-reclaim__hint { font-size: 12px; color: var(--mm-text-3); }

.mm-storage__bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.mm-storage__sort { width: auto; padding: 5px 10px; font-size: 13px; border-radius: 9px; }

.mm-storage-card { border: 1px solid var(--mm-line); border-radius: 14px; background: var(--mm-panel); overflow: hidden; }
.mm-spine { display: inline-block; width: 4px; height: 26px; border-radius: 99px; flex: none; background: var(--mm-brand); }
.mm-spine[data-palette="pine"] { background: #284b40; }
.mm-spine[data-palette="navy"] { background: #253852; }
.mm-spine[data-palette="ivory"] { background: #b46a49; }
.mm-spine[data-palette="terracotta"] { background: #8c4835; }
.mm-spine[data-palette="celadon"] { background: #4a786c; }
.mm-spine[data-palette="slate"] { background: #4b5661; }
.mm-spine[data-palette="plum"] { background: #663d54; }
.mm-spine[data-palette="noir"] { background: #36393c; }
.mm-spine[data-palette="sand"] { background: #9b8259; }

.mm-crow {
  display: grid; grid-template-columns: minmax(0, 1fr) 104px auto;
  align-items: center; gap: 12px; padding: 12px 15px; border-bottom: 1px solid var(--mm-line);
}
.mm-crow:last-child { border-bottom: 0; }
.mm-crow:hover { background: var(--mm-raise); }
.mm-crow__info { display: flex; align-items: center; gap: 11px; min-width: 0; }
.mm-crow__main { min-width: 0; flex: 1; }
.mm-crow__titleline { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.mm-crow__name { font-weight: 600; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-crow__meta { font-size: 12px; color: var(--mm-text-3); margin-top: 2px; }
.mm-crow__meter { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
.mm-crow__size { font-size: 13px; font-weight: 600; }
.mm-crow__bar { display: block; width: 80px; height: 4px; border-radius: 99px; background: var(--mm-fill); overflow: hidden; }
.mm-crow__bar i { display: block; height: 100%; border-radius: 99px; background: var(--mm-brand); opacity: .75; }
.mm-crow__ops { display: inline-flex; align-items: center; gap: 4px; flex: none; }

.mm-storage__op {
  border: 1px solid transparent; border-radius: var(--mm-radius-button); padding: 4px 8px;
  background: transparent; color: var(--mm-text-2); font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap;
}
.mm-storage__op:hover:not(:disabled) { background: var(--mm-hover); color: var(--mm-text); }
.mm-storage__op:disabled { opacity: .4; cursor: not-allowed; }
.mm-storage__op--primary { color: var(--mm-brand); font-weight: 550; }
.mm-storage__op--primary:hover:not(:disabled) { background: color-mix(in srgb, var(--mm-brand) 10%, transparent); }
.mm-storage__op--danger:hover:not(:disabled) { background: color-mix(in srgb, var(--mm-text-error) 10%, transparent); color: var(--mm-text-error); }

.mm-storage__drillhead { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.mm-storage__back {
  display: inline-flex; align-items: center; gap: 5px; border: 0; border-radius: var(--mm-radius-button);
  padding: 5px 9px 5px 5px; background: transparent; color: var(--mm-text-2); font: inherit; font-size: 13.5px; cursor: pointer;
}
.mm-storage__back:hover { background: var(--mm-hover); color: var(--mm-text); }
.mm-storage__drilltitle { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; min-width: 0; }
.mm-storage__drillname { font-family: var(--mm-serif); font-size: var(--mm-fs-lead); line-height: var(--mm-lh-lead); font-weight: 700; }
.mm-storage__drillops { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

.mm-fgroup { border: 1px solid var(--mm-line); border-radius: 14px; background: var(--mm-panel); margin-bottom: 10px; overflow: hidden; }
.mm-fgroup__head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%;
  border: 0; padding: 11px 15px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer;
}
.mm-fgroup__head:hover { background: var(--mm-raise); }
.mm-fgroup__left { display: flex; align-items: center; gap: 9px; min-width: 0; }
.mm-fgroup__arrow { color: var(--mm-text-3); width: 12px; flex: none; }
.mm-fgroup__title { font-weight: 600; font-size: 13.5px; }
.mm-fgroup__count { font-weight: 400; color: var(--mm-text-3); }
.mm-fgroup__sub { font-size: 12px; color: var(--mm-text-3); }
.mm-fgroup__size { font-size: 13px; font-weight: 600; flex: none; }
.mm-fgroup__body { border-top: 1px solid var(--mm-line); }

.mm-frow {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 9px 15px; border-bottom: 1px solid var(--mm-line); font-size: 13px;
}
.mm-frow:last-child { border-bottom: 0; }
.mm-frow:hover { background: var(--mm-raise); }
.mm-frow__main { min-width: 0; flex: 1; }
.mm-frow__name { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-weight: 500; }
.mm-frow__note { font-size: 12px; color: var(--mm-text-3); margin-top: 2px; }
.mm-frow__right { display: flex; align-items: center; gap: 8px; flex: none; }
.mm-frow__size { font-size: 12.5px; color: var(--mm-text-2); min-width: 64px; text-align: right; }
.mm-frow__lock { font-size: 12px; color: var(--mm-text-4); min-width: 44px; text-align: right; }
.mm-frow__confirm { display: inline-flex; align-items: center; gap: 4px; }

.mm-ftree__dir {
  display: flex; justify-content: space-between; gap: 12px; padding: 8px 15px;
  background: var(--mm-raise); border-bottom: 1px solid var(--mm-line); font-size: 12.5px; color: var(--mm-text-2);
}
.mm-ftree__row {
  display: flex; justify-content: space-between; align-items: center; gap: 12px;
  padding: 7px 15px 7px 26px; border-bottom: 1px solid var(--mm-line); font-size: 12.5px;
}
.mm-ftree__row:last-child { border-bottom: 0; }
.mm-ftree__path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-ftree__meta { display: inline-flex; align-items: center; gap: 12px; flex: none; }
.mm-ftree__date { font-size: 12px; color: var(--mm-text-4); }

/* ── 会话管理页 ── */
.mm-sess-banner {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding: 14px 16px; border: 1px solid var(--mm-line); border-radius: 14px;
  background: var(--mm-raise); margin-bottom: 12px;
}
.mm-sess-banner__stats { display: grid; gap: 2px; }
.mm-sess-banner__stats strong { font-size: 14px; }
.mm-sess-banner__stats span { font-size: 12.5px; color: var(--mm-text-3); }
.mm-host-cap {
  padding: 8px 12px; margin-bottom: 14px; border-radius: 10px;
  border: 1px dashed var(--mm-line-strong); background: var(--mm-raise);
  font-size: 12.5px; color: var(--mm-text-2);
}
.mm-srow {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 11px 15px; border-bottom: 1px solid var(--mm-line);
}
.mm-srow:last-child { border-bottom: 0; }
.mm-srow:hover { background: var(--mm-raise); }
.mm-srow--orphan { background: color-mix(in srgb, var(--mm-learning) 6%, var(--mm-panel)); }
.mm-srow__main { min-width: 0; flex: 1; }
.mm-srow__title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13.5px; font-weight: 550; }
.mm-srow__sub { display: flex; gap: 6px; flex-wrap: wrap; font-size: 12px; color: var(--mm-text-3); margin-top: 2px; }

/* ── 彻底删除课程弹窗 ── */
.mm-del-dialog {
  margin: auto; padding: 0; width: min(460px, 92vw);
  border: 1px solid var(--mm-line-strong); border-radius: 18px;
  background: var(--mm-panel); color: var(--mm-text);
  box-shadow: 0 20px 56px rgb(0 0 0 / 26%);
}
.mm-del-dialog::backdrop { background: rgb(14 18 26 / 42%); }
.mm-del-dialog__box { padding: 22px 24px; }
.mm-del-dialog__title { margin: 0 0 8px; font-size: var(--mm-fs-lead); line-height: var(--mm-lh-lead); font-weight: 650; }
.mm-del-dialog__desc { margin: 0 0 14px; font-size: 13.5px; color: var(--mm-text-2); line-height: 1.6; }
.mm-del-dialog__summary {
  display: grid; gap: 5px; padding: 11px 13px; margin-bottom: 14px;
  border: 1px solid var(--mm-line); border-radius: 11px; background: var(--mm-raise); font-size: 13px;
}
.mm-del-dialog__summary div { display: flex; justify-content: space-between; color: var(--mm-text-2); }
.mm-del-dialog__summary strong { color: var(--mm-text); font-weight: 600; }
.mm-del-dialog__type { display: grid; gap: 6px; margin-bottom: 14px; font-size: 13px; color: var(--mm-text-2); }
.mm-del-dialog__input { padding: 8px 11px; }
.mm-del-dialog__foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.mm-del-dialog__ops { display: inline-flex; align-items: center; gap: 8px; }
.mm-btn--danger {
  border-color: color-mix(in srgb, var(--mm-text-error) 45%, transparent);
  background: var(--mm-text-error); color: var(--mm-panel); font-weight: 550;
}
.mm-btn--danger:hover:not(:disabled) { opacity: .9; }
.mm-btn--danger-ghost {
  border-color: color-mix(in srgb, var(--mm-text-error) 35%, transparent);
  background: color-mix(in srgb, var(--mm-text-error) 8%, transparent);
  color: var(--mm-text-error);
}
.mm-btn--danger-ghost:hover:not(:disabled) { background: color-mix(in srgb, var(--mm-text-error) 15%, transparent); }

/* ── 书库页眉与课程包导入/导出弹窗 ── */
.mm-storage__headrow { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.mm-storage__headrow h1 { margin: 0; }
.mm-blank-eyebrow { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.mm-blank-import-link {
  border: 0; padding: 2px 4px; background: transparent; color: var(--mm-text-3);
  font: inherit; font-size: 13px; cursor: pointer; text-decoration: none;
  transition: color var(--mm-motion);
}
.mm-blank-import-link:hover:not(:disabled) { color: var(--mm-brand); }
.mm-blank-import-link:disabled { opacity: .45; cursor: not-allowed; }
.mm-blank-book--drop { outline: 2px dashed var(--mm-brand); outline-offset: 4px; }

.mm-pkg-dialog { width: min(500px, 92vw); }
.mm-pkg-modes { display: grid; gap: 8px; margin-bottom: 14px; }
.mm-pkg-mode {
  display: grid; gap: 3px; width: 100%; padding: 11px 13px; text-align: left;
  border: 1px solid var(--mm-line-strong); border-radius: 12px;
  background: var(--mm-panel); color: inherit; font: inherit; cursor: pointer;
  transition: border-color var(--mm-motion), background var(--mm-motion);
}
.mm-pkg-mode:hover:not(:disabled) { background: var(--mm-raise); }
.mm-pkg-mode[aria-checked="true"] {
  border-color: var(--mm-brand);
  background: color-mix(in srgb, var(--mm-brand) 7%, var(--mm-panel));
}
.mm-pkg-mode__title { font-size: 13.5px; font-weight: 600; }
.mm-pkg-mode__desc { font-size: 12.5px; color: var(--mm-text-3); line-height: 1.5; }
.mm-pkg-check {
  display: flex; align-items: flex-start; gap: 9px; padding: 10px 12px; margin-bottom: 14px;
  border: 1px solid var(--mm-line); border-radius: 11px; background: var(--mm-raise);
  font-size: 13px; cursor: pointer;
}
.mm-pkg-check input { margin-top: 3px; accent-color: var(--mm-brand); }
.mm-pkg-check strong { display: block; font-weight: 550; }
.mm-pkg-check__hint { display: block; margin-top: 2px; font-size: 12px; color: var(--mm-text-3); }
.mm-pkg-footnote { font-size: 12px; color: var(--mm-text-3); font-family: var(--mm-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }

.mm-pkg-drop {
  margin-bottom: 14px; border: 1px dashed var(--mm-line-strong); border-radius: 12px;
  background: var(--mm-raise); transition: border-color var(--mm-motion), background var(--mm-motion);
}
.mm-pkg-drop--active {
  border-color: var(--mm-brand);
  background: color-mix(in srgb, var(--mm-brand) 8%, var(--mm-panel));
}
.mm-pkg-drop__btn {
  display: grid; justify-items: center; gap: 4px; width: 100%; padding: 20px 14px;
  border: 0; background: transparent; color: var(--mm-text-2); font: inherit; font-size: 13.5px; cursor: pointer;
}
.mm-pkg-drop__btn:hover:not(:disabled) { color: var(--mm-text); }
.mm-pkg-drop__sub { font-size: 12px; color: var(--mm-text-3); }
.mm-pkg-drop__picked {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px;
}
.mm-pkg-drop__file { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 13px; }
.mm-pkg-drop__name { font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.mm-pkg-preview__head { align-items: center; padding-bottom: 6px; margin-bottom: 2px; border-bottom: 1px solid var(--mm-line); }
.mm-pkg-conflict {
  display: grid; gap: 8px; padding: 11px 13px; margin-bottom: 14px;
  border: 1px solid color-mix(in srgb, var(--mm-learning) 36%, var(--mm-line));
  border-radius: 11px; background: color-mix(in srgb, var(--mm-learning) 6%, var(--mm-panel));
  font-size: 13px;
}
.mm-pkg-conflict__head { font-weight: 550; color: var(--mm-text); }
.mm-pkg-conflict__opt { display: flex; align-items: center; gap: 8px; cursor: pointer; color: var(--mm-text-2); }
.mm-pkg-conflict__opt input { accent-color: var(--mm-brand); }
.mm-pkg-conflict__slug { display: grid; gap: 5px; padding-left: 22px; font-size: 12.5px; color: var(--mm-text-2); }
.mm-pkg-conflict__warn { font-size: 12px; color: var(--mm-text-error); }

/* ── 自定义封面弹窗与 3:4.25 裁切器 ── */
.mm-ce-dialog { width: min(680px, 94vw); }
.mm-ce-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; margin-bottom: 14px; }
.mm-ce-head .mm-del-dialog__desc { margin-bottom: 0; max-width: 42ch; }
.mm-ce-layout { display: grid; grid-template-columns: 204px minmax(0, 1fr); gap: 22px; align-items: start; margin-bottom: 14px; }
.mm-ce-stage { display: grid; gap: 8px; }
.mm-ce-previewwrap, .mm-ce-cropwrap { display: grid; gap: 8px; }
.mm-ce-stage__hint { font-size: 12px; color: var(--mm-text-3); text-align: center; line-height: 1.45; }
.mm-ce-cropbox { cursor: grab; touch-action: none; user-select: none; }
.mm-ce-cropbox:active { cursor: grabbing; }
.mm-ce-cropimg {
  position: absolute; transform: translate(-50%, -50%); max-width: none;
  user-select: none; pointer-events: none; display: block;
}
.mm-ce-controls { display: grid; gap: 14px; min-width: 0; }
.mm-ce-section { display: grid; gap: 7px; }
.mm-ce-label { font-size: 12.5px; font-weight: 600; color: var(--mm-text-2); }
.mm-ce-palettes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.mm-ce-swatch {
  display: flex; align-items: center; gap: 7px; padding: 6px 8px;
  border: 1px solid var(--mm-line); border-radius: 9px;
  background: var(--mm-panel); color: var(--mm-text-2); font: inherit; font-size: 12.5px; cursor: pointer;
  transition: border-color var(--mm-motion), background var(--mm-motion), color var(--mm-motion);
}
.mm-ce-swatch:hover:not(:disabled) { background: var(--mm-raise); color: var(--mm-text); }
.mm-ce-swatch[aria-pressed="true"] {
  border-color: var(--mm-brand); color: var(--mm-text); font-weight: 550;
  background: color-mix(in srgb, var(--mm-brand) 8%, var(--mm-panel));
}
.mm-ce-swatch__dot { width: 15px; height: 15px; border-radius: 50%; flex: none; border: 2px solid transparent; }
.mm-ce-swatch__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-ce-templates { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.mm-ce-tpl {
  padding: 6px 8px; border: 1px solid var(--mm-line); border-radius: 8px;
  background: var(--mm-panel); color: var(--mm-text-2); font: inherit; font-size: 12.5px; cursor: pointer; text-align: center;
  transition: border-color var(--mm-motion), background var(--mm-motion), color var(--mm-motion);
}
.mm-ce-tpl:hover:not(:disabled) { background: var(--mm-raise); color: var(--mm-text); }
.mm-ce-tpl[aria-pressed="true"] {
  border-color: var(--mm-brand); color: var(--mm-brand); font-weight: 600;
  background: color-mix(in srgb, var(--mm-brand) 8%, var(--mm-panel));
}
.mm-ce-motif { margin-bottom: 0; }
.mm-ce-zoom { display: grid; gap: 6px; padding: 10px 12px; border: 1px solid var(--mm-line); border-radius: 11px; background: var(--mm-raise); }
.mm-ce-zoom__head { display: flex; align-items: center; justify-content: space-between; }
.mm-ce-zoom__row { display: flex; align-items: center; gap: 10px; }
.mm-ce-slider { flex: 1; accent-color: var(--mm-brand); }
.mm-ce-warn {
  margin: 0; padding: 8px 11px; border-radius: 9px; font-size: 12.5px; line-height: 1.5;
  border: 1px solid color-mix(in srgb, var(--mm-learning) 38%, var(--mm-line));
  background: color-mix(in srgb, var(--mm-learning) 8%, var(--mm-panel)); color: var(--mm-text-2);
}

/* ── 全局与本课答疑偏好区 ── */
.mm-qaset--course { margin-top: 28px; padding-top: 24px; border-top: 1px solid var(--mm-line); }
.mm-qaset__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 6px; }
.mm-qaset__titlewrap { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mm-qaset__titlewrap .mm-block__title { margin: 0; }
.mm-qaset__card { display: grid; gap: 6px; }
.mm-qaset__label { font-size: 13.5px; font-weight: 600; color: var(--mm-text); }
.mm-qaset__name { max-width: 260px; }
.mm-qaset__foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 14px; }
.mm-qaset__ops, .mm-qaset__confirm { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* ── 模型用量账本与课纲底部汇总条 ── */
.mm-crow--clickable { cursor: pointer; }
.mm-urow {
  display: flex; align-items: center; justify-content: space-between; gap: 14px;
  padding: 11px 15px; border-bottom: 1px solid var(--mm-line);
}
.mm-urow:last-child { border-bottom: 0; }
.mm-urow:hover { background: var(--mm-raise); }
.mm-urow__main { min-width: 0; flex: 1; }
.mm-urow__title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mm-urow__name { font-size: 13.5px; font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-urow__meta { font-size: 12px; color: var(--mm-text-3); margin-top: 3px; }
.mm-urow__right { display: flex; align-items: baseline; gap: 4px; flex: none; }
.mm-urow__tokens { font-size: 13.5px; font-weight: 600; }
.mm-urow__unit { font-size: 12px; color: var(--mm-text-3); }
.mm-ubadge {
  display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 99px;
  font-size: 11.5px; font-weight: 550; line-height: 1.5; flex: none;
  border: 1px solid var(--mm-line); background: var(--mm-raise); color: var(--mm-text-2);
}
.mm-ubadge--main {
  border-color: color-mix(in srgb, var(--mm-brand) 34%, var(--mm-line));
  background: color-mix(in srgb, var(--mm-brand) 10%, var(--mm-panel));
  color: var(--mm-brand);
}
.mm-ubadge--supp {
  border-color: color-mix(in srgb, var(--mm-info) 36%, var(--mm-line));
  background: color-mix(in srgb, var(--mm-info) 10%, var(--mm-panel));
  color: var(--mm-text-info);
}
.mm-ubadge--rev {
  border-color: color-mix(in srgb, var(--mm-learning) 38%, var(--mm-line));
  background: color-mix(in srgb, var(--mm-learning) 10%, var(--mm-panel));
  color: var(--mm-text-learning);
}
.mm-ubadge--dialog {
  border-color: var(--mm-line-strong);
  background: var(--mm-raise);
  color: var(--mm-text-2);
}
.mm-usage-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  margin-top: 22px; padding: 11px 15px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-panel);
  background: var(--mm-raise); font-size: 13px; color: var(--mm-text-2);
}
.mm-usage-foot__info { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.mm-usage-foot__info strong { font-weight: 600; color: var(--mm-text); }
.mm-usage-foot__parts { font-size: 12.5px; color: var(--mm-text-3); }
.mm-usage-foot__btn {
  border: 0; border-radius: var(--mm-radius-button); padding: 4px 8px;
  background: transparent; color: var(--mm-brand); font: inherit; font-size: 13px; font-weight: 550;
  cursor: pointer; white-space: nowrap;
}
.mm-usage-foot__btn:hover { background: color-mix(in srgb, var(--mm-brand) 10%, transparent); }

/* ── 问题修复：一体化对话输入盒 ── */
.mm-repair { overflow-wrap: anywhere; }
.mm-repair-composer {
  display: flex; flex-direction: column; overflow: hidden;
  border: 1px solid var(--mm-line-strong); border-radius: 16px;
  background: var(--mm-panel);
  transition: border-color var(--mm-motion), box-shadow var(--mm-motion), background var(--mm-motion);
}
.mm-repair-composer:focus-within {
  border-color: var(--mm-brand);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--mm-brand) 14%, transparent);
}
.mm-repair-composer--drag {
  border-color: var(--mm-brand); border-style: dashed;
  background: color-mix(in srgb, var(--mm-brand) 6%, var(--mm-panel));
}
.mm-repair-composer__input {
  width: 100%; min-height: 120px; max-height: 260px; resize: none;
  border: 0; outline: none; background: transparent; color: var(--mm-text);
  font: inherit; font-size: 14.5px; line-height: 1.65;
  padding: 15px 17px 10px; box-sizing: border-box;
}
.mm-repair-composer__input::placeholder { color: var(--mm-text-3); }
.mm-repair-tray { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 4px 16px 12px; }
.mm-repair-thumb {
  position: relative; width: 72px; height: 72px; border-radius: 10px;
  border: 1px solid var(--mm-line); overflow: hidden; background: var(--mm-raise); flex: none;
}
.mm-repair-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.mm-repair-thumb__rm {
  position: absolute; top: 4px; right: 4px; width: 20px; height: 20px; padding: 0;
  border: 0; border-radius: 50%; background: var(--mm-ink); color: var(--mm-panel);
  display: grid; place-items: center; cursor: pointer; opacity: .82;
}
.mm-repair-thumb__rm:hover { opacity: 1; }
.mm-repair-file {
  display: inline-flex; align-items: center; gap: 6px; max-width: 220px;
  padding: 6px 9px; border-radius: 10px; border: 1px solid var(--mm-line);
  background: var(--mm-raise); font-size: 12.5px; color: var(--mm-text-2);
}
.mm-repair-file__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-repair-file__rm {
  border: 0; padding: 2px; background: transparent; color: var(--mm-text-3);
  display: inline-grid; place-items: center; cursor: pointer;
}
.mm-repair-file__rm:hover { color: var(--mm-text-error); }
.mm-repair-composer__bar {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
  padding: 8px 12px 10px 14px; border-top: 1px solid var(--mm-line);
  background: color-mix(in srgb, var(--mm-raise) 58%, var(--mm-panel));
}
.mm-repair-composer__left, .mm-repair-composer__right { display: flex; align-items: center; gap: 8px; }
.mm-repair-attach {
  display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: var(--mm-radius-button);
  padding: 6px 10px; background: transparent; color: var(--mm-text-2); font: inherit; font-size: 13px; cursor: pointer;
}
.mm-repair-attach:hover:not(:disabled) { background: var(--mm-hover); color: var(--mm-text); }
.mm-repair-attach:disabled { opacity: .45; cursor: not-allowed; }
.mm-repair-count { font-size: 12px; color: var(--mm-text-3); }
.mm-repair-kbd { font-size: 12px; color: var(--mm-text-3); }
.mm-repair-send {
  display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: 10px;
  padding: 7px 14px; background: var(--mm-brand); color: var(--mm-panel);
  font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
  transition: opacity var(--mm-motion);
}
.mm-repair-send:hover:not(:disabled) { opacity: .9; }
.mm-repair-send:disabled { opacity: .42; cursor: not-allowed; }
.mm-repair-foot { margin: 10px 0 0; font-size: 12px; color: var(--mm-text-3); }
.mm-repair-handoff {
  margin-top: 14px; padding: 14px 16px; border-radius: 13px;
  border: 1px solid color-mix(in srgb, var(--mm-brand) 32%, var(--mm-line));
  background: color-mix(in srgb, var(--mm-brand) 7%, var(--mm-panel));
  display: grid; gap: 6px;
}
.mm-repair-handoff strong { font-size: 13.5px; color: var(--mm-text); }
.mm-repair-handoff p { margin: 0; font-size: 13px; color: var(--mm-text-2); line-height: 1.55; }
.mm-repair-handoff__ops { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
.mm-question > .mm-repair-preview { flex: 0 1 auto; max-height: 42%; overflow: auto; padding: 8px 12px; }
.mm-repair-preview pre { white-space: pre-wrap; overflow-wrap: anywhere; background: var(--mm-fill); padding: 6px; }
.mm-repair-session > .mm-askbody { height: clamp(320px, 58vh, 720px); }
.mm-repair-session__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.mm-repair-session__head .mm-settings__hint { margin: 0; }
.mm-saves .mm-lib-row { flex-wrap: wrap; gap: 12px; }
.mm-saves .mm-lib-row__left { flex: 1 1 210px; }
.mm-saves .mm-lib-row__ops { margin-left: auto; gap: 8px; }
.mm-saves .mm-lib-row__name, .mm-save-confirm { overflow-wrap: anywhere; }
.mm-saves .mm-settings__hint { margin: 5px 0; }
.mm-saves .mm-storage-card { margin: 16px 0; }
.mm-saves .mm-save-confirm { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; margin: 16px 0; }
.mm-save-confirm > input { min-width: 0; border: 1px solid var(--mm-line); border-radius: 8px; padding: 9px 12px; color: var(--mm-text); background: var(--mm-panel); font: inherit; }
.mm-save-confirm input[type=checkbox] { accent-color: var(--mm-brand); }
.mm-save-actions { display: flex; justify-content: flex-end; gap: 8px; }
`;
