import { MATH_ENDPOINT } from './constants.js';

const mathEngine_DEFAULT_CSS = MATH_ENDPOINT + '/katex.min.css';
const mathEngine_DEFAULT_JS = MATH_ENDPOINT + '/katex.min.js';
const mathEngine_CACHE_LIMIT = 2000;

let mathEngine_engine = null;
let mathEngine_fetch = null;
let mathEngine_renderEngine = null;
const mathEngine_cacheFalse = new Map();
const mathEngine_cacheTrue = new Map();

// 读取资源地址
function mathSource() {
  let mathEngine_css = mathEngine_DEFAULT_CSS;
  let mathEngine_js = mathEngine_DEFAULT_JS;
  if (typeof window === 'undefined' || !window) {
    return { css: mathEngine_css, js: mathEngine_js };
  }
  const mathEngine_override = window.__MARMUSE_MATH__;
  if (mathEngine_override && typeof mathEngine_override === 'object') {
    if (typeof mathEngine_override.css === 'string') {
      mathEngine_css = mathEngine_override.css;
    }
    if (typeof mathEngine_override.js === 'string') {
      mathEngine_js = mathEngine_override.js;
    }
  }
  return { css: mathEngine_css, js: mathEngine_js };
}

// 补充样式表
function mathEngine_addStylesheet(mathEngine_css) {
  if (!mathEngine_css) {
    return;
  }
  if (typeof document === 'undefined' || !document || !document.head) {
    return;
  }
  if (typeof document.querySelector === 'function') {
    if (document.querySelector('link[data-mm-math]')) {
      return;
    }
  }
  const mathEngine_link = document.createElement('link');
  mathEngine_link.rel = 'stylesheet';
  mathEngine_link.setAttribute('data-mm-math', '');
  mathEngine_link.href = mathEngine_css;
  document.head.appendChild(mathEngine_link);
}

// 取得有效的全局引擎
function mathEngine_windowEngine() {
  if (typeof window === 'undefined' || !window) {
    return null;
  }
  const mathEngine_katex = window.katex;
  if (!mathEngine_katex) {
    return null;
  }
  if (typeof mathEngine_katex.renderToString !== 'function') {
    return null;
  }
  if (typeof mathEngine_katex.render !== 'function') {
    return null;
  }
  return mathEngine_katex;
}

// 加载脚本并等待结果
function mathEngine_loadScript(mathEngine_js) {
  return new Promise(function (mathEngine_resolve, mathEngine_reject) {
    if (typeof document === 'undefined' || !document || !document.head) {
      mathEngine_reject(new Error('公式引擎没加载成功（' + mathEngine_js + '）'));
      return;
    }
    const mathEngine_script = document.createElement('script');
    let mathEngine_settled = false;
    const mathEngine_cleanup = function () {
      if (typeof mathEngine_script.removeEventListener === 'function') {
        mathEngine_script.removeEventListener('load', mathEngine_onLoad);
        mathEngine_script.removeEventListener('error', mathEngine_onError);
      }
      mathEngine_script.onload = null;
      mathEngine_script.onerror = null;
      if (typeof mathEngine_script.remove === 'function') {
        mathEngine_script.remove();
      } else if (mathEngine_script.parentNode) {
        mathEngine_script.parentNode.removeChild(mathEngine_script);
      }
    };
    const mathEngine_onLoad = function () {
      if (mathEngine_settled) {
        return;
      }
      mathEngine_settled = true;
      mathEngine_cleanup();
      mathEngine_resolve();
    };
    const mathEngine_onError = function () {
      if (mathEngine_settled) {
        return;
      }
      mathEngine_settled = true;
      mathEngine_cleanup();
      mathEngine_reject(new Error('公式引擎没加载成功（' + mathEngine_js + '）'));
    };
    mathEngine_script.async = true;
    mathEngine_script.src = mathEngine_js;
    mathEngine_script.onload = mathEngine_onLoad;
    mathEngine_script.onerror = mathEngine_onError;
    if (typeof mathEngine_script.addEventListener === 'function') {
      mathEngine_script.addEventListener('load', mathEngine_onLoad);
      mathEngine_script.addEventListener('error', mathEngine_onError);
    }
    document.head.appendChild(mathEngine_script);
  });
}

// 启动一次获取流程
async function mathEngine_start() {
  const mathEngine_resource = mathSource();
  mathEngine_addStylesheet(mathEngine_resource.css);
  const mathEngine_ready = mathEngine_windowEngine();
  if (mathEngine_ready) {
    mathEngine_engine = mathEngine_ready;
    return mathEngine_ready;
  }
  if (!mathEngine_resource.js) {
    throw new Error('这台宿主没有备好的公式引擎（没给资源位置，window.katex 也不在）');
  }
  await mathEngine_loadScript(mathEngine_resource.js);
  const mathEngine_loaded = mathEngine_windowEngine();
  if (!mathEngine_loaded) {
    throw new Error('公式引擎加载了但没挂上（' + mathEngine_resource.js + '）');
  }
  mathEngine_engine = mathEngine_loaded;
  return mathEngine_loaded;
}

export function renderMathWith(engine, source, block) {
  if (!engine) {
    return null;
  }
  if (mathEngine_renderEngine !== engine) {
    mathEngine_renderEngine = engine;
    mathEngine_cacheFalse.clear();
    mathEngine_cacheTrue.clear();
  }
  const mathEngine_cache = block ? mathEngine_cacheTrue : mathEngine_cacheFalse;
  if (mathEngine_cache.has(source)) {
    return mathEngine_cache.get(source);
  }
  let mathEngine_result;
  try {
    const mathEngine_html = engine.renderToString(source, {
      displayMode: !!block,
      throwOnError: true,
      strict: false
    });
    mathEngine_result = { html: mathEngine_html, error: null };
  } catch (mathEngine_error) {
    const mathEngine_message = (mathEngine_error && mathEngine_error.message) || mathEngine_error;
    mathEngine_result = { html: null, error: String(mathEngine_message) };
  }
  if (mathEngine_cacheFalse.size + mathEngine_cacheTrue.size >= mathEngine_CACHE_LIMIT) {
    mathEngine_cacheFalse.clear();
    mathEngine_cacheTrue.clear();
  }
  mathEngine_cache.set(source, mathEngine_result);
  return mathEngine_result;
}

export function ensureMath() {
  if (mathEngine_engine !== null) {
    return Promise.resolve(mathEngine_engine);
  }
  if (mathEngine_fetch !== null) {
    return mathEngine_fetch;
  }
  mathEngine_fetch = mathEngine_start();
  return mathEngine_fetch;
}

export function currentMathEngine() {
  if (mathEngine_engine !== null) {
    return mathEngine_engine;
  }
  const mathEngine_ready = mathEngine_windowEngine();
  if (!mathEngine_ready) {
    return null;
  }
  mathEngine_engine = mathEngine_ready;
  if (typeof document !== 'undefined' && document) {
    const mathEngine_resource = mathSource();
    mathEngine_addStylesheet(mathEngine_resource.css);
  }
  return mathEngine_ready;
}
