import { clientTestSource } from './fixtures/client_test_source.mjs';
/* 答疑会话恢复顺序：优先使用缓存 ID，再匹配历史标题，无法复用时才新建。使用带 localStorage 的模拟窗口。 */
import test from 'node:test';
import assert from 'node:assert/strict';

const SOURCE = clientTestSource();
const MEMORY_KEY = 'marmuse.ask.sessions.v1';

/* ── 自建加载器：沙箱 window 带 localStorage，React 是按帧喂值的桩 ────────── */

function makeStorage(initial) {
  const store = new Map(Object.entries(initial || {}));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); },
  };
}

/* 桩读模块级变量（不是捕获数组）：mountPanel 每次渲染都会重设 frames/pendingEffects。 */
let frames = null;
let frameIndex = 0;
let pendingEffects = [];

function stubReact() {
  const Fragment = Symbol('react.fragment');
  return {
    Fragment,
    // 类组件的基类。这份桩只求「工厂能物化」：
    // 边界里的 getDerivedStateFromError / componentDidCatch 在 Node 侧一次也跑不到。
    Component: class Component {
      constructor(props) { this.props = props; this.state = this.state || {}; }

      setState(patch) {
        const next = typeof patch === 'function' ? patch(this.state, this.props) : patch;
        this.state = Object.assign({}, this.state, next || {});
      }
    },
    createElement: (type, props, ...children) => ({
      type, props: props || {},
      children: children.length <= 1 ? children[0] : children,
    }),
    useState: (initial) => {
      const index = frameIndex++;
      const has = frames !== null && index < frames.length;
      return [has ? frames[index] : (typeof initial === 'function' ? initial() : initial), () => {}];
    },
    useEffect: (fn) => { if (typeof fn === 'function') pendingEffects.push(fn); },
    useMemo: (compute) => compute(),
    useCallback: (fn) => fn,
    useRef: (initial) => ({ current: initial === undefined ? null : initial }),
  };
}

let internals = null;
let clientStorage = null; // 工厂闭包捕获的那份 localStorage（与 read/write 同一个对象）
let pluginCache = null;   // 同一次工厂执行返回的插件（AskPanel 与 plugin 必须同一个闭包）

/** 加载一次（缓存）：拿到工厂闭包里的内部件（含 AskPanel 与记忆表两端）。 */
function loadClient() {
  if (internals) return internals;
  const loaded = [];
  clientStorage = makeStorage();
  const sandbox = { __ModuleLoader__: { load: (entry) => loaded.push(entry) }, localStorage: clientStorage };
  new Function('window', 'document', 'navigator', SOURCE)(sandbox, undefined, undefined);
  assert.equal(loaded.length, 1, '插件应当恰好注册一次');
  let captured = null;
  globalThis.__marmuse_client_internals = (value) => { captured = value; };
  try {
    pluginCache = loaded[0].factory((name) => (name === 'react' ? stubReact() : undefined));
  } finally {
    delete globalThis.__marmuse_client_internals;
  }
  assert.ok(captured, 'client.js 没有挂出内部件钩子');
  internals = captured;
  // 套件直接操作记忆表时也走同一份 storage（闭包里 window.localStorage 就是它）
  globalThis.localStorage = clientStorage;
  return internals;
}

/** 照宿主姿势把假服务交进闭包（组件读 hostServices）。必须用同一个工厂实例的 plugin。 */
function applyServices(ctx) {
  pluginCache.apply({
    get: (name) => (name === 'sessions' ? ctx.sessions : undefined),
    slots: { inject: (seat, callback) => { callback(); }, register: () => null },
  });
}

/* ── 挂载辅助：把 AskPanel 渲到第一帧并跑掉挂载 effect ─────────────────── */

/** 面板的 hook 次序：sessionId / held / error / busy / menuOpen（useRef、useEffect 不占帧）。 */
function panelFrame({ sessionId = null, menuOpen = false } = {}) {
  return [sessionId, null, null, false, menuOpen];
}

/** 假会话服务（与 test_client_ask_panel.mjs 的 fakeSessions 同形，取最小面）。 */
function fakeCtx(sessionsRows) {
  const state = {
    ids: sessionsRows.map((row) => row.id),
    byId: Object.fromEntries(sessionsRows.map((row) => [row.id, row])),
    phase: 'ready',
    projectionsBySession: {},
  };
  const sessions = {
    list: { getSnapshot: () => state, subscribe: () => () => {} },
    retain: (id) => ({ sessionId: id, binding: { sessionId: id }, ready: Promise.resolve(), release: () => {} }),
    refresh: () => Promise.resolve(),
  };
  return { sessions };
}

