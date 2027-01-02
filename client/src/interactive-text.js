import { MATH_ENDPOINT } from './constants.js';
import { readerHost } from './reader-host.js';

// 只提供随包的固定资源，沙箱不能指定 URL。离线阅读器已有内嵌脚本。
let interactiveMath;
export function interactiveMathSource() {
  if (!interactiveMath) {
    const inline = document.querySelector('script[data-mm-katex]');
    interactiveMath = inline ? Promise.resolve(inline.textContent) :
      readerHost().request(MATH_ENDPOINT + '/katex.min.js').then(response => {
        if (!response.ok) throw new Error('公式资源不可用');
        return response.text();
      }).catch(() => { interactiveMath = null; return ''; });
  }
  return interactiveMath;
}

// 在沙箱内运行。只替换有标记的文本节点，保留控件、监听器和绘图节点。
export function interactiveText(inline, requestMath) {
  const pending = new Set();
  let unavailable = false;
  const tokens = new RegExp('(\\$\\$[^$]+\\$\\$|' + inline.source.slice(1, -1) + ')', 'g');
  const skip = 'script,style,pre,code,kbd,textarea,select,svg,canvas,math,[contenteditable],[data-mm-plain]';
  function typeset(el) {
    try {
      const output = document.createElement('span');
      window.katex.render(el.textContent.replace(/^\$\$?|\$\$?$/g, ''), output, {
        output: 'mathml', displayMode: el.textContent.startsWith('$$'), strict: false,
      });
      el.replaceChildren(...output.childNodes);
    } catch { /* 公式不合法时保留原文 */ }
  }
  function format(node, depth = 0) {
    const text = node.data;
    if (!text || !/[$`*^~]/.test(text) || depth > 6) return;
    const parts = text.split(tokens);
    if (parts.length === 1) return;
    const result = document.createDocumentFragment();
    let changed = false;
    for (const [i, part] of parts.entries()) {
      if (!part) continue;
      const marker = part.startsWith('**') ? '**' : part[0];
      const tag = { '**': 'strong', '*': 'em', '`': 'code', '^': 'sup', '~': 'sub', '$': 'span' }[marker];
      if (!(i % 2) || !tag) {
        result.append(part);
        continue;
      }
      changed = true;
      const el = document.createElement(tag);
      if (marker === '$') {
        el.textContent = part;
        el.dataset.mmPlain = '';
        if (window.katex) typeset(el);
        else if (!unavailable) {
          if (!pending.size) requestMath();
          pending.add(el);
        }
      } else {
        el.textContent = part.slice(marker.length, -marker.length);
        if (tag !== 'code') format(el.firstChild, depth + 1);
      }
      result.append(el);
    }
    if (changed) node.replaceWith(result);
  }
  function visit(node) {
    if (node.nodeType === 3) {
      if (node.parentElement && !node.parentElement.closest(skip)) format(node);
    } else if (node.nodeType === 1 && !node.closest(skip)) {
      if (node.hasAttribute('style') && !node.matches('sup,sub')) adapt(node.style);
      for (const child of [...node.childNodes]) visit(child);
    }
  }
  // 兼容旧稿写死的小字号。保持图内坐标、角标和大标题的大小关系。
  function adapt(style) {
    if (!style) return;
    const size = /^([\d.]+)px$/.exec(style.fontSize);
    if (size && +size[1] >= 10 && +size[1] <= 16) {
      style.fontSize = +size[1] < 15 ? 'max(14px, calc(var(--mm-fs-body, 16px) * 0.9))' : 'var(--mm-fs-body, 16px)';
    }
  }
  function adaptRules(rules) {
    for (const rule of rules) {
      if (rule.cssRules) adaptRules(rule.cssRules);
      if (rule.selectorText && !/(^|[\s>+~,])(svg|text|tspan|sup|sub)\b/.test(rule.selectorText)) adapt(rule.style);
    }
  }
  for (const sheet of document.styleSheets) {
    if (sheet.ownerNode?.localName === 'style' && !sheet.ownerNode.hasAttribute('data-mm-base')) adaptRules(sheet.cssRules);
  }
  visit(document.body);
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') visit(record.target);
      else for (const node of record.addedNodes) visit(node);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  return source => {
    if (source) {
      const script = document.createElement('script');
      script.textContent = source;
      document.head.append(script);
      script.remove();
      for (const el of pending) if (el.isConnected) typeset(el);
    }
    unavailable = !window.katex;
    pending.clear();
  };
}
