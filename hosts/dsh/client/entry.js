import { withChatSurface } from '../../../client/src/chat-surface.js';
import { MarmuseApp, MarmuseIcon } from '../../../client/src/app.js';
import { installReaderHost } from '../../../client/src/reader-host.js';
import { dshReaderHost } from './dsh-reader.js';
import { hostServices, setService } from './ask-host.js';
import { quoteReferenceSource } from './dsh-reference.js';
import { PAGE_NS } from '../../../client/src/constants.js';
import { hostService } from './dsh-service.js';
import { bindDshLocale } from './dsh-locale.js';
import { registerReaderLocale, rt, subscribeReaderLocale, useReaderLocale } from '../../../client/src/reader-locale.js';
import { RenderBoundary } from '../../../client/src/render-boundary.js';
import { h } from '../../../client/src/runtime.js';
import { bindDesktopSettings } from './desktop-settings.js';
import { DSH_CSS } from './dsh-styles.js';
import { CSS, injectStyles } from '../../../client/src/styles.js';

installReaderHost(dshReaderHost);

function initStyles() {
  injectStyles(CSS + DSH_CSS);
}

const PANEL_ID = 'marmuse';
const RIGHTBAR_NS = PAGE_NS + '/rightbar';
const RIGHTBAR_BODY_SLOT = 'sidebar.right.pane.tab';

function panelChildren(inRightbar) {
  // 至少一个 session 子槽才能获得 SessionProvider。每个宿主入口独占一个键。
  const key = inRightbar ? 'marmuse.ask.session.rightbar' : 'marmuse.ask.session';
  return { [key]: { kind: 'single', scope: 'session' } };
}

/**
 * 面板根：外面再套一层渲染边界。
 *
 * 这一层是「崩溃之后点学习也挂不回来」的解药：异常在本层被接住，宿主就看不到
 * `slot entry crashed`，slot 不会被摘掉——面板始终在，重进一次不用刷页。
 * 真 React 里边界只是 `props.children` 的一条透明路径，不多一层 DOM。
 */
function MarmuseRoot(props) {
  useReaderLocale();
  return h(RenderBoundary, { proto: 'app', title: rt('render_error') }, withChatSurface(dshReaderHost.surface(props), h(MarmuseApp, { inRightbar: props.inRightbar })));
}

function MarmuseRightbar(props) {
  return h('div.mm-rightbar-host', null, h(MarmuseRoot, { ...props, inRightbar: true }));
}

function registerRightbar(ctx) {
  // 右栏是可选宿主能力，不把主面板绑到这个服务上。
  if (typeof ctx.inject !== 'function') return;
  ctx.inject(['sidebarRightTabs', 'locale'], (scope) => {
    const tabs = hostService(scope, 'sidebarRightTabs');
    const locale = hostService(scope, 'locale');
    if (!tabs || !locale) return;
    const slots = hostService(scope, 'slots');
    scope.effect(() => locale.register(RIGHTBAR_NS, {
      zh: { title: '栖白', description: '打开栖白学习工作区' },
      en: { title: 'Marmuse', description: 'Open the Marmuse learning workspace' },
    }), 'Marmuse: right sidebar copy');
    const t = locale.bind(RIGHTBAR_NS);
    const title = () => t('title');
    scope.effect(() => slots.inject(RIGHTBAR_BODY_SLOT, () => slots.register({
      name: RIGHTBAR_BODY_SLOT, key: PAGE_NS, children: panelChildren(true),
    }, MarmuseRightbar)), 'Marmuse: right sidebar body');
    scope.effect(() => tabs.register({
      id: PAGE_NS, kind: PANEL_ID, title,
      guide: [{ id: 'open', order: 40, title, description: () => t('description'), icon: MarmuseIcon }],
    }), 'Marmuse: right sidebar entry');
  });
}

