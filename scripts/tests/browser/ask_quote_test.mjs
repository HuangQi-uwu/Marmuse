import { removeTree } from '../fixtures/fs-rm.mjs';
/* 右栏「问答」tab = 宿主的一条真会话+ 引用 chip：真浏览器 + 真 `.build/dsh/client.js`。
   ────────────────────────────────────────────────────────────────────────────────
   这套测试原来守的是「选中正文 → 面板上那条引用 → 点输入框/打字/切换面板 之后还在」。
   改版后把面板从「一次一问一答的表单」改成**宿主的一条真会话**：面板不再有自己的输入框、不再
   自己发请求，正文交给宿主的 `conversation.content`（`variant:'embedded'`），会话由插件服务端
   建、客户端只 retain。于是这一条套件改守新形态的几件事：

     · 打开问答就有一条会话：POST `/api/marmuse/qa/session`（请求体带拼标题要的两个展示名，
       外加**课件指针**用的节点 id 与课件路径），然后 `retain` 它——来源标签是
       `marmuse-ask`（**不是** `mainView`）；
     · 面板嵌的是 `conversation.content`，而且被 `SessionProvider` 包着、指着我们 retain 的那条；
     · 「新对话」建一条新的并换过去，上一条被 release；「上一段会话」只列答疑会话（标题前缀认）；
     · 开关题目栏、以及**真刷新页面**之后，会话还在（不重复建）；
     · 内嵌布局与滚轮回归：开启真宿主弹性包裹桩（`__HOST_EMBED_LAYOUT`）时，会话区撑满右栏、
       内层拿到受限高度且鼠标滚轮驱动内层而非外层，「上一段会话」展开在长对话与矮视口下都不压扁、不裁掉输入框。

   外加引用链（引用必须随消息提交：先把选中的那段冻成一条数据，这里才让它跟着
   **下一条消息**走）：

     · 用真鼠标划正文，再点击「就这段问一句」 → 面板输入框上方出现一颗 chip（原文 + 来源小节），**而且它已经进了
       那条会话的草稿**——宿主没有提交钩子，草稿里没有它，消息就不会带上它；
     · 提交那一刻送出去的文字 = 我们注册的引用来源的 `codec.serialize(ref)`（探针照宿主那条
       调用走一遍：按 `occurrence.source` 找 owner，拿它序列化）；
     · 再次手动添加另一段 → 原有引用保留，新引用追加进草稿（两段都在）；同一段重复添加时复用已有引用；
     · chip 点得开（看完整原文与来源）、删得掉（草稿里那颗同时撤掉），删掉之后照样能提问；
     · 太短的选区（误触）不产生 chip；点输入框、切换面板 都不会把 chip 弄丢。

   验证范围：
     · 断言只到「哪条会话被 retain、送出去的是什么、面板里嵌的是不是那套、草稿里躺着几颗 chip」
       这一层，**不钉宿主正文渲染成什么样**——那由宿主自己保证，夹具只给一个带标记的替身。
     · 夹具页给的是**假的**宿主服务（会话列表 + retain + 一条建会话路由 + 一份假输入门面）。
       真宿主认不认这条调用序列只有在真 DSH 里证得了（此处仅验证调用顺序）；这里验的是
       **阅读端送出了什么、往草稿里放了什么**。
     · 截图与 summary.json 落在 `.shots/ask-session/`。

   浏览器二进制由 harness 探测；找不到时明确跳过（退出码 3），不是静默绿。
*/
import fs from 'node:fs';
import { buildSync } from 'esbuild';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { readLibrary } from '../../../lib/workspace/library.ts';
import { extractCss } from '../fixtures/client-css.mjs';
import { openSession, finishSuite } from './harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');

let failures = 0;
function check(label, ok, detail = '') {
  failures += ok ? 0 : 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !detail ? '' : `  — ${detail}`}`);
}

/* ── 临时工作区：跑完即弃 ──────────────────────────────────────────────── */

const TEMPS = [];

/** 一份最小科目树。取景主角是「变量」那一课：两个小节，第一节里有一段够长的正文可以划。 */
function subjectFiles() {
  return {
    '.learning/subjects/demo/subject.yaml': [
      'slug: demo', 'name: 演示科目', 'goal: 在真浏览器里验问答会话', 'status: 学习中',
      'created_at: "2026-01-02T03:04:05+08:00"', '',
    ].join('\n'),
    '.learning/subjects/demo/curriculum.yaml': [
      'nodes:',
      '  - id: 变量', '    title: 变量', '    kind: 概念', '    objective: 说清变量是什么',
      '    status: 学习中', '',
    ].join('\n'),
    '.learning/subjects/demo/progress.yaml': [
      'updated_at: "2026-05-06T07:08:09+08:00"',
      'nodes:', '  变量:', '    status: 学习中', '',
    ].join('\n'),
    // 两个小节：引用要认出它落在哪一节（「来源：小节「绑定」」），所以第二小节是必要的；
    // 两节里都留一段够长的正文——追加第二段引用那一步要在另一节里划。
    '.learning/subjects/demo/lessons/1-变量.md': [
      '# 变量', '',
      '## 绑定', '',
      '变量是名字指向值：写了 const a = 1 之后，a 这个名字就指向 1，改 a 不会改到别的绑定；'
      + '别名只是同一个值的两个名字，不是把值复制一份。', '',
      '::: quiz 理解 锚点：绑定', '', ':::', '',
      '## 小结', '',
      '绑定是名字与值的对应，不是把值装进盒子里；改名字指的是换了另一个值，值本身不会跟着变。', '',
    ].join('\n'),
    '.learning/subjects/demo/lessons/1-变量.quiz.json': JSON.stringify({
      绑定: [{ kind: '客观题', q: '变量名 a 指向什么？', opts: ['一个值', '一个文件'], ans: 0, why: '变量绑定把名字关联到值。' }],
    }) + '\n',
    '.learning/subjects/demo/MISSION.md': '# 使命\n\n## Why\n\n因为要在浏览器里验。\n',
    '.learning/subjects/demo/GLOSSARY.md': '## 基础\n\n**绑定**: 名字指向值\n',
    '.learning/subjects/demo/RESOURCES.md': '# 资源\n\n- 《入门》\n',
    '.learning/subjects/demo/misconceptions.yaml': '[]\n',
  };
}

function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'sm-asksession-'));
  TEMPS.push(root);
  const workspace = path.join(root, 'ws');
  fs.mkdirSync(path.join(workspace, '.learning'), { recursive: true });
  fs.writeFileSync(path.join(workspace, '.learning', 'MEMORY.yaml'), '# 共享记忆\n');
  for (const [rel, content] of Object.entries(subjectFiles())) {
    const file = path.join(workspace, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return { root, workspace };
}

/* ── 夹具页 ────────────────────────────────────────────────────────────── */

/** 宿主 token 的两块（亮/暗）原样铺开，让 --dsw-alias-* 在夹具里和真宿主一样能解。 */
function hostTokenCss() {
  const snapshot = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'fixtures', 'host-theme-tokens.json'), 'utf8'));
  const block = (table) => Object.entries(table).map(([name, value]) => `${name}:${value}`).join(';');
  return [
    `body{${block(snapshot.light)}}`,
    `body[data-ds-dark-theme]{${block(snapshot.dark)}}`,
    'body{background-color:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}',
  ].join('\n');
}

function buildFixture(dir, payload, withMath = false) {
  buildSync({
    absWorkingDir: ROOT, bundle: true, format: 'iife', platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    stdin: { contents: `import * as React from 'react'; import { createRoot } from 'react-dom/client';
      window.TestReact = Object.assign({}, React, { mount: (node, el) => createRoot(el).render(node) });`, resolveDir: ROOT },
    outfile: path.join(dir, 'real-react.js'),
  });
  const css = extractCss(fs.readFileSync(path.join(ROOT, '.build', 'dsh', 'client.js'), 'utf8'));
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  const html = `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8">
<title>Marmuse 答疑会话 QA 夹具</title>
<style>
  html, body { margin: 0; height: 100%; }
  #root { height: 100%; }
  ${hostTokenCss()}
</style>
<style id="plugin-css">${css}</style>
<script src="${pathToFileURL(path.join(HERE, '..', 'fixtures', 'ask_draft_facade.js')).href}"></script>
<script>
  // 阅读端的宿主契约：window.__ModuleLoader__.load({id, factory})，factory 只 require('react')
  // 只统计本夹具窗口的捕获监听，React 自己在根节点的事件委托不计入。
  window.__keyListeners = { keydown: new Set(), keyup: new Set() };
  for (const method of ['addEventListener', 'removeEventListener']) {
    const original = window[method];
    window[method] = function (type, handler, options) {
      if ((type === 'keydown' || type === 'keyup') && (options === true || options?.capture)) {
        window.__keyListeners[type][method === 'addEventListener' ? 'add' : 'delete'](handler);
      }
      return original.call(window, type, handler, options);
    };
  }
  window.__MarmuseSpec = null;
  window.__ModuleLoader__ = { load: function (spec) { window.__MarmuseSpec = spec; } };
  window.__Payload = ${json};
  // 宿主客户端服务（原有的假货）：会话列表 + retain/release + 建会话那条路由。
  // __HOST_SEED 由套件用 Page.addScriptToEvaluateOnNewDocument 提前塞进来，用来演「刷新之后
  // 那条会话还在磁盘上、列表里也还在」——种子在页面脚本之前就位，所以这里读得到。
  window.__HOST = {
    rows: (window.__HOST_SEED && window.__HOST_SEED.rows) || [],
    retains: [], releases: [], refreshes: 0,
    factoryCalls: [], providers: [],
    // 注册进来的引用来源（引用 chip 的 codec 就在这儿）与插件 fiber 上的 effect
    sources: [], sourceByName: {}, effects: [],
    seq: 0,
    snapshot: function () {
      var ids = [], byId = {};
      for (var i = 0; i < window.__HOST.rows.length; i++) { ids.push(window.__HOST.rows[i].id); byId[window.__HOST.rows[i].id] = window.__HOST.rows[i]; }
      return { ids: ids, byId: byId, phase: 'ready', projectionsBySession: {} };
    },
    addRow: function (row) { window.__HOST.rows.push(row); return row; },
    sessions: {
      list: { getSnapshot: function () { return window.__HOST.snapshot(); }, subscribe: function () { return function () {}; } },
      scope: function (id) { return { __session: id }; },
      retain: function (id, options) {
        window.__HOST.retains.push({ id: id, source: options && options.source, subscribed: options?.facets?.conversation === true });
        window.__DRAFT.session = id;
        return { sessionId: id, binding: { sessionId: id, ctx: { __session: id }, session: window.__chat04?.session }, ready: window.__failOpen ? Promise.reject(new Error('连接已失效')) : Promise.resolve({}),
          release: function () { window.__HOST.releases.push(id); } };
      },
      refresh: function () { window.__HOST.refreshes += 1; return Promise.resolve(); },
    },
  };
  // 假的宿主输入门面：那颗引用 chip 进的就是这里。**与 Node 套件共用同一份**
  // （scripts/tests/fixtures/ask_draft_facade.js，见那里的文件头）——它同时照宿主的**两套投影**：
  // occurrences[].offset/length 是剪贴板的（一颗 chip 占它的 clipboardText 那么长），
  // detectText 里同一颗 chip 只占一个占位符，insertReference / insertText 收到的 span
  // 按 **detect** 长度校验（越界就拒，照宿主 selectSpan 的行为）。
  window.__DRAFT = window.MarmuseAskDraft.makeAskDraft();
  // 建会话那条路由的替身：记下请求体，回一条新会话，并把它放进列表（标题按同一套拼法）。
  window.__QA = {
    calls: [], reply: null,
    create: function (body) {
      window.__HOST.seq += 1;
      // 会话 id **整个套件跑程**唯一，不只本页唯一：原有的记忆表（marmuse.ask.sessions.v1）
      // 会把 id 带过页面边界，真宿主也绝不会重发用过的 id。每页都从 1 重数的话，「新对话」
      // 建出来的 id 会跟记忆表指着的那条撞车——setSessionId 认成「就是当前这条」，retain/
      // release 全都不动，看上去就像按钮没反应。localStorage 跨页存活，正好当这个计数器。
      var n = window.__HOST.seq;
      try {
        n = Number(window.localStorage.getItem('marmuse.fixture.sessionSeq') || 0) + 1;
        window.localStorage.setItem('marmuse.fixture.sessionSeq', String(n));
      } catch (error) { /* localStorage 不给用就退回本页序号（夹具自己兜底） */ }
      var id = 'qa-fixture-' + n;
      // 夹具镜像宿主那条路由的拼法（「栖白答疑 · 科目 · 节点」，缺哪节少写哪节）
      var title = ['栖白答疑', String(body.subject || '').trim(), String(body.node || '').trim()]
        .filter(function (part) { return part !== ''; }).join(' · ');
      window.__HOST.addRow({ id: id, title: title, displayTitle: title, updatedAt: Date.now(), blank: false, running: false, retainedBy: {} });
      // 新会话 = 新草稿（宿主是这样：草稿按会话分）
      window.__DRAFT.reset();
      return { available: true, ok: true, sessionId: id, title: title, renamed: true, memoryInjected: true };
    },
  };
  window.fetch = function (url, options) {
    var target = String(url);
    if (target.indexOf('/api/marmuse/library') === 0) {
      return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve(window.__Payload); } });
    }
    if (target.indexOf('/api/marmuse/qa/session') === 0) {
      var body = {};
      try { body = JSON.parse((options && options.body) || '{}'); } catch (error) { body = {}; }
      window.__QA.calls.push({ url: target, method: (options && options.method) || 'GET', body: (options && options.body) || '' });
      if (window.__QA.reply) {
        var fixed = window.__QA.reply;
        return Promise.resolve({ ok: true, status: fixed.available === false ? 503 : 200, json: function () { return Promise.resolve(fixed); } });
      }
      var view = window.__QA.create(body);
      return Promise.resolve({ ok: true, status: 200, json: function () { return Promise.resolve(view); } });
    }
    return Promise.resolve({
      ok: false, status: 404,
      json: function () { return Promise.resolve({ error: '夹具没有这条接口：' + target }); },
    });
  };
  // 变更推送：夹具页走 file://，那条请求只会被拦掉、变成一条「失败请求」。
  // .build/dsh/client.js 认这个早退（typeof EventSource !== 'function' 就不订阅）。
  window.EventSource = undefined;
