import type { ROUTE_ERROR_CODES } from '../core/envelope.ts';

// 业务拒绝携带稳定错误码，避免按中文文案猜测版本冲突。系统 I/O 异常原样交给路由。
export class RevisionError extends Error {
  readonly status: number;
  readonly code: typeof ROUTE_ERROR_CODES[number];

  constructor(status: number, code: typeof ROUTE_ERROR_CODES[number], message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
