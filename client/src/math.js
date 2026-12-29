import { h, memo, useEffect, useRef, useState } from './runtime.js';
import { currentMathEngine, renderMathWith, ensureMath } from './math-engine.js';
import { observeBlockMath, scheduleMathSettled } from './math-layout.js';

/**
 * 一个数学元素：**先显示 TeX 原文**，引擎到位后换成排版结果。
 *
 * 用 `renderToString` + `dangerouslySetInnerHTML`，而不是 `katex.render(tex, el)`：这一层
 * 由 React 管，命令式地改它的子节点会在下一次重画时打架（React 去删它以为还在的节点，
 * 报 `removeChild`）。走 state 就是「排版结果也是一份状态」，重画多少次都对。
 *
 * 标注锚点（③）给这个组件加了两样东西：
 *   · `data-tex`：数学元素在**块纯文本**里算一个原子，取的是 TeX 原文而不是排版字形——
 *     DOM 侧的文本 walker 见 `data-tex` 就整块当原子，不往里走；
 *   · `anchorLine`：块级公式（`$$…$$`）是叶子块，根元素要挂 `data-line`。
 * 排版完成（或失败）之后 dispatch 一个 window 事件：高亮覆盖层要等公式落位再量矩形，
 * 否则量到的是「TeX 原文还在上屏」那一帧的几何（KaTeX 排版会改行高）。
 */
const INLINE_WRAP_THRESHOLD = 16;   // 超过该长度的行内公式允许在顶层运算符处自然折行

export const MathSpan = memo(function MathSpan({ tex, block, anchorLine }) {
  const [state, setState] = useState({ html: null, error: null });
  const blockRef = useRef(null);
  const source = String(tex == null ? '' : tex);
  const cls = block
    ? 'mm-math-block'
    : (source.length > INLINE_WRAP_THRESHOLD ? 'mm-math mm-math--wrap' : 'mm-math');
  const readyEngine = currentMathEngine();
  const synced = readyEngine ? renderMathWith(readyEngine, source, block) : null;
  useEffect(() => {
    if (readyEngine) return undefined;
    let alive = true;
    // 换了一个公式（同一个座位上的组件被复用）就回到「先显示原文」那一态
    setState((prev) => (prev.html === null && prev.error === null ? prev : { html: null, error: null }));
    ensureMath().then((engine) => {
      if (!alive) return;
      setState(renderMathWith(engine, source, block));
    }, (error) => {
      if (alive) setState({ html: null, error: String((error && error.message) || error) });
    });
    return () => { alive = false; };
  }, [readyEngine, source, block]);
  // 仅当异步降级态完成排版后合并派发一次通知，避免几十个公式各触发一次整页 DOM 重扫。
  useEffect(() => {
    if (state.html === null && state.error === null) return;
    scheduleMathSettled();
  }, [state.html, state.error]);
  const view = synced || state;
  // 不可拆的超宽块级公式（如大矩阵/多列数组）按容器宽度自动微缩字号，彻底避免横向或纵向滚动条。
  useEffect(() => {
    if (!block || view.html === null) return undefined;
    const el = blockRef.current;
    if (!el || typeof el.querySelector !== 'function') return undefined;
    return observeBlockMath(el);
  }, [block, view.html, source]);
  const attrs = {
    className: cls,
    'data-tex': source,
    'data-line': anchorLine == null ? null : anchorLine,
  };
  if (block) attrs.ref = blockRef;
  if (view.html !== null) {
    return h(block ? 'div' : 'span', Object.assign({}, attrs, { dangerouslySetInnerHTML: { __html: view.html } }));
  }
  return h(block ? 'div' : 'span', attrs,
    source,
    view.error ? h('span', { className: 'mm-math__bad', role: 'status' }, '公式没排出来：' + view.error) : null);
});

/* 题库字段（题面 / 选项 / 参考答案 / 判分要点 / 解析）**只接数学式**这一件事：
   它们是纯文本字段，粗体/反引号/链接那套行内标记不在本票范围里——带进去就是行为变化。
   判据与正文同一份：`$…$` 行内、`$$…$$` 块级。 */
const MATH_ONLY = /(\$\$[\s\S]+?\$\$|\$[^$\n]+\$)/g;

export function mathNodes(text, keyPrefix) {
  const out = [];
  const fromMathOnly = (chunk) => {
    chunk.split(MATH_ONLY).filter((part) => part !== '' && part != null).forEach((part) => {
      const key = keyPrefix + '-' + out.length;
      if (/^\$\$[\s\S]+\$\$$/.test(part)) out.push(h(MathSpan, { key, tex: part.slice(2, -2), block: true }));
      else if (/^\$[^$\n]+\$$/.test(part)) out.push(h(MathSpan, { key, tex: part.slice(1, -1) }));
      else out.push(part);
    });
  };
  // `\$` 是字面美元号（与正文 format.ts:1264 同口径），不参与 `$…$` 配对。
  String(text == null ? '' : text).split(/(\\\$)/).forEach((chunk) => {
    if (chunk === '') return;
    if (chunk === '\\$') out.push('$');
    else fromMathOnly(chunk);
  });
  return out;
}

/* 题库的整段字段按行渲染：``` 围栏内逐字保留、不参与 `$…$` 配对（与正文
   format.ts:693 的围栏同口径），围栏外仍走 mathNodes。 */
const MATH_FENCE = /^\s*```/;

export function mathParagraphs(text, keyPrefix) {
  let fenced = false;
  return String(text == null ? '' : text).split('\n').map((line, index) => {
    const marker = MATH_FENCE.test(line);
    const literal = fenced || marker;
    if (marker) fenced = !fenced;
    return h('p', { key: keyPrefix + index }, literal ? line : mathNodes(line, keyPrefix + index));
  });
}
