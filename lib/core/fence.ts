export const LEDGER_MAX = 200;
export const OPERATION_ID_MAX = 200;

export type OperationIdVerdict =
  | { ok: true; id: string }
  | { ok: false; reason: 'empty' | 'too-long' };

export function checkOperationId(raw: unknown): OperationIdVerdict {
  if (typeof raw !== 'string') {
    return { ok: false, reason: 'empty' };
  }

  const id = raw.trim();
  if (id.length === 0) {
    return { ok: false, reason: 'empty' };
  }
  // 按 Unicode 码点计数，避免代理对造成长度偏差。
  if (Array.from(id).length > OPERATION_ID_MAX) {
    return { ok: false, reason: 'too-long' };
  }

  return { ok: true, id };
}

export function fingerprintOf(parts: readonly string[]): string {
  // NUL 不在常规标识内容中出现，能避免拼接歧义。
  return parts.join('\0');
}

export function versionMatches(expected: unknown, current: unknown): boolean {
  // 只规整期望版本，当前版本按字符串化结果精确比较。
  return String(expected).trim() === String(current);
}

export interface LedgerEntry<Response> {
  fingerprint: string;
  response: Response;
}

export type LedgerLookup<Response> =
  | { kind: 'fresh'; fingerprint: string }
  | { kind: 'replay'; response: Response }
  | { kind: 'conflict'; response: Response };

export class IdempotencyLedger<Response> {
  readonly max: number;
  readonly #entries = new Map<string, LedgerEntry<Response>>();

  constructor(max: number = LEDGER_MAX) {
    this.max = max;
  }

  get size(): number {
    return this.#entries.size;
  }

  lookup(operationId: string, fingerprint: string): LedgerLookup<Response> {
    const entry = this.#entries.get(operationId);
    if (entry === undefined) {
      return { kind: 'fresh', fingerprint };
    }
    if (entry.fingerprint === fingerprint) {
      return { kind: 'replay', response: entry.response };
    }
    // 冲突时返回首次记录的响应对象引用，便于复用原结果。
    return { kind: 'conflict', response: entry.response };
  }

  remember(operationId: string, fingerprint: string, response: Response): void {
    // 查询不调整顺序，淘汰始终依据插入顺序。
    if (this.#entries.size >= this.max) {
      const oldest = this.#entries.keys().next();
      if (!oldest.done) {
        this.#entries.delete(oldest.value);
      }
    }
    this.#entries.set(operationId, { fingerprint, response });
  }
}
