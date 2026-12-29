import { messageOf } from '../core/error-message.ts';
import { READER_ROUTES } from '../core/contracts.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { sseFrame, sseGreeting, subscribeNotices } from './notice.ts';

export const EVENTS_PATH = '/api/marmuse/events';
export const FALLBACK_EVENTS_PATH = READER_ROUTES.events.path;

export interface SseClient {
  send(text: string): void;
  close(): void;
}

export interface PushChannel {
  size(): number;
  add(client: SseClient, url?: string): void;
  remove(client: SseClient): void;
  disconnectAll(): void;
  closeAll(): void;
}

export interface ConnectionLike {
  fetch?: {
    register(route: {
      path: string;
      methods: string[];
      requestBody: 'buffered';
      fetch: (request: Request) => Promise<Response> | Response;
    }): () => Promise<void> | void;
  };
  admit?: unknown;
  requestRejection?: (request: unknown) => number | undefined;
}

const SSE_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-store',
  'connection': 'keep-alive',
};

export function createChannel(prefer?: (slug: string) => void, onActivity?: (active: boolean) => void): PushChannel {
  const clients = new Map<SseClient, string | undefined>();

  const remove = (client: SseClient): void => {
    if (!clients.has(client)) {
      return;
    }
    const slug = clients.get(client);
    clients.delete(client);
    if (!clients.size) onActivity?.(false);
    if (slug && prefer) {
      let latest = '';
      for (const value of clients.values()) {
        if (value) {
          latest = value;
        }
      }
      prefer(latest);
    }
  };

  let active = true;
  const unsubscribe = subscribeNotices((notice) => {
    if (!active) {
      return;
    }
    const frame = sseFrame(notice);
    for (const client of [...clients.keys()]) {
      try {
        client.send(frame);
      } catch {
        remove(client);
      }
    }
  });

  const disconnectAll = (): void => {
    for (const client of [...clients.keys()]) {
      remove(client);
      try {
        client.close();
      } catch {
        // 忽略关闭异常
      }
    }
  };

  return {
    size: () => clients.size,
    add(client: SseClient, url?: string): void {
      if (!active) return;
      if (!clients.has(client)) {
        clients.set(client, undefined);
        if (clients.size === 1) onActivity?.(true);
      }
      if (prefer && url !== undefined) {
        const slug = new URL(url, 'http://localhost').searchParams.get('subject');
        if (slug) {
          clients.set(client, slug);
          prefer(slug);
        }
      }
    },
    remove,
    disconnectAll,
    closeAll(): void {
      if (active) {
        active = false;
        unsubscribe();
      }
      disconnectAll();
    },
  };
}

export function streamResponse(channel: PushChannel, request: Request): Response {
  const encoder = new TextEncoder();
  const signal = request.signal;
  let detach = (): void => {};

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let onAbort: (() => void) | undefined;
      let client: SseClient | undefined;

      const stop = (closeStream: boolean): void => {
        if (closed) {
          return;
        }
        closed = true;
        if (onAbort) {
          signal.removeEventListener('abort', onAbort);
          onAbort = undefined;
        }
        if (client) {
          channel.remove(client);
        }
        if (closeStream) {
          try {
            controller.close();
          } catch {
            // 流已关闭
          }
        }
      };

      detach = (): void => {
        stop(false);
      };

      const sseClient: SseClient = {
        send(text: string): void {
          if (closed) {
            return;
          }
          try {
            controller.enqueue(encoder.encode(text));
          } catch {
            stop(true);
          }
        },
        close(): void {
          stop(true);
        },
      };

      client = sseClient;
      channel.add(sseClient, request.url);
      sseClient.send(sseGreeting());
      if (signal.aborted) {
        stop(true);
        return;
      }
      onAbort = (): void => {
        stop(true);
      };
      signal.addEventListener('abort', onAbort, { once: true });
    },
    cancel() {
      detach();
    },
  });

  return new Response(body, { status: 200, headers: SSE_HEADERS });
}

export function registerStreamRoute(
  connection: ConnectionLike,
  channel: PushChannel,
  path = EVENTS_PATH,
  preferredPath?: () => string | undefined,
): () => Promise<void> | void {
  const api = connection?.fetch;
  if (!api || typeof api.register !== 'function') {
    throw new Error('connection 上没有 fetch.register');
  }

  return api.register({
    path,
    methods: [...READER_ROUTES.events.methods],
    requestBody: 'buffered',
    fetch: (request: Request): Response => {
      try {
        const redirect = preferredPath?.();
        if (redirect) {
          const subject = new URL(request.url, 'http://localhost').searchParams.get('subject');
          const location = subject
            ? redirect + '?subject=' + encodeURIComponent(subject)
            : redirect;
          return new Response(null, { status: 307, headers: { location } });
        }
        return streamResponse(channel, request);
      } catch (error) {
        return new Response(`marmuse: 建不了事件流：${messageOf(error)}`, { status: 500 });
      }
    },
  });
}

export function registerWebRoute(
  webServer: {
    register(route: {
      kind: 'exact';
      path: string;
      auth: 'required';
      handler: (req: IncomingMessage, res: ServerResponse, peer?: { signal: AbortSignal }) => void;
    }): () => void;
  },
  channel: PushChannel,
  connection: ConnectionLike | undefined,
  path: string = FALLBACK_EVENTS_PATH,
): () => void {
  const handler = (
    req: IncomingMessage,
    res: ServerResponse,
    peer?: { signal: AbortSignal },
  ): void => {
    if (req.method !== 'GET') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('method not allowed');
      return;
    }

    const signal = peer?.signal;
    let rejection: number | undefined;
    if (connection && typeof connection.requestRejection === 'function') {
      rejection = connection.requestRejection(req);
    } else if (!signal) {
      rejection = 401;
    }

    if (signal?.aborted) {
      res.writeHead(401);
      res.end();
      return;
    }

    if (rejection !== undefined) {
      res.writeHead(rejection);
      res.end();
      return;
    }

    res.writeHead(200, SSE_HEADERS);

    let closed = false;
    let onAbort: (() => void) | undefined;
    let client: SseClient | undefined;

    const close = (): void => {
      if (closed) {
        return;
      }
      closed = true;
      try {
        res.end();
      } catch {
        // 忽略关闭异常
      }
    };

    onAbort = (): void => {
      close();
    };

    const onClose = (): void => {
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort);
      }
      closed = true;
      if (client) {
        channel.remove(client);
      }
    };

    const sseClient: SseClient = {
      send(text: string): void {
        if (closed) {
          return;
        }
        try {
          res.write(text);
        } catch {
          close();
        }
      },
      close,
    };

    client = sseClient;
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    res.on('close', onClose);
    channel.add(sseClient, req.url);
    sseClient.send(sseGreeting());
  };

  return webServer.register({
    kind: 'exact',
    path,
    auth: 'required',
    handler,
  });
}
