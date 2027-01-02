import { INTERACTIVE_DOCUMENT_CSS } from './styles-interactive.js';
import { READER_ROUTES } from './contract.js';
import { INLINE } from './inline-render.js';
import { interactiveMathSource, interactiveText } from './interactive-text.js';
import { jsonPost, requestJson } from './http.js';

// 同一节课共用一次权限查询。只在出现交互块时请求，切换课件后由宿主重新核对。
export function makeInteractiveSession(workspace, subject, node, version) {
  const notify = new Set();
  const url = READER_ROUTES.interactive.path + '?' + new URLSearchParams({ subject, node, version });
  let key;
  const session = {
    url, version, notify, states: new Map(), values: new Map(), ports: new Set(),
    access: 'idle',
    async check(allow = false) {
      if (session.access === 'pending') return;
      session.access = 'pending';
      notify.forEach(fn => fn());
      try {
        const options = allow ? jsonPost({ workspace, allow: key }) : {};
        const { body } = await requestJson(url, options, { strict: true, requireOk: true });
        if (typeof body?.allowed !== 'boolean' || !body.key) throw new Error('授权状态不可用');
        key = body.key;
        session.access = body.allowed ? 'allowed' : 'prompt';
      } catch { session.access = 'error'; }
      notify.forEach(fn => fn());
    },
  };
  return session;
}

// 此函数以独立脚本送入不透明来源，不能引用阅读器闭包。
function interactiveBootstrap(setupText, inline) {
  const events = new Map(), pending = new Map(), state = {};
  let port, failed = false, paused = false, receiving = false;
  const send = data => port?.postMessage(data);
  const fire = (key, value) => events.get(key)?.forEach(fn => fn(value));
  const theme = {};
  window.Marmuse = {
    state, theme,
    on(key, fn) {
      if (!events.has(key)) events.set(key, new Set());
      events.get(key).add(fn);
      return () => events.get(key).delete(fn);
    },
    emit(key, value) {
      if (!receiving) send({ type: 'value', key, value });
    },
  };
  const raf = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  let sequence = 0;
  function schedule(id, item) {
    item.frame = raf(time => { pending.delete(id); item.fn(time); });
  }
  window.requestAnimationFrame = fn => {
    const item = { fn, frame: 0 };
    pending.set(++sequence, item);
    if (!paused) schedule(sequence, item);
    return sequence;
  };
  window.cancelAnimationFrame = id => {
    cancel(pending.get(id)?.frame || 0);
    pending.delete(id);
  };
  function controls() {
    return [...document.querySelectorAll('input:not([type=password]):not([type=file]),select,textarea')].slice(0, 64);
  }
  function snapshot() {
    const fields = controls().map(el => [el.value.slice(0, 512), el.checked]);
    try { send({ type: 'save', state: JSON.stringify({ fields, state }) }); } catch { /* 非 JSON 状态不参与恢复 */ }
  }
  function fail() { failed = true; send({ type: 'error' }); }
  window.addEventListener('error', fail);
  window.addEventListener('unhandledrejection', fail);
  window.addEventListener('message', function connect(e) {
    if (e.source !== parent || e.data !== 'mm-init' || !e.ports[0]) return;
    window.removeEventListener('message', connect);
    port = e.ports[0];
    if (failed) return fail();
    const loadMath = setupText(inline, () => send({ type: 'math' }));
    port.onmessage = ({ data }) => {
      if (data.type === 'math') loadMath(data.source);
      else if (data.type === 'theme') {
        Object.assign(theme, data.colors);
        for (const [key, color] of Object.entries(theme)) document.documentElement.style.setProperty('--mm-' + key, color);
        fire('theme', theme);
      } else if (data.type === 'restore') {
        Object.assign(state, data.saved.state);
        controls().forEach((el, i) => {
          const field = data.saved.fields?.[i];
          if (!field) return;
          el.value = field[0];
          if (typeof field[1] === 'boolean') el.checked = field[1];
        });
        fire('restore', state);
      } else if (data.type === 'value') {
        receiving = true;
        try { fire(data.key, data.value); } finally { receiving = false; }
      } else if (data.type === 'pause' && !paused) {
        paused = true;
        pending.forEach(item => cancel(item.frame));
        document.documentElement.classList.add('mm-paused');
        fire('pause');
        snapshot();
      } else if (data.type === 'resume' && paused) {
        paused = false;
        document.documentElement.classList.remove('mm-paused');
        pending.forEach((item, id) => schedule(id, item));
        fire('resume');
      }
    };
    document.addEventListener('click', () => queueMicrotask(snapshot));
    document.addEventListener('input', snapshot);
    document.addEventListener('change', snapshot);
    // 高倍缩放下不足 1 CSS 像素的溢出也会触发滚动条，保留小数供父页向上取整。
    new ResizeObserver(() => send({ type: 'size', height: document.body.getBoundingClientRect().height })).observe(document.body);
    send({ type: 'ready' });
  });
}