function fakeKit() {
  const SessionProvider = (props) => props.children;
  const renderFactorySlot = (name, props) => ({
    type: 'div', props: { 'data-proto': 'host-conversation', 'data-name': name, 'data-variant': props && props.variant }, children: null,
  });
  return { SessionProvider, renderSlot: () => null, renderFactorySlot };
}

/** 渲一块面板（第一帧）并跑掉挂载 effect；返回原始元素树。fetch 由 mountPanel 预先装好。 */
function renderOnce(ctx, { workspace, subjects, subject = '计算机网络', node = '子网与掩码', sessionId = null, menuOpen = false } = {}) {
  const { AskPanel } = loadClient();
  frames = panelFrame({ sessionId, menuOpen });
  frameIndex = 0;
  pendingEffects = [];
  try {
    return AskPanel({
      workspace, subjects, subject: { slug: 'computer-networks', name: subject },
      node: { id: 'net.mask', title: node },
      quote: null, hostKit: fakeKit(),
    });
  } finally {
    frames = null;
    frameIndex = 0;
  }
}

async function drain() {
  for (const fn of pendingEffects.splice(0)) { const out = fn(); void out; }
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * 挂一块面板：清记忆表、写 seed、接线假服务、渲染第一帧、跑挂载 effect。
 * 返回断言把手：POST 账目、记忆表 dump、重挂。
 */
async function mountPanel({ workspace, subjects, seed, sessions: sessionsRows = [], subject = '计算机网络', node = '子网与掩码' } = {}) {
  loadClient();
  clientStorage.removeItem(MEMORY_KEY);
  for (const [key, id] of Object.entries(seed || {})) clientStorage.setItem(MEMORY_KEY, JSON.stringify({ ...JSON.parse(clientStorage.getItem(MEMORY_KEY) || '{}'), [key]: id }));
  const ctx = fakeCtx(sessionsRows);
  applyServices(ctx);
  const calls = [];
  const reply = { available: true, ok: true, sessionId: 'sess-new-' + Math.random().toString(16).slice(2), title: null, renamed: true };
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, json: async () => reply };
  };
  const tree = renderOnce(ctx, { workspace, subjects, subject, node });
  await drain();
  return {
    calls,
    createdId: () => (calls.length ? reply.sessionId : null),
    dump: () => {
      const raw = clientStorage.getItem(MEMORY_KEY);
      return raw ? JSON.parse(raw) : null;
    },
    remount: async () => {
      const again = renderOnce(ctx, { workspace, subject, node });
      await drain();
      return again;
    },
    ctx,
    tree,
  };
}

/* ══ 一、记忆表两端：读写都不抛 ═══════════════════════════════════════════ */

test('记忆表：读——没存过/坏值/数组都当没有，绝不抛', () => {
  const { readAskSessionMemory, writeAskSessionMemory } = loadClient();
  clientStorage.removeItem(MEMORY_KEY);
  assert.deepEqual(readAskSessionMemory(), {}, '没存过');
  writeAskSessionMemory('临时课', 'tmp-1');
  assert.equal(readAskSessionMemory()['临时课'], 'tmp-1');
  globalThis.localStorage.setItem(MEMORY_KEY, '{{{bad');
  assert.deepEqual(readAskSessionMemory(), {}, '坏 JSON');
  globalThis.localStorage.setItem(MEMORY_KEY, JSON.stringify([1, 2]));
  assert.deepEqual(readAskSessionMemory(), {}, '数组不是表');
  globalThis.localStorage.setItem(MEMORY_KEY, JSON.stringify('str'));
  assert.deepEqual(readAskSessionMemory(), {}, '字符串不是表');
});

test('记忆表：写——封顶 64 条丢最早写的；空标题/空 id 不写', () => {
  const { writeAskSessionMemory, readAskSessionMemory } = loadClient();
  clientStorage.removeItem(MEMORY_KEY);
  writeAskSessionMemory('', 'sess-1');
  writeAskSessionMemory('栖白答疑 · 数学', '');
  assert.deepEqual(readAskSessionMemory(), {}, '空参数不写');
  for (let i = 0; i < 70; i++) writeAskSessionMemory('课-' + i, 'id-' + i);
  const table = readAskSessionMemory();
  assert.equal(Object.keys(table).length, 64);
  assert.equal(table['课-69'], 'id-69', '最新一条要在');
  assert.equal(table['课-0'], undefined, '最早的一条被挤掉');
  assert.equal(table['课-5'], undefined);
  assert.equal(table['课-6'], 'id-6', '边界后第一条要在');
});

