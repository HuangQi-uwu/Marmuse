import { InteractiveBlock } from './interactive-block.js';
import { noticeBox } from './ui-feedback.js';
import { readerImage } from './reader-host.js';
import { assetUrl, relatedTarget } from './markdown.js';
import { React, h } from './runtime.js';
import { MathSpan } from './math.js';
import { allowedLink, inlineNodes } from './inline-render.js';
import { highlightedCode, CodeCopyButton } from './code-render.js';

/* ── 块 → React 元素 ──────────────────────────────────────────────────── */

/**
 * `::: related` 里的**一条**：三种去向各一种元素（判据在 `relatedTarget`，上面与解析放在一起）。
 * `open` 拿不到时退成纯文字——开不了就别画成链接（例如 RESOURCES.md 那个 `ctx: {}` 的折叠块）。
 */
function relatedItemNode(item, open, nodes) {
  const target = item.href && allowedLink(item.href) ? relatedTarget(item.href, nodes) : { kind: 'missing' };
  if (target.kind === 'lesson' && open) {
    return h('button', {
      type: 'button',
      className: 'mm-related__link',
      'data-node': target.id,
      onClick: () => open(target.id),
    }, item.text);
  }
  if (target.kind === 'external') {
    return h('a', { href: item.href, target: '_blank', rel: 'noreferrer' }, item.text);
  }
  return h('span', null, item.text);
}