export function createPlugin() {
  initStyles();
  return {
  // 服务名（不是包名——包名那份在 package.json 的 dsh.client.inject 里）。
  // `sessions` 是面板 retain 那条答疑会话用的；`inputTriggers` 与 `conversation`
  // 是 原有的引用 chip 要用的（来源注册 + 引用的插入走会话的输入门面）。
  inject: ['slots'],
  apply(ctx) {
    // 宿主服务只能在 apply 里拿（不是 props）：集中放进 hostServices，组件一律从那儿读。
    // 可选服务晚于书架挂载时，通知已打开的面板重新读取服务。
    for (const name of ['sessions', 'inputTriggers', 'conversation', 'uiConversation', 'modelDirectories', 'fileUpload']) {
      setService(name, hostService(ctx, name));
    }
    hostServices.uiWorkspace = hostService(ctx, 'uiWorkspace') || hostServices.uiWorkspace;

    // 引用来源随插件注册和注销。面板关闭后草稿仍可保留引用，
    // 发送时若宿主无法找到序列化器，整条消息会被拒绝。
    // 缺少 inputTriggers 时仍可使用基本答疑功能。
    function registerQuotes(owner, inputTriggers) {
      if (typeof inputTriggers?.registerSource !== 'function' || typeof owner.effect !== 'function') return;
      try {
        owner.effect(() => inputTriggers.registerSource(quoteReferenceSource()), 'marmuse: @ 引用来源');
      } catch (error) {
        // 名字撞了、或这个宿主不吃这一套：别把整个阅读端拖死，留一句日志
        if (typeof console !== 'undefined' && console.error) {
          console.error('[marmuse] 引用来源没注册上：' + String((error && error.message) || error));
        }
      }
    }

    registerQuotes(ctx, hostServices.inputTriggers);
    if (typeof ctx.inject === 'function') {
      for (const name of ['sessions', 'inputTriggers', 'conversation', 'uiConversation', 'modelDirectories', 'fileUpload']) {
        // 引用来源已由根作用域注册，不能重复注册。会话和消息服务即使已就绪也需要监听替换。
        if (name === 'inputTriggers' && hostServices[name]) continue;
        ctx.inject([name], scope => {
          const service = hostService(scope, name);
          if (!service) return;
          setService(name, service);
          if (name === 'inputTriggers') registerQuotes(scope, service);
          scope.effect?.(() => () => {
            if (hostServices[name] === service) setService(name, null);
          });
        });
      }
    }

    // 保留左栏打开的全宽阅读端；右栏开始页通过宿主 tab registry 打开同一个阅读端。
    ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main', key: PANEL_ID, children: panelChildren(false),
    }, MarmuseRoot));
    // 侧栏那一行入口：点它由 sidebar 调 ctx.layout.selectPanel('marmuse')
    ctx.slots.inject('sidebar.panellist', () => {
      let label;
      let dispose;
      const update = () => {
        const next = rt('learning');
        if (label === next) return;
        if (typeof dispose === 'function') dispose();
        label = next;
        dispose = ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 40, label }, MarmuseIcon);
      };
      update();
      const off = subscribeReaderLocale(update);
      return () => { off(); if (typeof dispose === 'function') dispose(); };
    });
    registerRightbar(ctx);
    if (typeof ctx.inject === 'function') ctx.inject(['shortcuts'], scope => {
      const shortcuts = hostService(scope, 'shortcuts');
      if (shortcuts) scope.effect(() => bindDesktopSettings(shortcuts), 'Marmuse: page settings shortcut');
    });
    if (typeof ctx.inject === 'function') ctx.inject(['layout'], scope => {
      const layout = hostService(scope, 'layout');
      if (layout) hostServices.layout = layout;
    });
    bindDshLocale(ctx, registerReaderLocale);
    // 目录选择器：供阅读端内「设置 → 书库」调用；插件详情页交由 DSH 原生渲染（含 README 概述）。
    if (typeof ctx.inject === 'function') {
      try {
        ctx.inject(['uiWorkspace'], scope => {
          const ws = hostService(scope, 'uiWorkspace') || hostService(ctx, 'uiWorkspace') || null;
          if (ws) hostServices.uiWorkspace = ws;
        });
      } catch {
        // 没有 uiWorkspace 的宿主：走系统文件管理器桥或手填路径
      }
    }
  },
  };
}
