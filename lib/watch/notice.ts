import type { WatchDomain } from './domains.ts';

export interface ChangeNotice {
  kind: 'changed';
  domains: WatchDomain[];
  at: string;
  seq: number;
}

export type NoticeSink = (notice: ChangeNotice) => void;

const state = {
  backend: '未起',
  seq: 0,
  sinks: new Set<NoticeSink>(),
};

export function subscribeNotices(sink: NoticeSink): () => void {
  state.sinks.add(sink);
  return () => {
    state.sinks.delete(sink);
  };
}

export function setWatchBackend(name: string): void {
  state.backend = name;
}

export function watchBackend(): string {
  return state.backend;
}

export function publishChange(domains: WatchDomain[], at: Date = new Date()): ChangeNotice {
  const seq = ++state.seq;
  // 创建新数组，避免修改调用方传入的参数。
  const unique = [...new Set(domains)].sort();
  const notice: ChangeNotice = {
    kind: 'changed',
    domains: unique,
    at: at.toISOString(),
    seq,
  };
  // 先复制订阅者列表，保证只通知调用开始时已存在的订阅者。
  for (const sink of [...state.sinks]) {
    try {
      sink(notice);
    } catch {
      // 某个订阅者抛出异常时，不中断其余订阅者的投递。
    }
  }
  return notice;
}

export function sseFrame(notice: ChangeNotice): string {
  return `data: ${JSON.stringify(notice)}\n\n`;
}

export function sseGreeting(): string {
  return `: marmuse connected backend=${state.backend} seq=${state.seq}\n\n`;
}