export function Block({ block, ctx }) {
  // 标注锚点（③）：每个**叶子块**的根元素挂 `data-line`（它在正文里的起始行号，见 parseBlocks）。
  // 划选捕获靠它认「这一段落在哪一块」，高亮覆盖层靠它把标段贴回正确的块。
  // 容器块（callout / practice）与 quiz 不挂：它们的行号属于内部块 / 不是正文。
  const line = block.line == null ? null : block.line;
  const codeCtx = ctx && ctx.onCodeFocus ? { ...ctx, origin: line } : null;
  switch (block.type) {
    case 'interactive':
      return ctx?.interactive ? h(InteractiveBlock, { session: ctx.interactive, id: block.id, key: JSON.stringify([ctx.interactive.version, block.id]) })
        : h('span.mm-meta', null, '交互演示 · ', block.id);
    case 'heading':
      return h(block.level >= 3 ? 'h3' : 'h2', { 'data-line': line }, inlineNodes(block.text, 'hd'));
    case 'para':
      return h('p', { 'data-line': line }, inlineNodes(block.text, 'para', codeCtx));
    case 'quote':
      return h('blockquote.mm-quote', { 'data-line': line }, inlineNodes(block.text, 'quote', codeCtx));
    case 'math':
      // 块级公式：类名与样式不动（`.mm-math-block` 是容器），内容交给同一个 MathSpan；
      // 公式是叶子块，行号挂在 MathSpan 的根元素上（它还要 `data-tex` 给文本 walker 用）
      return h(MathSpan, { tex: block.tex, block: true, anchorLine: line });
    case 'list': {
      // 条目可能是 `{ text, children }`（解析器产出），也可能还是裸字符串
      // （`::: resources` / `::: related` 那些老路径、以及外部喂进来的块）。
      // 两种都认：渲染层只取「这一条的文字」，有子列表就再挂一层。
      // 子列表的缩进交给 CSS 的 2 字符一层，这里**不写内联 padding**——层级缩进只有一个出处。
      const renderItems = (items, keyPrefix) => (items || []).map((item, i) => {
        // 空条目先判：`::: resources` 的老数据、外部喂进来的块里可能夹着 null/undefined，
        // 先取 `item.text` 会在渲染里抛 TypeError，整页跟着白屏。`== null` 只挡这两个，
        // 空字符串是合法的裸条目（老路径里就是空一行，渲染成空的 <li> 即可）。
        if (item == null) return null;
        const text = typeof item === 'string' ? item : item.text;
        const children = typeof item === 'string' ? null : item.children;
        return h('li', { key: keyPrefix + i },
          inlineNodes(text, keyPrefix + i, codeCtx),
          children
            ? h(children.ordered ? 'ol' : 'ul', null, renderItems(children.items, keyPrefix + i + '.'))
            : null);
      });
      return h(block.ordered ? 'ol' : 'ul', { 'data-line': line }, renderItems(block.items, 'li'));
    }
    case 'code': {
      // 三档行在渲染层按行首前缀判：`> ` 命令、`# ` 注释、其余输出。
      // 只加一个呈现用的类名，行的原文一字不动（前缀不删不重写、空白不动）。
      // 顶栏写语言标记（`term`、`js`…）：原来那支写死的终端块标题跟这一处渲染一起删了
      // ——`term` 本来就是语言标记本身，不必另起一个说法。
      const tier = (line) => (line.startsWith('> ') ? 'cmd' : (line.startsWith('# ') ? 'cmt' : 'out'));
      const lines = String(block.code).split('\n');
      const codeFocus = ctx && ctx.codeFocus && ctx.codeFocus.block.line === block.line ? ctx.codeFocus : null;
      const hits = new Set(codeFocus?.hits);
      // `::: code` 的两个槽。`alt` 是**这一块的无障碍名字**——代码块不是图，不冒充
      // `role="img"`（那是 `::: svg` 的落法），用 `role="group"` + `aria-label`：读屏软件进
      // 这一块时会报出组名，长代码块的「一句话替代文字」因此读得到；围栏没有 alt，属性不加。
      // `caption` 落在**框内**、代码那一层下方（`.mm-code` 自己的框里），由 `inlineNodes`
      // 走行内语法；不编号——「图 N ·」是图的序列。
      // 两个槽都只由 `::: code` 产出（围栏解析出来的块没有这两个字段），所以围栏的呈现一字不变。
      return h('div', {
        className: 'mm-code',
        'data-line': line,
        role: block.alt ? 'group' : null,
        'aria-label': block.alt || null,
      },
        h('div', { className: 'mm-code__bar' },
          h('span', { className: 'mm-code__dots', 'aria-hidden': 'true' },
            h('span', { className: 'mm-code__dot' }),
            h('span', { className: 'mm-code__dot' }),
            h('span', { className: 'mm-code__dot' })),
          h('span', { className: 'mm-code__lang' }, block.lang || 'text'),
          h(CodeCopyButton, { code: block.code })),
        h('div', { className: 'mm-code__body' },
          h('div', { className: 'mm-code__gutter', 'aria-hidden': 'true' },
            lines.map((_, i) => h('span', {
              key: i, className: 'mm-code__ln' + (hits.has(i) ? ' mm-code__ln--match' : ''),
            }, String(i + 1)))),
          h('pre', null, h('code', null, lines.map((line, i) =>
            h('span', { key: i, className: 'mm-code__line mm-code__line--' + tier(line)
              + (hits.has(i) ? ' mm-code__line--match' : '') },
              codeFocus ? highlightedCode(line, codeFocus.term) : line))))),
        block.caption
          ? h('p', { className: 'mm-code__caption' }, inlineNodes(block.caption, 'codecap'))
          : null);
    }
    case 'table':
      return h('div', { className: 'mm-table-wrap', 'data-line': line },
        h('table', { className: 'mm-table' },
          h('thead', null, h('tr', null, block.head.map((cell, i) => h('th', { key: i }, inlineNodes(cell, 'th-' + i, codeCtx))))),
          h('tbody', null, block.rows.map((row, r) => h('tr', { key: r },
            row.map((cell, c) => h('td', { key: c }, inlineNodes(cell, 'td-' + r + '-' + c, codeCtx))))))));
    case 'figure': {
      const caption = block.caption
        ? h('figcaption', null, block.figureNo ? h('b', null, '图 ' + block.figureNo + ' · ') : null, inlineNodes(block.caption, 'cap'))
        : null;
      const vector = block.kind === 'svg';
      const alt = vector ? block.alt || block.caption || '配图' : block.alt;
      const src = vector ? svgImageUrl(block.svg)
        : assetUrl((ctx.subject && ctx.subject.slug) || '', (ctx.node && ctx.node.lesson) || '', block.src);
      return h('figure', { className: 'mm-figure', 'data-line': line },
        h('div', { className: 'mm-figure__frame' },
          src ? h(readerImage(src), { src, alt, className: vector ? 'mm-figure__svg' : undefined, loading: vector ? 'eager' : 'lazy' }) : alt),
        caption);
    }
    case 'callout':
      return noticeBox(block.tone === 'warn' ? 'warn' : block.tone === 'tip' ? 'brand' : null, null,
        h('div', null,
          block.title ? h('b', null, block.title) : null,
          h('div', null, h(Blocks, { blocks: block.blocks, ctx }))));
    case 'practice':
      return h('section', { className: 'mm-practice' },
        h('div', { className: 'mm-practice__head' }, block.title || block.kind, h('span', null, block.kind)),
        h('div', { className: 'mm-practice__body' }, h(Blocks, { blocks: block.blocks, ctx })));
    case 'resources':
      return noticeBox('brand', { as: 'section', 'data-line': line },
        h('div', null,
          h('b', null, '参考资源'),
          h('ul', { style: { margin: '4px 0 0', paddingLeft: '1.2em' } }, block.items.map((item, i) => h('li', { key: i },
            item.href && allowedLink(item.href) ? h('a', { href: item.href, target: '_blank', rel: 'noreferrer' }, item.text) : h('span', null, item.text),
            item.note ? h('span', { className: 'mm-meta' }, ' · ' + item.note) : null)))));
    /* `related` 的条目按去向分三支渲染（判据在 `relatedTarget`，只看 href 与本科目的
       节点清单）：外链照旧开新窗口、本科目里真有的那一课就地打开（`ctx.openLesson` = 左栏
       节点树那条 `onLesson`）、认不出来的那条**不给链接**只留文字。第三种是刻意的：写错的
       相对路径渲染成 `<a>` 就是一个点了没反应的新窗口（学生那边看着像死页）。
       站内那一支用 `<button>` 而不是 `<a href>`：它没有可打开的地址，路由也不新增
       （渲染成 `<a>` 还会被打开器当成外链、键盘顺序也走不到 `goLesson`）。 */
    case 'related': {
      const open = ctx.openLesson;
      const nodes = (ctx.subject && ctx.subject.nodes) || [];
      return noticeBox(null, { 'data-line': line },
        h('div', null, h('ul', { style: { margin: 0, paddingLeft: '1.2em' } }, block.items.map((item, i) => h('li', { key: i },
          relatedItemNode(item, open, nodes))))));
    }
    case 'quiz':
      return ctx.renderAnchor ? ctx.renderAnchor(block) : null;
    default:
      return noticeBox('warn', { 'data-line': line },
        h('div', null, h('b', null, '这个块阅读端还不认识：' + block.name), h('div', null, block.text)));
  }
}

// 课件标签只交给图片解码器，避免把事件属性和样式插进宿主 DOM。
// 独立 SVG 需要命名空间，兼容原先省略 xmlns 的课件。
function svgImageUrl(svg) {
  if (!svg) return '';
  const source = /^<svg\s[^>]*?\bxmlns\s*=/.test(svg)
    ? svg : svg.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source.toWellFormed());
}

export function Blocks({ blocks, ctx }) {
  // 每个小节独立扫描，关联当前段落前最近且含该名称的代码示例。
  const examples = ((ctx && ctx.codeExamples) || []).slice();
  return h(React.Fragment, null, blocks.map((block, i) => {
    if (block.type === 'code') examples.push(block);
    return h(Block, { block, ctx: Object.assign({}, ctx, { codeExamples: examples.slice() }), key: i });
  }));
}
