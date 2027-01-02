export const INTERACTIVE_CSS = `
.mm-interactive { margin: 1em 0; min-width: 0; }
.mm-interactive button { background: var(--mm-pane); color: var(--mm-text-link); padding: 5px 10px; border: 1px solid var(--mm-line); border-radius: 6px; cursor: pointer; font: inherit; font-size: 13px; }
.mm-interactive__slot iframe { display: block; width: 100%; border: 0; }
`;

export const INTERACTIVE_DOCUMENT_CSS = `
/* 仅在组件的独立文档中生效。作者的无层样式自然优先。 */
@layer marmuse {
  * { box-sizing: border-box; }
  :root {
    color-scheme: var(--mm-color-scheme, light);
    --mm-ink: #263634;
    --mm-paper: #fff;
    --mm-accent: #12756c;
    --mm-line: color-mix(in srgb, var(--mm-ink) 22%, transparent);
    --mm-secondary: light-dark(#a74c1c, #ffb67f);
    --mm-grid: color-mix(in srgb, var(--mm-ink) 16%, transparent);
    --mm-soft: color-mix(in srgb, var(--mm-accent) 10%, transparent);
  }
  body { margin: 0; display: flow-root; overflow-wrap: anywhere; color: var(--mm-ink); font-variant-numeric: tabular-nums; }
  canvas, svg, img, input, select, textarea, button { max-width: 100%; }
  button, input, select, textarea { font: inherit; color: inherit; accent-color: var(--mm-accent); }
  button, select, textarea, input:where(:not([type]), [type=text], [type=number]) {
    border: 1px solid var(--mm-line); border-radius: .32em; padding: .22em .62em; background: transparent;
  }
  button, select, input[type=range] { cursor: pointer; }
  button:enabled:hover, button[aria-pressed=true] { color: var(--mm-accent); background: var(--mm-soft); border-color: currentColor; }
  :focus-visible { outline: 2px solid var(--mm-accent); outline-offset: 2px; }
  :disabled { cursor: default; opacity: .55; }
  code, pre { font-family: var(--mm-mono, monospace); }
  pre { white-space: pre-wrap; }
  math { font-size: 1.12em; }
  .mm-plot { display: block; width: 100%; margin: 0 auto .75em; }
  svg.mm-plot text:not([fill]) { fill: currentColor; }
  .mm-axis, .mm-grid, .mm-curve { fill: none; stroke: currentColor; vector-effect: non-scaling-stroke; }
  .mm-grid { stroke: var(--mm-grid); }
  .mm-curve { stroke: var(--mm-accent); stroke-width: 2; stroke-linejoin: round; }
  .mm-point { fill: var(--mm-accent); }
  .mm-controls, .mm-controls label, .mm-result { display: flex; align-items: center; flex-wrap: wrap; gap: .55em; }
  .mm-controls { padding: .72em 0; border-block: 1px solid var(--mm-line); font-size: .94em; }
  .mm-controls label { flex: 1 1 11em; min-width: 0; }
  .mm-controls input[type=range] { flex: 1; min-width: 5em; }
  .mm-result { margin-top: .65em; align-items: baseline; gap: .4em 1em; }
  .mm-result output, output.mm-result { color: var(--mm-accent); font-weight: 600; }
  .mm-result > :not(output) { flex: 1 1 16em; }
  @media (max-width: 480px) {
    :is(div, form, section, fieldset):has(> :is(button, select, input)) { flex-wrap: wrap; }
    button, label, output { min-width: 0; max-width: 100%; white-space: normal; }
    .mm-controls label { flex-basis: 100%; }
  }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition-duration: 0s !important; animation-duration: .01ms !important; animation-iteration-count: 1 !important; }
}
`;
