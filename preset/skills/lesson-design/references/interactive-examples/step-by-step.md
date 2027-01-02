# 分步推演 · 重复值的二分查找

## 教学意图

在非降序数组里寻找第一个不小于目标值的下标。遇到相等时尝试直接返回，找出会漏掉的候选位置。再换成所有元素都小于目标值的情形，追踪半开区间如何收缩到数组末端。

## 完整示例

```html
<style>
  .lb-root {
    --lb-ink: var(--mm-ink, #1f2937);
    --lb-paper: var(--mm-paper, #ffffff);
    --lb-soft: var(--mm-soft, #f1f5f9);
    --lb-line: var(--mm-line, #cbd5e1);
    --lb-line-strong: #7c8a9b;
    --lb-accent: var(--mm-accent, #2563eb);
    --lb-second: var(--mm-secondary, #b45309);
    --lb-muted: var(--mm-text-2, #5b6779);
    --lb-ok: #15803d;
    --lb-bad: #b91c1c;
    --lb-on: #ffffff;
    --lb-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
    color: var(--lb-ink);
    font-family: inherit;
    font-size: 0.9375rem;
    line-height: 1.55;
    margin: 0;
    max-width: 100%;
    min-width: 0;
    container-type: inline-size;
    container-name: lb;
  }

  .lb-root *,
  .lb-root *::before,
  .lb-root *::after {
    box-sizing: border-box;
  }

  .lb-root [hidden] {
    display: none !important;
  }

  .lb-root button {
    font: inherit;
    color: inherit;
    margin: 0;
  }

  .lb-root button:focus-visible {
    outline: 2px solid var(--lb-accent);
    outline-offset: 2px;
  }

  .lb-code {
    font-family: var(--lb-mono);
    font-size: 0.92em;
    white-space: nowrap;
  }

  .lb-var {
    font-family: Georgia, "Times New Roman", serif;
    font-style: italic;
    font-size: 1.04em;
  }

  .lb-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 8px 12px;
  }

  .lb-heading {
    min-width: 0;
  }

  .lb-root .lb-kicker {
    margin: 0 0 2px;
    color: var(--lb-muted);
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1.4;
    letter-spacing: 0.04em;
  }

  .lb-root .lb-title {
    margin: 0;
    color: var(--lb-ink);
    font-size: 1.08rem;
    font-weight: 700;
    line-height: 1.35;
  }

  .lb-target {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    min-height: 34px;
    padding: 2px 4px 2px 10px;
    border: 1px solid var(--lb-line-strong);
    border-radius: 999px;
    background: var(--lb-paper);
  }

  .lb-target-label {
    margin-right: 2px;
    color: var(--lb-muted);
    font-size: 0.78rem;
    line-height: 1.2;
    white-space: nowrap;
  }

  .lb-arrow {
    -webkit-appearance: none;
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 27px;
    height: 27px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 50%;
    background: transparent;
    color: var(--lb-ink);
    font-size: 1.08rem;
    line-height: 1;
    cursor: pointer;
  }

  .lb-arrow:hover:not(:disabled) {
    border-color: var(--lb-line);
    background: var(--lb-soft);
  }

  .lb-arrow:disabled {
    opacity: 0.32;
    cursor: not-allowed;
  }

  .lb-tval {
    display: inline-block;
    min-width: 1.25em;
    padding: 0 2px;
    color: var(--lb-ink);
    font-family: var(--lb-mono);
    font-size: 0.95rem;
    font-weight: 700;
    line-height: 1.2;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  .lb-root .lb-def {
    margin: 8px 0 10px;
    color: var(--lb-muted);
    font-size: 0.82rem;
    line-height: 1.58;
  }

  .lb-root .lb-def .lb-code {
    color: var(--lb-ink);
  }

  .lb-presets {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    margin-bottom: 10px;
  }

  .lb-presets-label {
    color: var(--lb-muted);
    font-size: 0.78rem;
    line-height: 1.4;
    white-space: nowrap;
  }

  .lb-preset-list {
    display: grid;
    flex: 1 1 250px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    min-width: 0;
  }

  .lb-preset {
    -webkit-appearance: none;
    appearance: none;
    display: flex;
    align-items: baseline;
    justify-content: center;
    gap: 5px;
    min-width: 0;
    padding: 5px 6px;
    border: 1px solid var(--lb-line-strong);
    border-radius: 8px;
    background: var(--lb-paper);
    color: var(--lb-ink);
    line-height: 1.35;
    white-space: nowrap;
    cursor: pointer;
    transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
  }

  .lb-preset:hover {
    border-color: var(--lb-accent);
  }

  .lb-preset b {
    font-family: var(--lb-mono);
    font-size: 0.8rem;
    font-weight: 700;
  }

  .lb-preset span {
    color: var(--lb-muted);
    font-size: 0.75rem;
  }

  .lb-preset[aria-pressed="true"] {
    border-color: var(--lb-accent);
    background: var(--lb-accent);
    color: var(--lb-on);
  }

  .lb-preset[aria-pressed="true"] span {
    color: var(--lb-on);
    opacity: 0.92;
  }

  .lb-stage {
    padding: 10px 12px;
    border: 1px solid var(--lb-line);
    border-radius: 12px;
    background: var(--lb-paper);
  }

  .lb-state {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px 6px;
    min-height: 24px;
    margin-bottom: 4px;
  }

  .lb-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 4px;
    padding: 1px 7px;
    border-radius: 6px;
    background: var(--lb-soft);
    color: var(--lb-ink);
    font-family: var(--lb-mono);
    font-size: 0.75rem;
    line-height: 1.55;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .lb-chip-key {
    color: var(--lb-muted);
    font-weight: 400;
  }

  .lb-chip b {
    color: var(--lb-accent);
    font-weight: 700;
  }

  .lb-track {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 5px;
    align-items: stretch;
    margin: 4px 0 8px;
  }

  .lb-col {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 3px;
    min-width: 0;
  }

  .lb-flag {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 19px;
  }

  .lb-flag-pill {
    display: inline-block;
    max-width: 100%;
    padding: 0 5px;
    border-radius: 999px;
    font-family: var(--lb-mono);
    font-size: 0.65rem;
    font-weight: 700;
    line-height: 1.65;
    white-space: nowrap;
  }

  .lb-col.is-mid .lb-flag-pill {
    background: var(--lb-accent);
    color: var(--lb-on);
  }

  .lb-col.is-answer .lb-flag-pill {
    background: var(--lb-ok);
    color: var(--lb-on);
  }

  .lb-index {
    display: block;
    color: var(--lb-muted);
    font-family: var(--lb-mono);
    font-size: 0.68rem;
    line-height: 1.25;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  .lb-cell {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 44px;
    border: 1.5px solid var(--lb-line);
    border-radius: 8px;
    background: var(--lb-paper);
    color: var(--lb-muted);
    font-family: var(--lb-mono);
    font-size: 1.08rem;
    font-weight: 700;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;
  }

  .lb-col.is-low .lb-cell,
  .lb-col.is-high .lb-cell {
    border-style: dashed;
    border-color: var(--lb-line);
    background: transparent;
    color: var(--lb-muted);
  }

  .lb-col.is-low .lb-value,
  .lb-col.is-high .lb-value {
    text-decoration: line-through;
    text-decoration-thickness: 1px;
    opacity: 0.72;
  }

  .lb-col.is-in .lb-cell {
    border-color: var(--lb-line);
    border-color: color-mix(in srgb, var(--lb-ink) 30%, var(--lb-line));
    background: var(--lb-paper);
    color: var(--lb-ink);
  }

  .lb-col.is-cand .lb-cell {
    border-style: solid;
    border-color: var(--lb-accent);
    border-color: color-mix(in srgb, var(--lb-accent) 55%, var(--lb-line));
    background: var(--lb-paper);
    background: color-mix(in srgb, var(--lb-accent) 7%, var(--lb-paper));
    color: var(--lb-ink);
  }

  .lb-col.is-cand .lb-value {
    text-decoration: none;
    opacity: 1;
  }

  .lb-col.is-mid .lb-cell {
    border-style: solid;
    border-width: 2px;
    border-color: var(--lb-accent);
    background: var(--lb-paper);
    background: color-mix(in srgb, var(--lb-accent) 13%, var(--lb-paper));
    color: var(--lb-ink);
  }

  .lb-col.is-mid.is-low .lb-cell {
    color: var(--lb-muted);
  }

  .lb-col.is-answer .lb-cell {
    border-style: solid;
    border-width: 2px;
    border-color: var(--lb-ok);
    background: var(--lb-paper);
    background: color-mix(in srgb, var(--lb-ok) 12%, var(--lb-paper));
    color: var(--lb-ink);
  }

  .lb-col.is-answer .lb-value {
    text-decoration: none;
    opacity: 1;
  }

  .lb-tag {
    display: flex;
    align-items: flex-start;
    justify-content: center;
    min-height: 15px;
    color: var(--lb-muted);
    font-family: var(--lb-mono);
    font-size: 0.66rem;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
  }

  .lb-col.is-low .lb-tag {
    color: var(--lb-second);
    font-weight: 500;
  }

  .lb-col.is-high .lb-tag {
    color: var(--lb-accent);
  }

  .lb-col.is-cand .lb-tag {
    color: var(--lb-accent);
    font-weight: 700;
  }

  .lb-col.is-answer .lb-tag {
    color: var(--lb-ok);
  }

  .lb-root .lb-legend {
    margin: 0;
    color: var(--lb-muted);
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .lb-board {
    margin-top: 12px;
  }

  .lb-prompt {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
    margin-bottom: 8px;
  }

  .lb-step {
    flex: 0 0 auto;
    display: inline-block;
    padding: 1px 8px;
    border-radius: 999px;
    background: var(--lb-soft);
    color: var(--lb-muted);
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1.6;
    white-space: nowrap;
  }

  .lb-root .lb-question {
    flex: 1 1 220px;
    margin: 0;
    color: var(--lb-ink);
    font-size: 0.92rem;
    font-weight: 600;
    line-height: 1.55;
  }

  .lb-options {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }

  .lb-opt {
    -webkit-appearance: none;
    appearance: none;
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 40px;
    padding: 8px 11px;
    border: 1px solid var(--lb-line-strong);
    border-radius: 9px;
    background: var(--lb-paper);
    color: var(--lb-ink);
    font-size: 0.875rem;
    line-height: 1.45;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.15s ease, background-color 0.15s ease;
  }

  .lb-opt:hover:not([aria-disabled="true"]) {
    border-color: var(--lb-accent);
    background: var(--lb-paper);
    background: color-mix(in srgb, var(--lb-accent) 5%, var(--lb-paper));
  }

  .lb-opt:active:not([aria-disabled="true"]) {
    background: var(--lb-soft);
  }

  .lb-opt[aria-disabled="true"] {
    cursor: default;
  }

  .lb-opt.is-wrong {
    border-color: var(--lb-bad);
    background: var(--lb-paper);
    background: color-mix(in srgb, var(--lb-bad) 7%, var(--lb-paper));
  }

  .lb-opt.is-wrong .lb-opt-text {
    opacity: 0.72;
  }

  .lb-opt-text {
    flex: 1 1 auto;
    min-width: 0;
  }

  .lb-opt-mark {
    flex: 0 0 auto;
    color: var(--lb-bad);
    font-family: var(--lb-mono);
    font-size: 1rem;
    font-weight: 700;
    line-height: 1;
  }

  .lb-feedback {
    margin-top: 8px;
    padding: 9px 11px 9px 12px;
    border-left: 3px solid var(--lb-line);
    border-radius: 0 8px 8px 0;
    background: var(--lb-soft);
    color: var(--lb-ink);
    font-size: 0.84rem;
    line-height: 1.58;
  }

  .lb-feedback[data-kind="ok"] {
    border-left-color: var(--lb-ok);
    background: var(--lb-paper);
    background: color-mix(in srgb, var(--lb-ok) 9%, var(--lb-paper));
  }

  .lb-feedback[data-kind="bad"] {
    border-left-color: var(--lb-bad);
    background: var(--lb-paper);
    background: color-mix(in srgb, var(--lb-bad) 8%, var(--lb-paper));
  }

  .lb-root .lb-fb-title {
    margin: 0 0 2px;
    color: var(--lb-ink);
    font-size: 0.82rem;
    font-weight: 700;
    line-height: 1.45;
  }

  .lb-root .lb-fb-text {
    margin: 0;
  }

  .lb-review-actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 8px;
  }

  .lb-btn {
    -webkit-appearance: none;
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 36px;
    padding: 7px 14px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
    font-size: 0.84rem;
    font-weight: 600;
    line-height: 1.3;
    cursor: pointer;
  }

  .lb-btn-primary {
    border-color: var(--lb-accent);
    background: var(--lb-accent);
    color: var(--lb-on);
  }

  .lb-btn-primary:hover {
    opacity: 0.9;
  }

  .lb-result {
    margin-top: 2px;
    padding: 11px 12px 12px;
    border: 1px solid var(--lb-line);
    border-left: 3px solid var(--lb-accent);
    border-radius: 8px;
    background: var(--lb-paper);
  }

  .lb-result-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 5px 9px;
  }

  .lb-result-label {
    color: var(--lb-muted);
    font-size: 0.78rem;
    font-weight: 600;
    letter-spacing: 0.04em;
  }

  .lb-result-value {
    color: var(--lb-accent);
    font-family: var(--lb-mono);
    font-size: 1.9rem;
    font-weight: 700;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
  }

  .lb-result-eq {
    padding: 1px 7px;
    border-radius: 6px;
    background: var(--lb-soft);
    color: var(--lb-muted);
    font-family: var(--lb-mono);
    font-size: 0.75rem;
    line-height: 1.5;
    white-space: nowrap;
  }

  .lb-root .lb-result-text {
    margin: 7px 0 0;
    color: var(--lb-ink);
    font-size: 0.88rem;
    line-height: 1.62;
  }

  .lb-root .lb-result-note {
    margin: 7px 0 0;
    padding-top: 7px;
    border-top: 1px dashed var(--lb-line);
    color: var(--lb-muted);
    font-size: 0.82rem;
    line-height: 1.58;
  }

  .lb-result-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    margin-top: 10px;
  }

  .lb-log {
    margin-top: 12px;
    padding-top: 9px;
    border-top: 1px solid var(--lb-line);
  }

  .lb-log-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 22px;
    margin-bottom: 4px;
  }

  .lb-log-title {
    color: var(--lb-ink);
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.4;
    letter-spacing: 0.02em;
  }

  .lb-textbtn {
    -webkit-appearance: none;
    appearance: none;
    padding: 2px 4px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: var(--lb-accent);
    font-size: 0.76rem;
    line-height: 1.4;
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .lb-log-list {
    display: grid;
    gap: 5px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .lb-log-item {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 8px;
    background: var(--lb-soft);
  }

  .lb-log-no {
    flex: 0 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 19px;
    height: 19px;
    margin-top: 1px;
    border: 1px solid var(--lb-line);
    border-radius: 50%;
    background: var(--lb-paper);
    color: var(--lb-muted);
    font-family: var(--lb-mono);
    font-size: 0.65rem;
    line-height: 1;
  }

  .lb-log-main {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .lb-log-cmp {
    color: var(--lb-ink);
    font-family: var(--lb-mono);
    font-size: 0.74rem;
    font-weight: 600;
    line-height: 1.5;
  }

  .lb-log-why {
    color: var(--lb-muted);
    font-size: 0.75rem;
    line-height: 1.45;
  }

  .lb-log-update {
    flex: 0 0 auto;
    align-self: center;
    padding: 2px 6px;
    border: 1px solid var(--lb-line);
    border-radius: 6px;
    font-family: var(--lb-mono);
    font-size: 0.71rem;
    font-weight: 700;
    line-height: 1.4;
    white-space: nowrap;
  }

  .lb-log-update.is-lo {
    border-color: var(--lb-second);
    background: transparent;
    color: var(--lb-second);
  }

  .lb-log-update.is-hi {
    border-color: var(--lb-accent);
    background: transparent;
    color: var(--lb-accent);
  }

  .lb-root .lb-log-empty {
    margin: 0;
    color: var(--lb-muted);
    font-size: 0.78rem;
    line-height: 1.5;
  }

  @container lb (min-width: 540px) {
    .lb-preset-list {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .lb-root *,
    .lb-root *::before,
    .lb-root *::after {
      transition-duration: 0.01ms !important;
      animation-duration: 0.01ms !important;
    }
  }
</style>
<div class="lb-root" role="region" aria-label="二分查找：找第一个大于等于目标的下标">
  <div class="lb-head">
    <div class="lb-heading">
      <p class="lb-kicker">算法 · 重复值的二分查找</p>
      <p class="lb-title">第一个 ≥ 目标的下标</p>
    </div>
    <div class="lb-target" role="group" aria-label="调整目标值 t，范围 0 到 9">
      <span class="lb-target-label">目标 <span class="lb-var">t</span></span>
      <button type="button" class="lb-arrow" data-t="-1" aria-label="目标值减 1">−</button>
      <output class="lb-tval" aria-label="当前目标值">2</output>
      <button type="button" class="lb-arrow" data-t="1" aria-label="目标值加 1">+</button>
    </div>
  </div>
  <p class="lb-def">在非降序数组 <span class="lb-code">a</span> 中，找最小的下标 <span class="lb-code">i</span> 使 <span class="lb-code">a[i] ≥ t</span>；若不存在，返回数组长度 <span class="lb-code">n</span>。</p>
  <div class="lb-presets">
    <span class="lb-presets-label">换目标，数组不变</span>
    <div class="lb-preset-list" role="group" aria-label="示例目标">
      <button type="button" class="lb-preset" data-target="2" aria-pressed="true"><b>t = 2</b><span>有重复</span></button>
      <button type="button" class="lb-preset" data-target="4" aria-pressed="false"><b>t = 4</b><span>目标缺失</span></button>
      <button type="button" class="lb-preset" data-target="9" aria-pressed="false"><b>t = 9</b><span>无满足</span></button>
      <button type="button" class="lb-preset" data-target="0" aria-pressed="false"><b>t = 0</b><span>全都满足</span></button>
    </div>
  </div>
  <div class="lb-stage">
    <div class="lb-state" aria-label="当前搜索状态"></div>
    <div class="lb-track" role="list" aria-label="非降序数组 a，下标从 0 开始"></div>
    <p class="lb-legend">待查区间是 <span class="lb-code">[lo, hi)</span>；虚框格已排除，格下写出依据；“候选”是仍可能成为答案的上界。</p>
  </div>
  <div class="lb-board">
    <div class="lb-ask">
      <div class="lb-prompt"></div>
      <div class="lb-options" role="group" aria-label="选择下一步操作"></div>
    </div>
    <div class="lb-feedback" aria-live="polite" aria-atomic="true" hidden></div>
    <div class="lb-review-actions" hidden>
      <button type="button" class="lb-btn lb-btn-primary" data-action="continue"></button>
    </div>
    <div class="lb-result" aria-live="polite" hidden>
      <div class="lb-result-head">
        <span class="lb-result-label">返回</span>
        <strong class="lb-result-value"></strong>
        <span class="lb-result-eq"></span>
      </div>
      <p class="lb-result-text"></p>
      <p class="lb-result-note" hidden></p>
      <div class="lb-result-actions">
        <button type="button" class="lb-btn lb-btn-primary" data-action="reset">重做本题</button>
      </div>
    </div>
  </div>
  <div class="lb-log">
    <div class="lb-log-head">
      <span class="lb-log-title">排除记录</span>
      <button type="button" class="lb-textbtn lb-log-reset" data-action="reset" hidden>重做</button>
    </div>
    <ol class="lb-log-list"></ol>
    <p class="lb-log-empty">每答对一步，这里记下比较结果、排除依据和新区间。</p>
  </div>
</div>
<script>
(() => {
  'use strict';

  const scriptEl = document.currentScript;
  let root = scriptEl ? scriptEl.previousElementSibling : null;
  if (!root || !root.classList || !root.classList.contains('lb-root')) {
    const candidates = document.querySelectorAll('.lb-root');
    root = candidates.length ? candidates[candidates.length - 1] : null;
  }
  if (!root) return;

  const mm = (typeof window !== 'undefined' && window.Marmuse) ? window.Marmuse : null;
  const ARR = [2, 2, 2, 2, 3, 5, 8];
  const N = ARR.length;
  const MIN_T = 0;
  const MAX_T = 9;
  const STATE_KEY = 'firstGeLab';

  const tval = root.querySelector('.lb-tval');
  const tButtons = Array.from(root.querySelectorAll('.lb-arrow[data-t]'));
  const presetButtons = Array.from(root.querySelectorAll('.lb-preset'));
  const stateBar = root.querySelector('.lb-state');
  const track = root.querySelector('.lb-track');
  const askBox = root.querySelector('.lb-ask');
  const promptBox = root.querySelector('.lb-prompt');
  const optionsBox = root.querySelector('.lb-options');
  const feedbackBox = root.querySelector('.lb-feedback');
  const reviewActions = root.querySelector('.lb-review-actions');
  const continueBtn = root.querySelector('[data-action="continue"]');
  const resultBox = root.querySelector('.lb-result');
  const resultValue = root.querySelector('.lb-result-value');
  const resultEq = root.querySelector('.lb-result-eq');
  const resultText = root.querySelector('.lb-result-text');
  const resultNote = root.querySelector('.lb-result-note');
  const logList = root.querySelector('.lb-log-list');
  const logEmpty = root.querySelector('.lb-log-empty');
  const logReset = root.querySelector('.lb-log-reset');
  const resetButtons = Array.from(root.querySelectorAll('[data-action="reset"]'));
  const firstOption = () => optionsBox.querySelector('button');
  const focusOpt = (el) => {
    if (el && typeof el.focus === 'function') el.focus({ preventScroll: true });
  };

  let state = { target: 2, cursor: 0, phase: 'ask', wrong: [] };
  let steps = [];
  let answer = 0;

  function buildSteps(target) {
    const out = [];
    let lo = 0;
    let hi = N;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const val = ARR[mid];
      const cmp = val === target ? '=' : (val < target ? '<' : '>');
      const nextLo = cmp === '<' ? mid + 1 : lo;
      const nextHi = cmp === '<' ? hi : mid;
      out.push({ lo, hi, mid, val, cmp, nextLo, nextHi });
      lo = nextLo;
      hi = nextHi;
    }
    return { steps: out, answer: lo };
  }

  function loadTarget(target) {
    const built = buildSteps(target);
    steps = built.steps;
    answer = built.answer;
  }

  function rng(from, to) {
    if (from > to) return '';
    return from === to ? 'a[' + from + ']' : 'a[' + from + '..' + to + ']';
  }

  function notFirst(from, to, op) {
    if (from === to) {
      return 'a[' + from + '] ' + op + ' t，它不可能成为第一个，可以排除。';
    }
    return 'a[' + from + '..' + to + '] 都 ' + op + ' t，它们不可能成为第一个，可以排除。';
  }

  function rotate(list, index) {
    const shift = index % list.length;
    return list.slice(shift).concat(list.slice(0, shift));
  }

  function makeOptions(step, index) {
    const lo = step.lo;
    const hi = step.hi;
    const mid = step.mid;
    const val = step.val;
    const cmp = step.cmp;
    const t = state.target;
    const nextEmpty = step.nextLo === step.nextHi;
    const nextText = nextEmpty
      ? '新区间 [' + step.nextLo + ', ' + step.nextHi + ') 已空，可以确定结果。'
      : '新区间 [' + step.nextLo + ', ' + step.nextHi + ')。';

    if (cmp === '=' || cmp === '>') {
      const rightEmpty = mid === hi - 1;
      const keepText = rightEmpty
        ? '保留 mid，令 hi = mid = ' + mid + '（区间缩空）'
        : '保留 mid，排除右侧：hi = mid = ' + mid;
      let keepFb;
      if (cmp === '=') {
        const leftNote = mid > lo
          ? '相等只说明下标 ' + mid + ' 满足条件，不能说明它最靠左；它左侧的 ' + rng(lo, mid - 1) + ' 仍待查，其中可能还有等于 t 的元素。'
          : '当前区间里 mid 左侧已没有待查元素，它是唯一剩下的候选。';
        const rightNote = rightEmpty
          ? ''
          : '由非降序，' + notFirst(mid + 1, hi - 1, '≥');
        keepFb = 'a[' + mid + '] = ' + val + ' = t。' + leftNote + rightNote + 'mid 本身满足 a[i] ≥ t，不能排除：保留 mid，令 hi = ' + mid + '。' + nextText;
      } else {
        const lead = mid > lo
          ? 'a[' + mid + '] = ' + val + ' > t，所以 mid 本身满足 a[i] ≥ t，仍可能是第一个，不能把它一并排除。'
          : 'a[' + mid + '] = ' + val + ' > t，mid 本身满足 a[i] ≥ t；它是当前区间里唯一剩下的待查元素。';
        const rightNote = rightEmpty
          ? ''
          : '由非降序，' + notFirst(mid + 1, hi - 1, '>');
        keepFb = lead + rightNote + '保留 mid，令 hi = ' + mid + '。' + nextText;
      }

      const opts = [{ id: 'hi-keep', correct: true, text: keepText, fb: keepFb }];

      if (answer !== mid) {
        opts.push({
          id: 'ret-mid',
          correct: false,
          text: cmp === '='
            ? '直接返回 mid = ' + mid + '（已经相等）'
            : '直接返回 mid = ' + mid + '（已经够大）',
          fb: cmp === '='
            ? '当前数组里下标 ' + answer + ' 的值 ' + ARR[answer] + ' 也等于 t，比 mid = ' + mid + ' 更靠左。相等只说明 ' + mid + ' 满足条件，不能说明它最靠左；直接返回会停在更靠右的位置。'
            : '当前数组里下标 ' + answer + ' 的值 ' + ARR[answer] + ' 也满足 a[i] ≥ t，比 mid = ' + mid + ' 更靠左。a[mid] > t 只说明 ' + mid + ' 满足条件；直接返回会停在更靠右的位置。'
        });
      } else if (mid > lo) {
        opts.push({
          id: 'hi-drop',
          correct: false,
          text: '排除 mid 及其右侧：hi = mid − 1 = ' + (mid - 1),
          fb: 'a[' + mid + '] = ' + val + ' ≥ t，mid 本身就满足条件——在当前数组里答案正是 ' + mid + '。把 mid 连同右侧排除会丢掉答案；应保留 mid，只令 hi = mid。'
        });
      } else {
        opts.push({
          id: 'ret-next-mid',
          correct: false,
          text: '返回 mid + 1 = ' + (mid + 1) + '（跳过 mid）',
          fb: 'a[' + mid + '] = ' + val + ' ≥ t，mid 本身满足条件，而且当前区间里它左侧已没有待查元素，答案正是 ' + mid + '；返回 ' + (mid + 1) + ' 会跳过它。'
        });
      }

      opts.push({
        id: 'lo-advance',
        correct: false,
        text: '排除 mid 及其左侧：lo = mid + 1 = ' + (mid + 1),
        fb: cmp === '='
          ? 'a[' + mid + '] = ' + val + ' ≥ t，由非降序，从下标 ' + mid + ' 起都满足条件；答案不会在 mid 右侧，而且 mid 本身仍可能是第一个。把 mid 和左侧一起排除，会把答案一起丢掉。'
          : 'a[' + mid + '] = ' + val + ' > t，由非降序，从下标 ' + mid + ' 起都满足条件；答案应在 mid 及其左侧，不可能在 ' + (mid + 1) + ' 或更右边。把左侧排除会把答案丢掉。'
      });

      return rotate(opts, state.target + index * 2);
    }

    const loAdvance = {
      id: 'lo-advance',
      correct: true,
      text: '排除 mid 及其左侧：lo = mid + 1 = ' + (mid + 1),
      fb: (() => {
        const leftNote = mid > lo
          ? '由非降序，' + rng(lo, mid) + ' 都 < t，它们都不可能成为第一个 ≥ t 的下标。'
          : 'mid 左侧在当前区间里没有别的元素。';
        return 'a[' + mid + '] = ' + val + ' < t。' + leftNote + 'mid 及左侧一并排除，令 lo = ' + (mid + 1) + '。' + nextText;
      })()
    };

    const wrongHi = {
      id: 'hi-to-mid',
      correct: false,
      text: '保留 mid，排除右侧：hi = mid = ' + mid,
      fb: 'a[' + mid + '] = ' + val + ' < t，答案只能在 mid 右侧。令 hi = mid 会把 mid 及其左侧当作上界，丢掉右侧的正确答案，甚至直接停在 a[mid] < t 的位置上。'
    };

    const canReturnNext = mid < hi - 1 && answer !== mid + 1;
    const wrongReturn = canReturnNext
      ? {
          id: 'ret-next',
          correct: false,
          text: '返回 mid + 1 = ' + (mid + 1) + '（mid 太小）',
          fb: 'a[' + mid + '] = ' + val + ' < t 只说明答案在右侧；当前数组里 a[' + (mid + 1) + '] = ' + ARR[mid + 1] + ' 仍小于 t，返回 ' + (mid + 1) + ' 还不是满足条件的位置。继续在右侧缩小区间。'
        }
      : {
          id: 'ret-mid',
          correct: false,
          text: '返回 mid = ' + mid + '（它已小于 t）',
          fb: 'a[' + mid + '] = ' + val + ' < t，mid 本身不满足 a[i] ≥ t，不能作为答案返回。要继续在 mid 右侧查找，直到区间缩空。'
        };

    return rotate([loAdvance, wrongHi, wrongReturn], state.target + index * 2);
  }

  function addChip(key, value) {
    const chip = document.createElement('span');
    chip.className = 'lb-chip';
    const k = document.createElement('span');
    k.className = 'lb-chip-key';
    k.textContent = key + ' =';
    const v = document.createElement('b');
    v.textContent = String(value);
    chip.append(k, v);
    stateBar.appendChild(chip);
  }

  function renderState(view) {
    stateBar.textContent = '';
    if (view.phase === 'ask') {
      const step = steps[state.cursor];
      addChip('lo', step.lo);
      addChip('hi', step.hi);
      addChip('mid', step.mid);
      addChip('a[mid]', step.val);
    } else {
      addChip('lo', view.lo);
      addChip('hi', view.hi);
    }
  }

  function renderTrack(view) {
    track.textContent = '';
    track.style.gridTemplateColumns = 'repeat(' + N + ', minmax(0, 1fr))';

    for (let i = 0; i < N; i++) {
      const outLow = i < view.lo;
      const inWindow = i >= view.lo && i < view.hi;
      const isCand = i === view.hi && view.hi < N;
      const outHigh = i > view.hi;
      const isMid = view.midFlag === i;
      const isAnswer = view.answerFlag === i;

      const col = document.createElement('div');
      col.className = 'lb-col';
      col.setAttribute('role', 'listitem');
      if (outLow) col.classList.add('is-low');
      if (outHigh) col.classList.add('is-high');
      if (inWindow) col.classList.add('is-in');
      if (isCand) col.classList.add('is-cand');
      if (isMid) col.classList.add('is-mid');
      if (isAnswer) col.classList.add('is-answer');

      let flagText = '';
      if (isAnswer) flagText = '答案';
      else if (isMid) flagText = 'mid';

      let tagText = '';
      if (isAnswer) tagText = '';
      else if (isCand) tagText = '候选';
      else if (outLow) tagText = '< t';
      else if (outHigh) tagText = '≥ t';

      let aria = '下标 ' + i + '，值 ' + ARR[i];
      if (isAnswer) aria += '，答案';
      else if (isMid && outLow) aria += '，本步中点，已排除：值小于目标';
      else if (isMid && isCand) aria += '，本步中点，候选上界';
      else if (isMid) aria += '，本步中点，在待查区间内';
      else if (isCand) aria += '，候选上界，值大于等于目标';
      else if (outLow) aria += '，已排除：值小于目标';
      else if (outHigh) aria += '，已排除：值大于等于目标';
      else if (inWindow) aria += '，在待查区间内';
      col.setAttribute('aria-label', aria);

      const flag = document.createElement('span');
      flag.className = 'lb-flag';
      flag.setAttribute('aria-hidden', 'true');
      if (flagText) {
        const pill = document.createElement('span');
        pill.className = 'lb-flag-pill';
        pill.textContent = flagText;
        flag.appendChild(pill);
      }

      const idx = document.createElement('span');
      idx.className = 'lb-index';
      idx.setAttribute('aria-hidden', 'true');
      idx.textContent = String(i);

      const cell = document.createElement('span');
      cell.className = 'lb-cell';
      cell.setAttribute('aria-hidden', 'true');
      const value = document.createElement('span');
      value.className = 'lb-value';
      value.textContent = String(ARR[i]);
      cell.appendChild(value);

      const tag = document.createElement('span');
      tag.className = 'lb-tag';
      tag.setAttribute('aria-hidden', 'true');
      tag.textContent = tagText;

      col.append(flag, idx, cell, tag);
      track.appendChild(col);
    }
  }

  function renderFeedback(kind, title, body) {
    feedbackBox.hidden = false;
    feedbackBox.dataset.kind = kind;
    feedbackBox.textContent = '';
    const h = document.createElement('p');
    h.className = 'lb-fb-title';
    h.textContent = title;
    const p = document.createElement('p');
    p.className = 'lb-fb-text';
    p.textContent = body;
    feedbackBox.append(h, p);
  }

  function hideFeedback() {
    feedbackBox.hidden = true;
    feedbackBox.textContent = '';
    delete feedbackBox.dataset.kind;
  }

  function renderAsk(step) {
    promptBox.textContent = '';
    const badge = document.createElement('span');
    badge.className = 'lb-step';
    badge.textContent = '第 ' + (state.cursor + 1) + ' 步';
    const q = document.createElement('p');
    q.className = 'lb-question';
    const relation = step.cmp === '=' ? '，与 t = ' + state.target + ' 相等。' : '，' + (step.cmp === '>' ? '大于' : '小于') + ' t = ' + state.target + '。';
    q.textContent = 'a[' + step.mid + '] = ' + step.val + relation + '下一步怎么做？';
    promptBox.append(badge, q);

    optionsBox.textContent = '';
    const opts = makeOptions(step, state.cursor);
    opts.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lb-opt';
      btn.dataset.opt = opt.id;
      const text = document.createElement('span');
      text.className = 'lb-opt-text';
      text.textContent = opt.text;
      btn.appendChild(text);
      if (state.wrong.indexOf(opt.id) !== -1) {
        btn.classList.add('is-wrong');
        btn.setAttribute('aria-disabled', 'true');
        const mark = document.createElement('span');
        mark.className = 'lb-opt-mark';
        mark.setAttribute('aria-hidden', 'true');
        mark.textContent = '×';
        btn.appendChild(mark);
      }
      btn.addEventListener('click', () => chooseOption(opt));
      optionsBox.appendChild(btn);
    });

    const lastWrongId = state.wrong.length ? state.wrong[state.wrong.length - 1] : null;
    const lastWrong = lastWrongId ? opts.find((opt) => opt.id === lastWrongId) : null;
    if (lastWrong) renderFeedback('bad', '再想一想', lastWrong.fb);
    else hideFeedback();
  }

  function renderReview(step) {
    const opts = makeOptions(step, state.cursor);
    const correct = opts.find((opt) => opt.correct);
    renderFeedback('ok', '判断正确', correct ? correct.fb : '');
    continueBtn.textContent = state.cursor + 1 < steps.length
      ? '继续：新区间 [' + step.nextLo + ', ' + step.nextHi + ')'
      : '查看结果';
  }

  function resultBody(target, result) {
    const t = String(target);
    const head = '区间缩空时 lo = hi = ' + result;
    if (result === N) {
      return head + ' = n。所有元素都小于 ' + t + '，没有任何 a[i] ≥ ' + t + '。返回 n = ' + N + ' 表示没有满足条件的元素，它也是把 ' + t + ' 插入数组时应放的位置（末尾之后）；这里不返回 −1。';
    }
    if (result === 0) {
      return head + '。a[0] = ' + ARR[0] + ' ≥ ' + t + '，它前面没有下标，所以第一个满足 a[i] ≥ ' + t + ' 的位置是 0。';
    }
    if (result === 1) {
      return head + '。下标 0 的值 ' + ARR[0] + ' 小于 ' + t + '，而 a[1] = ' + ARR[1] + ' ≥ ' + t + '，所以第一个满足 a[i] ≥ ' + t + ' 的位置是 1。';
    }
    return head + '。下标 0 到 ' + (result - 1) + ' 的值都小于 ' + t + '，而 a[' + result + '] = ' + ARR[result] + ' ≥ ' + t + '，所以第一个满足 a[i] ≥ ' + t + ' 的位置是 ' + result + '。';
  }

  function renderResult() {
    const eqCount = steps.filter((step) => step.cmp === '=' && step.mid > step.lo).length;
    resultValue.textContent = String(answer);
    resultEq.textContent = answer === N ? 'lo = hi = ' + N + ' = n' : 'lo = hi = ' + answer;
    resultText.textContent = resultBody(state.target, answer);
    resultNote.hidden = eqCount === 0;
    resultNote.textContent = eqCount > 0
      ? '追踪中有 ' + eqCount + ' 次遇到 a[mid] = t，而 mid 左侧仍有待查元素。相等只说明 mid 满足条件，不能直接返回；继续令 hi = mid，才不会漏掉更靠左的答案。'
      : '';
  }

  function appliedCount() {
    if (state.phase === 'done') return steps.length;
    if (state.phase === 'review') return state.cursor + 1;
    return state.cursor;
  }

  function renderLog() {
    logList.textContent = '';
    const count = appliedCount();
    for (let i = 0; i < count; i++) {
      const step = steps[i];
      const li = document.createElement('li');
      li.className = 'lb-log-item';

      const no = document.createElement('span');
      no.className = 'lb-log-no';
      no.textContent = String(i + 1);

      const main = document.createElement('span');
      main.className = 'lb-log-main';

      const cmpLine = document.createElement('span');
      cmpLine.className = 'lb-log-cmp';
      cmpLine.textContent = 'mid = ' + step.mid + ' · a[' + step.mid + '] = ' + step.val + ' ' + step.cmp + ' t';

      const why = document.createElement('span');
      why.className = 'lb-log-why';
      const action = step.cmp === '<' ? '排除 mid 及其左侧' : '保留 mid，排除右侧';
      const next = step.nextLo === step.nextHi ? '区间缩空' : '新区间 [' + step.nextLo + ', ' + step.nextHi + ')';
      why.textContent = action + ' · ' + next;

      main.append(cmpLine, why);

      const update = document.createElement('span');
      update.className = 'lb-log-update ' + (step.cmp === '<' ? 'is-lo' : 'is-hi');
      update.textContent = step.cmp === '<' ? 'lo ← ' + step.nextLo : 'hi ← ' + step.nextHi;

      li.append(no, main, update);
      logList.appendChild(li);
    }
    logEmpty.hidden = count > 0;
    logReset.hidden = count === 0 || state.phase === 'done';
  }

  function renderControls() {
    tval.textContent = String(state.target);
    tButtons.forEach((btn) => {
      const delta = Number(btn.dataset.t);
      btn.disabled = delta < 0 ? state.target <= MIN_T : state.target >= MAX_T;
    });
    presetButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.target) === state.target));
    });
  }

  function render() {
    if (!steps.length) return;
    const step = steps[Math.min(state.cursor, steps.length - 1)];
    const view = {
      phase: state.phase,
      lo: state.phase === 'done' ? answer : (state.phase === 'review' ? step.nextLo : step.lo),
      hi: state.phase === 'done' ? answer : (state.phase === 'review' ? step.nextHi : step.hi),
      midFlag: state.phase === 'done' ? null : step.mid,
      answerFlag: state.phase === 'done' && answer < N ? answer : null
    };

    renderControls();
    renderState(view);
    renderTrack(view);
    renderLog();

    if (state.phase === 'done') {
      askBox.hidden = true;
      hideFeedback();
      reviewActions.hidden = true;
      resultBox.hidden = false;
      renderResult();
    } else {
      resultBox.hidden = true;
      if (state.phase === 'ask') {
        askBox.hidden = false;
        reviewActions.hidden = true;
        renderAsk(step);
      } else {
        askBox.hidden = true;
        reviewActions.hidden = false;
        renderReview(step);
      }
    }
  }

  function save() {
    if (!mm || !mm.state) return;
    mm.state[STATE_KEY] = {
      target: state.target,
      cursor: state.cursor,
      phase: state.phase,
      wrong: state.wrong.slice()
    };
  }

  function restoreFrom(saved) {
    if (!saved || typeof saved !== 'object') return false;
    const target = Number(saved.target);
    if (!Number.isFinite(target) || Math.floor(target) !== target || target < MIN_T || target > MAX_T) return false;
    const built = buildSteps(target);
    if (!built.steps.length) return false;
    let cursor = Number(saved.cursor);
    if (!Number.isFinite(cursor) || Math.floor(cursor) !== cursor || cursor < 0 || cursor >= built.steps.length) cursor = 0;
    let phase = saved.phase === 'review' || saved.phase === 'done' ? saved.phase : 'ask';
    state = { target, cursor, phase, wrong: [] };
    steps = built.steps;
    answer = built.answer;
    if (phase === 'done') {
      state.cursor = steps.length - 1;
    } else if (phase === 'review') {
      state.wrong = [];
      state.cursor = cursor;
    } else if (Array.isArray(saved.wrong)) {
      const validIds = makeOptions(steps[cursor], cursor).map((opt) => opt.id);
      saved.wrong.forEach((id) => {
        if (typeof id === 'string' && validIds.indexOf(id) !== -1 && state.wrong.indexOf(id) === -1) {
          state.wrong.push(id);
        }
      });
    }
    return true;
  }

  function changeTarget(target, moveFocus) {
    if (!Number.isFinite(target) || Math.floor(target) !== target || target < MIN_T || target > MAX_T) return;
    state = { target, cursor: 0, phase: 'ask', wrong: [] };
    loadTarget(target);
    save();
    render();
    if (moveFocus) focusOpt(firstOption());
  }

  function chooseOption(opt) {
    if (state.phase !== 'ask') return;
    if (state.wrong.indexOf(opt.id) !== -1) return;
    if (opt.correct) {
      state.phase = 'review';
      state.wrong = [];
      save();
      render();
      focusOpt(continueBtn);
    } else {
      state.wrong.push(opt.id);
      save();
      render();
      focusOpt(optionsBox.querySelector('[data-opt="' + opt.id + '"]'));
    }
  }

  function continueRun() {
    if (state.phase !== 'review') return;
    if (state.cursor + 1 < steps.length) {
      state.cursor += 1;
      state.phase = 'ask';
      state.wrong = [];
      save();
      render();
      focusOpt(firstOption());
    } else {
      state.phase = 'done';
      state.wrong = [];
      save();
      render();
      focusOpt(root.querySelector('.lb-result [data-action="reset"]'));
    }
  }

  tButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      changeTarget(state.target + Number(btn.dataset.t), false);
    });
  });

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      changeTarget(Number(btn.dataset.target), false);
    });
  });

  resetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      changeTarget(state.target, true);
    });
  });

  continueBtn.addEventListener('click', continueRun);

  if (mm && typeof mm.on === 'function') {
    mm.on('restore', () => {
      const saved = mm.state ? mm.state[STATE_KEY] : null;
      if (restoreFrom(saved)) render();
    });
  }

  const savedAtStart = mm && mm.state ? mm.state[STATE_KEY] : null;
  if (!restoreFrom(savedAtStart)) {
    state = { target: 2, cursor: 0, phase: 'ask', wrong: [] };
    loadTarget(2);
  }
  render();
})();
</script>
```

## 迁移启发

追踪算法时，在真正可能犯错的分支让学习者做决定。用当前数据解释错误选项的后果，保留关键状态和排除依据，便于回看。
