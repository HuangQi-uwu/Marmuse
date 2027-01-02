import { h, useEffect, useRef, useState } from './runtime.js';
import { mountInteractive } from './interactive-runtime.js';

export function InteractiveBlock({ id, session }) {
  const slot = useRef(null), container = useRef(null);
  const [, refresh] = useState(0);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const update = () => refresh(n => n + 1);
    session.notify.add(update);
    if (session.access === 'idle') session.check();
    return () => session.notify.delete(update);
  }, [session]);
  const permitted = session.access === 'allowed';
  useEffect(() => {
    if (!permitted) return;
    let instance, timer, visible = false;
    const area = slot.current;
    const update = () => {
      const active = visible && !document.hidden;
      clearTimeout(timer);
      if (active && !instance) {
        instance = mountInteractive(area, session, id, () => setError(true));
      }
      instance?.visibility(active);
      if (!active && instance) timer = setTimeout(() => {
        area.style.minHeight = (area.offsetHeight || 260) + 'px';
        instance.stop();
        instance = null;
      }, 30000);
    };
    const observer = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      update();
    });
    observer.observe(container.current);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
      instance?.stop();
    };
  }, [permitted, session, id, retry]);
  return h('div.mm-interactive', { ref: container },
    session.access === 'prompt' ? h('button', { type: 'button', onClick: () => session.check(true) },
      '允许运行本课交互脚本 · 本机记住此版本') :
      session.access === 'error' ? h('button', { type: 'button', onClick: () => session.check() },
        '未能确认交互权限，点击重试') :
      error ? h('button', { type: 'button', onClick: () => { setError(false); setRetry(retry + 1); } },
        '演示未能加载，点击重试') : null,
    permitted && h('div.mm-interactive__slot', { ref: slot }));
}
