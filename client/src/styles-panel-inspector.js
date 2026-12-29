export const PANEL_INSPECTOR_CSS = `/* ── 右栏检查器（题目与表单控件） ───────────────────────────────────────── */
.mm-right { display: flex; flex-direction: column; min-width: 0; min-height: 0; border-left: 1px solid var(--mm-line); background: var(--mm-panel); }
.mm-inspector { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.mm-right__body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; overflow-wrap: anywhere; padding: 12px; }
.mm-right__body[data-view="问答"] { display: flex; flex-direction: column; overflow: hidden; }

.mm-q { padding: 13px 0; border-top: 1px solid var(--mm-line); scroll-margin-top: 10px; }
.mm-q:first-child { border-top: 0; }
.mm-q__ask { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 7px; margin-bottom: 10px; }
.mm-q__no {
  flex: none; padding: 1px 6px; border-radius: 5px; background: var(--mm-raise);
  font-family: var(--mm-mono); font-size: 12px; font-weight: 600; color: var(--mm-text-3);
}
.mm-q__kind { padding: 0 5px; border: 0; background: transparent; color: var(--mm-text-3); }
.mm-q__text { flex: 1 100%; min-width: 0; }
.mm-q__text p { margin: 0 0 5px; white-space: pre-line; }
.mm-q__text p:last-child { margin-bottom: 0; }
.mm-q__opts { display: grid; gap: 7px; }
.mm-opt {
  display: flex; align-items: flex-start; gap: 10px; width: 100%; padding: 9px 11px;
  border: 1px solid var(--mm-line); border-radius: var(--mm-radius-control); background: var(--mm-panel);
  color: inherit; font: inherit; font-size: var(--mm-fs-body); text-align: left; cursor: pointer;
  transition: border-color var(--mm-motion), background var(--mm-motion), box-shadow var(--mm-motion);
}
.mm-opt > span:last-child { flex: 1; min-width: 0; }
.mm-opt:hover {
  border-color: color-mix(in srgb, var(--mm-brand) 48%, var(--mm-line));
  background: color-mix(in srgb, var(--mm-brand) 4%, var(--mm-panel));
}
.mm-opt__l {
  flex: none; display: inline-grid; place-items: center; width: 22px; height: 22px; margin-top: 1px;
  border-radius: 6px; border: 1px solid var(--mm-line); background: var(--mm-raise);
  font-family: var(--mm-mono); font-size: 12px; font-weight: 600; color: var(--mm-text-3);
  transition: border-color var(--mm-motion), background var(--mm-motion), color var(--mm-motion);
}
.mm-opt:hover .mm-opt__l { border-color: color-mix(in srgb, var(--mm-brand) 45%, var(--mm-line)); color: var(--mm-brand); }
.mm-opt[data-state="right"] { border-color: var(--mm-done); background: color-mix(in srgb, var(--mm-done) 10%, var(--mm-panel)); }
.mm-opt[data-state="right"] .mm-opt__l { background: var(--mm-done); border-color: var(--mm-done); color: var(--mm-paper); }
.mm-opt[data-state="wrong"] { border-color: var(--mm-error); background: color-mix(in srgb, var(--mm-error) 10%, var(--mm-panel)); }
.mm-opt[data-state="wrong"] .mm-opt__l { background: var(--mm-error); border-color: var(--mm-error); color: var(--mm-paper); }
.mm-opt[data-state="answer"] { border-color: color-mix(in srgb, var(--mm-done) 55%, var(--mm-line)); }
.mm-why {
  margin-top: 10px; padding: 10px 13px; border-radius: var(--mm-radius-control);
  font-size: var(--mm-fs-body); line-height: var(--mm-lh-body);
  background: color-mix(in srgb, var(--mm-done) 6%, var(--mm-panel));
  border: 1px solid var(--mm-line); border-left: 3px solid var(--mm-done);
}
.mm-why[data-right="false"] {
  border-color: color-mix(in srgb, var(--mm-error) 35%, var(--mm-line));
  border-left-color: var(--mm-error);
  background: color-mix(in srgb, var(--mm-error) 6%, var(--mm-panel));
}
.mm-why > b { display: block; margin-bottom: 6px; }
.mm-why p { margin: 0 0 6px; white-space: pre-line; color: var(--mm-text-2); }
.mm-why p:last-of-type { margin-bottom: 0; }
.mm-why .mm-meta { margin-top: 8px; color: var(--mm-text-4); font-size: 13px; }
.mm-q__note { margin: 6px 0 0; padding: 6px 9px; border-radius: var(--mm-radius-control); font-size: 13.5px; color: var(--mm-text-2); background: color-mix(in srgb, var(--mm-learning) 10%, transparent); border: 1px solid color-mix(in srgb, var(--mm-learning) 40%, transparent); }
.mm-q__note[data-tone="info"] { color: var(--mm-text-4); background: var(--mm-fill); border-color: var(--mm-line); }
.mm-q__foot { display: flex; align-items: center; justify-content: flex-end; gap: var(--mm-space-sm); margin-top: 8px; }
.mm-q__askbtn { font-size: 13px; padding: 3px 10px; }

.mm-self[data-rating="答对了"] { --mm-rating: var(--mm-done); color: var(--mm-text-done); }
.mm-self[data-rating="答了一半"] { --mm-rating: var(--mm-learning); color: var(--mm-text-learning); }
.mm-self[data-rating="没答上"] { --mm-rating: var(--mm-error); color: var(--mm-text-error); }
.mm-self {
  padding: 4px 10px; background: var(--mm-panel);
  border-color: color-mix(in srgb, var(--mm-rating) 38%, var(--mm-line));
}
.mm-self:hover { background: color-mix(in srgb, var(--mm-rating) 8%, var(--mm-panel)); }
.mm-self[aria-pressed="true"] {
  border-color: var(--mm-rating); box-shadow: inset 0 0 0 1px var(--mm-rating);
  background: color-mix(in srgb, var(--mm-rating) 15%, var(--mm-panel)); font-weight: 600;
}
.mm-ref {
  margin-top: 10px; padding: 11px 13px; border-radius: var(--mm-radius-control);
  background: var(--mm-raise); border: 1px solid var(--mm-line); border-left: 3px solid var(--mm-brand);
  font-size: var(--mm-fs-body); line-height: var(--mm-lh-body);
}
.mm-ref h4 { margin: 0 0 6px; font-size: 13px; color: var(--mm-text-4); letter-spacing: .04em; }
.mm-ref p { margin: 0 0 6px; white-space: pre-line; color: var(--mm-text-2); }
.mm-ref p:last-child { margin-bottom: 0; }
.mm-q-list { margin: 4px 0 6px; padding-left: 1.35em; color: var(--mm-text-2); }
.mm-q-list:last-child { margin-bottom: 0; }
.mm-q-list li { margin: 3px 0; }
.mm-q-list li:first-child { margin-top: 0; }
.mm-q-list li:last-child { margin-bottom: 0; }
.mm-q__text .mm-q-list { color: inherit; }
.mm-q-code {
  margin: 6px 0; padding: 8px 10px; border-radius: var(--mm-radius-control);
  background: var(--mm-raise); border: 1px solid var(--mm-line);
  font-family: var(--mm-mono); font-size: 0.9em; line-height: 1.5;
  overflow-x: auto; overflow-y: hidden; white-space: pre;
}
.mm-q-code:last-child { margin-bottom: 0; }
.mm-q__text code, .mm-opt code, .mm-why code, .mm-ref code {
  font-family: var(--mm-mono); font-size: 0.92em; padding: 1px 4px;
  border-radius: 3px; background: color-mix(in srgb, var(--mm-line) 45%, transparent);
}
.mm-q-code code { padding: 0; background: transparent; font-size: 1em; }
.mm-why strong, .mm-ref strong, .mm-q__text strong { font-weight: 600; color: var(--mm-text); }
.mm-meta { color: var(--mm-text-4); font-size: 13px; }

`;