test('记忆表：无痕模式（localStorage 抛）读写都静默，不把面板带崩', () => {
  // 另开一个沙箱：localStorage 的每个方法都抛（工厂闭包捕获的就是这份）
  const loaded = [];
  const throwing = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
    removeItem() { throw new Error('blocked'); },
  };
  new Function('window', 'document', 'navigator', SOURCE)(
    { __ModuleLoader__: { load: (entry) => loaded.push(entry) }, localStorage: throwing }, undefined, undefined);
  let captured = null;
  globalThis.__marmuse_client_internals = (value) => { captured = value; };
  try {
    loaded[0].factory((name) => (name === 'react' ? stubReact() : undefined));
  } finally {
    delete globalThis.__marmuse_client_internals;
  }
  assert.doesNotThrow(() => captured.readAskSessionMemory());
  assert.doesNotThrow(() => captured.writeAskSessionMemory('栖白答疑 · 数学 · 一元二次方程', 'sess-1'));
  assert.deepEqual(captured.readAskSessionMemory(), {});
});

/* ══ 二、挂载三级认领：记忆 → 标题快照 → 才建 ════════════════════════════ */

const SUBJECT_NAME = '计算机网络';
const NODE_TITLE = '子网与掩码';
const SEP = loadClient().ASK_SESSION_SEP;
const TITLE = `栖白答疑${SEP}${SUBJECT_NAME}${SEP}${NODE_TITLE}`;

test('挂载：记忆命中就直接认回那条会话，不发 POST、不建新的', async () => {
  const env = await mountPanel({ seed: { [TITLE]: 'sess-kept' } });
  assert.deepEqual(env.calls, []);
});

test('挂载：没记忆时标题快照认得出（老会话/换浏览器），同样不建', async () => {
  const env = await mountPanel({ sessions: [{ id: 'sess-old', title: TITLE }] });
  assert.deepEqual(env.calls, []);
});

test('挂载：记忆与快照都没有才建，建成写回记忆（重挂不再建第二条）', async () => {
  const env = await mountPanel();
  assert.equal(env.calls.length, 1, '只建一条');
  assert.equal(env.calls[0].url, '/api/marmuse/qa/session');
  assert.equal(env.dump()[TITLE], env.createdId(), '建成要写回记忆');
  await env.remount();
  assert.equal(env.calls.length, 1, '重挂不再建：记忆命中');
});

test('挂载：宿主标题还没投影出来（快照认不出）时，记忆兜底也不建', async () => {
  const env = await mountPanel({ seed: { [TITLE]: 'sess-mem' }, sessions: [{ id: 'sess-noise', title: '别的会话' }] });
  assert.deepEqual(env.calls, []);
});

test('换节点：另一课没记忆、快照也没有时照常建，原课的记忆不受影响', async () => {
  const env = await mountPanel({ seed: { [TITLE]: 'sess-kept' }, node: '二次函数图像' });
  assert.equal(env.calls.length, 1, '新节点照常建');
  assert.equal(env.dump()[TITLE], 'sess-kept', '原课记忆不动');
  assert.equal(env.dump()['栖白答疑' + SEP + SUBJECT_NAME + SEP + '二次函数图像'], env.createdId());
});

/* ══ 三、历史项点选写回 ══════════════════════════════════════════════════ */

test('历史项：点「上一段会话」里哪条，哪条写进记忆成为这一课的恢复目标', async () => {
  const findByProp = (node, key, value, found = []) => {
    if (node === null || node === undefined || typeof node !== 'object') return found;
    if (Array.isArray(node)) { for (const item of node) findByProp(item, key, value, found); return found; }
    if (node.props && node.props[key] === value) found.push(node);
    if ('children' in node) findByProp(node.children, key, value, found);
    if (node.props && node.props.children !== undefined) findByProp(node.props.children, key, value, found);
    return found;
  };
  const rows = [{ id: 'sess-a', title: TITLE }, { id: 'sess-b', title: TITLE }];
  const env = await mountPanel({ sessions: rows, seed: {} });
  // 把面板驱到 menuOpen 帧再渲染，找出历史项按钮
  const tree = renderOnce(env.ctx, { sessionId: 'sess-a', menuOpen: true });
  const [menu] = findByProp(tree, 'data-proto', 'qa-history-menu');
  const items = findByProp(menu.type(menu.props), 'data-proto', 'qa-history-item');
  assert.equal(items.length, 2, '历史项应当列出来');
  // 点第二条（旧的那条）
  items[1].props.onClick();
  assert.equal(env.dump()[TITLE], 'sess-b', '点谁，谁写进记忆');
});

