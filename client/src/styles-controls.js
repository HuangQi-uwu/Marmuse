export const CONTROLS_CSS = `
.mm-field, .mm-profile select {
  box-sizing: border-box; min-width: 0; width: 100%; padding: 9px 11px; font: inherit;
  color: var(--mm-text); background: var(--mm-panel); border: 1px solid var(--mm-line-strong); border-radius: var(--mm-radius-control);
  transition: border-color var(--mm-motion), box-shadow var(--mm-motion), background var(--mm-motion);
}
.mm-field:focus, .mm-profile select:focus, .mm-ta:focus, .mm-input:focus {
  outline: none; border-color: var(--mm-brand);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--mm-brand) 14%, transparent);
}
.mm-field { resize: none; }
:where(.mm-settings, .mm-review, .mm-editor) .mm-field { background: transparent; color: inherit; border-color: var(--mm-line); }
.mm-profile .mm-field { background: var(--mm-panel); color: var(--mm-text); border-color: var(--mm-line-strong); }
.mm-fold__head {
  display: flex; align-items: center; gap: var(--mm-space-sm); width: 100%;
  padding: 5px 7px; border: 0; border-radius: 7px;
  background: transparent; color: var(--mm-text-2); font: inherit; font-size: 14px; cursor: pointer;
  transition: background var(--mm-motion), color var(--mm-motion);
}
.mm-fold__head:hover { background: var(--mm-hover); color: var(--mm-text); }
.mm-fold__count { margin-left: auto; color: var(--mm-text-4); font-size: 13px; }
.mm-fold__body { padding: 2px 8px 8px; }
.mm-chip {
  display: inline-flex; align-items: center; gap: var(--mm-space-xs); padding: 2px 8px;
  border: 1px solid var(--mm-line); border-radius: 99px;
  background: color-mix(in srgb, var(--mm-raise) 82%, var(--mm-panel)); color: var(--mm-text-2); font-size: 12.5px; white-space: nowrap;
}
.mm-chip--已学完 { color: var(--mm-text-done); border-color: color-mix(in srgb, var(--mm-done) 38%, transparent); background: color-mix(in srgb, var(--mm-done) 8%, var(--mm-panel)); }
.mm-chip--学习中 { color: var(--mm-text-learning); border-color: color-mix(in srgb, var(--mm-learning) 38%, transparent); background: color-mix(in srgb, var(--mm-learning) 8%, var(--mm-panel)); }
.mm-chip--未开始 { color: var(--mm-text-4); }
.mm-chip--kind { border-style: solid; background: transparent; border-color: var(--mm-line); }
.mm-chip--warn { color: var(--mm-text-learning); border-color: color-mix(in srgb, var(--mm-learning) 42%, transparent); background: color-mix(in srgb, var(--mm-learning) 8%, var(--mm-panel)); }
.mm-chip--info { color: var(--mm-text-info); border-color: color-mix(in srgb, var(--mm-info) 42%, transparent); background: color-mix(in srgb, var(--mm-info) 8%, var(--mm-panel)); }
.mm-chip--btn { cursor: pointer; font: inherit; font-size: 13px; transition: border-color var(--mm-motion), background var(--mm-motion), color var(--mm-motion); }
.mm-chip--btn:hover:not(:disabled) { border-color: var(--mm-brand); background: var(--mm-raise); color: var(--mm-text); }
.mm-chip--btn:disabled { opacity: .6; cursor: progress; }
.mm-ta {
  width: 100%; padding: 9px 11px; border: 1px solid var(--mm-line-strong); border-radius: var(--mm-radius-control);
  background: var(--mm-panel); color: var(--mm-text); font: inherit; font-size: var(--mm-fs-body); resize: vertical;
  transition: border-color var(--mm-motion), box-shadow var(--mm-motion), background var(--mm-motion);
}
.mm-btn {
  display: inline-flex; align-items: center; gap: 5px; padding: var(--mm-space-xs) 11px;
  min-height: var(--mm-control-height);
  border: 1px solid var(--mm-line-strong); border-radius: var(--mm-radius-button);
  background: var(--mm-panel); color: var(--mm-text); font: inherit; font-size: 13.5px; cursor: pointer;
  box-shadow: 0 1px 2px rgb(0 0 0 / 3%);
  transition: background var(--mm-motion), border-color var(--mm-motion), color var(--mm-motion), box-shadow var(--mm-motion), transform 90ms ease;
}
.mm-btn:where(:enabled:not(.mm-btn--primary)):hover { background: var(--mm-hover); border-color: color-mix(in srgb, var(--mm-text-3) 45%, var(--mm-line)); }
.mm-btn[disabled] { opacity: .5; cursor: not-allowed; box-shadow: none; }
.mm-btn--primary {
  background: var(--mm-brand); border-color: transparent; color: var(--mm-paper); font-weight: 550;
  box-shadow: 0 1px 3px color-mix(in srgb, var(--mm-brand) 28%, transparent);
}
.mm-btn--ghost { background: transparent; border-color: transparent; color: var(--mm-text-3); box-shadow: none; }
.mm-btn--ghost:where(:enabled):hover { background: var(--mm-hover); border-color: transparent; color: var(--mm-text); }
.mm-btnrow { display: flex; align-items: center; gap: var(--mm-space-md); margin-top: 8px; flex-wrap: wrap; }
.mm-empty { padding: 28px 14px; text-align: center; color: var(--mm-text-4); font-size: var(--mm-fs-body); }
.mm-input {
  width: 100%; padding: 7px 10px; border: 1px solid var(--mm-line-strong); border-radius: var(--mm-radius-control);
  background: var(--mm-panel); color: var(--mm-text); font: inherit; font-size: var(--mm-fs-body);
  transition: border-color var(--mm-motion), box-shadow var(--mm-motion);
}
.mm-glossary-search { display: flex; align-items: center; gap: var(--mm-space-xs); flex: none; padding: 9px 10px; border-bottom: 1px solid var(--mm-line); background: color-mix(in srgb, var(--mm-raise) 55%, var(--mm-panel)); }
.mm-glossary-search__input {
  flex: 1; min-width: 0; padding: 6px 9px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-button);
  background: var(--mm-panel); color: var(--mm-text); font: inherit; font-size: 13.5px;
  transition: border-color var(--mm-motion), box-shadow var(--mm-motion);
}
.mm-glossary-search__input:focus { outline: none; border-color: var(--mm-brand); box-shadow: 0 0 0 3px color-mix(in srgb, var(--mm-brand) 14%, transparent); }
.mm-glossary-search__clear { min-height: var(--mm-control-compact); padding: 2px 6px; font-size: 14px; }
.mm-note {
  display: flex; gap: 10px; margin: 16px 0; padding: 11px 15px; border-radius: var(--mm-radius-card);
  border: 1px solid var(--mm-line); border-left: 3px solid var(--mm-line-strong);
  background: var(--mm-raise); font-size: var(--mm-fs-body);
}
.mm-note > div { flex: 1; min-width: 0; }
.mm-note--warn {
  border-color: color-mix(in srgb, var(--mm-learning) 34%, var(--mm-line));
  border-left-color: var(--mm-learning);
  background: color-mix(in srgb, var(--mm-learning) 8%, var(--mm-panel));
}
.mm-note--brand {
  border-color: color-mix(in srgb, var(--mm-brand) 30%, var(--mm-line));
  border-left-color: var(--mm-brand);
  background: color-mix(in srgb, var(--mm-brand) 6%, var(--mm-panel));
}
.mm-note b { display: block; margin-bottom: 2px; }
.mm-btn--primary:enabled:hover { background: color-mix(in srgb, var(--mm-brand) 88%, #000); }
.mm-btn--danger { color: var(--mm-text-error); }
.mm-btn[aria-busy="true"] { cursor: progress; }
.mm-btn:enabled:active { transform: translateY(0.5px); box-shadow: inset 0 0 0 1px var(--mm-line-strong); }
.mm-btn > svg, .mm-settings__close svg { display: block; flex: none; }
`;