// 自适应阶段始终按全宽测量，避免滚动条挤窄等比图后被浏览器保留。达到上限后允许原生滚动条。
const interactiveMaxHeight = 1800;
const interactivePolicy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'; worker-src 'none'";

const sandboxStyle = `
@media (height < ${interactiveMaxHeight}px) { html { scrollbar-width: none; } }
${INTERACTIVE_DOCUMENT_CSS}
html body {
  font-family: var(--mm-font-family, system-ui) !important;
  font-size: var(--mm-fs-body, 16px) !important;
  line-height: var(--mm-lh-body, 1.6) !important;
}
.mm-paused * { animation-play-state: paused !important; }
`;

export function mountInteractive(slot, session, id, onError) {
  const abort = new AbortController();
  const frame = document.createElement('iframe');
  const { port1, port2 } = new MessageChannel();
  const root = slot.closest('.mm-root');
  if (!slot.style.minHeight) slot.style.minHeight = '260px';
  let loads = 0, timer, disposed = false, ready = false, visible = true, mathSent = false, count = 0, start = Date.now();
  const send = value => port1.postMessage(value);
  const syncTheme = () => {
    const style = getComputedStyle(slot);
    const colors = {
      'font-family': style.fontFamily, 'fs-body': style.fontSize, 'lh-body': style.lineHeight,
      'color-scheme': style.colorScheme,
    };
    for (const name of ['paper', 'pane', 'ink', 'accent', 'text-2', 'line', 'highlight', 'mono']) {
      const value = style.getPropertyValue('--mm-' + name).trim();
      if (value) colors[name] = value;
    }
    send({ type: 'theme', colors });
  };
  const observer = new MutationObserver(syncTheme);
  function stop() {
    disposed = true;
    clearTimeout(timer);
    abort.abort();
    session.ports.delete(port1);
    observer.disconnect();
    port1.close();
    if (!loads) port2.close();
    frame.remove();
  }
  function fail() {
    if (disposed) return;
    stop();
    slot.style.minHeight = '0';
    onError();
  }
  port1.onmessage = ({ data }) => {
    if (disposed || !data || typeof data !== 'object') return;
    if (Date.now() - start >= 1000) { count = 0; start = Date.now(); }
    if (++count > 240 || data.type === 'error') return fail();
    if (data.type === 'ready' && !ready) {
      clearTimeout(timer);
      ready = true;
      session.ports.add(port1);
      syncTheme();
      if (root) observer.observe(root, { attributes: true, attributeFilter: ['style', 'data-reader-theme', 'data-font', 'class'] });
      const saved = session.states.get(id);
      if (saved) send({ type: 'restore', saved });
      for (const [key, value] of session.values) send({ type: 'value', key, value });
      if (!visible) send({ type: 'pause' });
    } else if (data.type === 'size' && Number.isFinite(data.height)) {
      slot.style.minHeight = '0';
      frame.style.height = Math.max(48, Math.min(interactiveMaxHeight, Math.ceil(data.height))) + 'px';
    } else if (data.type === 'math' && !mathSent) {
      mathSent = true;
      interactiveMathSource().then(source => { if (!disposed) send({ type: 'math', source }); });
    } else if (data.type === 'save' && typeof data.state === 'string' && data.state.length <= 16384) {
      try { session.states.set(id, JSON.parse(data.state)); } catch { /* 无效快照 */ }
    } else if (data.type === 'value' && typeof data.key === 'string' && /^[a-z][a-z0-9_-]{0,39}$/i.test(data.key)
      && !['theme', 'pause', 'resume', 'restore'].includes(data.key)
      && (Number.isFinite(data.value) || typeof data.value === 'boolean' || (typeof data.value === 'string' && data.value.length <= 512))
      && (session.values.has(data.key) || session.values.size < 64) && data.value !== session.values.get(data.key)) {
      session.values.set(data.key, data.value);
      for (const peer of session.ports) if (peer !== port1) peer.postMessage({ type: 'value', key: data.key, value: data.value });
    }
  };
  frame.title = '交互演示 · ' + id;
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.referrerPolicy = 'no-referrer';
  frame.onload = () => {
    if (disposed) return;
    if (++loads > 1) return fail();
    frame.contentWindow.postMessage('mm-init', '*', [port2]);
  };
  timer = setTimeout(fail, 15000);
  requestJson(session.url + '&id=' + encodeURIComponent(id), { signal: abort.signal }, { strict: true, requireOk: true })
    .then(({ body }) => {
      if (disposed) return;
      if (typeof body?.html !== 'string') return fail();
      frame.srcdoc = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
        interactivePolicy + '"><style data-mm-base>' + sandboxStyle + '</style><script>(' +
        interactiveBootstrap.toString() + ')(' + interactiveText.toString() + ',' + INLINE.toString() + ');<\/script></head><body>' + body.html + '</body></html>';
      slot.append(frame);
    }).catch(fail);
  return { stop, visibility(active) { visible = active; if (ready) send({ type: active ? 'resume' : 'pause' }); } };
}
