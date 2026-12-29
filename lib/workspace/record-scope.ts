import path from 'node:path';
import {workspaceConfig} from './configuration.ts';
import {IdempotencyLedger} from '../core/fence.ts';

// 每个配置最多保留一个当前作用域，路径只保存在内部状态中。
const currentScopes = new WeakMap<object, {resolved: string; token: object}>();

export function recordScope(root: string): object {
  const config = workspaceConfig();
  const resolved = path.resolve(root);
  const current = currentScopes.get(config);
  if (current && current.resolved === resolved) return current.token;
  const token = Object.freeze({});
  currentScopes.set(config, {resolved, token});
  return token;
}

export function invalidateRecordScope(): void {
  const config = workspaceConfig();
  const current = currentScopes.get(config);
  if (!current) return;
  currentScopes.delete(config);
}

// 每个工厂独立建表，作答与批注的操作编号互不干扰。
export function createScopedLedger<T>(): (root: string) => IdempotencyLedger<T> {
  const ledgers = new WeakMap<object, IdempotencyLedger<T>>();
  return (root: string) => {
    const token = recordScope(root);
    let ledger = ledgers.get(token);
    if (!ledger) {
      ledger = new IdempotencyLedger<T>();
      ledgers.set(token, ledger);
    }
    return ledger;
  };
}
