// 独立编译真实产品树。这里没有 DSH 插件入口、槽位、会话控制器或全局注入。
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MarmuseApp } from '../../../client/src/app.js';
import { installReaderHost } from '../../../client/src/reader-host.js';
import { CSS } from '../../../client/src/styles.js';

const css = document.createElement('style');
css.textContent = CSS + 'html, body, #root {height: 100%; margin: 0}';
document.head.appendChild(css);
const probe = window.memoryProbe = { sends: [], releases: 0 };
const listeners = new Set();
const nodes = [];
installReaderHost({
  storageNamespace: 'memory-test',
  request: async path => Response.json(path.includes('/qa/session')
    ? { ok: true, available: true, sessionId: 'memory-test' } : window.libraryPayload),
  sessions: {
    snapshot: () => [],
    open: id => ({ id, release: () => probe.releases++ }),
  },
  messages: reference => ({
    read: () => ({ nodes, more: false, running: false }),
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async send(body) {
      probe.sends.push({ id: reference.id, body });
      if (probe.sends.length === 1) throw new Error('模拟发送失败');
      nodes.push({ kind: 'user', messageId: 'u', content: body },
        { kind: 'assistant', messageId: 'a', turn: 1, blocks: '模拟宿主已收到问题' });
      listeners.forEach(fn => fn());
    },
  }),
});
createRoot(document.getElementById('root')).render(React.createElement(MarmuseApp));
