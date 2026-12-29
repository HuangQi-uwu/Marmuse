export const PROFILE_CSS = `
.mm-preferences { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 310px), 1fr)); gap: var(--mm-space-xl); margin: 18px 0; }
.mm-preference { min-width: 0; padding: 14px 16px; background: var(--mm-panel); border: 1px solid var(--mm-line); border-radius: var(--mm-radius-panel); }
.mm-preference__header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
.mm-preference__header strong { color: var(--mm-text); font-size: var(--mm-fs-body); }
.mm-preference__header .mm-meta { line-height: 1.55; overflow-wrap: anywhere; }
.mm-preferences .mm-btnrow { flex-wrap: wrap; gap: 5px; }
.mm-preferences [aria-pressed="true"] { color: var(--mm-text-info); border-color: var(--mm-brand); background: var(--mm-raise); }
.mm-profile { overflow-wrap: anywhere; }
.mm-profile .mm-btnrow { flex-wrap: wrap; margin-bottom: 16px; }
.mm-switcher { display: flex; flex-wrap: wrap; gap: var(--mm-space-sm); margin: 12px 0 22px; padding: 4px; border-bottom: 1px solid var(--mm-line); }
.mm-switcher .mm-btn { border: 0; background: transparent; border-radius: 6px 6px 0 0; padding: 8px 14px; color: var(--mm-text-2); }
.mm-switcher .mm-btn:hover { background: var(--mm-hover); }
.mm-switcher [aria-pressed="true"] { background: var(--mm-raise); box-shadow: inset 0 -2px var(--mm-brand); color: var(--mm-text); font-weight: 600; }
.mm-profile-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 4px; }
.mm-profile .mm-profile-head h1 { margin: 0; }
.mm-profile-banner { margin: 0 0 14px; padding: 9px 13px; border-radius: 10px; font-size: 13.5px; line-height: 1.5; border: 1px solid var(--mm-line); }
.mm-profile-banner--error { color: var(--mm-text-error); border-color: color-mix(in srgb, var(--mm-text-error) 35%, var(--mm-line)); background: color-mix(in srgb, var(--mm-text-error) 7%, var(--mm-panel)); }
.mm-profile-banner--ok { color: var(--mm-text-2); background: var(--mm-raise); }
.mm-profile-list { overflow: hidden; }
.mm-profile-field { padding: 14px 18px; display: grid; gap: 6px; }
.mm-profile-field__head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.mm-profile-field__head label { font-weight: 500; font-size: 14px; color: var(--mm-text); }
.mm-profile-field__expand { padding: 2px 8px; font-size: 12.5px; color: var(--mm-text-3); }
.mm-profile-field__input { padding: 8px 11px; min-height: 36px; }
.mm-profile-conflict { margin: 0 0 14px; padding: 12px 14px; border: 1px solid var(--mm-line-strong); border-radius: 12px; background: var(--mm-raise); font-size: 13.5px; }
.mm-profile-conflict p { margin: 6px 0 0; color: var(--mm-text-2); white-space: pre-wrap; }
.mm-profile-footer { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; padding-top: 4px; }
.mm-profile-footer__state { font-size: 13px; color: var(--mm-text-3); }
.mm-profile-footer__actions { display: flex; align-items: center; gap: 8px; }
.mm-memory-controls { margin-bottom: 16px; }
.mm-memory-scope { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.mm-memory-select { padding: 6px 10px; border-radius: 10px; font-size: 13.5px; max-width: 220px; }
.mm-memory-status { display: flex; align-items: center; gap: 8px; }
.mm-memory-pill { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 99px; font-size: 12px; line-height: 1.4; font-weight: 500; background: var(--mm-raise); color: var(--mm-text-2); border: 1px solid var(--mm-line); }
.mm-memory-pill[data-tone="accent"] { color: var(--mm-brand); border-color: color-mix(in srgb, var(--mm-brand) 40%, var(--mm-line)); background: color-mix(in srgb, var(--mm-brand) 9%, var(--mm-panel)); }
.mm-memory-pill[data-tone="ok"] { color: var(--mm-text-info); border-color: color-mix(in srgb, var(--mm-brand) 30%, var(--mm-line)); background: color-mix(in srgb, var(--mm-brand) 7%, var(--mm-panel)); }
.mm-memory-pill[data-tone="warn"] { color: var(--mm-text-2); background: var(--mm-fill); }
.mm-memory-editor { display: grid; gap: 10px; padding: 14px 16px; margin-bottom: 16px; border: 1px solid color-mix(in srgb, var(--mm-brand) 38%, var(--mm-line)); border-radius: 14px; background: var(--mm-raise); }
.mm-memory-editor__head { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 6px; }
.mm-memory-editor__head strong { font-size: 14px; font-weight: 600; }
.mm-memory-editor__sub { font-size: 12.5px; color: var(--mm-text-3); }
.mm-memory-editor__row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.mm-memory-editor__topic { flex: 1 1 200px; min-width: 0; padding: 7px 11px; }
.mm-memory-editor__kind { flex: none; background: var(--mm-panel); border: 1px solid var(--mm-line); }
.mm-memory-editor__text { min-height: 76px; }
.mm-memory-editor__foot { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
.mm-memory-editor__pin { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--mm-text-2); cursor: pointer; }
.mm-memory-editor__actions { display: flex; align-items: center; gap: 8px; }
.mm-memory-empty { padding: 26px 20px; text-align: center; border: 1px dashed var(--mm-line-strong); border-radius: 16px; background: var(--mm-raise); }
.mm-memory-empty__title { margin: 0 0 6px; font-weight: 600; color: var(--mm-text); }
.mm-memory-empty__desc { margin: 0 0 14px; font-size: 13.5px; color: var(--mm-text-3); }
.mm-memory-list { display: grid; gap: 10px; }
.mm-memory-card { padding: 14px 16px; border: 1px solid var(--mm-line); border-radius: 14px; background: var(--mm-panel); transition: border-color 140ms ease; }
.mm-memory-card:hover { border-color: var(--mm-line-strong); }
.mm-memory-card[data-pinned="true"] { border-color: color-mix(in srgb, var(--mm-brand) 42%, var(--mm-line)); background: color-mix(in srgb, var(--mm-brand) 3%, var(--mm-panel)); }
.mm-memory-card .mm-memory-editor { margin: 0; padding: 0; border: 0; background: transparent; }
.mm-memory-card__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 6px; }
.mm-memory-card__title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.mm-memory-card .mm-memory-card__title h3 { margin: 0; font-size: 14.5px; font-weight: 600; color: var(--mm-text); }
.mm-memory-card__ops { display: inline-flex; align-items: center; gap: 2px; flex: none; }
.mm-memory-op { padding: 5px 7px; border-radius: 8px; color: var(--mm-text-3); }
.mm-memory-op:hover { color: var(--mm-text); background: var(--mm-hover); }
.mm-memory-op[aria-pressed="true"] { color: var(--mm-brand); background: color-mix(in srgb, var(--mm-brand) 10%, transparent); }
.mm-memory-op--danger:hover { color: var(--mm-text-error); }
.mm-memory-card__text { margin: 0 0 8px; color: var(--mm-text); white-space: pre-wrap; line-height: 1.65; }
.mm-memory-card__foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.mm-memory-card__meta { font-size: 12.5px; color: var(--mm-text-3); }
.mm-memory-card__details { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--mm-line); font-size: 13px; }
.mm-memory-card__details summary { cursor: pointer; color: var(--mm-text-3); font-size: 12.5px; }
.mm-memory-evidence { margin-top: 8px; }
.mm-memory-evidence blockquote { margin: 4px 0 0; padding: 4px 10px; border-left: 2px solid var(--mm-line-strong); color: var(--mm-text-2); white-space: pre-wrap; font-size: 13px; }
.mm-memory-confirm { margin-top: 10px; padding: 10px 12px; border-radius: 10px; background: var(--mm-raise); border: 1px solid var(--mm-line-strong); display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; font-size: 13px; color: var(--mm-text-2); }
.mm-memory-confirm__actions { display: flex; align-items: center; gap: 6px; }
.mm-memory-archive { margin-top: 18px; padding: 10px 14px; border: 1px solid var(--mm-line); border-radius: 12px; background: var(--mm-raise); }
.mm-memory-archive summary { cursor: pointer; font-size: 13.5px; color: var(--mm-text-2); font-weight: 500; }
.mm-memory-archive__list { display: grid; gap: 10px; margin-top: 10px; }
.mm-memory-archive__item { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding-top: 10px; border-top: 1px solid var(--mm-line); }
.mm-memory-archive__info { min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.mm-memory-archive__info strong { font-size: 13.5px; font-weight: 500; }
.mm-memory-archive__info p { flex-basis: 100%; margin: 2px 0 0; font-size: 13px; color: var(--mm-text-3); white-space: pre-wrap; }
.mm-memory-archive__ops { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.mm-railbar--right { overflow-y: auto; scrollbar-width: thin; }
.mm-railbar--right .mm-rail { flex-shrink: 0; }
.mm-switcher ~ [hidden] { display: none; }
.mm-version { display: grid; gap: var(--mm-space-sm); padding: 12px 0; border-top: 1px solid var(--mm-line); }
.mm-proof[open] { width: min(1160px,96vw); padding: 0; display: flex; flex-direction: column; max-height: 90vh; }
.mm-proof__bar { display: flex; align-items: center; flex-wrap: wrap; gap: var(--mm-space-md); padding: 12px 18px; border-bottom: 1px solid var(--mm-line); }
.mm-proof__layout { display: grid; grid-template-columns: minmax(0,1fr) minmax(255px,28%); min-height: 0; }
.mm-proof__reader, .mm-proof aside { overflow: auto; padding: 16px 22px; min-width: 0; }
.mm-proof__reader { container-type: inline-size; }
.mm-proof__reader h2 { margin: 1.25em 0 .5em; font-size: 1.25em; }
.mm-proof__reader h2:first-child { margin-top: 0; }
.mm-proof__reader h3 { margin: .75em 0; }
.mm-proof__reader :is(ins,del) { border-radius: 3px; padding: 1px 2px; }
.mm-proof aside { background: var(--mm-panel); display: flex; flex-direction: column; gap: 14px; }
.mm-proof aside > * { flex: none; }
.mm-proof aside textarea { height: 110px; }
.mm-proof__warning { padding: 12px; border-radius: var(--mm-radius-control); color: var(--mm-text); background: var(--mm-hl-yellow); margin-block: 10px; }
.mm-proof__change { padding: 10px 0 18px; border-bottom: 1px solid var(--mm-line); scroll-margin: 14px; }
.mm-proof__change[data-current="true"] h3 { color: var(--mm-text-link); }
.mm-proof__pair { display: grid; gap: 10px; margin: 8px 0 14px; }
.mm-proof__pair > div { min-width: 0; border-radius: var(--mm-radius-control); padding: 12px; }
.mm-proof__old,.mm-proof del { background: var(--mm-hl-pink); }
.mm-proof__new,.mm-proof ins { background: var(--mm-hl-green); }
.mm-proof__mark { background: var(--mm-hl-yellow); }
.mm-proof__question { display: grid; gap: var(--mm-space-sm); }
.mm-proof__question small { color: var(--mm-text-2); }
.mm-proof .mm-prose p { color: var(--mm-text); text-indent: 0; white-space: normal; }
@container (min-width: 560px) { .mm-proof__pair:has(> :nth-child(2)) { grid-template-columns: repeat(2,minmax(0,1fr)); } }
@media (max-width: 760px) {
  .mm-proof__layout { display: block; overflow: auto; }
  .mm-proof__reader, .mm-proof aside { overflow: visible; padding: 14px; }
}
.mm-revision { line-height: 1.6; font-size: var(--mm-fs-body); }
.mm-revision__head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--mm-space-sm); margin-bottom: 14px; }
.mm-revision__head .mm-btn { background: transparent; border-color: transparent; color: var(--mm-text-link); }
.mm-revision__modes { display: grid; grid-template-columns: 1fr 1fr; padding: 3px; background: var(--mm-fill); border-radius: 9px; }
.mm-revision__modes .mm-btn { justify-content: center; background: transparent; border-color: transparent; padding: 7px 2px; color: var(--mm-text-2); white-space: normal; }
.mm-revision__modes [aria-pressed="true"] { background: var(--mm-panel); color: var(--mm-text); border-color: var(--mm-line); font-weight: 600; }
.mm-revision__count, .mm-revision__hint { color: var(--mm-text-4); font-size: 14px; }
.mm-revision__hint { text-align: center; margin-top: 6px; }
.mm-revision .mm-revision__note { font-weight: 600; margin-top: 8px; }
.mm-revision__note textarea { display: block; margin-top: 6px; font-weight: 400; }
.mm-revision__submit { justify-content: center; width: 100%; margin-top: 10px; min-height: 36px; }
.mm-revision__submit:enabled:hover { background: var(--mm-brand); filter: brightness(1.1); }
.mm-revision__submit:disabled { background: var(--mm-fill); border-color: var(--mm-line); color: var(--mm-text-4); opacity: 1; }
.mm-revision summary { list-style: none; }
.mm-revision summary::after { content: ''; float: right; margin: 6px 4px; width: 6px; height: 6px; border: solid var(--mm-text-4); border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); }
.mm-revision details[open] > summary::after { transform: translateY(3px) rotate(225deg); }
.mm-revision h2 { margin: 0; font-size: 1.1em; }
.mm-revision p { white-space: pre-wrap; color: var(--mm-text-2); }
.mm-revision summary { cursor: pointer; font-weight: 600; }
.mm-revision details, .mm-revision blockquote { margin: 12px 0; padding: 10px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-control); }
.mm-revision blockquote { white-space: pre-wrap; border-left: 3px solid var(--mm-brand); }
.mm-revision label { padding: 6px 0; }
.mm-revision input { margin-right: 6px; }
.mm-revision pre:not(.mm-code pre) { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 40vh; overflow-y: auto; font-size: .92em; background: var(--mm-raise); padding: 8px; }
.mm-revision__status[data-phase="failed"] {
  padding: 12px 13px; border-radius: var(--mm-radius-control);
  border: 1px solid color-mix(in srgb, var(--mm-error) 35%, var(--mm-line));
  border-left: 3px solid var(--mm-error);
  background: color-mix(in srgb, var(--mm-error) 5%, var(--mm-panel));
}
.mm-revision__status[data-phase="failed"] > strong { color: var(--mm-text-error); }
.mm-revision__status[data-phase="failed"] > p { margin: 6px 0 0; }
.mm-revision__safe { color: var(--mm-text-4); font-size: 13px; }
.mm-revision .mm-btnrow { margin-top: 12px; }
.mm-revision [role="alert"] { border-left: 3px solid var(--mm-brand); padding-left: 10px; }
`;
