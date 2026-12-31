// 真 React 与正式阅读端入口的 locale 回归，使用隔离宿主夹具。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { chromium } from 'playwright';
import { requireBrowser } from './harness.mjs';
import { libraryPayload } from '../fixtures/reading_position_fixture.mjs';

const HOST_SOURCE = `
import React from 'react';
import * as ReactDOMClient from 'react-dom/client';
const registrations = [];
const cleanups = [];
const own = task => { const off = task(); if (typeof off === 'function') cleanups.push(off); return off; };
const EMPTY = Object.freeze({byId:Object.freeze({}),order:Object.freeze([])});
const services = {
  slots: {
    inject(_name, task) { return own(task); },
    register(spec, component) { const row = {spec,component}; registrations.push(row); return () => { const i = registrations.indexOf(row); if (i >= 0) registrations.splice(i, 1); }; },
  },
  sessions: {list:{subscribe(){return()=>{}},getSnapshot(){return EMPTY}}},
  inputTriggers:{registerSource(){return()=>{}}},
  conversation:{input:{for(){throw new Error('夹具没有显式会话')}}},
};
let client;
window.__ModuleLoader__ = { load(entry) { client = entry; } };
const localeDictionaries = new Map(), localeListeners = new Set(), localeInjections = [];
let activeLocale = 'en', localeWrites = 0;
const locale = {
  register(ns, dict) { localeDictionaries.set(ns, dict); return () => localeDictionaries.delete(ns); },
  bind: ns => (key, params = {}) => Object.entries(params).reduce(
    (text, [name, value]) => text.split('{' + name + '}').join(String(value)),
    localeDictionaries.get(ns)?.[activeLocale]?.[key] ?? localeDictionaries.get(ns)?.en?.[key] ?? key),
  subscribe(fn) { localeListeners.add(fn); return () => localeListeners.delete(fn); },
  setLocale() { localeWrites++; },
};
const mountLocale = item => {
  const effects = [];
  item.fn({ locale, effect(task) { const off = task(); if (typeof off === 'function') effects.push(off); return off; } });
  item.off = () => { for (const off of effects.reverse()) off(); };
};
const localeProbe = {
  provide(language) { activeLocale = language; services.locale = locale; for (const item of localeInjections) if (!item.off) mountLocale(item); },
  switchTo(language) { activeLocale = language; for (const fn of [...localeListeners]) fn(); },
  get listeners() { return localeListeners.size; },
  get dictionaries() { return localeDictionaries.size; },
  get writes() { return localeWrites; },
};
if (window.__fixtureLocale) localeProbe.provide(window.__fixtureLocale);
window.__probe = {
  locale: localeProbe,
  get registrations(){return registrations.map(({spec})=>JSON.parse(JSON.stringify(spec)))},
};
window.__start=()=>{
  if (!client) throw new Error('阅读端没有登记模块');
  const cleanup = client.factory(name => {
    if (name !== 'react') throw new Error('Unexpected host module: ' + name);
    return React;
  }).apply({
    ...services,
    get(name){return services[name]},
    effect: own,
    inject(names, fn) {
      if (!names.includes('locale')) return;
      const item = {fn, off:null}; localeInjections.push(item);
      if (services.locale) mountLocale(item);
      cleanups.push(() => { item.off?.(); const i = localeInjections.indexOf(item); if (i >= 0) localeInjections.splice(i, 1); });
    },
  });
  if (typeof cleanup === 'function') cleanups.push(cleanup);
  const main=registrations.find(x=>x.spec.name==='main');
  if(!main)throw new Error('阅读端没有登记 main');
  const SessionProvider=({children})=>children;
  const root=ReactDOMClient.createRoot(document.getElementById('root'));
  root.render(React.createElement(main.component,{SessionProvider,renderSlot:()=>null,renderFactorySlot:()=>null}));
  window.__dispose=()=>{root.unmount();for(const cleanup of cleanups.reverse())cleanup()};
};
`;


const root = fileURLToPath(new URL('../../../', import.meta.url));
const html = '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">' +
  '<style>html,body,#root{height:100%;margin:0}</style><div id="root"></div>' +
  '<script src="/host.js"></script><script src="/client.js"></script><script>window.__start()</script>';

