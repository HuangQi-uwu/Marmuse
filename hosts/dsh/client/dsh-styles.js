export const DSH_CSS = `
.mm-asksession {
  --dsw-alias-bg-base: var(--mm-paper);
  --dsw-alias-bg-layer-1: var(--mm-paper);
  --dsw-alias-bg-layer-2: var(--mm-raise);
  --dsw-alias-bg-layer-3: var(--mm-raise);
  --dsw-alias-bg-module-platform: var(--mm-raise);
  --dsw-specific-input-major: color-mix(in srgb, var(--mm-brand) 3%, var(--mm-paper));
  --dsw-alias-border-l1: var(--mm-line);
  --dsw-alias-border-l2: var(--mm-line);
  --dsw-alias-border-l3: var(--mm-line-strong);
  --dsw-alias-label-primary: var(--mm-text);
  --dsw-alias-label-secondary: var(--mm-text-2);
  --dsw-alias-label-tertiary: var(--mm-text-3);
  --dsw-alias-label-caption: var(--mm-text-3);
  --dsw-alias-state-business-primary: var(--mm-brand);
  --dsw-specific-selector: var(--mm-raise);
  --dsw-alias-interactive-bg-hover: var(--mm-hover);
  --dsw-alias-interactive-bg-hover-solid: var(--mm-hover);
  --dsw-alias-button-info-fill: var(--mm-brand);
  --dsw-alias-button-info-hover: color-mix(in srgb, var(--mm-brand) 84%, var(--mm-text));
}
.mm-asksession [data-conversation-variant] { background: transparent; }
.mm-asksession [data-composer-seat] { background: var(--dsw-alias-bg-base); }
.mm-asksession > * > :has([data-conversation-scroll]) { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
.mm-asksession [data-conversation-scroll] { min-height: 0; }
.mm-asksession:empty::before, .mm-asksession:has([data-factory-error])::before {
  content: '对话未加载，请收起后重新打开，或从侧边栏继续。'; color: var(--mm-text-2);
}
.mm-transcript {
  --dsw-alias-bg-base: var(--mm-qa-composer);
  --dsw-alias-bg-layer-1: var(--mm-qa-composer);
}
/* 只覆盖答疑的原生输入栏。保留宿主对组词、引用、滚动高度和窄栏按钮的控制。 */
.mm-transcript [data-conversation-variant] {
  --dsh-composer-side-clearance: 0px;
  --dsh-composer-card-max-width: 100%;
  --dsh-composer-dock-inset: 0px;
  background: var(--mm-qa-composer);
}
.mm-transcript [data-composer-seat] {
  --dsw-alias-bg-base: var(--mm-qa-composer);
  --dsw-alias-bg-layer-1: var(--mm-qa-composer);
  --dsw-alias-label-primary: var(--mm-text);
  --dsw-alias-label-secondary: var(--mm-text-2);
  --dsw-alias-label-tertiary: var(--mm-text-3);
  --dsw-alias-label-caption: var(--mm-text-3);
  --dsw-alias-state-business-primary: var(--mm-brand);
  --dsw-specific-selector: var(--mm-raise);
  --dsw-alias-interactive-bg-hover: var(--mm-hover);
  --dsw-alias-interactive-bg-hover-solid: var(--mm-hover);
  --dsw-alias-button-info-fill: var(--mm-brand);
  --dsw-alias-button-info-hover: color-mix(in srgb, var(--mm-brand) 84%, var(--mm-text));
  --dsw-alias-label-on-color: var(--mm-paper);
  color: var(--mm-text);
  background: var(--mm-qa-composer);
}
.mm-transcript [data-composer-seat] [data-composer-card] {
  max-width: 100%; border: 0; border-top: 1px solid var(--mm-line);
  border-radius: 0; box-shadow: none; background: var(--mm-qa-composer);
  padding-top: 8px; gap: 6px;
}
.mm-transcript [data-composer-card]:focus-within { border-top-color: var(--mm-brand); }
.mm-transcript [data-composer-card]:focus,
.mm-transcript [data-composer-input]:focus { outline: none; }
.mm-transcript [data-composer-input], .mm-transcript [data-composer-placeholder] {
  font-family: inherit; font-size: var(--mm-chat-size); line-height: 1.6;
}
.mm-transcript [data-composer-input] { background: var(--mm-qa-input); color: var(--mm-text); }
.mm-transcript [data-composer-input] { padding-inline: var(--mm-chat-inset) 12px; }
.mm-transcript [data-composer-placeholder] { inset-inline: var(--mm-chat-inset) 12px; }
.mm-transcript [data-conversation-scroll]:has(> .mm-chat) {
  display: flex; flex-direction: column; min-height: 0; flex: 1 1 0; overflow: hidden;
  scrollbar-gutter: auto; margin: 0; padding: 0; background: var(--mm-qa-surface);
}
.mm-transcript .mm-chat ~ [data-composer-seat] {
  position: relative !important; inset: auto !important; flex: none; margin: 0; background: var(--mm-qa-composer);
}
`;
