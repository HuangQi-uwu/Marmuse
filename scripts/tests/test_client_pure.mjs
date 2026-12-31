/* .build/dsh/client.js 的纯函数与「CSS 常量」对账：固定动效、字号四档。
   ────────────────────────────────────────────────────────────────────────────────
   被测的两样都要求在**不碰 DOM** 的前提下可单测（规格 §4.4：固定动效、字号四档）。

   怎么拿到工厂里的纯函数：这个文件是构建后的浏览器插件，没有 export，纯函数活在
   `window.__ModuleLoader__.load({factory})` 的工厂闭包里。所以这里用 node:vm 把
   整份源码跑一遍，喂一个假的 window 与 require，拿到 factory 再跑一次——测试夹具
   在 window.__MARMUSE_TEST__ 为真时把纯函数挂出来。
   刻意**不**用正则去扒函数源码：那种做法一改写法就悄悄失效。

   `npm test` 里跑，不需要浏览器。
*/
import { clientTestSource } from './fixtures/client_test_source.mjs';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { extractCss, parseTokenBlock } from './fixtures/client-css.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const SOURCE = fs.readFileSync(path.join(ROOT, '.build', 'dsh', 'client.js'), 'utf8');
const CSS = extractCss(SOURCE);
const TOKENS = parseTokenBlock(CSS);

/** 把插件源码在 vm 里跑一遍，拿回它挂出来的纯函数。 */
function loadPure(saved) {
  let spec = null;
  const sandbox = {
    window: {
      __MARMUSE_TEST__: true,
      localStorage: { getItem: () => saved },
      __ModuleLoader__: { load(loaded) { spec = loaded; } },
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(clientTestSource(), vm.createContext(sandbox), { filename: '.build/dsh/client.js' });
  assert.ok(spec && typeof spec.factory === 'function', '插件没有调 window.__ModuleLoader__.load({factory})');
  // 工厂只 require 冻结模块表里的 react；这里给一个不碰 DOM 的桩。
  const react = {
    createElement: () => null,
    Fragment: Symbol('react.fragment'),
    // ② 的渲染边界要 `extends React.Component`：只为「工厂能物化」给个最小基类
    Component: class Component {
      constructor(props) { this.props = props; this.state = this.state || {}; }

      setState(patch) { this.state = Object.assign({}, this.state, patch || {}); }
    },
    useState: () => [undefined, () => {}],
    useEffect: () => {},
    useMemo: () => undefined,
    useRef: () => ({ current: null }),
    useCallback: (fn) => fn,
  };
  const mod = spec.factory((name) => (name === 'react' ? react : undefined));
  const pure = sandbox.window.__MARMUSE_PURE__;
  assert.ok(pure, '工厂没有挂 window.__MARMUSE_PURE__（纯函数外露钩子被删了？）');
  assert.ok(mod && typeof mod.apply === 'function', '工厂没有返回 { inject, apply }');
  return pure;
}

const PURE = loadPure();
const { FONT_LEVELS } = PURE;
test('无字号偏好或无效时使用中号，旧档位按原键读取', () => {
  assert.equal(PURE.readFont(), 'medium');
  assert.equal(loadPure('特大').readFont(), 'medium');
  for (const level of FONT_LEVELS) assert.equal(loadPure(level).readFont(), level);
});

/* ── 固定全动效守卫（无顶栏动效档按钮）────────────────────────────────── */

test('普通并排栏遵循系统动效偏好，查找、抽屉与悬浮问答直接显示', () => {
  assert.equal(TOKENS.get('--mm-motion')?.fallback, '140ms', 'token 块中应定义默认全动效 --mm-motion: 140ms');
  assert.match(CSS, /@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\.mm-lesson > \.mm-left:not\(\[data-panel="find"\]\)\s*\{[^}]*animation: mm-slide-left[^}]*\}\s*\.mm-lesson > \.mm-right\s*\{[^}]*animation: mm-slide-right/);
  assert.doesNotMatch(CSS, /\.mm-(?:drawer|floatask)\s*\{[^}]*animation\s*:/);
  assert.match(CSS, /@keyframes\s+mm-fade/);
  assert.match(CSS, /scroll-behavior\s*:\s*smooth/);
  assert.ok(!/\.mm-motionpick\b/.test(CSS), '不应存在顶栏动效档选择器样式');
});

test('数学公式排版：块级公式无灰底且清重复外边距、后续句不缩进、行内公式不拆行', () => {
  assert.match(CSS, /\.mm-doc\s+\.mm-math-block\s*\+\s*p\s*\{\s*text-indent:\s*0;\s*\}/);
  assert.match(CSS, /\.mm-math\s+\.katex\s*\{\s*white-space:\s*nowrap;\s*\}/);
  assert.match(CSS, /\.mm-math-block\s+\.katex-display\s*\{\s*margin:\s*0;\s*\}/);
  const blockRule = /\.mm-math-block\s*\{([^}]*)\}/.exec(CSS);
  assert.ok(blockRule && !/background\s*:/.test(blockRule[1]), '块级公式不再套灰底背景');
});

/* ── 字号四档 ──────────────────────────────────────────────────────────── */

test('四档课件和题目同步缩放，控件沿用默认档', () => {
  assert.deepEqual([...FONT_LEVELS], ['standard', 'medium', 'large', 'xlarge']);
  const sizes = [
    [15, 17, 20, 21, 29, 14],
    [17, 20, 22, 24, 33, 16],
    [20, 23, 26, 28, 38, 18],
    [23, 27, 30, 32, 44, 21],
  ];
  const fields = ['body', 'lead', 'h2', 'hero', 'h1', 'code'];
  assert.doesNotMatch(CSS, /\.mm-root\[data-font="\w+"\]\s*\{/);
  for (const [index, level] of FONT_LEVELS.entries()) {
    const scope = '.mm-root[data-font="' + level + '"] :is(.mm-doc, .mm-q, .mm-agroup__text)';
    const block = CSS.split(scope)[1]?.split('}')[0];
    if (index) {
      assert.ok(block, scope);
      assert.match(block, /font-size:\s*var\(--mm-fs-body\)/);
      assert.doesNotMatch(block, /--mm-lh-body:/);
    }
    for (const [j, field] of fields.entries()) {
      const name = '--mm-fs-' + field;
      const actual = index ? block.split(name + ':')[1]?.split(';')[0].trim() : TOKENS.get(name).fallback;
      assert.equal(actual, sizes[index][j] + 'px', level + ' ' + field);
    }
  }
});