async function startLocaleFixture(library) {
  const { outputFiles: [host] } = buildSync({
    stdin: { contents: HOST_SOURCE, resolveDir: root },
    bundle: true, write: false, platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const routes = new Map([
    ['/', ['text/html; charset=utf-8', html]],
    ['/host.js', ['text/javascript', host.contents]],
    ['/client.js', ['text/javascript', fs.readFileSync(path.join(root, '.build/dsh/client.js'))]],
    ['/api/marmuse/personalization', ['application/json', JSON.stringify({ workspace: library.workspace, profile: { values: {} } })]],
    ['/api/marmuse/library', ['application/json', JSON.stringify(library)]],
  ]);
  const server = http.createServer((req, res) => {
    if (new URL(req.url, 'http://localhost').pathname === '/plugins/marmuse/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(': connected\n\n');
      return;
    }
    const route = routes.get(req.url);
    if (!route) { res.writeHead(404).end('Not found'); return; }
    const [type, body] = route;
    res.writeHead(200, { 'content-type': type });
    res.end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
  };
}

const shots = path.join(root, '.shots', 'locale');
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push({ name, ok: true }); console.log('PASS ' + name); }
  catch (error) { results.push({ name, ok: false, error: String(error.stack || error) }); console.error('FAIL ' + name + '\n' + error.stack); }
};
const browser = await chromium.launch({ executablePath: requireBrowser('locale').path, headless: true });
fs.mkdirSync(shots, { recursive: true });
let fixture;
try {
  const library = libraryPayload();
  const originalLibrary = JSON.stringify(library);
  fixture = await startLocaleFixture(library);
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'en-US', reducedMotion: 'reduce' });
  const problems = [], writes = [];
  await context.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(fixture.origin + '/') || /^(data|blob):/.test(url)) return route.continue();
    problems.push('external request: ' + url);
    return route.abort();
  });
  await context.addInitScript(() => {
    window.__fixtureLocale = 'en';
    window.__storageWrites = [];
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) { window.__storageWrites.push({ key, value }); return set.call(this, key, value); };
  });
  const page = await context.newPage();
  page.on('pageerror', error => problems.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('request', request => { if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.url()); });
  await page.goto(fixture.origin);
  await page.locator('.mm-hero__title').waitFor();
  const switchTo = async language => {
    await page.evaluate(value => window.__probe.locale.switchTo(value), language);
    await page.waitForFunction(value => document.querySelector('[data-proto="workspace-home"]')?.title === (value === 'zh' ? '回主页' : 'Back to home'), language);
  };
  await check('mounted home/sidebar switch en → zh → en without writes or remount', async () => {
    assert.equal(await page.locator('.mm-hero__title').innerText(), 'Marmuse Study');
    await page.evaluate(() => { window.__homeElement = document.querySelector('.mm-hero__title'); });
    // usePaneWidths() 挂载后 200ms 会写入默认 marmuse.panes.v1，先等它落定再测语言切换本身零写入。
    await page.waitForFunction(
      () => window.__storageWrites.some(w => w.key === 'marmuse.panes.v1'),
      null,
      { timeout: 1000 },
    ).catch(() => {});
    const before = await page.evaluate(() => window.__storageWrites.length);
    await switchTo('zh');
    assert.equal(await page.locator('.mm-hero__title').innerText(), '栖白书屋');
    await switchTo('en');
    assert.equal(await page.evaluate(() => window.__homeElement === document.querySelector('.mm-hero__title')), true);
    assert.deepEqual(await page.evaluate(() => window.__probe.registrations.filter(x => x.name === 'sidebar.panellist').map(x => x.label)), ['Marmuse']);
    assert.equal(await page.evaluate(() => window.__storageWrites.length), before);
    assert.equal(writes.length, 0);
    await page.screenshot({ path: path.join(shots, 'home-en.png') });
  });
  await check('reader content, selected lesson, DOM and scroll survive locale switches', async () => {
    await page.locator('[data-proto="continue"]').click();
    await page.locator('.mm-center__body').waitFor();
    // .mm-center__body 带 scroll-behavior: smooth，直接赋值 scrollTop 会平滑滑行；
    // 旧代码等 scrollTop > 400 就读 top 会采到滑行中途值，切回 en 时滑行已落定到 450 而表现为「漂移」。
    // 改用 instant 立即到位并等 scrollTop === 450 后，zh ↔ en 重渲染前后 scrollTop 严格相等。
    await page.locator('.mm-center__body').evaluate(el => {
      el.scrollTo({ top: 450, behavior: 'instant' });
      window.__readerElement = el;
    });
    await page.waitForFunction(() => document.querySelector('.mm-center__body').scrollTop === 450);
    // content-visibility:auto 会使 innerText 随屏外小节的绘制时机变化。
    // 同时核对完整正文和首屏已绘制小节，避免把按需绘制当成切语言丢课件。
    const content = await page.locator('.mm-center__body').textContent();
    const first = await page.locator('.mm-sec-block').first().innerText();
    assert.ok(first.trim());
    const top = await page.locator('.mm-center__body').evaluate(el => el.scrollTop);
    await switchTo('zh');
    await switchTo('en');
    assert.equal(await page.locator('.mm-center__body').textContent(), content);
    assert.equal(await page.locator('.mm-sec-block').first().innerText(), first);
    const afterSwitch = await page.locator('.mm-center__body').evaluate(el => el.scrollTop);
    assert.equal(afterSwitch, top);
    assert.equal(await page.evaluate(() => window.__readerElement === document.querySelector('.mm-center__body')), true);
    assert.equal(JSON.stringify(library), originalLibrary);
  });
  await check('unload clears locale subscriptions and dictionary registrations; no preference writes', async () => {
    assert.equal(await page.evaluate(() => window.__probe.locale.writes), 0);
    await page.evaluate(() => window.__dispose());
    assert.deepEqual(await page.evaluate(() => ({ listeners: window.__probe.locale.listeners, dictionaries: window.__probe.locale.dictionaries, entries: window.__probe.registrations.length })), { listeners: 0, dictionaries: 0, entries: 0 });
    assert.equal(await page.locator('#root').innerHTML(), '');
  });
  await check('no external requests or page/console errors', async () => {
    assert.deepEqual(problems, []);
  });
  await context.close();
} finally {
  if (fixture) await fixture.close();
  await browser.close();
  const summary = { pass: results.filter(x => x.ok).length, fail: results.filter(x => !x.ok).length, skipped: 0, results };
  fs.writeFileSync(path.join(shots, 'summary.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  if (summary.fail) process.exitCode = 1;
}
