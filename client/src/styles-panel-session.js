export const PANEL_SESSION_CSS = `/* ── 右栏题组与答疑会话 ─────────────────────────────────────────────────── */
.mm-right__body[data-view="题目"] { overflow: hidden; padding: 0; }
.mm-questions { height: 100%; display: flex; flex-direction: column; }
.mm-questions > .mm-qjump {
  flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: 5px;
  max-height: 30%; overflow-y: auto; padding: 11px 14px;
  border-bottom: 1px solid var(--mm-line);
  background: color-mix(in srgb, var(--mm-panel) 55%, var(--mm-bg));
}
.mm-question-cards { flex: 1; min-height: 0; overflow-y: auto; padding: 12px 12px 20px; }
.mm-qjump__btn {
  min-width: 26px; height: 26px; padding: 0 6px;
  border-radius: 7px; border: 1px solid var(--mm-line-strong);
  background: var(--mm-panel); color: var(--mm-text-3);
  font-family: var(--mm-mono); font-size: 12.5px; font-weight: 550;
  font-variant-numeric: tabular-nums; cursor: pointer;
  transition: border-color var(--mm-motion), background var(--mm-motion), color var(--mm-motion), transform var(--mm-motion);
}
.mm-qjump__btn--group { font-size: 12px; padding: 0 7px; font-family: inherit; }
.mm-qjump__sep { width: 1px; height: 14px; margin: 0 3px; background: var(--mm-line-strong); flex: none; }
.mm-qjump__btn[data-state="right"] { --result: var(--mm-done); color: var(--mm-text-done); }
.mm-qjump__btn[data-state="wrong"] { --result: var(--mm-error); color: var(--mm-text-error); }
.mm-qjump__btn[data-state="partial"] { --result: var(--mm-learning); color: var(--mm-text-learning); }
.mm-qjump__btn:not([data-state="blank"]) {
  border-color: var(--result); background: color-mix(in srgb, var(--result) 14%, var(--mm-panel));
}
.mm-qjump__btn:hover { transform: translateY(-1px); border-color: var(--mm-brand); color: var(--mm-brand); }
.mm-agroup {
  margin-bottom: 12px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-panel);
  background: var(--mm-panel); overflow: hidden; scroll-margin-top: 8px;
  box-shadow: 0 1px 4px rgb(0 0 0 / 4%);
  transition: border-color var(--mm-motion), box-shadow var(--mm-motion);
}
.mm-agroup__head {
  display: flex; align-items: center; gap: var(--mm-space-md); padding: 9px 12px;
  background: color-mix(in srgb, var(--mm-raise) 72%, var(--mm-panel));
  border-bottom: 1px solid var(--mm-line);
}
.mm-agroup__title { display: flex; align-items: center; gap: var(--mm-space-md); min-width: 0; flex: 1; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.mm-agroup__no { flex: none; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; border: 1px solid var(--mm-line-strong); font-family: var(--mm-mono); color: var(--mm-text-3); font-size: 12px; }
.mm-agroup__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; font-size: var(--mm-fs-body); }
.mm-agroup__range { flex: none; font-family: var(--mm-mono); font-size: 12px; font-variant-numeric: tabular-nums; }
.mm-agroup__fold { display: grid; place-items: center; padding: 0; flex: none; width: 22px; height: 22px; border: 0; border-radius: 6px; background: transparent; color: var(--mm-text-4); font: inherit; cursor: pointer; transition: background var(--mm-motion), color var(--mm-motion); }
.mm-agroup__fold:hover { background: var(--mm-hover); color: var(--mm-text); }
.mm-agroup__body { padding: 4px 13px 10px; }
/* 题组标题始终参与定位，仅让浏览器跳过远处题卡的排版与绘制。 */
@media screen {
  .mm-agroup__body { content-visibility: auto; contain-intrinsic-block-size: auto 20em; }
}
.mm-agroup[aria-current="true"] {
  border-color: color-mix(in srgb, var(--mm-brand) 60%, var(--mm-line));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--mm-brand) 22%, transparent), 0 6px 18px -10px rgb(0 0 0 / 16%);
}
.mm-agroup[aria-current="true"] .mm-agroup__no { background: var(--mm-brand); border-color: var(--mm-brand); color: var(--mm-paper); }

.mm-askbody { overflow-y: auto; overflow-x: hidden; font-size: var(--mm-fs-body); flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
.mm-ask__head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--mm-space-md); margin-bottom: 10px; flex: 0 0 auto; }
.mm-askmenu { margin: 0 0 10px; border: 1px solid var(--mm-line); border-radius: var(--mm-radius-control); background: var(--mm-raise); max-height: min(30vh, 240px); overflow-y: auto; flex: 0 0 auto; }
.mm-askmenu__item {
  display: flex; align-items: baseline; gap: var(--mm-space-md); width: 100%; padding: 7px 10px;
  border: 0; border-bottom: 1px solid var(--mm-line); background: none;
  color: var(--mm-text); font: inherit; font-size: var(--mm-fs-body); text-align: left; cursor: pointer;
}
.mm-askmenu__item:last-child { border-bottom: 0; }
.mm-askmenu__item:hover { background: var(--mm-fill); }
.mm-asksession {
  flex: 1 0 160px; min-height: 0; display: flex; flex-direction: column;
  background: var(--mm-paper);
}
.mm-asksession > * { min-width: 0; flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; background: transparent; }
.mm-askbody > .mm-block__hint, .mm-askbody > .mm-note { flex: 0 0 auto; }

.mm-askquotes { flex: 0 1 auto; min-height: 0; max-height: min(32vh, 16rem); overflow: auto; }
.mm-askquote { flex: 0 0 auto; margin: 0 0 10px; padding: 7px 8px 7px 10px; border: 1px solid var(--mm-line-strong); border-left: 2px solid var(--mm-brand); border-radius: var(--mm-radius-control); background: var(--mm-fill); color: var(--mm-text-2); font-size: var(--mm-fs-body); }
.mm-askquote__row { display: flex; align-items: center; gap: var(--mm-space-md); }
.mm-askquote__head { display: flex; align-items: baseline; gap: var(--mm-space-md); flex: 1 1 auto; min-width: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.mm-askquote__mark { flex: none; padding: 0 6px; border-radius: 99px; background: var(--mm-raise); color: var(--mm-text-4); font-size: 13px; }
.mm-askquote__text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mm-askquote__drop { flex: none; padding: 1px 8px; border: 1px solid var(--mm-line-strong); border-radius: 6px; background: var(--mm-panel); color: var(--mm-text-3); font: inherit; font-size: 13px; cursor: pointer; }
.mm-askquote__drop:hover { background: var(--mm-raise); color: var(--mm-text); }
.mm-askquote__where { margin-top: 3px; }
.mm-askquote__full { margin-top: 6px; max-height: 120px; overflow-y: auto; white-space: pre-wrap; color: var(--mm-text); }

/* 仅答疑面板使用纯排版，补课和原生主聊天保留宿主样式。 */
.mm-right__body[data-view="问答"] { padding: 0; }
.mm-askbody { background: var(--mm-paper); }
.mm-askbody > .mm-ask__head { min-height: 44px; margin: 0; padding: 5px 12px; gap: 6px; border-bottom: 1px solid var(--mm-line); }
.mm-ask__head > svg { color: var(--mm-brand); flex: none; }
.mm-ask__head > button { padding: 4px 6px; font: inherit; font-size: 13px; color: var(--mm-brand);
  border: 0; background: transparent; border-radius: 6px; cursor: pointer; }
.mm-ask__head > button:hover, .mm-ask__head > button[aria-expanded=true] { background: var(--mm-hover); }
.mm-ask__head > button:disabled { opacity: .6; cursor: wait; }
.mm-askcontext { flex: none; background: var(--mm-pane); border-bottom: 1px solid var(--mm-line); font-size: 13px; }
.mm-askcontext > summary { display: flex; align-items: center; justify-content: space-between; gap: 8px;
  list-style: none; min-height: 36px; padding: 6px 14px; cursor: pointer; color: var(--mm-brand); line-height: 1.5; }
.mm-askcontext > summary::-webkit-details-marker { display: none; }
.mm-askcontext > summary span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mm-askcontext > summary svg { display: block; flex: 0 0 16px; width: 16px; height: 16px; align-self: center; margin: 0; }
.mm-askcontext[open] > summary svg { transform: rotate(180deg); }
.mm-askcontext__body { padding: 0 14px 10px; max-height: min(26vh, 200px); overflow: auto; overflow-wrap: anywhere; color: var(--mm-text-2); }
.mm-askcontext__body summary { cursor: pointer; padding-block: 4px; }
.mm-askcontext__body p { white-space: pre-wrap; margin: 4px 0 10px; user-select: text; }
.mm-askbody > .mm-askmenu, .mm-askbody > .mm-askquotes { margin: 6px 10px; }
.mm-askbody > .mm-askmenu { flex: 0 1 auto; }
.mm-askbody > .mm-askquotes:empty { display: none; }
.mm-transcript {
  min-width: 0; --mm-chat-size: 15px; --mm-chat-inset: 16px;
  --mm-qa-surface: color-mix(in srgb, var(--mm-brand) 5%, var(--mm-paper));
  --mm-qa-composer: color-mix(in srgb, var(--mm-brand) 3%, var(--mm-paper));
  --mm-qa-input: color-mix(in srgb, var(--mm-ink) 3%, var(--mm-paper));
  background: var(--mm-qa-composer);
}

.mm-question > .mm-question-composer { flex: 0 0 auto; padding: 8px 10px 10px; background: var(--mm-qa-composer); }
.mm-question-field { background: var(--mm-paper); border: 1px solid var(--mm-line-strong); border-radius: 12px; padding: 10px 12px 8px; }
.mm-question-field:focus-within { border-color: var(--mm-brand); }
.mm-question-field textarea { resize: none; width: 100%; box-sizing: border-box; display: block; font: inherit; font-size: 15px; line-height: 1.55; max-height: 22vh; min-height: 1.6em; color: var(--mm-text); background: transparent; padding: 0; border: none; outline: none; }
.mm-question-actions { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 6px; font-size: 12px; color: var(--mm-text-2); }
.mm-question-actions button, .mm-question-select, .mm-question-files button {
  display: inline-flex; align-items: center; justify-content: center; gap: 3px; padding: 4px;
  cursor: pointer; font: inherit; border: 0; border-radius: 7px; color: inherit; background: transparent;
}
.mm-question-actions button:hover, .mm-question-select:hover { background: var(--mm-hover); }
.mm-question-actions .mm-question-send { flex: none; width: 30px; height: 30px; border-radius: 50%; color: var(--mm-paper); background: var(--mm-brand); }
.mm-question-send i { width: 11px; height: 11px; border-radius: 2px; background: currentColor; }
.mm-question-select { position: relative; min-width: 0; max-width: 42%; }
.mm-question-select:first-of-type { color: var(--mm-text); font-weight: 550; }
.mm-question-select select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.mm-question-select:focus-within { outline: 1px solid var(--mm-brand); }
.mm-question-select span, .mm-question-files span, .mm-chat-model, .mm-askcontext b {
  white-space: nowrap; text-overflow: ellipsis; overflow: hidden; min-width: 0;
}
.mm-question-select svg, .mm-question-files svg, .mm-qa-pref { flex: none; }
.mm-question-files { display: flex; gap: 5px; flex-wrap: wrap; max-height: 15vh; overflow: auto; margin-bottom: 6px; }
.mm-question-files button { background: var(--mm-pane); max-width: 100%; font-size: 12px; padding-inline: 8px; }
.mm-token { position: relative; flex: none; font-variant-numeric: tabular-nums; }
.mm-token i { width: 14px; height: 14px; border-radius: 50%; background: conic-gradient(var(--mm-brand) var(--used), var(--mm-line-strong) 0); mask: radial-gradient(circle, transparent 42%, black 46%); }
.mm-token-detail, .mm-ask__head .mm-askcontext__body {
  position: absolute; z-index: 8; background: var(--mm-paper); border-radius: 10px; padding: 12px;
  box-shadow: 0 5px 20px #0002; border: 1px solid var(--mm-line); line-height: 1.7; font-size: 13px;
}
.mm-token-detail { display: none; right: -32px; bottom: 100%; width: max-content; max-width: min(250px, 65vw); }
.mm-token:hover .mm-token-detail, .mm-token-detail[data-open=true] { display: block; }
.mm-token-detail b { color: var(--mm-text); }
.mm-token-detail div + b { display: block; margin-top: 7px; }
.mm-askbody > .mm-ask__head { position: relative; flex-wrap: nowrap; }
.mm-askbody > .mm-ask__head button { white-space: nowrap; }
.mm-ask__head .mm-askcontext { min-width: 0; flex: 0 1 auto; border: 0; background: none; }
.mm-ask__head .mm-askcontext summary { font-size: 15px; color: var(--mm-text); padding: 3px 0; gap: 4px; }
.mm-ask__head .mm-askcontext__body { left: 8px; top: 95%; }
.mm-ask__head .mm-askcontext[open] summary svg:first-child { transform: none; }
.mm-history-tools, .mm-history-row, .mm-history-edit { display: flex; align-items: center; gap: 4px; padding: 3px 6px; }
.mm-history-tools { position: sticky; top: 0; background: var(--mm-raise); padding-block: 7px; }
.mm-history-row { border-top: 1px solid var(--mm-line); }
.mm-askmenu .mm-askmenu__item, .mm-history-edit { min-width: 0; flex: 1; flex-direction: column; gap: 2px; border: 0; }
.mm-history-edit { flex-direction: row; }
.mm-askmenu__item span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.mm-askmenu__item small { color: var(--mm-text-2); font-size: 11px; }
.mm-askmenu button:not(.mm-askmenu__item) { flex: none; font: inherit; font-size: 12px; color: var(--mm-text-2); border: 0; border-radius: 6px; padding: 5px; background: none; cursor: pointer; }
.mm-askmenu button:not(.mm-askmenu__item):hover { background: var(--mm-hover); color: var(--mm-brand); }
.mm-askmenu input { min-width: 0; width: 100%; box-sizing: border-box; font: inherit; padding: 6px; border: 1px solid var(--mm-line); background: var(--mm-paper); color: inherit; border-radius: 6px; }
.mm-chat-model { max-width: 145px; }
.mm-question-actions button:disabled { opacity: .52; cursor: default; }

.mm-chat {
  position: relative;
  min-height: 0; min-width: 0; width: 100%; box-sizing: border-box; flex: 1 1 0;
  overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; overflow-anchor: none;
  padding: 18px var(--mm-chat-inset); font-family: inherit; font-size: var(--mm-chat-size); line-height: 1.78;
  color: var(--mm-text); overflow-wrap: anywhere; user-select: text; text-align: left;
  background: var(--mm-qa-surface);
}
.mm-chat-row { margin: 0; padding: 0; min-width: 0; }
.mm-chat-row + .mm-chat-row:not([data-continued=true]) { margin-top: 18px; border-top: 1px solid var(--mm-line); padding-top: 16px; }
/* 提问呈现为通栏题签，回答保留正文宽度；灰阶主题也能靠形状与字重区分。 */
.mm-chat .mm-chat-row[data-role="user"] {
  margin-inline: calc(-1 * var(--mm-chat-inset));
  padding: 12px var(--mm-chat-inset);
  background: color-mix(in srgb, var(--mm-brand) 5%, var(--mm-raise));
  border-block: 1px solid var(--mm-line);
}
.mm-chat .mm-chat-row[data-role="user"]:first-child { margin-top: -18px; border-top: 0; }
.mm-chat .mm-chat-row[data-role="user"] + .mm-chat-row[data-role="assistant"] {
  margin-top: 0; border-top: 0;
}
.mm-chat-row[data-role="user"] .mm-chat-who { color: var(--mm-text-2); }
.mm-chat-row[data-role="user"] .mm-chat-who::before {
  content: ""; width: 3px; height: 13px; border-radius: 2px; background: currentColor;
}
.mm-chat-question { font-weight: 550; }
.mm-chat-who, .mm-chat-actions { display: flex; align-items: center; gap: 8px; font-size: 12px; line-height: 1.6; }
.mm-chat-who { margin-bottom: 6px; color: var(--mm-brand); font-weight: 650; }
.mm-chat-who i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.mm-chat-actions { margin-top: 10px; flex-wrap: wrap; color: var(--mm-text-2); font-variant-numeric: tabular-nums; }
.mm-chat-actions details { max-width: 100%; }
.mm-chat-actions details[open] { flex-basis: 100%; }
.mm-chat button:not(.mm-selbubble__btn), .mm-chat summary { font: inherit; color: var(--mm-brand); border: none; background: none; padding: 0; cursor: pointer; }
.mm-chat button:not(.mm-selbubble__btn):hover, .mm-chat summary:hover { text-decoration: underline; }
.mm-chat button.mm-chat-follow { position: sticky; bottom: 0; align-self: center; display: block; margin: 0 auto; padding: 4px 12px; border: 1px solid var(--mm-line); border-radius: 18px; background: var(--mm-paper); font-size: 12px; }
.mm-chat .mm-code__copy { margin-left: auto; font-weight: 400; }
.mm-chat .mm-chat-earlier { display: block; margin: 0 auto 14px; font-size: 13px; }
.mm-chat p, .mm-chat h4 { margin: 0 0 8px; }
.mm-chat h4 { font-size: 1.05em; margin-top: 12px; }
.mm-chat-note button { cursor: pointer; margin-left: 8px; background: transparent; border: 0; color: var(--mm-brand); font: inherit; }
.mm-chat .mm-chat-note { font-size: 13px; color: var(--mm-text-2); margin: 4px 0; }
.mm-chat blockquote { margin: 2px 0 8px; padding-left: 10px; border-left: 2px solid var(--mm-brand); color: var(--mm-text-2); font-size: 14px; }
.mm-chat-question, .mm-chat blockquote, .mm-chat p { white-space: pre-wrap; }
.mm-chat hr { border: 0; border-top: 1px solid var(--mm-line); }
.mm-chat code { background: var(--mm-fill); border-radius: 4px; font: 0.9em/1.6 var(--mm-mono, monospace); }
.mm-chat-code { background: var(--mm-raise); padding: 8px 12px; border-radius: 8px; margin: 10px 0; }
.mm-chat-code .mm-chat-actions { margin-top: 0; }
.mm-chat-code code { background: transparent; }
.mm-chat pre, .mm-chat-table, .mm-chat-math { overflow-x: auto; max-width: 100%; margin: 8px 0; }
.mm-chat pre { white-space: pre; }
.mm-chat table { border-collapse: collapse; font-size: 14px; }
.mm-chat th, .mm-chat td { padding: 4px 8px; border: 1px solid var(--mm-line); }
`;