test('同名课程的同名课节不按历史标题认领会话', async () => {
  const env = await mountPanel({
    workspace: '/second',
    subjects: [{ slug: 'copy', name: '计算机网络', nodes: [{ id: 'net.mask', title: '子网与掩码' }] }],
    sessions: [{ id: 'other-course', title: TITLE, meta: { cwd: '/second' } }],
  });
  assert.equal(env.calls.length, 1);
  assert.equal(env.dump()[JSON.stringify(['/second', 'computer-networks', 'net.mask'])], env.createdId());
});

test('点击他课历史会话不覆盖本课答疑记忆', async () => {
  const findByProp = (node, key, value, found = []) => {
    if (node === null || node === undefined || typeof node !== 'object') return found;
    if (Array.isArray(node)) { for (const item of node) findByProp(item, key, value, found); return found; }
    if (node.props && node.props[key] === value) found.push(node);
    if ('children' in node) findByProp(node.children, key, value, found);
    if (node.props && node.props.children !== undefined) findByProp(node.props.children, key, value, found);
    return found;
  };
  const key = JSON.stringify(['/ws', 'computer-networks', 'net.mask']);
  const rows = [
    { id: 'sess-here', title: TITLE, meta: { cwd: '/ws' } },
    { id: 'sess-other', title: '栖白答疑' + SEP + '线性代数' + SEP + '矩阵乘法', meta: { cwd: '/ws' } },
  ];
  const env = await mountPanel({ workspace: '/ws', sessions: rows, seed: { [key]: 'sess-here' } });
  const tree = renderOnce(env.ctx, { workspace: '/ws', sessionId: 'sess-here', menuOpen: true });
  const [menu] = findByProp(tree, 'data-proto', 'qa-history-menu');
  const other = findByProp(menu.type(menu.props), 'data-session', 'sess-other')[0];
  assert.ok(other, '应当列出他课历史会话');
  other.props.onClick();
  assert.equal(env.dump()[key], 'sess-here', '查看他课历史不覆盖本课记忆');
});

test('工作区和节点隔离答疑记忆，另一工作区的同名会话不能自动接管', async () => {
  const key = workspace => JSON.stringify([workspace, 'computer-networks', 'net.mask']);
  const env = await mountPanel({
    workspace: '/second',
    seed: { [TITLE]: 'legacy', [key('/first')]: 'first' },
    sessions: [{ id: 'first', title: TITLE, cwd: '/first' }, { id: 'unknown', title: TITLE }],
  });
  assert.equal(env.calls.length, 1);
  assert.equal(env.dump()[key('/first')], 'first');
  assert.equal(env.dump()[key('/second')], env.createdId());
  assert.equal(env.dump()[TITLE], 'legacy');
  await env.remount();
  assert.equal(env.calls.length, 1);
  const same = await mountPanel({ workspace: '/second', sessions: [{ id: 'old', title: TITLE, meta: { cwd: '/second' } }] });
  assert.equal(same.calls.length, 0);
});

test('工作区记忆命中失效的会话时淘汰该项，异步释放和刷新失败不冒泡', async () => {
  const key = JSON.stringify(['/scope', 'computer-networks', 'net.mask']);
  const env = await mountPanel({ workspace: '/scope', seed: { [key]: 'bad' } });
  let released = 0;
  env.ctx.sessions.retain = () => ({
    ready: Promise.reject(new Error('gone')),
    release: async () => { released++; throw new Error('gone'); },
  });
  env.ctx.sessions.refresh = async () => { throw new Error('disconnected'); };
  renderOnce(env.ctx, { workspace: '/scope', sessionId: 'bad' });
  await drain();
  assert.equal(released, 1);
  assert.equal(env.dump()[key], undefined);
  await env.remount();
  assert.equal(env.calls.length, 1);
  assert.equal(env.dump()[key], env.createdId());
});

test('模拟宿主与 DSH 使用相同课程键时不会串用会话历史', () => {
  const internals = loadClient();
  try {
    internals.writeAskSessionMemory('lesson', 'original');
    const restore = internals.installReaderHost({ request: async () => ({}), storageNamespace: 'test' });
    try {
      assert.equal(internals.readAskSessionMemory().lesson, undefined);
      internals.writeAskSessionMemory('lesson', 'second');
      assert.equal(internals.readAskSessionMemory().lesson, 'second');
    } finally { restore(); }
    assert.equal(internals.readAskSessionMemory().lesson, 'original');
  } finally {
    clientStorage.removeItem(MEMORY_KEY);
    clientStorage.removeItem(MEMORY_KEY + ':test');
  }
});
