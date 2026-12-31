import fs from 'node:fs';
import path from 'node:path';
import { realPathOf } from './paths.ts';
import { RevisionError } from './revision-error.ts';

export interface DirectoryHooks {
  beforeDirMutate?: (dir: string) => Promise<void> | void;
  withDirLock?: <T>(dir: string, fn: () => Promise<T>) => Promise<T>;
}

// 监听暂停只释放句柄。独占窗口还要覆盖等待、重试和回档，否则同一路径可被另一项管理操作换入新目录。
const active = new Set<string>();

export async function runMaintenance<T>(
  workspace: string, dir: string | null, hooks: DirectoryHooks | undefined,
  current: () => boolean, apply: () => T,
): Promise<T> {
  const root = realPathOf(workspace) ?? path.resolve(workspace);
  const key = process.platform === 'win32' ? root.toLowerCase() : root;
  if (active.has(key)) throw new RevisionError(409, 'operation-id-conflict', '书库正在维护，请完成后再试。');
  const identity = () => dir ? fs.lstatSync(dir, { bigint: true, throwIfNoEntry: false }) : undefined;
  const original = identity();
  active.add(key);
  const execute = async () => {
    const delays = [80, 180, 360];
    for (let attempt = 0; ; attempt++) {
      if (dir && hooks?.beforeDirMutate) await hooks.beforeDirMutate(dir);
      const latest = identity();
      if (original?.dev !== latest?.dev || original?.ino !== latest?.ino) {
        throw new RevisionError(409, 'version-conflict', '维护目标目录已变化，请重新确认。');
      }
      if (!current()) throw new RevisionError(409, 'version-conflict', '工作区已切换，请刷新后重试。');
      try { return await apply(); }
      catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code;
        if (!dir || !code || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(code)) throw error;
        if (attempt === delays.length) throw new RevisionError(409, 'write-failed', '课程目录正被占用，请稍后重试。');
        await new Promise(resolve => setTimeout(resolve, delays[attempt]));
      }
    }
  };
  try {
    return await (dir && hooks?.withDirLock ? hooks.withDirLock(dir, execute) : execute());
  } finally {
    active.delete(key);
  }
}

// 所有路径由调用方在同一书库内分配。回滚不完整时保留备份，禁止外层自动重试。
export function switchDirectory(from: string, to: string, backup: string | null, verify: () => void) {
  if (backup) fs.renameSync(to, backup);
  let moved = false;
  try {
    fs.renameSync(from, to);
    moved = true;
    verify();
  } catch (error) {
    try {
      if (moved) fs.renameSync(to, from);
      if (backup) fs.renameSync(backup, to);
    } catch {
      throw new RevisionError(409, 'write-failed', '切换未能完整回退，请保留并检查原件：' + (backup || to));
    }
    throw error;
  }
}