</script>
</head>
<body>
<div id="root"></div>
${withMath ? `<script>window.__MARMUSE_MATH__={js:"",css:""}</script><script src="${pathToFileURL(path.join(ROOT, "client/vendor/katex/katex.min.js")).href}"></script>` : ""}
<script src="${pathToFileURL(path.join(dir, 'real-react.js')).href}"></script>
<script src="${pathToFileURL(path.join(ROOT, '.build', 'dsh', 'client.js')).href}"></script>
<script>
  (function () {
    var spec = window.__MarmuseSpec;
    if (!spec) throw new Error('.build/dsh/client.js 没有向 window.__ModuleLoader__ 登记');
    var mod = spec.factory(function (name) { return name === 'react' ? window.TestReact : undefined; });
    var Main = null;
    var registrations = [];
    var sessions = window.__HOST.sessions;
    var inputTriggers = {
      registerSource: function (source) {
        window.__HOST.sources.push(source);
        window.__HOST.sourceByName[source.name] = source;
        return function () {
          var at = window.__HOST.sources.indexOf(source);
          if (at >= 0) window.__HOST.sources.splice(at, 1);
          delete window.__HOST.sourceByName[source.name];
        };
      },
    };
    var conversation = {
      input: {
        // 照宿主的判据：actx 必须是**我们 retain 的那条会话**的作用域（拿不到就抛，不是返回 undefined）
        for: function (actx) {
          if (window.__textOnly) return null;
          if (!actx || !actx.__session || actx.__session !== window.__DRAFT.session) {
            throw new Error('conversation.input.for requires a retained Session scope');
          }
          return window.__DRAFT;
        },
      },
    };
    const nativeCommand = { resolve: () => ({ status: 'handled', run: () => window.__nativeSettings++ }) };
    window.__nativeSettings = 0;
    window.__dispatchSettings = (source) => nativeCommand.resolve({ source, modal: null }).run();
    const shortcuts = {
      runtime: 'desktop', registry: { commands: new Map([['settings.open', nativeCommand]]) },
      catalog: { getSnapshot: () => [{ id: 'settings.open', binding: { code: 'Comma', modifiers: ['control'] } }] },
    };
    mod.apply({
      inject(names, start) {
        if (names.includes('shortcuts')) start({ shortcuts, effect(fn) { window.__offSettings = fn(); } });
      },
      slots: {
        inject: function (seat, callback) { callback(); },
        register: function (options, component) {
          registrations.push({ name: options && options.name, children: options && options.children, component: component });
          if (options && options.name === 'main') Main = component;
        },
      },
      sessions: sessions,
      inputTriggers: inputTriggers,
      conversation: conversation,
      get: function (name) {
        if (name === 'sessions') return sessions;
        if (name === 'inputTriggers') return inputTriggers;
        if (name === 'conversation') return conversation;
        if (name === 'fileUpload') return { upload: async (id, file) => ({ ok: true, value: { receiptId: file.name } }) };
        if (name === 'modelDirectories') return { directoryFor: id => window.__chat04?.directory };
        if (name === 'uiConversation') return { binding: () => ({ target: () => window.__chat04 }) };
        return undefined;
      },
      effect: function (fn) { var dispose = fn(); window.__HOST.effects.push(dispose); return dispose; },
    });
    if (!Main) throw new Error('没有从 main 座位拿到组件');
    var mainSeat = registrations.filter(function (entry) { return entry.name === 'main'; })[0];
    window.__HOST.mainChildren = mainSeat ? mainSeat.children : null;

    // 框架交给这颗座位的标准件（只用得到 SessionProvider / renderFactorySlot）。
    // SessionProvider 的替身把「罩着谁」记下来：真实宿主里 occurrence 的会话就是它给的。
    function SessionProvider(props) {
      var child = props.children;
      window.__HOST.providers.push({
        sessionId: props.session && props.session.sessionId,
        childName: child && child.props && child.props['data-name'],
        childVariant: child && child.props && child.props['data-variant'],
      });
      return window.__HOST_EMBED_LAYOUT
        ? window.TestReact.createElement('div', { 'data-proto': 'host-session-wrapper' }, child)
        : child;
    }
    function renderFactorySlot(name, props, options) {
      if (!window.__HOST.retains.at(-1)?.subscribed) return null;
      if (!window.TestReact.isValidElement(options?.fallback)) throw Error('聊天组件缺失时应传入 React 节点');
      var Views = options?.slots?.views;
      function chatView(content) {
        return Views ? window.TestReact.createElement(Views, {
          renderSlot: function (slot, params) {
            return slot === 'conversation.session' && params.view === 'chat' ? content : null;
          }
        }) : null;
      }
      window.__HOST.factoryCalls.push({ name: name, props: props });
      if (!window.__HOST_EMBED_LAYOUT) {
        return window.TestReact.createElement('div',
          { 'data-proto': 'host-conversation', 'data-name': name, 'data-variant': props && props.variant },
          chatView(window.TestReact.createElement('div', {
            'data-proto': 'host-turn',
            style: { minHeight: '44px', padding: '10px 12px' },
          }, '模拟宿主回答内容：变量绑定需要区分名字与值。')),
          window.__chat04 && window.TestReact.createElement('div', { 'data-composer-seat': '' },
            window.TestReact.createElement('select', { 'aria-label': '模型' }),
            window.TestReact.createElement('input', { type: 'file' })));
      }
      var turns = [];
      for (var i = 1; i <= 20; i += 1) {
        turns.push(window.TestReact.createElement('div', {
          key: 't' + i,
          'data-proto': 'host-turn',
          style: {
            minHeight: '110px', padding: '10px 12px', marginBottom: '10px',
            border: '1px solid var(--mm-line)', borderRadius: '8px',
          },
        }, '模拟第 ' + i + ' 轮问答内容，用于验证内嵌会话容器的受限高度与内部滚轮滚动。'));
      }
      var flow = window.TestReact.createElement('div', {
        'data-proto': 'host-chat-flow',
        style: { flex: '1 0 auto', minHeight: 'auto', padding: '4px 8px' },
      }, turns);
      var composer = window.TestReact.createElement('div', {
        'data-composer-seat': '',
        style: {
          position: 'sticky', bottom: '0px', flex: '0 0 auto', height: '96px',
          padding: '8px 10px', borderTop: '1px solid var(--mm-line)', background: 'var(--mm-panel)',
        },
      }, window.TestReact.createElement('textarea', { 'data-composer-input': '', 'aria-label': '模拟宿主输入框' }));
      var scrollBody = window.TestReact.createElement('div', {
        'data-conversation-scroll': '',
        style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: '0px', overflowY: 'auto' },
      }, chatView(flow));
      return window.TestReact.createElement('div', {
        'data-proto': 'host-conversation',
        'data-name': name,
        'data-variant': props && props.variant,
        style: { display: 'flex', flexDirection: 'column', flex: '1 1 0%', minHeight: '0px', overflow: 'hidden' },
      }, scrollBody, composer);
    }
    window.TestReact.mount(window.TestReact.createElement(Main, {
      SessionProvider: SessionProvider,
      renderSlot: function () { return null; },
      renderFactorySlot: renderFactorySlot,
    }), document.getElementById('root'));
  }());
</script>
</body>
</html>
`;
  const file = path.join(dir, 'ask-session-fixture.html');
  fs.writeFileSync(file, html);
  return pathToFileURL(file).href;
}

/* ── 页面里的探针与几步操作 ────────────────────────────────────────────── */

const HELPERS = `
  const q = (sel) => document.querySelector(sel);
  const qa = (sel) => Array.from(document.querySelectorAll(sel));
  const text = (sel) => { const el = q(sel); return el ? el.textContent.trim() : null; };
`;

/** 面板上的会话面：哪条被 retain、嵌了什么、单子里有哪些条目。 */
const SESSION_PROBE = `(() => {
  ${HELPERS}
  const panel = q('.mm-askbody');
  const answer = q('[data-proto="host-turn"]');
  return {
    panelOpen: !!panel,
    panelText: panel ? panel.innerText : null,
    creates: (window.__QA.calls || []).length,
    lastCreate: (window.__QA.calls || []).slice(-1)[0] || null,
    retains: (window.__HOST.retains || []).slice(),
    releases: (window.__HOST.releases || []).slice(),
    refreshes: window.__HOST.refreshes,
    factoryCalls: (window.__HOST.factoryCalls || []).slice(),
    providers: (window.__HOST.providers || []).slice(),
    mainChildren: window.__HOST.mainChildren,
    embedded: !!q('[data-proto="host-conversation"]'),
    embeddedVariant: q('[data-proto="host-conversation"]') ? q('[data-proto="host-conversation"]').getAttribute('data-variant') : null,
    hostAnswerText: answer ? answer.textContent.trim() : null,
    hostAnswerHeight: answer ? answer.getBoundingClientRect().height : 0,
    historyItems: qa('[data-proto="qa-history-item"]').map((el) => ({ id: el.getAttribute('data-session'), text: el.textContent.trim() })),
    historyOpen: !!q('[data-proto="qa-history-list"]'),
    quoteText: q('[data-proto="qa-quote"]') ? q('[data-proto="qa-quote"]').textContent.trim() : null,
    newButton: !!q('[data-proto="qa-new"]'),
    historyButton: !!q('[data-proto="qa-history"]'),
    liveSelection: String(window.getSelection()),
  };
})()`;

/**
 * 引用 chip 那一半：面板上那颗的样子 + **草稿里真实躺着的那颗**（假输入门面）
 * + 我们注册的引用来源按它自己的 codec 序列化出来的那段文字。
 *
 * 「提交时送出去的就是那段」在夹具里的判据就是这个：宿主提交时做的唯一一件事是按
 * `occurrence.source` 找 owner 的 `codec.serialize(ref)`——这里照同一条调用走一遍。
 */
const CHIP_PROBE = `(async () => {
  ${HELPERS}
  const draft = window.__DRAFT.state.getSnapshot();
  const chips = (draft.occurrences || []).map((one) => ({ source: one.source, ref: one.ref, label: one.label, offset: one.offset, length: one.length }));
  const serialized = [];
  for (const chip of chips) {
    const owner = window.__HOST.sourceByName[chip.source];
    serialized.push(owner && owner.codec ? await owner.codec.serialize(chip.ref, new AbortController().signal) : null);
  }
  return {
    sources: (window.__HOST.sources || []).map((one) => ({ trigger: one.trigger, name: one.name, hasCodec: !!(one.codec && one.codec.serialize) })),
    draftText: draft.draft,
    chips: chips,
    chipCount: chips.length,
    serialized: serialized,
    notices: window.__DRAFT.notices.slice(),
    panelChip: q('[data-proto="qa-quote"]') ? q('[data-proto="qa-quote"]').textContent.trim() : null,
    panelWhere: text('[data-proto="qa-quote"] .mm-askquote__where'),
    quoteOpen: q('[data-proto="qa-quote"]') ? q('[data-proto="qa-quote"]').getAttribute('data-open') : null,
    hasToggle: !!q('[data-proto="qa-quote-toggle"]'),
    hasDrop: !!q('[data-proto="qa-quote-clear"]'),
    fullText: q('[data-proto="qa-quote-full"]') ? q('[data-proto="qa-quote-full"]').textContent.trim() : null,
    floatChip: q('[data-proto="qa-chip"]') ? q('[data-proto="qa-chip"]').textContent.trim() : null,
    embedded: !!q('[data-proto="host-conversation"]'),
    effects: (window.__HOST.effects || []).length,
  };
})()`;

/** 一个元素的中心点（给「点输入框」那一步用真鼠标）。 */
function pointOf(selector, offsetY) {
  return `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(r.height / 2, ${Number(offsetY) || 24})) };
  })()`;
}

/**
 * 挑一段够长的正文段落，把它前 40 个字的位置量出来（给真鼠标拖拽用）。
 *
 * 量的是 `Range.getClientRects()`——文字**真正**画在哪，不是段落盒子的矩形；滚动用
 * `behavior:'instant'`：正文滚动区带 `scroll-behavior: smooth`，平滑滚动会让这里的 rect 与
 * 之后的鼠标动作对不上。`title` 给了就只在这一小节里挑（追加第二段引用要另一节）；
 * 没给就在有段落的小节里挑第一个够长的——`# 变量` 那个标题自己也是一节、但没有段落。
 */
function selectTargetIn(title, take) {
  return `(() => {
    const art = document.querySelector('article.mm-doc');
    if (!art) return null;
    const blocks = Array.from(art.querySelectorAll('.mm-sec-block'));
    const wanted = ${JSON.stringify(title || '')};
    const scoped = wanted
      ? blocks.filter((el) => { const head = el.querySelector('h2'); return head && head.textContent.trim() === wanted; })
      : blocks;
    let pick = null;
    for (const one of scoped) {
      pick = Array.from(one.querySelectorAll('p')).find((p) => (p.textContent || '').trim().length >= 24);
      if (pick) break;
    }
    if (!pick) return null;
    const block = pick.closest('.mm-sec-block') || scoped[0];
    pick.scrollIntoView({ block: 'center', behavior: 'instant' });
    const walker = document.createTreeWalker(pick, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node && node.nodeValue.trim().length < 12) node = walker.nextNode();
    if (!node) return null;
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, Math.min(node.nodeValue.length, ${Number(take) || 40}));
    const rects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
    if (!rects.length) return null;
    const first = rects[0];
    const last = rects[rects.length - 1];
    return {
      text: range.toString(),
      section: block.id,
      sectionTitle: (block.querySelector('h2') || {}).textContent || '',
      from: { x: Math.round(first.left) + 1, y: Math.round(first.top + first.height / 2) },
      to: { x: Math.round(last.right) - 1, y: Math.round(last.top + last.height / 2) },
    };
  })()`;
}

const SELECT_TARGET = selectTargetIn('', 40);

const OPEN_SUBJECT = `(() => {
  const cards = Array.from(document.querySelectorAll('[data-proto="nav-subject"]'));
  (cards.find((el) => el.textContent.includes('演示科目')) || cards[0]).click();
})()`;

const OPEN_LESSON = `(() => {
  const cards = Array.from(document.querySelectorAll('[data-proto="open-node"]'));
  (cards.find((el) => el.textContent.includes('变量')) || cards[0]).click();
})()`;

/** 直接开右栏的「问答」（不划词那条路）。 */
const OPEN_ASK = `(() => { document.querySelector('[data-proto="toggle-ask"]').click(); })()`;
const TOGGLE_QUIZ = `document.querySelector('[data-proto="toggle-quiz"]').click()`;
const CLICK_NEW = `(() => { document.querySelector('[data-proto="qa-new"]').click(); })()`;
const OPEN_HISTORY = `(() => { document.querySelector('[data-proto="qa-history"]').click(); })()`;

/** 往夹具的会话列表里塞几行（演「上一段会话」与「刷新之后还在」）。 */
function seedRows(rows) {
  return `(() => { ${JSON.stringify(rows)}.forEach((row) => window.__HOST.addRow(row)); return window.__HOST.rows.length; })()`;
}

/** 点单子里某一条（按 id）。 */
function clickHistoryItem(id) {
  return `(() => {
    const item = document.querySelector('[data-proto="qa-history-item"][data-session=${JSON.stringify(id)}]');
    if (!item) throw new Error('单子里没有这条会话：' + ${JSON.stringify(id)});
    item.click();
    return true;
  })()`;
}

/* ── 真鼠标 ────────────────────────────────────────────────────────────── */

/** 点一下：按下 → 抬起。 */
async function clickAt(session, point) {
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1 });
  await session.sleep(200);
}

/** 真拖拽划词：按下 → 分几步挪过去 → 抬起。几步是必要的，一步到位浏览器不认成划选。 */
async function dragSelect(session, target, release = target.to, modifiers = 0) {
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', modifiers, x: target.from.x, y: target.from.y, button: 'left', buttons: 1, clickCount: 1 });
  const steps = 6;
  for (let i = 1; i <= steps; i++) {
    await session.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', modifiers,
      x: Math.round(target.from.x + (target.to.x - target.from.x) * (i / steps)),
      y: Math.round(target.from.y + (target.to.y - target.from.y) * (i / steps)),
      button: 'left', buttons: 1,
    });
    await session.sleep(25);
  }
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', modifiers, x: release.x, y: release.y, button: 'left', buttons: 0, clickCount: 1 });
  await session.sleep(250);
}

/* ── 跑 ────────────────────────────────────────────────────────────────── */

const session = await openSession({ suite: 'ask-session', width: 1440, height: 960 });

/** 首页 → 科目页 → 课件页。每个场景都从头走一遍，场景之间不带上一步的状态。 */
async function openLesson(ctx, url = fixture) {
  await ctx.navigate(url, { settle: 1200 });
  for (let i = 0; i < 30 && !await ctx.evaluate(`!!document.querySelector('[data-proto="nav-subject"]')`); i++) await ctx.sleep(100);
  await ctx.evaluate(OPEN_SUBJECT);
  await ctx.sleep(300);
  await ctx.evaluate(OPEN_LESSON);
  await ctx.sleep(400);
}

/** 打开「问答」并等面板把会话认下来（建会话那条路是异步的）。 */
async function openAskTab(ctx) {
  await ctx.evaluate(OPEN_ASK);
  await ctx.sleep(600);
}

