import { INTERACTIVE_CSS } from './styles-interactive.js';
/* ─────────────────────────────────────────────────────────────────────────
   Marmuse · 阅读端样式总入口（styles.js）

   将各分域样式片段及文末窄档规则拼接为单一
   `CSS` 字符串并一次性注入 `<style>`；插件热重载时就地覆盖旧 `<style>`，防止错代。
   ───────────────────────────────────────────────────────────────────────── */

import { CONTROLS_CSS } from './styles-controls.js';
import { DOC_CSS } from './styles-doc.js';
import { OVERLAYS_CSS } from './styles-overlays.js';
import { PANELS_CSS } from './styles-panels.js';
import { NARROW_CSS, TOKENS_CSS } from './styles-tokens.js';
import { PROFILE_CSS } from './styles-profile.js';
import { STORAGE_CSS } from './styles-storage.js';

export const CSS = `
${TOKENS_CSS}
${CONTROLS_CSS}
${DOC_CSS}
${INTERACTIVE_CSS}
${PANELS_CSS}
${OVERLAYS_CSS}
${PROFILE_CSS}
${STORAGE_CSS}
/* 窄档（< 900px）必须位于全文件最后，保证覆盖同名基础规则 */
@media (max-width: 900px) { ${NARROW_CSS} }
@container marmuse-rightbar (max-width: 900px) { ${NARROW_CSS} }
`;

/** 样式注入：若宿主重载保留了旧 <style>，就地更新内容避免 JS 与 CSS 错代。 */
export function injectStyles(css, key) {
  if (typeof document === 'undefined') return;
  const id = key || 'marmuse-local/reading-client.css';
  const existing = document.querySelector('style[data-plugin-css="' + id + '"]');
  if (existing) {
    if (existing.textContent !== css) existing.textContent = css;
    return;
  }
  const tag = document.createElement('style');
  tag.dataset.plugin = 'marmuse-local';
  tag.dataset.pluginCss = id;
  tag.textContent = css;
  document.head.appendChild(tag);
}
