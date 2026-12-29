type Close = () => void | Promise<void>;
type Observe = (dir: string, notify: (error?: Error) => void) => Promise<Close>;
type Slot = { ready: Promise<void>; close?: Close };

// 同步摘除登记使旧回调立即失效，异步关闭完成前仍保留等待屏障。
export function createDirectoryHandles(
  observe: Observe,
  onEvent: (directory: string, error?: Error) => void,
  onFailure: (directory: string, error: unknown) => void,
) {
  const slots = new Map<string, Slot>();
  const closing = new Map<string, Promise<void>>();

  function open(dir: string): Promise<void> {
    const existing = slots.get(dir);
    if (existing) return existing.ready;
    const prior = closing.get(dir);
    // observe 可能同步发事件，回调触发 release 时必须已经能等待本次打开。
    let finish!: () => void;
    const slot: Slot = { ready: new Promise<void>(resolve => { finish = resolve; }) };
    slots.set(dir, slot);
    const current = () => slots.get(dir) === slot;
    async function start() {
      try {
        if (prior) await prior;
        if (!current()) return;
        slot.close = await observe(dir, error => {
          if (current()) onEvent(dir, error);
        });
      } catch (error) {
        if (!current()) return;
        slots.delete(dir);
        onFailure(dir, error);
      } finally {
        finish();
      }
    }
    void start();
    return slot.ready;
  }

  async function release(matches: (dir: string) => boolean): Promise<void> {
    for (const [dir, slot] of slots) {
      if (!matches(dir)) continue;
      slots.delete(dir);
      const done = slot.ready.then(async () => {
        try { await slot.close?.(); } catch { /* 单个句柄失败不影响其余目录 */ }
      }).finally(() => {
        if (closing.get(dir) === done) closing.delete(dir);
      });
      closing.set(dir, done);
    }
    await Promise.all([...closing].filter(([dir]) => matches(dir)).map(([, done]) => done));
  }

  return {
    open, release,
    has: (dir: string) => slots.has(dir),
    directories: () => [...slots].filter(([, slot]) => slot.close).map(([dir]) => dir),
  };
}
