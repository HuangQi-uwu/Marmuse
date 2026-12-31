import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@modelcontextprotocol/ext-apps';
import { registerReaderLocale, useReaderLocale } from '../../../client/src/reader-locale.js';
import { MarmuseApp } from '../../../client/src/app.js';
import { installReaderHost } from '../../../client/src/reader-host.js';
import { workspaceRequest } from '../../../client/src/storage-api.js';
import { COURSE_BASE, READER_ROUTES } from '../../../client/src/contract.js';
import { readerChanges } from './watch.js';
import { readerSessions, encodeFile } from './sessions.js';
import { CSS } from '../../../client/src/styles.js';
import { loadPreferences } from './storage.js';

const app = new App({ name: 'marmuse', version: MARMUSE_VERSION }, {}, { autoResize: false });
const root = document.getElementById('root');
const token = document.querySelector('meta[name="marmuse-view"]').content;

// 每个视图最多四个进行中的 tools/call，封面较多时按顺序补位。
const sessions = document.querySelector('meta[name="marmuse-acp"]')?.content === 'yes'
  ? readerSessions(request) : null;
const changes = readerChanges(request);
const queue = [];
let running = 0;
async function request(path, { method = 'GET', body, signal } = {}) {
  let multipart;
  if (body instanceof FormData) {
    // 保留标准 multipart 编码，让两个宿主走同一套资料校验和保存逻辑。
    const payload = new Response(body);
    multipart = payload.headers.get('content-type');
    body = (await encodeFile(await payload.blob())).data;
  }
  if (body && typeof body !== 'string') throw new Error('不支持此请求格式。');
  if (running >= 4) await new Promise(resolve => queue.push(resolve));
  else running++;
  let data;
  try {
    signal?.throwIfAborted();
    const result = await app.callServerTool({
      name: 'marmuse_reader', arguments: { token, path, method, body, multipart },
    }, { signal });
    if (result.isError) throw new Error(result.content[0]?.text || '读取失败');
    data = result.structuredContent;
  } finally {
    if (queue.length) queue.shift()();
    else running--;
  }
  if (path === READER_ROUTES.library.path) {
    const workspace = data.status === 200 ? JSON.parse(data.body).workspace : '';
    changes.bind(workspace, data.version);
    await sessions?.bind(workspace).catch(() => {});
  }
  if (sessions && path === COURSE_BASE + 'supplement' && data.status === 200) {
    const { sessionId } = JSON.parse(data.body);
    if (sessionId) sessions.notify(sessionId);
  }
  if (data.type === 'application/gzip') return new Response(Uint8Array.from(atob(data.body), ch => ch.charCodeAt(0)),
    { status: data.status, headers: { 'content-type': data.type } });
  return new Response(data.body, { status: data.status });
}

function ReaderImage({ src, onError, ...props }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    request(src, { signal: controller.signal }).then(res => res.text()).then(url => {
      if (!controller.signal.aborted) setData({ src, url });
    }).catch(() => { if (!controller.signal.aborted) setData({ src, url: '' }); });
    return () => controller.abort();
  }, [src]);
  if (data?.src !== src) return null;
  return React.createElement('img', { ...props, src: data.url || 'data:,', onError });
}

function Reader() {
  useReaderLocale();
  const [mode, setMode] = useState(app.getHostContext()?.displayMode);
  useEffect(() => {
    app.onhostcontextchanged = context => {
      if (context.locale) registerReaderLocale(context.locale);
      if (context.displayMode) setMode(context.displayMode);
    };
    return () => { app.onhostcontextchanged = undefined; };
  }, []);
  const inRightbar = mode !== 'fullscreen' && !!app.getHostCapabilities()?.message?.text;
  return React.createElement(MarmuseApp, { inRightbar });
}

async function start() {
  await app.connect();
  registerReaderLocale(app.getHostContext()?.locale ?? 'zh');
  await loadPreferences(request);
  window.__MARMUSE_MATH__ = { css: '', js: '' };
  const style = document.createElement('style');
  style.textContent = CSS + 'html, body, #root { height: 100%; margin: 0 }';
  document.head.appendChild(style);
  installReaderHost({
    canPick: () => true,
    pick: async () => (await request('/directory', { method: 'POST' })).json(),
    exportCourse: query => request('/export?' + query, { method: 'POST' }),
    capabilities: { teaching: !!sessions, teachingService: 'agy', refreshOnFocus: true },
    storageNamespace: 'antigravity', request, Image: ReaderImage, ...sessions?.adapter,
    questionRelay: app.getHostCapabilities()?.message?.text ? {
      canStartNew: true,
      hint: '未检测到可用的 agy，当前使用侧栏转发。问题、课名与所选引用默认发到当前 Antigravity 对话，回复在对话中查看。',
      async send(text, { workspace, newConversation }) {
        const current = await workspaceRequest();
        if (!current.connected || current.workspace !== workspace) throw new Error('书库已退出或切换，请重新打开本课。');
        const result = await app.sendMessage({
          role: 'user', content: [{ type: 'text', text }],
          ...(newConversation && { _meta: { 'com.google.antigravity/message': { target: 'new' } } }),
        });
        if (result.isError) throw new Error('对话未接收问题，草稿已保留。');
      },
    } : { hint: '栖白未找到可用的 agy。请检查 CLI 安装或 MARMUSE_AGY 设置，运行安装包中的 Install.cmd 补齐插件文件，再重新打开栖白。也可在已有对话的侧栏中转发问题。' },
    watch: changes.watch,
  });
  createRoot(root).render(React.createElement(Reader));
}

start().catch(error => { root.textContent = '栖白阅读器连接失败，' + error.message; });