let fixture = null;
try {
  const { root, workspace } = makeWorkspace();
  const payload = readLibrary({ workspace });
  fixture = buildFixture(root, payload);
  console.log(`夹具：${fixture}`);
  console.log(`数据：${workspace}（跑完删）`);

  /* ── 一、打开问答：建一条会话、retain 它、面板里嵌的是宿主正文 ─────────── */
  await session.scene('reader-without-dsh', async ctx => {
    const bundle = buildSync({
      absWorkingDir: ROOT, bundle: true, format: 'iife', platform: 'browser', metafile: true,
      define: { 'process.env.NODE_ENV': '"production"' },
      entryPoints: ['scripts/tests/fixtures/memory-reader.mjs'], outfile: path.join(root, 'memory.js'),
    });
    check('[模拟宿主] 产品树不加载原生插件、输入框或适配器',
      !Object.keys(bundle.metafile.inputs).some(file => /client\/src\/(entry|dsh-.*|ask-host|ask-draft|plugin-page)\.js$/.test(file)));
    const file = path.join(root, 'memory.html');
    fs.writeFileSync(file, '<!doctype html><meta charset="utf-8"><div id="root"></div><script>window.libraryPayload='
      + JSON.stringify(payload).replace(/</g, '\\u003c') + '</script><script src="./memory.js"></script>');
    await openLesson(ctx, pathToFileURL(file).href);
    const target = await ctx.evaluate(SELECT_TARGET);
    if (target) await dragSelect(session, target);
    await ctx.evaluate("document.querySelector('[data-proto=qa-chip]').click()");
    await ctx.sleep(600);
    check('[模拟宿主] 从书架进入课件划词后显示自主输入框与引用',
      await ctx.evaluate("!!document.querySelector('.mm-question textarea') && !!document.querySelector('[data-proto=qa-quote]')"));
    await ctx.evaluate("document.querySelector('.mm-question textarea').focus()");
    await session.send('Input.insertText', { text: '请解释选中内容' });
    await ctx.evaluate("document.querySelector('.mm-question-actions button').click()");
    await ctx.sleep(220);
    check('[模拟宿主] 发送失败保留输入与引用',
      await ctx.evaluate("document.querySelector('.mm-question textarea').value === '请解释选中内容' && memoryProbe.sends.length === 1 && !!document.querySelector('[data-proto=qa-quote]')"));
    await ctx.evaluate("document.querySelector('.mm-question-actions button').click()");
    await ctx.sleep(300);
    check('[模拟宿主] 重试附带原文，成功后清空，回答正常展示',
      await ctx.evaluate("memoryProbe.sends.length === 2 && memoryProbe.sends[1].body.includes('【引用结束】') && memoryProbe.sends[1].body.endsWith('请解释选中内容') && !document.querySelector('.mm-question textarea').value && !document.querySelector('[data-proto=qa-quote]') && document.querySelector('.mm-chat').innerText.includes('模拟宿主已收到问题')"));
    return { independent: true };
  });

  await session.scene('settings-focus', async ctx => {
    await ctx.navigate(fixture, { settle: 1200 });
    const dialog = "document.querySelector('.mm-pref[open]')";
    const close = async () => {
      await ctx.evaluate("document.querySelector('.mm-settings__close').click()");
      await ctx.sleep(120);
    };
    const press = async (key, code, modifiers = 0) => {
      for (const type of ['keyDown', 'keyUp']) await session.send('Input.dispatchKeyEvent', { type, key, code, modifiers });
      await ctx.sleep(120);
    };
    await ctx.evaluate('window.__dispatchSettings()');
    await ctx.sleep(150);
    check('[设置] 工作台接管桌面快捷键', await ctx.evaluate('!!' + dialog + ' && window.__nativeSettings === 0'));
    await close();
    await ctx.evaluate(OPEN_SUBJECT);
    await ctx.sleep(300);
    await ctx.evaluate("document.body.appendChild(document.createElement('button')).focus()");
    await press(',', 'Comma', 2);
    check('[设置] 科目页焦点在宿主侧栏时打开学习设置', await ctx.evaluate('!!' + dialog));
    await close();
    await ctx.evaluate(OPEN_LESSON);
    await ctx.sleep(400);
    const crumb = '.mm-crumb[aria-current=page]';
    await ctx.evaluate(`(() => {
      window.__doc = document.querySelector('.mm-doc');
      window.__doc.querySelector('[data-section]').style.minHeight = '200vh';
      window.__doc.parentElement.scrollTo({ top: 300, behavior: 'instant' });
    })()`);
    await ctx.sleep(350);
    const offset = await ctx.evaluate('window.__doc.parentElement.scrollTop');
    await ctx.evaluate('window.__doc.focus({ preventScroll: true })');
    await press('Escape', 'Escape');
    await press('Escape', 'Escape');
    check('[导航] Esc 返回工作台并隐藏课件', await ctx.evaluate(`!!document.querySelector('[data-proto="workspace-home"][aria-current=page]') && !window.__doc.getClientRects().length`));
    await press('Escape', 'Escape', 8);
    check('[导航] Shift + Esc 进入原课纲', await ctx.evaluate(`document.querySelectorAll('.mm-crumb')[1].matches('[aria-current=page]')`));
    await press('Escape', 'Escape', 8);
    const resumed = await ctx.evaluate(`window.__doc === document.querySelector('.mm-doc') && window.__doc.getClientRects().length && window.__doc.parentElement.scrollTop`);
    check('[导航] Shift + Esc 复用原课件及阅读位置', offset > 0 && Math.abs(resumed - offset) < 2, JSON.stringify({ offset, resumed }));
    await ctx.evaluate("window.__doc.parentElement.scrollTo({ top: 0, behavior: 'instant' }); window.__doc.querySelector('[data-section]').style.minHeight = ''");
    const point = await ctx.evaluate(`(() => { const r = document.querySelector('${crumb}').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await clickAt(session, point);
    await press('ArrowLeft', 'ArrowLeft');
    await press('ArrowDown', 'ArrowDown');
    check('[焦点] 点击课件名后再按方向键没有残缺黑框', await ctx.evaluate(`(() => {
      const item = document.querySelector('${crumb}');
      return item === document.activeElement && getComputedStyle(item).outlineStyle === 'none';
    })()`));
    await press('Tab', 'Tab');
    check('[焦点] Tab 导航仍显示内侧焦点环', await ctx.evaluate(`(() => {
      const style = getComputedStyle(document.activeElement);
      return style.outlineStyle === 'solid' && parseFloat(style.outlineOffset) < 0;
    })()`));
    await press('f', 'KeyF', 2);
    await press(',', 'Comma', 2);
    check('[设置] 课件查找框内打开学习设置', await ctx.evaluate('!!' + dialog));
    await close();
    check('[设置] 宿主菜单、离开学习页和插件卸载后均交还原命令', await ctx.evaluate(`(() => {
      window.__dispatchSettings('menu');
      const root = document.querySelector('.mm-root');
      root.style.display = 'none';
      window.__dispatchSettings();
      root.style.display = '';
      root.removeAttribute('data-marmuse-main');
      window.__dispatchSettings();
      root.setAttribute('data-marmuse-main', 'true');
      window.__offSettings();
      window.__dispatchSettings();
      return window.__nativeSettings === 4;
    })()`));
  });
  await session.scene('ask-session-open', async (ctx) => {
    await openLesson(ctx);
    await openAskTab(ctx);
    const seen = await ctx.evaluate(SESSION_PROBE);

    check('[打开] 面板起来了，顶部有「新对话」与「上一段会话」',
      seen.panelOpen && seen.newButton && seen.historyButton,
      `open=${seen.panelOpen} new=${seen.newButton} history=${seen.historyButton}`);
    check('[打开] 一条现成的都没有，于是请服务端建了一条（POST /api/marmuse/qa/session）',
      seen.creates === 1 && !!seen.lastCreate && seen.lastCreate.url.indexOf('/api/marmuse/qa/session') === 0,
      `creates=${seen.creates} last=${JSON.stringify(seen.lastCreate)}`);
    const body = seen.lastCreate ? JSON.parse(seen.lastCreate.body) : {};
    check('[打开] 请求体包含当前工作区、两个展示名和课件指针，面板不背会话',
      JSON.stringify(Object.keys(body).sort()) === JSON.stringify(['lesson', 'node', 'nodeId', 'subject', 'subjectSlug', 'workspace'])
      && body.workspace === workspace
      && body.subject === '演示科目' && body.node === '变量'
      && body.subjectSlug === 'demo' && body.nodeId === '变量' && body.lesson === 'demo/1-变量.md',
      JSON.stringify(body));
    check('[打开] retain 了刚建的那条，来源标签是 marmuse-ask（绝不能用 mainView）',
      seen.retains.length === 1 && seen.retains[0].source === 'marmuse-ask'
      && seen.retains[0].id === 'qa-fixture-1',
      JSON.stringify(seen.retains));
    check('[打开] 嵌的是 conversation.content，入参 embedded / active / hero:false',
      seen.factoryCalls.length >= 1 && seen.factoryCalls[0].name === 'conversation.content'
      && seen.factoryCalls[0].props.variant === 'embedded' && seen.factoryCalls[0].props.phase === 'active'
      && seen.factoryCalls[0].props.hero === false,
      JSON.stringify(seen.factoryCalls));
    check('[打开] 宿主正文被 SessionProvider 包着，指着我们 retain 的那条',
      seen.providers.length >= 1 && seen.providers[0].sessionId === 'qa-fixture-1'
      && seen.providers[0].childName === 'conversation.content'
      && seen.providers[0].childVariant === 'embedded',
      JSON.stringify(seen.providers));
    check('[打开] 宿主正文那一格真的渲染进了 DOM',
      seen.embedded && seen.embeddedVariant === 'embedded',
      `embedded=${seen.embedded} variant=${seen.embeddedVariant}`);
    check('[打开] 宿主回答内容可见且占有布局空间',
      seen.hostAnswerText && seen.hostAnswerText.includes('模拟宿主回答内容') && seen.hostAnswerHeight > 0,
      JSON.stringify({ text: seen.hostAnswerText, height: seen.hostAnswerHeight }));
    check('[打开] main 座位声明了非 root 的子座位（不然框架不会给 SessionProvider）',
      !!seen.mainChildren && !!seen.mainChildren['marmuse.ask.session']
      && seen.mainChildren['marmuse.ask.session'].scope === 'session',
      JSON.stringify(seen.mainChildren));

    return { creates: seen.creates, retains: seen.retains, providers: seen.providers, body };
  });

  await session.scene('ask-reconnect', async (ctx) => {
    await openLesson(ctx);
    await ctx.evaluate(TOGGLE_QUIZ);
    await ctx.sleep(300);
    await ctx.evaluate(`window.__failOpen = true; document.querySelector('[data-proto="ask-question"]').click()`);
    await ctx.sleep(450);
    check('连接失败保留待发送题目', await ctx.evaluate(`document.body.innerText.includes('连接已失效') &&
      !!document.querySelector('[data-proto="qa-quote"]') && window.__HOST.releases.length === 1`));
    await ctx.evaluate(`window.__failOpen = false; document.querySelector('[data-proto="qa-reopen"]').click()`);
    await ctx.sleep(450);
    const chip = await ctx.evaluate(CHIP_PROBE);
    check('重连原会话后只带入一次题目', chip.embedded && chip.chipCount === 1 && await ctx.evaluate(
      'window.__HOST.retains.length === 2 && window.__HOST.retains[0].id === window.__HOST.retains[1].id'));
    return { count: chip.chipCount };
  });

  await session.scene('ask-dsh04-reply', async ctx => {
    await openLesson(ctx);
    await ctx.evaluate(`(() => {
      const nodes = new Map();
      const listeners = new Set();
      window.__chat04 = {
        directory: {
          store: { getSnapshot: () => ({ current: window.choice || { provider: 'p', model: 'm1' },
            groups: [{ id: 'p', name: '本地', models: [{ id: 'm1', name: '第一模型' }, { id: 'm2', name: '第二模型',
              reasoning: { defaultEffort: 'high', efforts: [{ id: 'high', name: '高' }, { id: 'low', name: '低' }] } }] }] }),
            subscribe: () => () => {} },
          load: async () => {}, select: async choice => { window.choice = choice; return { ok: true }; },
        },
        session: { getSnapshot: () => ({}), async prompt(content) { window.submitted = content; return { ok: true }; },
          projections: { faceOf: () => ({ getSnapshot: () => ({ contextWindow: 2000, projectedTokens: 500 }), subscribe: () => () => {} }) } },
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        getSnapshot() {
          if (this.offline) throw new Error('宿主快照暂时不可用');
          return { order: [...nodes.keys()], nodes };
        },
        interrupt(offline) {
          this.offline = offline;
          listeners.forEach(fn => fn());
        },
        append(text) {
          nodes.get('a').data.blocks[0].text += text;
          listeners.forEach(fn => fn());
        },
        publish(key, kind, data) {
          nodes.set(key, { key, kind, data });
          listeners.forEach(fn => fn());
        }
      };
    })()`);
    await openAskTab(ctx);
    check('[DSH 0.4] 同时具备文字发送和宿主输入栏时保留模型与文件入口', await ctx.evaluate(
      "!!document.querySelector('.mm-question select') && !!document.querySelector('.mm-asksession input[type=file]') && !!document.querySelector('.mm-question textarea')"));
    await ctx.evaluate(`(() => {
      const model = document.querySelector('[aria-label="选择模型"]');
      model.selectedIndex = 1; model.dispatchEvent(new Event('change',{ bubbles:true }));
    })()`);
    await ctx.sleep(180);
    await ctx.evaluate(`(() => {
      const level = document.querySelector('[aria-label="选择思考强度"]');
      level.value = 'low'; level.dispatchEvent(new Event('change',{ bubbles:true }));
      const file = document.querySelector('.mm-question input[type=file]');
      const data = new DataTransfer(); data.items.add(new File(['a'], '附件.txt'));
      file.files = data.files; file.dispatchEvent(new Event('change',{ bubbles:true }));
    })()`);
    await ctx.sleep(180);
    await ctx.evaluate("document.querySelector('.mm-question-send').click()");
    await ctx.sleep(180);
    check('[DSH 0.4] 模型、思考档位、上下文和上传回执连通', await ctx.evaluate(
      "choice.model === 'm2' && choice.reasoningEffort === 'low' && document.querySelector('.mm-token').innerText.includes('25%') && submitted[0].receiptId === '附件.txt'"));
    await ctx.evaluate(`window.__chat04.publish('q','user',{kind:'user',messageId:'q',content:[{type:'text',text:'演示提问'}]});
      window.__chat04.publish('a','assistant-step',{turn:1,status:'running',blocks:[{kind:'text',text:'正在演示'}]})`);
    await ctx.sleep(220);
    check('[DSH 0.4] 用户提问和流式文本显示在答疑区', await ctx.evaluate(`(() => {
      const text = document.querySelector('.mm-chat')?.innerText || '';
      return text.includes('演示提问') && text.includes('正在演示');
    })()`));
    await ctx.evaluate("window.__chat04.append('原地续写')");
    await ctx.sleep(220);
    check('[DSH 0.4] 流式对象复用时也能显示新增文字',
      await ctx.evaluate("document.querySelector('.mm-chat')?.innerText.includes('正在演示原地续写')"));
    await ctx.evaluate('window.__chat04.interrupt(true)');
    await ctx.sleep(220);
    check('[DSH 0.4] 快照中断时保留输入并提供原生视图入口',
      await ctx.evaluate("!!document.querySelector('.mm-question textarea') && document.body.innerText.includes('打开原生视图')"));
    await ctx.evaluate('window.__chat04.interrupt(false)');
    await ctx.sleep(220);
    check('[DSH 0.4] 收到下一次更新自动恢复同一条消息',
      await ctx.evaluate("document.querySelector('.mm-chat')?.innerText.includes('正在演示原地续写')"));
    await ctx.evaluate(`window.__chat04.publish('a','assistant-step',{turn:1,status:'settled',
      finalNode:{kind:'assistant',turn:1,messageId:'r',usage:{outputTokens:12},timing:{firstTokenTime:100,completedTime:600},blocks:[{kind:'text',text:'完整演示回复'}]}})`);
    await ctx.sleep(220);
    check('[DSH 0.4] 最终回答可见且只出现一次', await ctx.evaluate(`(() => {
      const text = document.querySelector('.mm-chat')?.innerText || '';
      return !text.includes('正在演示') && text.split('完整演示回复').length === 2;
    })()`));
    await ctx.evaluate("window.__chat04.publish('tail','turn-tail',{turn:1,tokenUsage:{totalTokens:75,outputTokens:12}})");
    await ctx.sleep(220);
    check('[DSH 0.4] 延迟到达的用量和实际生成速度均可见', await ctx.evaluate(
      "document.querySelector('.mm-chat-actions')?.innerText.includes('75 tokens') && document.querySelector('.mm-chat-actions')?.innerText.includes('24.0 TPS')"));
    return { version: '0.4' };
  });

  await session.scene('ask-own-composer', async ctx => {
    await openLesson(ctx);
    await ctx.evaluate(`(() => {
      window.__textOnly = true;
      window.sentQuestions = [];
      window.__chat04 = {
        session: { getSnapshot: () => ({}), async prompt(content, mode) {
          window.sentQuestions.push({ content, mode });
          return { ok: true, value: { accepted: true } };
        } },
        subscribe: () => () => {}, getSnapshot: () => ({ order: [], nodes: new Map() }),
      };
    })()`);
    await openAskTab(ctx);
    await ctx.evaluate("document.querySelector('.mm-question textarea').focus()");
    await session.send('Input.insertText', { text: '课内问题' });
    await ctx.evaluate(`(() => {
      const input = document.querySelector('.mm-question textarea');
      input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', isComposing: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', shiftKey: true }));
    })()`);
    check('[自主输入] 输入法确认与换行不误发送', await ctx.evaluate('sentQuestions.length === 0'));
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await ctx.sleep(200);
    check('[自主输入] DSH 只收到一份文本，确认后清空', await ctx.evaluate(
      "sentQuestions.length === 1 && sentQuestions[0].mode === 'queue' && sentQuestions[0].content[0].text === '课内问题' && !document.querySelector('.mm-question textarea').value"));
    await ctx.evaluate("document.querySelector('.mm-askcontext summary').click();document.querySelector('.mm-askcontext button').click()");
    await ctx.sleep(180);
    check('[自主输入] 可以切回原生组件处理附件', await ctx.evaluate("!!document.querySelector('[data-proto=host-conversation]')"));
    return { ownComposer: true };
  });

  await session.scene('ask-composer-shortcuts', async ctx => {
    await openLesson(ctx);
    await ctx.evaluate('window.__HOST_EMBED_LAYOUT = true');
    await openAskTab(ctx);
    const input = 'document.querySelector("[data-composer-input]")';
    const toggleFind = async () => {
      const key = { key: 'f', code: 'KeyF', modifiers: 2 };
      await session.send('Input.dispatchKeyEvent', { ...key, type: 'keyDown' });
      await session.send('Input.dispatchKeyEvent', { ...key, type: 'keyUp' });
      await ctx.sleep(150);
    };
    const press = async (digit, target) => {
      await ctx.evaluate(input + '.focus()');
      const key = { key: String(digit), code: 'Digit' + digit, modifiers: 2 };
      await session.send('Input.dispatchKeyEvent', { ...key, type: 'keyDown' });
      if (digit === 1) await session.send('Input.dispatchKeyEvent', { ...key, type: 'keyDown', autoRepeat: true });
      await session.send('Input.dispatchKeyEvent', { ...key, type: 'keyUp' });
      await ctx.sleep(200);
      check('[问答快捷键] Ctrl+' + digit + ' 切换到 ' + target,
        await ctx.evaluate(`document.querySelector('[data-proto="toggle-${target}"]').getAttribute('aria-expanded') === 'true'`));
    };
    for (const mode of ['停靠', '浮窗']) {
      await ctx.evaluate(input + '.focus()');
      await session.send('Input.insertText', { text: '尚未发送' });
      check('[问答焦点] ' + mode + ' 不给宿主输入框加阅读端内描边', await ctx.evaluate(`(() => {
        const editor = ${input};
        return editor === document.activeElement && getComputedStyle(editor).outlineOffset !== '-2px';
      })()`));
      check('[问答快捷键] ' + mode + ' 保留编辑键、输入法和普通数字', await ctx.evaluate(`(() => {
        const editor = ${input};
        return [{key:'1', code:'Digit1'}, {key:'ArrowLeft'}, {key:'a', ctrlKey:true},
          {key:'v', ctrlKey:true}, {key:'1', code:'Digit1', ctrlKey:true, isComposing:true}]
          .every(event => editor.dispatchEvent(new KeyboardEvent('keydown', {bubbles:true, cancelable:true, ...event})));
      })()`));
      await toggleFind();
      check('[问答快捷键] ' + mode + ' 输入时 Ctrl+F 聚焦空白查找框', await ctx.evaluate(
        `document.activeElement.matches('[data-proto="find-input"]') && document.activeElement.value === ''`));
      await toggleFind();
      check('[问答快捷键] ' + mode + ' 再按 Ctrl+F 收起查找并保留草稿', await ctx.evaluate(
        `!document.querySelector('[data-proto="find-input"]') && document.activeElement.matches('.mm-doc')
          && ${input}?.value.includes('尚未发送')`));
      await press(1, 'left');
      await press(2, 'glossary');
      await press(3, 'annotations');
      check('[问答快捷键] ' + mode + ' 切左栏保留输入内容', await ctx.evaluate(input + '.value.includes("尚未发送")'));
      if (mode === '停靠') await press(6, 'float-ask');
    }
    await press(4, 'quiz');
    await press(5, 'ask');
    await press(7, 'revision');
  });

  await session.scene('question-to-ask-tab', async (ctx) => {
    await openLesson(ctx);
    await ctx.evaluate(`window.__HOST_EMBED_LAYOUT = true;
      document.querySelector('[data-proto="quiz-marker"]').click()`);
    await ctx.sleep(300);
    await ctx.evaluate(`document.querySelector('[data-proto="ask-question"]').click()`);
    await ctx.sleep(500);
    const createsAfterFirst = await ctx.evaluate('window.__QA.calls.length');
    const chip = await ctx.evaluate(CHIP_PROBE);
    check('[题目] 点「问这题」切到问答 tab，题干、选项、来源随草稿序列化', chip.embedded && chip.chipCount === 1
      && ['变量名 a 指向什么？', 'A. 一个值', 'B. 一个文件', 'demo/1-变量.md']
        .every(text => chip.serialized[0]?.includes(text)), JSON.stringify(chip));
    await ctx.evaluate(`document.querySelector('[data-proto="toggle-quiz"]').click()`);
    await ctx.sleep(250);
    await ctx.evaluate(`document.querySelector('[data-proto="ask-question"]').click()`);
    await ctx.sleep(350);
    const after = await ctx.evaluate(CHIP_PROBE);
    check('[切屏] 再次点同一题没有重复插入或重建会话', after.chipCount === 1
      && after.serialized[0] === chip.serialized[0]
      && await ctx.evaluate('window.__QA.calls.length') === createsAfterFirst);
    const probe = `(() => {
      const body = document.querySelector('.mm-right__body');
      const turn = document.querySelector('[data-proto="host-turn"]').getBoundingClientRect();
      const scroll = document.querySelector('[data-conversation-scroll]').getBoundingClientRect();
      const seat = document.querySelector('[data-composer-seat]').getBoundingClientRect();
      const center = document.querySelector('.mm-center').getBoundingClientRect();
      const input = document.querySelector('[data-composer-input]');
      const box = input.getBoundingClientRect();
      input.focus();
      return {
        singleColumn: center.right <= seat.left && !document.querySelector('.mm-q'),
        editable: document.activeElement === input && !input.disabled && !input.readOnly
          && box.width > 0 && box.height > 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight,
        view: body.dataset.view,
        noTopTabs: !document.querySelector('.mm-right__tabs'),
        bottom: body.getBoundingClientRect().bottom, seat: seat.bottom, seatHeight: seat.height,
        answer: Math.min(turn.bottom, seat.top) - Math.max(scroll.top, turn.top),
      };
    })()`;
    const metrics = [];
    for (const height of [960, 560]) {
      await session.send('Emulation.setDeviceMetricsOverride', {width: 1440, height, deviceScaleFactor: 1, mobile: false});
      await ctx.sleep(280);
      const m = await ctx.evaluate(probe);
      metrics.push(m);
      check('[切屏] ' + height + 'px 无顶部标签栏、单右栏回答与输入框同时可见', m.view === '问答' && m.noTopTabs && m.singleColumn && m.editable
        && m.answer > 24 && m.seatHeight > 0 && m.seat <= Math.min(height, m.bottom) + 1, JSON.stringify(m));
    }
    await session.send('Emulation.setDeviceMetricsOverride', {width: 1440, height: 960, deviceScaleFactor: 1, mobile: false});
    await ctx.evaluate("document.querySelector('[data-composer-input]').value = '尚未发送'");
    for (const width of [420, 1440]) {
      await session.send('Emulation.setDeviceMetricsOverride', {width, height: 760, deviceScaleFactor: 1, mobile: false});
      // 视口调整后先等 ResizeObserver 和 React 提交对应布局。超时仍执行下方全部断言。
      const mode = width === 420 ? 'drawer' : 'column';
      const started = Date.now();
      while (Date.now() - started < 2000) {
        const ready = await ctx.evaluate(`document.querySelector('[data-composer-input]')?.closest('[data-right-mode]')?.dataset.rightMode === '${mode}'`);
        if (ready) break;
        await ctx.sleep(40);
      }
      const state = await ctx.evaluate(`(() => {
        const input = document.querySelector('[data-composer-input]');
        const rect = input.getBoundingClientRect();
        return {
          creates: window.__QA.calls.length,
          drawer: !!input.closest('.mm-drawer'), hit: document.elementFromPoint(rect.x + 10, rect.y + 10) === input,
          left: rect.left, right: rect.right, body: document.querySelector('.mm-right__body').getBoundingClientRect().toJSON(),
        };
      })()`);
      console.log('问答布局等待毫秒', width, Date.now() - started);
      check('[切屏] ' + width + 'px 输入框可操作，抽屉/并排切换不重建会话',
        state.drawer === (width === 420) && state.creates === createsAfterFirst && state.hit
        && state.left >= state.body.left && state.right <= state.body.right + 1, JSON.stringify(state));
    }
    await session.send('Emulation.setDeviceMetricsOverride', {width: 1440, height: 960, deviceScaleFactor: 1, mobile: false});
    // 悬浮问答板互斥与共存验证：点「浮窗」关闭停靠问答，再开「题目」二者共存且仅一个 AskPanel，点「停靠」无缝回右栏
    await ctx.evaluate(`document.querySelector('[data-proto="toggle-float-ask"]').click()`);
    await ctx.sleep(350);
    const floated = await ctx.evaluate(`(() => ({
      floating: !!document.querySelector('[data-proto="floating-ask"]'),
      askCount: document.querySelectorAll('.mm-askbody').length,
      dockedExpanded: document.querySelector('[data-proto="toggle-ask"]')?.getAttribute('aria-expanded'),
      floatExpanded: document.querySelector('[data-proto="toggle-float-ask"]')?.getAttribute('aria-expanded'),
    }))()`);
    check('[浮窗] 打开悬浮问答板自动收起停靠问答，全页仅一个问答实例',
      floated.floating && floated.askCount === 1 && floated.dockedExpanded === 'false' && floated.floatExpanded === 'true',
      JSON.stringify(floated));
    const keyboard = await ctx.evaluate(`(async () => {
      const panel = () => document.querySelector('[data-proto="floating-ask"]').getBoundingClientRect();
      const press = async (key, shiftKey) => {
        const handle = document.querySelector('[data-proto="float-ask-drag"]');
        handle.focus();
        handle.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }));
        await new Promise(requestAnimationFrame);
      };
      const before = panel();
      await press('ArrowLeft', false);
      const moved = panel();
      await press('ArrowLeft', true);
      const resized = panel();
      return { dx: moved.x - before.x, dw: resized.width - moved.width, anchored: moved.x === resized.x };
    })()`);
    check('[浮窗] 标题栏可用方向键平移和 Shift 加方向键缩放', keyboard.dx === -12 && keyboard.dw === -12 && keyboard.anchored, JSON.stringify(keyboard));
    await ctx.evaluate(`document.querySelector('[data-proto="toggle-quiz"]').click()`);
    await ctx.sleep(300);
    const withQuiz = await ctx.evaluate(`(() => ({
      floating: !!document.querySelector('[data-proto="floating-ask"]'),
      hasQuiz: !!document.querySelector('.mm-q'),
      askCount: document.querySelectorAll('.mm-askbody').length,
    }))()`);
    check('[浮窗] 悬浮问答板可与右栏「题目」同时使用',
      withQuiz.floating && withQuiz.hasQuiz && withQuiz.askCount === 1, JSON.stringify(withQuiz));
    await ctx.evaluate(`document.querySelector('[data-proto="float-ask-dock"]').click()`);
    await ctx.sleep(350);
    const dockedBack = await ctx.evaluate(`(() => ({
      floating: !!document.querySelector('[data-proto="floating-ask"]'),
      dockedExpanded: document.querySelector('[data-proto="toggle-ask"]')?.getAttribute('aria-expanded'),
      askCount: document.querySelectorAll('.mm-askbody').length,
    }))()`);
    check('[浮窗] 点「停靠」收起悬浮板并切回停靠右栏问答',
      !dockedBack.floating && dockedBack.dockedExpanded === 'true' && dockedBack.askCount === 1,
      JSON.stringify(dockedBack));
    return { metrics };
  });

  /* ── 二、划一段 → chip 进草稿；点输入框 / 切换面板 都不丢；点得开、删得掉 ────── */
  await session.scene('ask-session-keep', async (ctx) => {
    await openLesson(ctx);
    const target = await ctx.evaluate(SELECT_TARGET);
    check('[保持] 取到了要划的那一段正文', !!target && target.text.trim().length >= 8, JSON.stringify(target));
    if (target) await dragSelect(session, target);
    await ctx.evaluate(`document.querySelector('[data-proto="qa-chip"]').click()`);
    await ctx.sleep(600);
    const opened = await ctx.evaluate(SESSION_PROBE);
    check('[保持] 从正文发问打开的面板带着那条引用（原文 + 来源小节）',
      !!opened.quoteText && opened.quoteText.includes('绑定'),
      JSON.stringify(opened.quoteText));

    /* chip 那一半的正面判据——注册的来源、草稿里那颗、以及**提交时会送出去的文字** */
    const first = await ctx.evaluate(CHIP_PROBE);
    check('[chip] 引用来源在插件激活时就注册着（trigger @、名字不撞宿主、codec 在册）',
      first.sources.length === 1 && first.sources[0].trigger === '@'
      && first.sources[0].name === 'marmuse' && first.sources[0].hasCodec,
      JSON.stringify(first.sources));
    check('[chip] 划中的那段真的进了那条会话的草稿（宿主没有提交钩子，这一步不能省）',
      first.chipCount === 1 && first.chips[0].source === 'marmuse',
      `chips=${JSON.stringify(first.chips)}`);
    check('[chip] 提交时送出去的就是那段原文 + 来源锚点（走 codec.serialize）',
      !!first.serialized[0] && first.serialized[0].includes(target.text.trim())
      && first.serialized[0].includes('小节「绑定」') && first.serialized[0].includes('1-变量.md'),
      JSON.stringify(first.serialized));
    check('[chip] 面板上那颗写着原文与来源小节，点开看全文与删掉的入口都在',
      !!first.panelChip && first.panelChip.includes('绑定') && !!first.panelWhere
      && first.panelWhere.includes('小节「绑定」') && first.hasToggle && first.hasDrop,
      `chip=${JSON.stringify(first.panelChip)} where=${JSON.stringify(first.panelWhere)}`);

    // 点开看原文：完整那一段出来（chip 上一行是省略形态）
    await ctx.evaluate(`document.querySelector('[data-proto="qa-quote-toggle"]').click()`);
    await ctx.sleep(200);
    const unfolded = await ctx.evaluate(CHIP_PROBE);
    check('[chip] 点开 chip 看到完整原文与来源小节',
      unfolded.quoteOpen === '1' && !!unfolded.fullText && unfolded.fullText.includes(target.text.trim()),
      `open=${unfolded.quoteOpen} full=${JSON.stringify(unfolded.fullText)}`);

    // 「点输入框」：宿主正文那一格点一下（文档选区被折叠成空），引用不该被抹掉
    const spot = await ctx.evaluate(pointOf('[data-proto="host-conversation"]', 20));
    check('[保持] 取到了宿主正文那一格的位置（点它 = 点输入框）', !!spot, JSON.stringify(spot));
    if (spot) await clickAt(session, spot);
    const afterClick = await ctx.evaluate(CHIP_PROBE);
    check('[chip] 点输入框之后 chip 还在（草稿里也还是那一颗，没多出第二颗）',
      !!afterClick.panelChip && afterClick.chipCount === 1
      && afterClick.chips[0].ref === first.chips[0].ref,
      `chip=${JSON.stringify(afterClick.panelChip)} chips=${JSON.stringify(afterClick.chips)}`);

    // 切到「题目」再切回「问答」：面板会被卸载重挂——会话、chip 与草稿里那一颗都该还在
    await ctx.evaluate(TOGGLE_QUIZ);
    await ctx.sleep(300);
    const onQuiz = await ctx.evaluate(SESSION_PROBE);
    check('[保持] 切到「题目」后面板换了一面', onQuiz.panelOpen === false, String(onQuiz.panelOpen));
    await ctx.evaluate(OPEN_ASK);
    await ctx.sleep(600);
    const back = await ctx.evaluate(SESSION_PROBE);
    check('[保持] 切回来之后会话还是那一条（没有再建一条）',
      back.panelOpen && back.creates === opened.creates && back.retains.length >= 1
      && back.retains[back.retains.length - 1].id === 'qa-fixture-1',
      `creates=${back.creates} retains=${JSON.stringify(back.retains)}`);
    check('[保持] 切回来之后引用也还在',
      back.quoteText === opened.quoteText && !!back.quoteText,
      `before=${JSON.stringify(unfolded.panelChip)} after=${JSON.stringify(back.quoteText)}`);
    const kept = await ctx.evaluate(CHIP_PROBE);
    check('[chip] 切回来草稿里还是那一颗（重挂不许把同一段插成两颗）',
      kept.chipCount === 1 && kept.chips[0].ref === first.chips[0].ref,
      JSON.stringify(kept.chips));

    return { quote: opened.quoteText, keeps: back.retains.length, creates: back.creates, ref: first.chips[0].ref };
  });

  /* ── 二之二、明确添加第二段，保留两段引用 ──────────── */
  await session.scene('ask-chip-append', async (ctx) => {
    await openLesson(ctx);
    const first = await ctx.evaluate(selectTargetIn('绑定', 40));
    check('[追加] 取到了第一段（绑定）', !!first && first.text.trim().length >= 8, JSON.stringify(first));
    if (first) await dragSelect(session, first);
    await ctx.evaluate(`document.querySelector('[data-proto="qa-chip"]').click()`);
    await ctx.sleep(600);
    const before = await ctx.evaluate(CHIP_PROBE);
    check('[追加] 第一段已经进了草稿', before.chipCount === 1, JSON.stringify(before.chips));

    const second = await ctx.evaluate(selectTargetIn('小结', 40));
    check('[追加] 取到了第二段（小结，另一节）',
      !!second && second.text.trim().length >= 8 && second.sectionTitle.trim() === '小结',
      JSON.stringify(second));
    if (second) await dragSelect(session, second);
    await ctx.sleep(250);
    const beforeClickSecond = await ctx.evaluate(CHIP_PROBE);
    check('[追加] 划选第二段不静默自动填入问答，仅弹出气泡等待主动点击',
      beforeClickSecond.chipCount === 1 && beforeClickSecond.chips[0].ref === before.chips[0].ref && beforeClickSecond.floatChip === '提问',
      JSON.stringify(beforeClickSecond));
    await ctx.evaluate(`document.querySelector('[data-proto="qa-chip"]').click()`);
    await ctx.sleep(300);
    const after = await ctx.evaluate(CHIP_PROBE);

    const visible = await ctx.evaluate(`document.querySelectorAll('[data-proto="qa-quote"]').length`);
    check('[追加] 主动点击后两段都在面板和宿主草稿', visible === 2 && after.chipCount === 2
      && after.chips[0].ref === before.chips[0].ref, JSON.stringify(after.chips));
    check('[追加] 两段各自保留原文和来源小节',
      after.serialized[0]?.includes(first.text.trim()) && after.serialized[0]?.includes('小节「绑定」')
      && after.serialized[1]?.includes(second.text.trim()) && after.serialized[1]?.includes('小节「小结」'),
      JSON.stringify(after.serialized));

    await ctx.evaluate(TOGGLE_QUIZ);
    await ctx.sleep(200);
    await ctx.evaluate(OPEN_ASK);
    await ctx.sleep(350);
    const remounted = await ctx.evaluate(CHIP_PROBE);
    check('[追加] 切换标签后两段继续保留，各出现一次',
      remounted.chips.map((chip) => chip.ref).join() === after.chips.map((chip) => chip.ref).join());
    await ctx.evaluate(`document.querySelector('[data-proto="qa-quote-clear"]').click()`);
    await ctx.sleep(200);
    const remaining = await ctx.evaluate(CHIP_PROBE);
    check('[追加] 删除一段时另一段仍在', remaining.chipCount === 1
      && remaining.chips[0].ref === after.chips[1].ref);
    return { serialized: after.serialized };
  });

  /* ── 二之三、删掉 chip：草稿里那颗也撤掉，照样能直接提问 ──────────────────── */
  await session.scene('ask-chip-drop', async (ctx) => {
    await openLesson(ctx);
    const target = await ctx.evaluate(SELECT_TARGET);
    if (target) await dragSelect(session, target);
    await ctx.evaluate(`document.querySelector('[data-proto="qa-chip"]').click()`);
    await ctx.sleep(600);
    const before = await ctx.evaluate(CHIP_PROBE);
    check('[删掉] 划一段之后草稿里有一颗', before.chipCount === 1, JSON.stringify(before.chips));

    await ctx.evaluate(`document.querySelector('[data-proto="qa-quote-clear"]').click()`);
    await ctx.sleep(300);
    const after = await ctx.evaluate(CHIP_PROBE);
    check('[删掉] chip 从面板上没了，草稿里那颗也撤掉了',
      after.panelChip === null && after.chipCount === 0 && !after.draftText.includes(target.text.trim()),
      `panel=${JSON.stringify(after.panelChip)} chips=${JSON.stringify(after.chips)} draft=${JSON.stringify(after.draftText)}`);
    check('[删掉] 删掉之后照样能直接提问（面板与宿主输入框都还在）',
      after.embedded && !after.hasDrop, `embedded=${after.embedded} drop=${after.hasDrop}`);

    return { draft: after.draftText, chips: after.chipCount };
  });

  /* ── 二之四、单字可手动提问（不自动带入），纯标点不弹气泡 ────────────────── */
  await session.scene('ask-chip-short', async (ctx) => {
    await openLesson(ctx);
    await openAskTab(ctx);
    const single = await ctx.evaluate(selectTargetIn('绑定', 1));
    check('[单字] 取到了单字选区', !!single && [...single.text.trim()].length === 1, JSON.stringify(single));
    if (single) await dragSelect(session, single);
    const seen = await ctx.evaluate(CHIP_PROBE);
    check('[单字] 单字选区不自动塞进草稿，但弹出选区气泡「提问」入口',
      seen.panelChip === null && seen.chipCount === 0 && seen.floatChip === '提问',
      `panel=${JSON.stringify(seen.panelChip)} chips=${JSON.stringify(seen.chips)} float=${JSON.stringify(seen.floatChip)}`);
    await ctx.evaluate(`document.querySelector('[data-proto="qa-chip"]').click()`);
    await ctx.sleep(350);
    const afterSingle = await ctx.evaluate(CHIP_PROBE);
    check('[单字] 点击气泡「提问」后单字引用带上下文进入草稿',
      afterSingle.chipCount === 1 && afterSingle.serialized[0]?.includes(single.text.trim())
      && afterSingle.serialized[0]?.includes('上下文：'),
      JSON.stringify(afterSingle.serialized));

    return { chips: afterSingle.chipCount };
  });

  /* ── 三、「新对话」建新的并换过去；「上一段会话」只列答疑会话 ────────────── */
  await session.scene('ask-session-switch', async (ctx) => {
    await openLesson(ctx);
    // 先把这页的棋局立起来，再开面板。记忆表指着「上一页留下」的那条（场景一建立并记下的
    // qa-fixture-1）：面板一挂先问记忆表，不会在这页再建一条；而真宿主里那条会话还活在列表
    // 里（会话落磁盘，不随页面消失），所以把它也种进列表——updated_at 压到最旧，让「新对话」
    // 建出来的那条排最前。另种两条别的：一条答疑（较早）、一条学习会话（更新）——单子里只有
    // 前者该出现。记忆表与种子会话对应的计数器也一起立起来：这条场景自给自足，不依赖前面
    // 场景留在 localStorage 里的余烬（哪天键名换了，列表里那条照样把面板引到 qa-fixture-1；
    // 计数器置成 '1'，点「新对话」才会稳稳产出 qa-fixture-2）。
    await ctx.evaluate(seedRows([
      { id: 'qa-fixture-1', title: '栖白答疑 · 演示科目 · 变量', displayTitle: '不计旧', updatedAt: 50, blank: false, running: false, retainedBy: {} },
      { id: 'qa-older', title: '栖白答疑 · 演示科目 · 变量', displayTitle: '不计较', updatedAt: 100, blank: false, running: false, retainedBy: {} },
      { id: 'learn-1', title: '学习 · 演示科目 · 变量', displayTitle: '学习 · 演示科目 · 变量', updatedAt: 999, blank: false, running: false, retainedBy: {} },
    ]));
    await ctx.evaluate(`(() => {
      try {
        localStorage.setItem('marmuse.ask.sessions.v1',
          JSON.stringify({ [JSON.stringify([window.__Payload.workspace, 'demo', '变量'])]: 'qa-fixture-1' }));
        localStorage.setItem('marmuse.fixture.sessionSeq', '1');
      } catch (error) { /* 存不下退回标题认 */ }
    })()`);
    await openAskTab(ctx);
    const first = await ctx.evaluate(SESSION_PROBE);

    await ctx.evaluate(CLICK_NEW);
    await ctx.sleep(600);
    const second = await ctx.evaluate(SESSION_PROBE);
    check('[切换] 「新对话」建了一条新的会话并 retain 它',
      second.creates === first.creates + 1
      && second.retains[second.retains.length - 1].id === 'qa-fixture-2',
      `creates=${second.creates} retains=${JSON.stringify(second.retains)}`);
    check('[切换] 上一条会话被 release（不 release 它永远不退休）',
      second.releases.includes('qa-fixture-1'),
      JSON.stringify(second.releases));
    check('[切换] 嵌的换成了新那一条',
      second.providers[second.providers.length - 1].sessionId === 'qa-fixture-2',
      JSON.stringify(second.providers));

    await ctx.evaluate(OPEN_HISTORY);
    await ctx.sleep(300);
    const listed = await ctx.evaluate(SESSION_PROBE);
    const ids = listed.historyItems.map((item) => item.id);
    check('[切换] 「上一段会话」单子里只有答疑会话，最近的在前',
      listed.historyOpen && ids.length === 3 && ids[0] === 'qa-fixture-2'
      && ids.indexOf('qa-older') > 0 && ids.indexOf('learn-1') < 0,
      JSON.stringify(listed.historyItems));

    await ctx.evaluate(clickHistoryItem('qa-older'));
    await ctx.sleep(500);
    const picked = await ctx.evaluate(SESSION_PROBE);
    check('[切换] 点一条上一段会话就换过去（也 retain 它）',
      picked.retains[picked.retains.length - 1].id === 'qa-older'
      && picked.providers[picked.providers.length - 1].sessionId === 'qa-older',
      JSON.stringify(picked.retains));
    check('[切换] 换过去的会话照样没再建新的',
      picked.creates === second.creates, `creates=${picked.creates}`);

    return { ids, picked: picked.retains[picked.retains.length - 1] };
  });
} catch (error) {
  check('答疑会话套件跑完（浏览器起来、夹具能开）', false, String(error));
  await session.scene('ask-session-error', async (ctx) => { ctx.note('harness', String(error)); });
}

/* ── 四、真刷新：会话在磁盘上，回来还是那一条 ──────────────────────────────
   用 `Page.addScriptToEvaluateOnNewDocument` 提前把「列表里有一条答疑会话」塞进去：它就是
   「上一次打开留下的那条会话」。真刷新之后面板该认得出它，而不是又建一条。
   面板认它有两条路（原有的记忆表 → 标题前缀认快照）；这条场景专验第二条，记忆表在
   场景里清掉，不然它先命中、标题那条路永远验不着。 */
try {
  await session.inject(`window.__HOST_SEED = { rows: [
    { id: 'qa-persisted', get cwd() { return window.__Payload.workspace; }, title: '栖白答疑 · 演示科目 · 变量', displayTitle: '不计题', updatedAt: 5, blank: false, running: false, retainedBy: {} },
    { id: 'learn-1', title: '学习 · 演示科目 · 变量', displayTitle: '学习 · 演示科目 · 变量', updatedAt: 9, blank: false, running: false, retainedBy: {} }
  ] };`);
  await session.scene('ask-session-reload', async (ctx) => {
    await openLesson(ctx);
    // 原有的记忆表比标题投影更早命中，不清掉它这条永远走不到「标题前缀认」那半——上一段
    // 场景点过的会话还躺在记忆里，面板会照记忆 retain，压根不看这份种子列表。清掉演的是
    // 「换了浏览器，本地没记忆，宿主磁盘上会话还在」——正是标题前缀那条机制存在的场景。
    // 要赶在面板挂出来之前清：面板一挂就读。
    await ctx.evaluate(`(() => { try { localStorage.removeItem('marmuse.ask.sessions.v1'); } catch (error) { /* 没有就算了 */ } })()`);
    await openAskTab(ctx);
    const seen = await ctx.evaluate(SESSION_PROBE);
    check('[刷新] 页面重开之后认出了最近那条答疑会话，没有再建一条',
      seen.creates === 0, `creates=${seen.creates} ${JSON.stringify(seen.lastCreate)}`);
    check('[刷新] retain 的就是那条落盘的会话（标题前缀认，不用另存 id 清单）',
      seen.retains.length === 1 && seen.retains[0].id === 'qa-persisted'
      && seen.retains[0].source === 'marmuse-ask',
      JSON.stringify(seen.retains));
    check('[刷新] 嵌的还是宿主正文，指着那条会话',
      seen.embedded && seen.providers[seen.providers.length - 1].sessionId === 'qa-persisted',
      JSON.stringify(seen.providers));
    return { creates: seen.creates, retains: seen.retains };
  });
} catch (error) {
  check('刷新那一条跑完了', false, String(error));
}

/* ── 五、内嵌布局与滚轮回归（真弹性嵌套 + 溢出滚动 + 历史单子 + 矮视口） ── */
try {
  const scrollRows = Array.from({ length: 10 }, (_, idx) => ({
    id: 'qa-scroll-' + (idx + 1),
    title: '栖白答疑 · 演示科目 · 变量',
    displayTitle: '栖白答疑 · 演示科目 · 变量 #' + (idx + 1),
    updatedAt: 100 - idx,
    blank: false,
    running: false,
    retainedBy: {},
  }));
  await session.inject(`
    window.__HOST_EMBED_LAYOUT = true;
    window.__HOST_SEED = { rows: ${JSON.stringify(scrollRows)} };
  `);
  await session.scene('ask-embedded-scroll-layout', async (ctx) => {
    await openLesson(ctx);
    await ctx.evaluate(`(() => {
      try {
        localStorage.setItem('marmuse.ask.sessions.v1',
          JSON.stringify({ [JSON.stringify([window.__Payload.workspace, 'demo', '变量'])]: 'qa-scroll-1' }));
      } catch (error) { /* 忽略 */ }
    })()`);
    await openAskTab(ctx);
    await ctx.sleep(400);

    const layoutProbe = `(() => {
      const body = document.querySelector('.mm-right__body');
      const sess = document.querySelector('.mm-asksession');
      const scroll = document.querySelector('[data-conversation-scroll]');
      const seat = document.querySelector('[data-composer-seat]');
      const menu = document.querySelector('.mm-askmenu');
      const item = document.querySelector('.mm-askmenu__item');
      const br = body ? body.getBoundingClientRect() : null;
      const sr = sess ? sess.getBoundingClientRect() : null;
      const cr = scroll ? scroll.getBoundingClientRect() : null;
      const seatR = seat ? seat.getBoundingClientRect() : null;
      const padBottom = body ? parseFloat(getComputedStyle(body).paddingBottom || '0') : 0;
      return {
        rightBodyClientH: body ? body.clientHeight : 0,
        rightBodyScrollH: body ? body.scrollHeight : 0,
        rightBodyScrollTop: body ? body.scrollTop : 0,
        rightBodyBottom: br ? br.bottom : 0,
        padBottom,
        sessionBottom: sr ? sr.bottom : 0,
        sessionHeight: sr ? sr.height : 0,
        convScrollClientH: scroll ? scroll.clientHeight : 0,
        convScrollScrollH: scroll ? scroll.scrollHeight : 0,
        convScrollTop: scroll ? scroll.scrollTop : 0,
        wheelX: cr ? Math.round(cr.left + cr.width / 2) : 0,
        wheelY: cr && seatR ? Math.round((Math.max(br ? br.top : 0, cr.top) + Math.min(seatR.top, br ? br.bottom : seatR.top)) / 2) : 0,
        seatTop: seatR ? seatR.top : 0,
        seatBottom: seatR ? seatR.bottom : 0,
        menuClientH: menu ? menu.clientHeight : 0,
        menuScrollH: menu ? menu.scrollHeight : 0,
        menuItemH: item ? item.getBoundingClientRect().height : 0,
      };
    })()`;

    const initial = await ctx.evaluate(layoutProbe);
    const gap = Math.abs((initial.rightBodyBottom - initial.padBottom) - initial.sessionBottom);
    check('[嵌入布局] 会话区撑满右栏（下方无多余留白）且输入框落在右栏可视区内',
      initial.sessionHeight > 300 && gap <= 2
      && initial.seatBottom <= initial.rightBodyBottom + 1 && initial.seatTop >= 0,
      JSON.stringify({ gap, sessionHeight: initial.sessionHeight, seatBottom: initial.seatBottom, rightBodyBottom: initial.rightBodyBottom }));
    check('[嵌入布局] 内层滚动容器拿到受限高度（可滚）、外层不再跟着溢出',
      initial.convScrollScrollH > initial.convScrollClientH + 200
      && initial.rightBodyScrollH <= initial.rightBodyClientH + 1,
      JSON.stringify({ conv: [initial.convScrollClientH, initial.convScrollScrollH], body: [initial.rightBodyClientH, initial.rightBodyScrollH] }));

    for (let i = 0; i < 3; i += 1) {
      await session.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel', x: initial.wheelX, y: initial.wheelY, deltaX: 0, deltaY: 360,
      });
      await ctx.sleep(80);
    }
    await ctx.sleep(150);
    const afterWheel = await ctx.evaluate(layoutProbe);
    check('[嵌入布局] 鼠标滚轮落在对话正文时驱动内层滚动，外层保持不动',
      afterWheel.convScrollTop > 0 && afterWheel.rightBodyScrollTop === 0,
      JSON.stringify({ convScrollTop: afterWheel.convScrollTop, rightBodyScrollTop: afterWheel.rightBodyScrollTop }));

    await ctx.evaluate(OPEN_HISTORY);
    await ctx.sleep(300);
    const withMenu = await ctx.evaluate(layoutProbe);
    check('[嵌入布局] 长对话下展开「上一段会话」不被压扁且菜单自身可滚',
      withMenu.menuItemH > 0
      && withMenu.menuClientH >= withMenu.menuItemH * 3 - 2
      && withMenu.menuScrollH > withMenu.menuClientH,
      JSON.stringify({ menuClientH: withMenu.menuClientH, menuScrollH: withMenu.menuScrollH, menuItemH: withMenu.menuItemH }));

    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 560, deviceScaleFactor: 1, mobile: false,
    });
    await ctx.sleep(350);
    const shortViewport = await ctx.evaluate(layoutProbe);
    check('[嵌入布局] 矮视口（1440×560）展开 10 条菜单时仍多行可读且输入框不被裁出右栏',
      shortViewport.menuItemH > 0
      && shortViewport.menuClientH >= shortViewport.menuItemH * 2 - 2
      && shortViewport.seatBottom <= shortViewport.rightBodyBottom + 1,
      JSON.stringify({
        menuClientH: shortViewport.menuClientH, menuItemH: shortViewport.menuItemH,
        seatBottom: shortViewport.seatBottom, rightBodyBottom: shortViewport.rightBodyBottom,
      }));

    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 960, deviceScaleFactor: 1, mobile: false,
    });
    await ctx.sleep(250);
    await ctx.evaluate(TOGGLE_QUIZ);
    await ctx.sleep(250);
    const quizTab = await ctx.evaluate(`(() => {
      const rb = document.querySelector('.mm-question-cards');
      const cs = rb ? getComputedStyle(rb) : null;
      return { hasAskBody: !!document.querySelector('.mm-askbody'), overflowY: cs ? cs.overflowY : null };
    })()`);
    check('[嵌入布局] 单开题目栏 后右栏正文恢复原生滚动，不受 :has 规则影响',
      !quizTab.hasAskBody && quizTab.overflowY === 'auto',
      JSON.stringify(quizTab));

    return { initial, afterWheel, withMenu, shortViewport, quizTab };
  });
} catch (error) {
  check('内嵌布局与滚轮回归场景跑完了', false, String(error));
}

// 新交互用真实 React 验：原有 mini-react 会整树重建，不能验证选区保持。
try {
  const { root, workspace } = makeWorkspace();
  const longLesson = readLibrary({ workspace });
  const demo = longLesson.subjects[0].nodes[0];
  demo.position_key = 'long-pane-fixture';
  const example = demo.pool['绑定'][0];
  demo.anchors = Array.from({ length: 16 }, (_, i) => {
    const text = '练习组' + i;
    demo.pool[text] = [{ ...example, q: '第 ' + i + ' 组问题' + (i % 3 === 1 ? '长题干用于核对跳转。'.repeat(65) : '') }];
    return { ...demo.anchors[0], text, keys: [text] };
  });
  demo.lesson_md = '# 变量\n\n' + demo.anchors.map(({ text }, i) => [
    '## ' + text, '正文需要按实际宽度排版。'.repeat(12 + i * 3),
    '::: quiz 理解 锚点：' + text + '\n\n:::',
  ].join('\n\n')).join('\n\n') + '\n\n末节唯一定位文字\n';
  fixture = buildFixture(root, longLesson);
  await session.scene('pane-first-frame', async ctx => {
    await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await openLesson(ctx);
    const width = await ctx.evaluate('document.querySelector(".mm-doc").clientWidth');
    await ctx.evaluate(`(() => {
      const watch = new MutationObserver(() => {
        if (document.querySelectorAll('.mm-agroup .mm-q').length !== 16) return;
        window.__openingCards = [...document.querySelectorAll('.mm-agroup .mm-q')];
        watch.disconnect();
      });
      watch.observe(document.querySelector('.mm-lesson'), { childList: true, subtree: true });
    })()`);
    await ctx.evaluate(TOGGLE_QUIZ);
    await ctx.sleep(250);
    const initial = await ctx.evaluate(`(() => ({
      width: document.querySelector('.mm-doc').clientWidth,
      side: document.querySelector('.mm-right').offsetWidth,
      stable: window.__openingCards?.length === 16 && window.__openingCards.every(el => el.isConnected),
      groups: document.querySelectorAll('.mm-agroup').length,
      first: !!document.querySelector('[data-anchor="0"] .mm-q'),
      last: !!document.querySelector('[data-anchor="15"] .mm-q'),
    }))()`);
    check('[侧栏] 宽屏展开默认 372px 题目栏不改变正文行宽', width === initial.width
      && initial.side === 372, JSON.stringify(initial));
    check('[侧栏] 第一次挂载即包含所有题卡，开栏后不替换', initial.groups === 16 && initial.first && initial.last && initial.stable, JSON.stringify(initial));
    await ctx.evaluate('document.querySelector(\'[data-anchor="8"]\').scrollIntoView({block:"center",behavior:"instant"})');
    await ctx.sleep(250);
    check('[侧栏] 滚到屏外题卡时复用原节点', await ctx.evaluate(`
      window.__openingCards[8] === document.querySelector('[data-anchor="8"] .mm-q')`));
    await ctx.evaluate('delete window.__openingCards');
    const handle = '.mm-lesson [role="separator"][aria-label="右栏宽度"]';
    await ctx.evaluate(`document.querySelector('${handle}').focus()`);
    for (const key of ['ArrowLeft', 'ArrowRight']) {
      const before = await ctx.evaluate("document.querySelector('.mm-right').offsetWidth");
      for (const type of ['keyDown', 'keyUp']) await session.send('Input.dispatchKeyEvent', { type, key, code: key });
      await ctx.sleep(120);
      check('[侧栏] 把手保留方向键 ' + key, await ctx.evaluate("document.querySelector('.mm-right').offsetWidth") !== before);
    }
    await ctx.evaluate(`(() => {
      const target = document.querySelector('${handle}');
      const mouse = { bubbles: true, pointerId: 42, button: 0, buttons: 1, isPrimary: true };
      target.dispatchEvent(new PointerEvent('pointerdown', { ...mouse, clientX: 900 }));
      target.dispatchEvent(new PointerEvent('pointermove', { ...mouse, clientX: 855 }));
    })()`);
    check('[侧栏] 拖动已开始', await ctx.evaluate("!!document.querySelector('[data-dragging]')"));
    for (const type of ['keyDown','keyUp']) await session.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape' });
    await ctx.evaluate("window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 42, clientX: 855 }))");
    await ctx.sleep(120);
    check('[侧栏] Esc 只取消拖动', await ctx.evaluate("!document.querySelector('[data-dragging]') && document.querySelector('.mm-right')?.offsetWidth === 372"));
    await ctx.evaluate('document.querySelector(".mm-agroup__fold").click()');
    await ctx.sleep(100);
    check('[题目] 吸顶栏有分隔线，折叠箭头居中，问答使用线条图标', await ctx.evaluate(`(() => {
      const fold = document.querySelector('.mm-agroup__fold[aria-expanded=false]');
      const center = el => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2;
      return parseFloat(getComputedStyle(document.querySelector('.mm-qjump')).borderBottomWidth) > 0
        && Math.abs(center(fold) - center(fold.querySelector('svg'))) < 1
        && !!document.querySelector('[data-proto="toggle-ask"] svg');
    })()`));
    await ctx.evaluate('document.querySelector(".mm-agroup__fold").click()');
    await ctx.sleep(100);
    await ctx.evaluate('document.querySelectorAll(".mm-qjump__btn")[15].click()');
    await ctx.sleep(300);
    check('[侧栏] 直接跳到末组，首组仍在', await ctx.evaluate(`(() => {
      const last = document.querySelector('[data-anchor="15"] .mm-q');
      const pane = document.querySelector('.mm-right__body').getBoundingClientRect();
      const bar = document.querySelector('.mm-qjump').getBoundingClientRect();
      return Math.abs(bar.top - pane.top) < 2 && document.querySelector('.mm-question-cards').scrollTop > 0
        && !!last && last.getBoundingClientRect().top < pane.bottom && last.getBoundingClientRect().bottom > pane.top
        && !!document.querySelector('[data-anchor="0"] .mm-q');
    })()`));
    await ctx.evaluate(TOGGLE_QUIZ);
    await ctx.sleep(100);
    await ctx.evaluate('document.querySelectorAll(".mm-qmark")[10].click()');
    await ctx.sleep(300);
    check('[侧栏] 从正文直达指定题组且题卡在可视区', await ctx.evaluate(`(() => {
      const card = document.querySelector('[data-anchor="10"][aria-current="true"] .mm-q');
      const pane = document.querySelector('.mm-right__body').getBoundingClientRect();
      return !!card && card.getBoundingClientRect().top < pane.bottom && card.getBoundingClientRect().bottom > pane.top;
    })()`));
    await ctx.evaluate(TOGGLE_QUIZ);
    await ctx.sleep(100);
    await session.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 1, mobile: false });
    await ctx.sleep(200);
    await ctx.evaluate(`document.querySelectorAll('.mm-sec-block')[6].scrollIntoView({block:'start', behavior:'instant'})`);
    await ctx.sleep(350);
    const readPosition = `(() => {
      const top = document.querySelector('.mm-center__body').getBoundingClientRect().top;
      const section = document.querySelectorAll('.mm-sec-block')[6];
      return { y: section.getBoundingClientRect().top - top, width: document.querySelector('.mm-doc').clientWidth };
    })()`;
    const before = await ctx.evaluate(readPosition);
    for (let i = 0; i < 2; i++) {
      await ctx.evaluate(TOGGLE_QUIZ);
      await ctx.sleep(250);
      const opened = await ctx.evaluate(readPosition);
      await ctx.evaluate(TOGGLE_QUIZ);
      await ctx.sleep(250);
      const closed = await ctx.evaluate(readPosition);
      check('[侧栏] 中段正文折行并收起后恢复原位，第 ' + (i + 1) + ' 次',
        Math.abs(before.y) < 60 && opened.width < before.width && closed.width === before.width
        && Math.abs(closed.y - before.y) <= 10, JSON.stringify({ before, opened, closed }));
    }
    await session.send('Emulation.setDeviceMetricsOverride', { width: 850, height: 760, deviceScaleFactor: 1, mobile: false });
    await ctx.sleep(150);
    await ctx.evaluate('document.querySelector("[data-proto=toggle-find]").click()');
    await ctx.sleep(150);
    await session.send('Input.insertText', { text: '末节唯一定位文字' });
    await ctx.sleep(350);
    check('[侧栏] 窄屏重新折行后首次查找可见末节命中', await ctx.evaluate(`(() => {
      const hit = CSS.highlights.get('marmuse-find-current')?.values().next().value?.getBoundingClientRect();
      const body = document.querySelector('.mm-center__body').getBoundingClientRect();
      return !!hit && hit.height > 0 && hit.top >= body.top && hit.bottom <= body.bottom;
    })()`));
    await session.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  });
  const lessonPath = path.join(workspace, '.learning/subjects/demo/lessons/1-变量.md');
  const original = fs.readFileSync(lessonPath, 'utf8');
  const code = Array.from({ length: 125 }, (_, i) => i === 111
    ? 'client.query_points({ limit: 2 });' : 'const value' + i + ' = ' + i + ';');
  fs.writeFileSync(lessonPath, original + '\n```js\n' + code.join('\n')
    + '\n```\n\n`query_points` 接收查询参数，`missing_method` 不在代码中，重复对照 `query_points`。\n'
    + '\n- 列表里调用 `query_points`\n\n| 方法 | 说明 |\n| --- | --- |\n| `query_points` | 查询 |\n');
  fixture = buildFixture(root, readLibrary({ workspace }));

  await session.scene('find-input-shortcuts', async ctx => {
    await openLesson(ctx);
    const press = async (key, code) => {
      for (const type of ['keyDown', 'keyUp']) await session.send('Input.dispatchKeyEvent', { type, key, code, modifiers: 2 });
      await ctx.sleep(150);
    };
    const input = 'document.querySelector("[data-proto=find-input]")';
    const targets = ['left', 'glossary', 'annotations', 'quiz', 'ask', 'float-ask', 'revision'];
    for (const [index, target] of targets.entries()) {
      if (!await ctx.evaluate('!!' + input)) {
        await press('f', 'KeyF');
        await session.send('Input.insertText', { text: '变量123' });
      }
      await ctx.evaluate(input + '.focus()');
      if (index === 0) {
        await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Control', code: 'ControlLeft', modifiers: 2 });
        check('[查找快捷键] 输入时按住 Ctrl 立即显示八个提示', await ctx.evaluate(
          `document.querySelectorAll('.mm-rail-hints[data-visible] .mm-rail__shortcut').length === 8`));
      }
      const digit = String(index + 1);
      await press(digit, 'Digit' + digit);
      if (index === 1) {
        check('[查找快捷键] 连续切栏保持提示', await ctx.evaluate("!!document.querySelector('.mm-rail-hints[data-visible]')"));
        await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Control', code: 'ControlLeft' });
      }
      check('[查找快捷键] Ctrl+' + digit + ' 打开 ' + target, await ctx.evaluate(`
        document.querySelector('[data-proto="toggle-${target}"]').getAttribute('aria-expanded') === 'true'
        && ${index < 3 ? '!' + input : input + '?.value === "变量123"'}`));
    }
    await ctx.evaluate(input + '.focus()');
    await press('f', 'KeyF');
    check('[查找快捷键] 右栏打开时 Ctrl+F 仍能关闭查找', await ctx.evaluate('!' + input));
  });

  await session.scene('lesson-find-real-react', async ctx => {
    await openLesson(ctx);
    const press = async (key, code, modifiers = 0) => {
      for (const type of ['keyDown', 'keyUp']) await session.send('Input.dispatchKeyEvent', { type, key, code, modifiers });
      await ctx.sleep(100);
    };
    const state = () => ctx.evaluate(`(() => {
      const input = document.querySelector('[data-proto="find-input"]');
      return { value: input?.value, focus: !!input && document.activeElement === input,
        count: document.querySelector('[data-proto="find-count"]')?.textContent,
        marks: CSS.highlights.get('marmuse-find')?.size || 0,
        current: CSS.highlights.get('marmuse-find-current')?.size || 0 };
    })()`);
    await ctx.evaluate(`(() => {
      const doc = document.querySelector('.mm-doc');
      const queryAll = doc.querySelectorAll.bind(doc);
      window.__findReads = 0;
      doc.querySelectorAll = selector => {
        if (selector.includes('[data-line]')) window.__findReads++;
        return queryAll(selector);
      };
    })()`);
    check('[提示] 未按下时常驻且不拦截鼠标', await ctx.evaluate(`(() => {
      const layer = window.__hintLayer = document.querySelector('.mm-rail-hints');
      const style = getComputedStyle(layer);
      return layer.children.length === 8 && style.visibility === 'hidden' && style.opacity === '0'
        && style.pointerEvents === 'none' && getComputedStyle(layer.firstChild).pointerEvents === 'none';
    })()`));
    const ctrl = type => session.send('Input.dispatchKeyEvent', { type, key: 'Control', code: 'ControlLeft', modifiers: type === 'keyDown' ? 2 : 0 });
    check('[键盘] 空闲时只有一个按键入口，不监听松键', await ctx.evaluate(
      'window.__keyListeners.keydown.size === 1 && !window.__keyListeners.keyup.size'));
    await ctrl('keyDown');
    check('[键盘] 重复按 Ctrl 不重复修改提示或注册松键监听', await ctx.evaluate(`(() => {
      const observer = new MutationObserver(() => {});
      observer.observe(window.__hintLayer, { attributes: true, attributeFilter: ['data-visible'] });
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true, bubbles: true }));
      const count = observer.takeRecords().length;
      observer.disconnect();
      return !count && window.__keyListeners.keyup.size === 1;
    })()`));
    check('[提示] 按下直接显现，灰底无方括号且位置对齐', await ctx.evaluate(`(() => {
      const layer = window.__hintLayer;
      const tag = layer.firstChild;
      const rect = tag.getBoundingClientRect();
      const button = document.querySelector('.mm-railbar > .mm-rail').getBoundingClientRect();
      return layer.isConnected && getComputedStyle(layer).visibility === 'visible'
        && tag.textContent === 'Ctrl+1' && !layer.textContent.includes('[')
        && getComputedStyle(tag).backgroundColor !== getComputedStyle(document.querySelector('.mm-railbar')).backgroundColor
        && Math.abs(rect.top + rect.height / 2 - button.top - button.height / 2) < 2
        && !layer.contains(document.elementFromPoint(rect.left + 5, rect.top + 5));
    })()`));
    check('[提示] 窗口失焦收起', await ctx.evaluate(`window.dispatchEvent(new Event('blur')); getComputedStyle(window.__hintLayer).visibility === 'hidden' && !window.__keyListeners.keyup.size`));
    await ctrl('keyUp');
    await ctrl('keyDown');
    await press('f', 'KeyF', 2);
    check('[提示] 使用 Ctrl+F 后继续显示', await ctx.evaluate("window.__hintLayer.hasAttribute('data-visible')"));
    await ctrl('keyUp');
    check('[文内查找] Ctrl+F 聚焦空框，未扫描正文，快捷键提示收起', (await state()).focus
      && await ctx.evaluate(`window.__findReads === 0 && window.__hintLayer === document.querySelector('.mm-rail-hints') && getComputedStyle(window.__hintLayer).visibility === 'hidden'`));
    await session.send('Input.insertText', { text: 'const value' });
    await ctx.sleep(200);
    const many = await state();
    check('[文内查找] 长列表只渲染本页，全文高亮不截断', many.count === '1/124'
      && many.marks === 124 && await ctx.evaluate(`document.querySelectorAll('.mm-find-result').length === 50`), JSON.stringify(many));
    await press('Enter', 'Enter', 8);
    check('[文内查找] 回绕末项时结果列表自动翻页', (await state()).count === '124/124'
      && await ctx.evaluate(`document.querySelector('.mm-find-result[aria-current=true]').textContent.includes('124')`));
    await press('f', 'KeyF', 2);
    const closed = await state();
    check('[文内查找] 输入框内再按 Ctrl+F 关闭、移除高亮并回到正文',
      closed.value == null && !closed.marks && !closed.current
      && await ctx.evaluate(`document.activeElement.matches('.mm-doc')`), JSON.stringify(closed));
    await press('f', 'KeyF', 2);
    check('[文内查找] 重新打开无上次搜索状态', (await state()).value === '');
    await session.send('Input.insertText', { text: 'query_points' });
    await ctx.sleep(180);
    const first = await state();
    check('[文内查找] 代码、段落、列表与表格命中并高亮', first.count === '1/5' && first.marks === 5 && first.current === 1, JSON.stringify(first));
    check('[文内查找] 普通命中与当前项使用不同线型', await ctx.evaluate(`(() => {
      const marks = document.querySelectorAll('.mm-find-hit');
      return getComputedStyle(marks[0]).textDecorationStyle === 'double'
        && getComputedStyle(marks[1]).textDecorationStyle === 'dashed';
    })()`));
    await press('Enter', 'Enter');
    check('[文内查找] Enter 下一处', (await state()).count === '2/5');
    await press('Enter', 'Enter', 8);
    await press('Enter', 'Enter', 8);
    check('[文内查找] Shift+Enter 回绕', (await state()).count === '5/5');
    await press('Escape', 'Escape');
    const cleared = await state();
    check('[文内查找] 关闭清空高亮', !cleared.marks && !cleared.current && cleared.value == null, JSON.stringify(cleared));
    await ctx.sleep(300);
    for (const via of ['快捷键', '左侧按钮']) {
      await dragSelect(session, await ctx.evaluate(selectTargetIn('小结', 8)));
      if (via === '快捷键') await press('f', 'KeyF', 2);
      else await ctx.evaluate(`document.querySelector('[data-proto="toggle-find"]').click()`);
      await ctx.sleep(150);
      const empty = await state();
      check('[文内查找] 有选区时通过' + via + '打开仍为空框', empty.focus && empty.value === '' && !empty.marks, JSON.stringify(empty));
      await press('f', 'KeyF', 2);
      await ctx.sleep(250);
    }
    const target = await ctx.evaluate(selectTargetIn('小结', 8));
    await dragSelect(session, target);
    await ctx.evaluate(`document.querySelector('[data-proto="find-lookup"]').click()`);
    await ctx.sleep(250);
    const lookup = await state();
    check('[文内查找] 胶囊带入正文', lookup.focus && lookup.value === target.text.trim() && !!lookup.current, JSON.stringify(lookup));
    const other = await ctx.evaluate(selectTargetIn('绑定', 8));
    await dragSelect(session, other);
    const unchanged = await state();
    check('[文内查找] 普通划词不覆盖查询或切换匹配位置', unchanged.value === lookup.value
      && unchanged.count === lookup.count && unchanged.marks === lookup.marks && !unchanged.focus, JSON.stringify(unchanged));
    await ctx.evaluate(`document.querySelector('[data-proto="find-lookup"]').click()`);
    await ctx.sleep(150);
    check('[文内查找] 主动点击查找才替换搜索词', (await state()).value === other.text.trim());
    await ctx.evaluate(`document.querySelector('[data-proto="find-ask"]').click()`);
    await ctx.sleep(700);
    const chip = await ctx.evaluate(CHIP_PROBE);
    check('[文内查找] 查询作为引用送入答疑草稿', chip.chipCount === 1 && chip.serialized[0].includes(other.text.trim()), JSON.stringify(chip));
    const extra = await ctx.evaluate(selectTargetIn('小结', 10));
    await dragSelect(session, extra, extra.to, 2);
    await ctx.sleep(350);
    const appended = await ctx.evaluate(CHIP_PROBE);
    check('[文内查找] Ctrl 划词仅追加答疑引用，不改查询', appended.chipCount === 2
      && appended.serialized[1].includes(extra.text.trim()) && (await state()).value === other.text.trim(),
      JSON.stringify({ appended, state: await state() }));
  });

  await session.scene('annotation-switch', async ctx => {
    await openLesson(ctx);
    const pick = async title => {
      await dragSelect(session, await ctx.evaluate(selectTargetIn(title, 8)));
      await ctx.sleep(200);
      await ctx.evaluate("document.querySelector('[data-proto=annotation-pick]').click()");
      await ctx.sleep(200);
    };
    await pick('小结');
    await session.send('Input.insertText', { text: '第一处草稿' });
    check('[注释] 第一处已输入草稿', await ctx.evaluate(`
      document.querySelector('[data-proto=annotation-editor] textarea').value === '第一处草稿'`));
    await ctx.evaluate("document.querySelector('[data-proto=annotation-editor-drag]').focus()");
    for (const type of ['keyDown','keyUp']) await session.send('Input.dispatchKeyEvent', { type, key: 'ArrowLeft', code: 'ArrowLeft' });
    await ctx.sleep(150);
    check('[注释] 方向键留在编辑器', await ctx.evaluate("!!document.querySelector('[data-proto=annotation-editor]')"));
    await pick('绑定');
    check('[注释] 重新划词不继承前一处草稿', await ctx.evaluate(`
      document.querySelector('[data-proto=annotation-editor] textarea').value === ''`));
  });

  await session.scene('auto-quote-real-react', async (ctx) => {
    await openLesson(ctx);
    check('[自动引用] 没有选区时不显示提问入口', (await ctx.evaluate(CHIP_PROBE)).floatChip === null);
    const target = await ctx.evaluate(SELECT_TARGET);
    const release = await ctx.evaluate(`(() => {
      const doc = document.querySelector('.mm-doc');
      const r = doc.getBoundingClientRect();
      const y = ${target.to.y};
      const x = Math.floor(r.left - 6);
      return { x, y, outside: !doc.contains(document.elementFromPoint(x, y)) };
    })()`);
    check('[自动引用] 模拟在正文外松手', release.outside, JSON.stringify(release));
    await dragSelect(session, target, release);
    const plain = await ctx.evaluate(CHIP_PROBE);
    const selection = await ctx.evaluate('String(window.getSelection())');
    check('[自动引用] 拖到正文外松手显示气泡入口、不主动弹出问答或建会话、原文仍可复制',
      plain.chipCount === 0 && !plain.panelChip && plain.floatChip === '提问'
      && selection.trim().length >= 4 && await ctx.evaluate('window.__QA.calls.length') === 0);
    const nativeMenu = await ctx.evaluate(`document.querySelector('article.mm-doc').dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`);
    check('[自动引用] 系统右键菜单可用', nativeMenu);
    // 直接点右侧窄轨打开问答（未点气泡「提问」）：不会静默自动写入引用
    await ctx.evaluate(OPEN_ASK);
    await ctx.sleep(650);
    const notAuto = await ctx.evaluate(CHIP_PROBE);
    check('[主动引用] 仅划词不点气泡「提问」，打开问答不会静默填入引用',
      notAuto.chipCount === 0, JSON.stringify(notAuto));
    await ctx.evaluate(`(() => { const at = window.__DRAFT.detect.length;
      if (!window.__DRAFT.insertText('我手写的问题', {start: at, end: at, draftRev: window.__DRAFT.rev})) throw new Error('夹具没有成功输入问题'); })()`);
    // 划选第一段并通过键盘 Space 点气泡「提问」主动插入，同时保留手写问题
    const firstPick = await ctx.evaluate(selectTargetIn('小结', 12));
    await dragSelect(session, firstPick);
    const shortBubble = await ctx.evaluate(`({
      hasGlossary: !!document.querySelector('[data-proto="glossary-lookup"]'),
      hasAsk: !!document.querySelector('[data-proto="qa-chip"]'),
      order: [...document.querySelectorAll('[data-proto="selection-bubble"] button')].map(button => button.dataset.proto),
    })`);
    check('[主动引用] 短选区按「术语、查找、注释、提问」排列', shortBubble.hasAsk && shortBubble.hasGlossary
      && shortBubble.order.join(',') === 'glossary-lookup,find-lookup,annotation-pick,qa-chip', JSON.stringify(shortBubble));
    const focused = await ctx.evaluate(`(() => {
      const button = document.querySelector('[data-proto="qa-chip"]');
      button.focus({ preventScroll: true });
      return document.activeElement === button;
    })()`);
    check('[主动引用] 气泡「提问」支持键盘焦点', focused);
    await session.send('Input.dispatchKeyEvent', {type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});
    await session.send('Input.dispatchKeyEvent', {type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
    await ctx.sleep(300);
    const firstInserted = await ctx.evaluate(CHIP_PROBE);
    check('[主动引用] 点气泡「提问」插入第一条引用且保留手写问题',
      firstInserted.chipCount === 1 && firstInserted.serialized[0]?.includes(firstPick.text.trim())
      && firstInserted.draftText.includes('我手写的问题'),
      JSON.stringify(firstInserted));
    // 再划选第二段并清除选区：隐藏气泡、保留第一条引用
    const other = await ctx.evaluate(selectTargetIn('绑定', 25));
    await dragSelect(session, other);
    await ctx.sleep(150);
    await ctx.evaluate(`window.getSelection().removeAllRanges()`);
    await ctx.sleep(150);
    const cleared = await ctx.evaluate(CHIP_PROBE);
    check('[主动引用] 清除选区后隐藏气泡，保留已有引用',
      cleared.floatChip === null && cleared.chipCount === 1 && cleared.chips[0].ref === firstInserted.chips[0].ref);
    // 再次划选第二段并主动点击「提问」：追加第二条引用，支持多关键词合并提问
    await dragSelect(session, other);
    await ctx.sleep(150);
    const longBubble = await ctx.evaluate(`!!document.querySelector('[data-proto="glossary-lookup"]')`);
    check('[主动引用] 超过 15 字的长选区也保留术语入口', longBubble === true, String(longBubble));
    await ctx.evaluate(`document.querySelector('[data-proto="qa-chip"]').click()`);
    await ctx.sleep(300);
    const appended = await ctx.evaluate(CHIP_PROBE);
    check('[主动引用] 再次点击气泡「提问」追加第二段引用，手写问题与问答栏均保留',
      appended.embedded && appended.chipCount === 2 && appended.chips[0].ref === firstInserted.chips[0].ref
      && appended.draftText.includes('我手写的问题') && appended.serialized[1]?.includes(other.text.trim()), JSON.stringify(appended));
  });

  await session.scene('code-explanation-real-react', async (ctx) => {
    await openLesson(ctx);
    await ctx.evaluate(`document.querySelector('[data-proto="code-reference"]').scrollIntoView({block:'center',behavior:'instant'})`);
    const before = await ctx.evaluate(`(() => {
      const body = document.querySelector('.mm-center__body');
      return { scroll: body.scrollTop, height: body.scrollHeight,
        row: document.querySelector('.mm-table-wrap').getBoundingClientRect().top };
    })()`);
    await ctx.evaluate(`document.querySelectorAll('p [data-proto="code-reference"]')[1].click()`);
    const peek = await ctx.evaluate(`(() => {
      const el = document.querySelector('[data-proto="code-peek"]');
      const body = document.querySelector('.mm-center__body');
      const refs = [...document.querySelectorAll('[data-proto="code-reference"]')];
      const number = document.querySelector('.mm-code__ln--match');
      const code = document.querySelector('.mm-code__line--match');
      const marker = getComputedStyle(number, '::after');
      const glyph = document.createRange();
      glyph.setStart(code.firstChild, 0);
      glyph.setEnd(code.firstChild, 1);
      const gutter = number.getBoundingClientRect();
      const markerLeft = gutter.left + parseFloat(marker.left);
      const markerRight = markerLeft + parseFloat(marker.width);
      return { text: el?.textContent, hosts: refs.map(ref => ref.closest('p, li, td')?.tagName),
        marks: el?.querySelectorAll('mark').length, line: !!el?.querySelector('[data-no="112"]'),
        original: document.querySelectorAll('.mm-code__line--match').length,
        markerInGap: gutter.right < markerLeft && markerRight < code.closest('pre').getBoundingClientRect().left
          && markerRight < glyph.getBoundingClientRect().left
          && gutter.top === code.getBoundingClientRect().top,
        scroll: body.scrollTop, height: body.scrollHeight,
        row: document.querySelector('.mm-table-wrap').getBoundingClientRect().top,
        expanded: refs.map(ref => ref.getAttribute('aria-expanded')),
        underline: getComputedStyle(refs[1].querySelector('code')).textDecorationStyle };
    })()`);
    check('[代码对照] 段落、列表和表格只给匹配的名称提供入口，预览显示原行号和高亮',
      JSON.stringify(peek.hosts) === JSON.stringify(['P', 'P', 'LI', 'TD'])
      && peek.marks === 1 && peek.line && peek.original === 1 && peek.underline === 'solid'
      && peek.text.includes('query_points({ limit: 2 })'), JSON.stringify(peek));
    check('[代码对照] 匹配行强调线位于行号与首字符之间', peek.markerInGap, JSON.stringify(peek));
    check('[代码对照] 只有点击的那一处展开，预览不推动正文',
      peek.expanded.join(',') === 'false,true,false,false'
      && peek.scroll === before.scroll && peek.height === before.height && peek.row === before.row, JSON.stringify({ before, peek }));
    await ctx.evaluate(`(() => {
      const jump = document.querySelector('[data-proto="code-peek"] button');
      jump.focus();
      jump.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); }
      });
    })()`);
    await session.send('Input.dispatchKeyEvent', {type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await session.send('Input.dispatchKeyEvent', {type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    check('[代码对照] Esc 关闭浮窗、撤销高亮并把焦点还给第二个同名词', await ctx.evaluate(`
      !document.querySelector('.mm-code-match, [data-proto="code-peek"]')
      && document.activeElement === document.querySelectorAll('p [data-proto="code-reference"]')[1]`));

    await ctx.evaluate(`document.querySelector('li [data-proto="code-reference"]').click()`);
    await clickAt(session, { x: 10, y: 10 });
    check('[代码对照] 点浮窗外关闭预览', await ctx.evaluate(`!document.querySelector('[data-proto="code-peek"]')`));

    await ctx.evaluate(`document.querySelector('td [data-proto="code-reference"]').click()`);
    await ctx.evaluate(`document.querySelector('[data-proto="code-peek"] button').click()`);
    check('[代码对照] 查看完整代码会关闭浮窗，并聚焦原代码的匹配行', await ctx.evaluate(`
      !document.querySelector('[data-proto="code-peek"]')
      && document.activeElement.matches('.mm-code__line--match')
      && document.activeElement.textContent.includes('query_points({ limit: 2 })')`));
    return peek;
  });
  await session.scene('input-isolation', async ctx => {
    await openLesson(ctx);
    await ctx.evaluate('document.querySelector("[data-proto=toggle-glossary]").click()');
    await ctx.sleep(150);
    const field = 'document.querySelector("[data-proto=glossary-search]")';
    const results = 'document.querySelector("[data-proto=glossary-panel]").textContent';
    const original = await ctx.evaluate(results);
    await ctx.evaluate(field + '.focus()');
    await session.send('Input.imeSetComposition', { text: 'zzzz', selectionStart: 4, selectionEnd: 4 });
    await ctx.sleep(120);
    check('[术语] 组词中只回显，不用拼音刷新结果', await ctx.evaluate(field + '.value') === 'zzzz'
      && await ctx.evaluate(results) === original);
    await session.send('Input.insertText', { text: '临时检索词' });
    await ctx.sleep(160);
    check('[术语] 组词完成后刷新检索结果', (await ctx.evaluate(results)).includes('临时检索词'));
    await ctx.evaluate(`(() => {
      const fetch = window.fetch;
      window.fetch = async (url, options) => String(url).endsWith('/personalization')
        ? { ok: true, json: async () => ({ workspace: window.__Payload.workspace, profile: { version: '1',
          values: { name: '', background: '', foundation: '', goals: '', teaching: '', constraints: '' } },
          controls: { rejected: [] }, observations: { entries: [] } }) }
        : fetch(url, options);
      document.querySelector('[data-proto=open-settings]').click();
    })()`);
    await ctx.sleep(120);
    await ctx.evaluate(`[...document.querySelectorAll('.mm-pref button')].find(b => b.textContent === '个人资料').click()`);
    await ctx.sleep(150);
    await ctx.evaluate(`document.querySelector('[aria-label="放大编辑身份与教育背景"]').click()`);
    await ctx.sleep(120);
    await session.send('Input.insertText', { text: '小明' });
    check('[资料] 放大编辑独立回显', await ctx.evaluate(`document.querySelector('.mm-editor textarea').value === '小明'
      && !document.querySelector('#mm-profile-background').value`));
    await ctx.evaluate(`document.querySelector('.mm-editor .mm-btn--primary').click()`);
    await ctx.sleep(120);
    check('[资料] 应用时才更新资料草稿', await ctx.evaluate(`document.querySelector('#mm-profile-background').value === '小明'`));
  });
  await session.scene('revision-edit', async ctx => {
    await openLesson(ctx);
    await ctx.evaluate(`(() => {
      const fetch = window.fetch, data = window.__Payload;
      window.fetch = async (url, options) => String(url).startsWith('/api/marmuse/course/revision')
        ? { ok: true, json: async () => {
          if (options?.body) window.__repair = JSON.parse(options.body);
          return { workspace: data.workspace, baseline: data.subjects[0].nodes[0].revision_version,
            job: window.__repair ? { phase: 'writing', items: [], message: '制作中' } : null };
        } }
        : fetch(url, options);
      document.querySelector('[data-proto="toggle-revision"]').click();
    })()`);
    await ctx.sleep(350);
    check('[修订] 标题与刷新同行，默认局部修订，空请求不可提交', await ctx.evaluate(`(() => {
      const panel = document.querySelector('.mm-revision');
      return panel.querySelector('.mm-revision__head button').getAttribute('aria-label') === '刷新状态'
        && panel.querySelector('[aria-pressed=true]').textContent === '局部修订'
        && panel.querySelector('.mm-revision__submit').disabled && panel.scrollWidth <= panel.clientWidth;
    })()`));
    const panel = 'document.querySelector(".mm-revision")';
    check('[键盘] 文字、编辑、组词按键不进入快捷键布局检查', await ctx.evaluate(`(() => {
      const input = document.querySelector('.mm-revision textarea');
      const root = input.closest('.mm-root');
      let reads = 0;
      const rects = root.getClientRects;
      root.getClientRects = () => { reads++; return rects.call(root); };
      try {
        const keys = [{key:'a'}, {key:'3'}, {key:'ArrowLeft'}, {key:'Backspace'}, {key:'v',ctrlKey:true},
          {key:',',code:'Comma',ctrlKey:true,isComposing:true}, {key:',',code:'Comma',ctrlKey:true,keyCode:229}];
        return keys.every(key => input.dispatchEvent(new KeyboardEvent('keydown', {bubbles:true,cancelable:true,...key}))) && !reads;
      } finally { delete root.getClientRects; }
    })()`));
    check('[修订] 折叠时不挂载题干', await ctx.evaluate(panel + '.querySelector("details input") === null'));
    await ctx.evaluate(panel + '.querySelector("summary").click()');
    await ctx.sleep(150);
    await ctx.evaluate(panel + '.querySelector("details input").click()');
    await ctx.evaluate(panel + '.querySelector("textarea").focus()');
    await session.send('Input.insertText', { text: '请核对公式' });
    await ctx.evaluate(panel + '.querySelector("summary").click()');
    await ctx.sleep(120);
    await ctx.evaluate(TOGGLE_QUIZ);
    await ctx.sleep(120);
    await ctx.evaluate('document.querySelector("[data-proto=toggle-revision]").click()');
    await ctx.sleep(350);
    await ctx.evaluate(panel + '.querySelector("summary").click()');
    await ctx.sleep(150);
    check('[修订] 切换面板保留草稿与已选题目', await ctx.evaluate(`(() => {
      const root = ${panel};
      return root.querySelector('textarea').value === '请核对公式'
        && root.querySelector('details input').checked && !root.querySelector('.mm-revision__submit').disabled;
    })()`));
    await ctx.evaluate(panel + '.querySelector(".mm-revision__submit").click()');
    await ctx.sleep(120);
    check('[修订] 提交包含输入说明和所选题目', await ctx.evaluate(`window.__repair?.note === '请核对公式'
      && window.__repair.items.length === 1 && window.__repair.items[0].kind === 'question'`));
  });
  await session.scene('revision-preview-real-react', async ctx => {
    await session.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await openLesson(ctx);
    await ctx.evaluate(`(() => {
      const fetch = window.fetch;
      const data = window.__Payload;
      const subject = data.subjects[0], node = subject.nodes[0];
      const before = { markdown: node.lesson_md, quiz: JSON.stringify(node.pool) };
      const after = { markdown: before.markdown.replace('变量是名字', '变量是一个名字')
        .replace('limit: 2', 'limit: 3').replace('| 查询 |', '| 查找 |'), quiz: before.quiz.replace('一个文件','一个函数') };
      const count = { highlights: 1, notes: 1, answers: 1, drafts: 0, tier: '学习中' };
      const impact = { from: count, to: count, mapping: {}, reset: false, scale: { percent: 3 }, token: 'proof' };
      const job = { id: 'demo', phase: 'review', version: node.revision_version, settings: subject.settings.version,
        message: '试读新版', proposal: 'draft', items: [] };
      window.fetch = async (url, options) => {
        if (!String(url).startsWith('/api/marmuse/course/revision')) return fetch(url, options);
        return { ok: true, json: async () => ({ workspace: data.workspace, baseline: job.version, settings: job.settings,
          job, preview: { version: job.proposal, before, after, impact } }) };
      };
      document.querySelector('[data-proto="toggle-revision"]').click();
    })()`);
    await ctx.sleep(350);
    await ctx.evaluate(`[...document.querySelectorAll('.mm-revision button')].find(el => el.textContent.includes('查看修改')).click()`);
    await ctx.sleep(200);
    const result = await ctx.evaluate(`(() => {
      const dialog = document.querySelector('dialog.mm-proof[open]');
      return dialog && { rows: dialog.querySelectorAll('.mm-proof__change').length, added: dialog.querySelector('ins')?.textContent,
        code: dialog.querySelector('pre .mm-proof__mark')?.textContent, cell: dialog.querySelector('td.mm-proof__mark')?.textContent,
        question: dialog.innerText.includes('一个函数'), visible: dialog.clientWidth >= 900 && dialog.scrollWidth <= dialog.clientWidth };
    })()`);
    check('[修订] 宽屏弹窗逐处显示段落、代码行、表格单元格和练习', result?.rows === 4 && result.added === '一个'
      && result.code?.includes('limit: 2') && result.cell === '查询' && result.question && result.visible, JSON.stringify(result));
    await ctx.evaluate(`document.querySelector('.mm-proof__change button').click()`);
    await ctx.sleep(100);
    check('[修订] 对这处提意见附上对应的课文', await ctx.evaluate(`document.querySelector('.mm-proof textarea').value.includes('变量是一个名字')`));
    await ctx.evaluate(`[...document.querySelectorAll('.mm-proof button')].find(el => el.textContent === '读新版').click()`);
    await ctx.sleep(100);
    // 弹窗后方的正式稿可能停在末节，须连同暂未绘制的小节一起核对。
    check('[修订] 完整新版可读，正式稿仍保留原文', await ctx.evaluate(`document.querySelector('.mm-proof__reader').innerText.includes('变量是一个名字')
      && document.querySelector('.mm-center__body > .mm-doc').textContent.includes('变量是名字')`));
    check('[修订] 完整代码的最后一行可读，题目和正文可切回对照', await ctx.evaluate(`(() => {
      const code = document.querySelector('.mm-proof__reader .mm-code pre');
      document.querySelector('.mm-proof__bar button').click();
      return code && code.clientHeight >= code.scrollHeight - 1;
    })()`));
    await ctx.sleep(450);
    await session.send('Emulation.setDeviceMetricsOverride', { width: 680, height: 900, deviceScaleFactor: 1, mobile: false });
    await ctx.sleep(300);
    check('[修订] 切到窄屏抽屉后保留意见与全部变化', await ctx.evaluate(`document.querySelectorAll('dialog[open] .mm-proof__change').length === 4
      && document.querySelector('dialog[open] textarea').value.includes('变量是一个名字')`));
    await session.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await ctx.sleep(300);
    check('[修订] 返回宽屏后仍在对照', await ctx.evaluate(`!!document.querySelector('.mm-right dialog[open] .mm-proof__change')`));
    return result;
  });
  await session.scene('code-explanation-narrow-dark', async (ctx) => {
    await session.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 900, deviceScaleFactor: 1, mobile: false });
    await openLesson(ctx);
    await ctx.evaluate(`document.body.setAttribute('data-ds-dark-theme', '');
      document.querySelector('[data-proto="code-reference"]').scrollIntoView({block:'center',behavior:'instant'});
      document.querySelector('[data-proto="code-reference"]').click();`);
    await ctx.sleep(150);
    const result = await ctx.evaluate(`(() => {
      const el = document.querySelector('[data-proto="code-peek"]'); const r = el.getBoundingClientRect();
      return { left:r.left, right:r.right, top:r.top, bottom:r.bottom, width:innerWidth, height:innerHeight,
        pageOverflow:document.documentElement.scrollWidth - innerWidth,
        text:el.querySelector('mark').textContent };
    })()`);
    check('[代码对照] 窄屏暗色中片段完整留在视口内、不撑宽页面',
      result.left >= 0 && result.right <= result.width && result.top >= 0 && result.bottom <= result.height
      && result.pageOverflow === 0 && result.text === 'query_points', JSON.stringify(result));
    return result;
  });
} catch (error) {
  check('真实 React 的手动引用与代码对照回归跑完', false, String(error));
}

// 固定工作量，只对丢字、焦点和无关 DOM 更新设硬门禁。帧耗时受机器负载影响，仅报告。
try {
  const { root, workspace } = makeWorkspace();
  const payload = readLibrary({ workspace });
  const pool = payload.subjects[0].nodes[0].pool;
  const sample = pool['绑定'][0];
  pool['绑定'] = Array.from({ length: 40 }, (_, index) => ({
    ...sample, q: '第' + index + '题 求解 ' + '$A=P^{-1}BP$ 与 '.repeat(6) + '矩阵',
  }));
  fixture = buildFixture(root, payload, true);
  await session.scene('revision-typing', async ctx => {
    await openLesson(ctx);
    await ctx.evaluate(`(() => {
      const original = window.fetch, data = window.__Payload;
      window.fetch = (url, options) => String(url).startsWith('/api/marmuse/course/revision')
        ? Promise.resolve({ ok: true, json: async () => ({ workspace: data.workspace, baseline: data.subjects[0].nodes[0].revision_version }) })
        : original(url, options);
      document.querySelector('[data-proto="toggle-revision"]').click();
    })()`);
    await ctx.sleep(400);
    await ctx.evaluate("document.querySelector('.mm-revision summary').click()");
    for (let i = 0; i < 50 && !await ctx.evaluate("document.querySelectorAll('.mm-revision .katex').length === 240"); i++) await ctx.sleep(100);
    await session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await ctx.evaluate(`(() => {
      const input = document.querySelector('.mm-revision textarea');
      const list = document.querySelector('.mm-revision details');
      input.focus();
      const sample = window.__typing = { input, formulas: [...list.querySelectorAll('.katex')], changes: 0, frames: [] };
      sample.observer = new MutationObserver(records => sample.changes += records.length);
      sample.observer.observe(list, { subtree: true, attributes: true, childList: true, characterData: true });
      input.addEventListener('keydown', event => {
        if (event.key !== 'a') return;
        const start = performance.now();
        requestAnimationFrame(() => { void input.offsetHeight; sample.frames.push(performance.now() - start); });
      });
    })()`);
    const key = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 };
    for (let i = 0; i < 60; i++) {
      await session.send('Input.dispatchKeyEvent', { ...key, type: 'keyDown', text: 'a' });
      await session.send('Input.dispatchKeyEvent', { ...key, type: 'keyUp' });
      await ctx.sleep(22 + (i * 7) % 17);
    }
    await session.send('Input.imeSetComposition', { text: 'xiangsi', selectionStart: 7, selectionEnd: 7 });
    await session.send('Input.insertText', { text: '相似' });
    await ctx.sleep(200);
    const result = await ctx.evaluate(`(() => {
      const { input, formulas, changes, observer, frames } = window.__typing;
      observer.disconnect();
      frames.sort((a, b) => a - b);
      return { focused: document.activeElement === input, typed: input.value === 'a'.repeat(60) + '相似',
        changes, retained: formulas.filter(node => node.isConnected).length, frames: frames.length, p95: frames[56] };
    })()`);
    check('[输入性能] 连续输入与组词后原输入框保留焦点、文本完整', result.focused && result.typed);
    check('[输入性能] 题目列表没有无关更新，240 个公式节点保持原位', !result.changes && result.retained === 240, JSON.stringify(result));
    console.log('修复区按键到下一帧', result);
    return result;
  });
} catch (error) {
  check('修复区输入回归跑完', false, String(error));
} finally {
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: false });
}

console.log(failures ? `\n${failures} 条失败` : '\n全部通过');
await finishSuite(session, { suite: 'ask-session', failed: failures });
for (const dir of TEMPS) removeTree(dir);
