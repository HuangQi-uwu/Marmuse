import { h, memo } from './runtime.js';
import { inlineNodes } from './inline-render.js';
import { MathSpan } from './math.js';
import { CodeCopyButton } from './code-render.js';

// 只生成 React 文本和阅读端已有的安全行内组件，不执行回答里的 HTML。
function askMarkdown(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  const inline = (line, key) => inlineNodes(line.replace(/\\\((.+?)\\\)/g, (_, tex) => '$' + tex + '$'), key);
  for (let i = 0; i < lines.length; i++) {
    const key = i;
    const line = lines[i];
    if (!line.trim()) continue;
    const fence = /^\s*(```|~~~)(.*)/.exec(line);
    const title = /^#{1,6}\s+(.+)/.exec(line);
    const math = /^\s*(\$\$|\\\[)(.*)/.exec(line);
    if (fence) {
      const code = [];
      while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i]);
      const body = code.join('\n');
      out.push(h('div.mm-chat-code', { key },
        h('div.mm-chat-actions', null, fence[2].trim(), h(CodeCopyButton, { code: body })),
        h('pre', null, h('code', null, body))));
    } else if (math) {
      const end = math[1] === '$$' ? '$$' : '\\]';
      let formula = math[2];
      while (!formula.includes(end) && i + 1 < lines.length) formula += '\n' + lines[++i];
      const at = formula.indexOf(end);
      if (at < 0) out.push(h('pre', { key }, math[1] + formula));
      else out.push(h('div.mm-chat-math', { key }, h(MathSpan, { tex: formula.slice(0, at), block: true }),
        inline(formula.slice(at + 2), key)));
    } else if (line.includes('|') && /^\s*\|?\s*:?-{3,}:?\s*\|/.test(lines[i + 1])) {
      const cells = (str, tag) => str.trim().replace(/^\||\|$/g, '').split('|')
        .map((cell, j) => h(tag, { key: j }, inline(cell.trim(), j)));
      const body = [];
      i++;
      while (lines[i + 1]?.includes('|')) {
        i++;
        body.push(h('tr', { key: i }, cells(lines[i], 'td')));
      }
      out.push(h('div.mm-chat-table', { key }, h('table', null,
        h('thead', null, h('tr', null, cells(line, 'th'))), h('tbody', null, body))));
    } else if (title) out.push(h('h4', { key }, inline(title[1], key)));
    else if (/^>\s?/.test(line)) out.push(h('blockquote', { key }, inline(line.replace(/^>\s?/, ''), key)));
    else if (/^(-{3,}|\*{3,})$/.test(line)) out.push(h('hr', { key }));
    else out.push(h('p', { key }, inline(line.replace(/^(\s*)[-*+]\s+/, '$1• '), key)));
  }
  return out;
}

export const AskMessage = memo(function AskMessage({
  item, retry, continued = false, pending = false, onQuote,
  assistantName = '栖白', learnerName = '',
}) {
  const mine = item.role === 'user';
  if (item.role === 'notice') return h('p.mm-chat-note', null, item.text,
    item.failed && retry ? h('button', { type: 'button', onClick: retry }, '重试') : null);
  const copy = [...(item.quotes || []), item.text].filter(Boolean).join('\n\n');
  const stats = Number.isFinite(item.total);
  const whoMe = (learnerName || '').trim() || '我';
  const whoBot = (assistantName || '').trim() || '栖白';
  return h('section.mm-chat-row', { 'data-role': item.role, 'data-continued': continued },
    continued ? null : h('div.mm-chat-who', null, mine ? whoMe : [h('i', { key: 'dot' }), whoBot],
      mine && copy ? h(CodeCopyButton, { code: copy, label: '复制提问' }) : null),
    item.quotes?.map((quote, i) => h('blockquote', { key: i }, inlineNodes(quote, i))),
    item.files?.map((name, i) => h('div.mm-chat-note', { key: 'file' + i }, '附件 · ' + name)),
    item.tools?.length ? h('details.mm-chat-note', null, h('summary', null, '工具调用 · ' + item.tools.length),
      item.tools.join(' · ')) : null,
    mine ? h('div.mm-chat-question', null, item.text) : askMarkdown(item.text),
    item.note ? h('div.mm-chat-note', null, item.note) : null,
    pending ? h('div.mm-chat-note', null, item.text ? '生成中…' : '思考中…') : null,
    !mine && !pending && !continued ? h('div.mm-chat-actions', null,
      item.model ? h('span.mm-chat-model', { title: item.model }, item.model) : null,
      stats ? h('details', null, h('summary', null, item.total.toLocaleString() + ' tokens'),
        h('div', null, Number.isFinite(item.output) ? ' 输入 ' + (item.input ?? item.total - item.output) + ' · 输出 ' + item.output : '')) : null,
      item.speed ? h('span', null, item.speed + ' TPS') : null,
      retry ? h('button', { type: 'button', onClick: retry, title: '追加回答，保留原回答' }, '重新生成') : null,
      onQuote ? h('button', { type: 'button', onClick: () => onQuote(item), title: '引用这条回答到输入框' }, '引用回答') : null,
      copy ? h(CodeCopyButton, { code: copy, label: '复制回答' }) : null) : null);
});
