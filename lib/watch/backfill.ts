import path from 'node:path';
import { createHash } from 'node:crypto';

type Snapshot = { signature: string; children: string[] };
type Round = { queue: string[]; index: number; next: Map<string, string> };

// 仅遍历观察预算之外的子树。新计划在下一轮生效，连续切科也不会反复从首项开始。
export function createBackfill(
  root: string, maxDepth: number,
  read: (directory: string) => Snapshot | null,
  skip: (directory: string) => boolean,
  changed: (dirs: string[]) => void, intervalMs: number,
) {
  let roots: string[] = [];
  let active = false;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let fingerprints: Map<string, string> | undefined;
  let round: Round | undefined;

  function reset() {
    if (timer) clearTimeout(timer);
    timer = undefined;
    round = undefined;
    fingerprints = undefined;
  }

  function arm() {
    if (closed || !active || timer || !roots.length) return;
    // 一轮结束才按正常间隔休息。大书库的各小批之间短暂让出事件循环。
    const pause = round ? Math.min(100, intervalMs) : intervalMs;
    timer = setTimeout(tick, pause);
    timer.unref();
  }

  function tick() {
    timer = undefined;
    const current: Round = round ??= { queue: roots.slice(), index: 0, next: new Map() };
    const changes: string[] = [];
    const deadline = performance.now() + 8;
    for (let left = 8; left > 0 && current.index < current.queue.length; left--) {
      if (left < 8 && performance.now() >= deadline) break;
      const dir = current.queue[current.index++];
      if (skip(dir)) continue;
      const info = read(dir);
      if (!info) {
        if (fingerprints?.has(dir)) changes.push(dir);
        continue;
      }
      const digest = createHash('sha256').update(info.signature).digest('hex');
      if (fingerprints && fingerprints.get(dir) !== digest) changes.push(dir);
      current.next.set(dir, digest);
      // 子目录移除会改变父目录指纹，根目录移除由已挂接的父目录处理。
      if (path.relative(root, dir).split(path.sep).length < maxDepth) {
        for (const child of info.children) current.queue.push(child);
      }
    }
    if (current.index >= current.queue.length) {
      // 首次基线覆盖订阅开始后的空窗，保守地请求一次重读。
      if (!fingerprints) changes.push(root);
      fingerprints = current.next;
      round = undefined;
    }
    if (changes.length) changed(changes);
    arm();
  }

  return {
    setRoots(paths: string[]) {
      if (closed) return;
      roots = paths;
      if (roots.length) arm();
      else reset();
    },
    setActive(value: boolean) {
      if (closed || active === value) return;
      active = value;
      if (active) arm();
      else reset();
    },
    close() {
      closed = true;
      roots = [];
      reset();
    },
  };
}
