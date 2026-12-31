// MCP Apps 没有 EventSource。服务端等待变更后才返回序号，空闲不反复读书库。
export function readerChanges(request) {
  let workspace, version, subscription;
  function cancel() {
    subscription?.controller?.abort();
    clearTimeout(subscription?.timer);
  }
  function listen(delay = 0) {
    const sub = subscription;
    if (!sub || !workspace || document.hidden) return;
    const controller = sub.controller = new AbortController();
    sub.timer = setTimeout(async () => {
      const query = new URLSearchParams({ workspace, since: String(version) });
      const separator = sub.endpoint.includes('?') ? '&' : '?';
      const { signal } = controller;
      try {
        const response = await request(sub.endpoint + separator + query, { signal });
        if (!response.ok) throw new Error();
        const change = await response.json();
        if (signal.aborted) return;
        if (change.unavailable) throw new Error();
        if (change.detached) {
          workspace = '';
          sub.refresh();
          return;
        }
        if (change.version > version) {
          version = change.version;
          sub.refresh();
        }
        listen();
      } catch {
        if (!signal.aborted) listen(5000);
      }
    }, delay);
  }
  return {
    bind(next, cursor) {
      if (workspace === next) {
        version = Math.max(version, cursor);
        return;
      }
      cancel();
      workspace = next;
      version = cursor;
      listen();
    },
    watch(endpoint, refresh) {
      subscription = { endpoint, refresh };
      const visibility = () => {
        cancel();
        if (!document.hidden) listen();
      };
      document.addEventListener('visibilitychange', visibility);
      listen();
      return () => {
        cancel();
        subscription = undefined;
        document.removeEventListener('visibilitychange', visibility);
      };
    },
  };
}
